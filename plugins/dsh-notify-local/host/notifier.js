/**
 * Delivery broker between the notification hub and the DSH pages that show
 * operating-system notifications. A page holds one long-poll; the broker hands
 * it one notification and waits for the page to confirm that the notification
 * constructor accepted the content. The hub receives one result per
 * notification, including a page's display error.
 */

import { randomUUID } from 'node:crypto'

const DEFAULT_POLL_TIMEOUT_MS = 20_000
const DEFAULT_WAIT_FOR_CLIENT_MS = 3_000
const DEFAULT_ACK_TIMEOUT_MS = 5_000
const DEFAULT_CLICK_WAIT_MS = 10_000
const ERROR_CODE = /^[a-z0-9][a-z0-9-]{0,63}$/
const PERMISSIONS = new Set(['granted', 'default', 'denied', 'unsupported'])

function duration(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

function normalizeState(input) {
  const value = input !== null && typeof input === 'object' ? input : {}
  return {
    visible: value.visible === true,
    focused: value.focused === true,
    permission: PERMISSIONS.has(value.permission) ? value.permission : 'unsupported',
    desktop: value.desktop === true,
    seenAt: Date.now(),
  }
}

function permissionRank(permission) {
  switch (permission) {
    case 'granted': return 3
    case 'default': return 2
    case 'denied': return 1
    default: return 0
  }
}

function preferred(candidate, current) {
  if (current === undefined) return true
  const first = permissionRank(candidate.permission)
  const second = permissionRank(current.permission)
  if (first !== second) return first > second
  if (candidate.focused !== current.focused) return candidate.focused
  if (candidate.visible !== current.visible) return candidate.visible
  return candidate.seenAt > current.seenAt
}

function normalizeError(error) {
  return typeof error === 'string' && ERROR_CODE.test(error) ? error : 'display-failed'
}

/** One pending notification and the page that will display it. */
export class LocalNotifier {
  /**
   * @param {{ pollTimeoutMs?: number, waitForClientMs?: number, ackTimeoutMs?: number, clickWaitMs?: number }} [options] - timing overrides for tests.
   */
  constructor(options = {}) {
    this.pollTimeoutMs = duration(options.pollTimeoutMs, DEFAULT_POLL_TIMEOUT_MS)
    this.waitForClientMs = duration(options.waitForClientMs, DEFAULT_WAIT_FOR_CLIENT_MS)
    this.ackTimeoutMs = duration(options.ackTimeoutMs, DEFAULT_ACK_TIMEOUT_MS)
    this.clickWaitMs = duration(options.clickWaitMs, DEFAULT_CLICK_WAIT_MS)
    this.waiters = new Map()
    this.queue = []
    this.inFlight = new Map()
    this.clicks = []
    this.queueTimer = undefined
    this.clickTimer = undefined
    this.disposed = false
  }

  /**
   * Hold one page's long-poll. The promise resolves to the next assigned
   * notification or click target, or null when the poll expires, aborts, or the
   * plugin unloads.
   * @param {string} clientId - page identity.
   * @param {object} state - visibility, focus, permission, and desktop facts.
   * @param {AbortSignal} [signal] - browser disconnect signal.
   * @returns {Promise<{ id: string, notification: object } | { click: object } | null>} assigned delivery.
   */
  poll(clientId, state, signal) {
    if (this.disposed || signal?.aborted === true) return Promise.resolve(null)
    this.dropWaiter(clientId)
    return new Promise((resolve) => {
      const waiter = {
        clientId,
        state: normalizeState(state),
        resolve,
        timer: undefined,
        cleanup: undefined,
      }
      const finish = (value) => {
        if (this.waiters.get(clientId) === waiter) this.waiters.delete(clientId)
        clearTimeout(waiter.timer)
        waiter.cleanup?.()
        resolve(value)
        this.pump()
      }
      const onAbort = () => finish(null)
      waiter.cleanup = () => {
        if (waiter.timer !== undefined) clearTimeout(waiter.timer)
        signal?.removeEventListener?.('abort', onAbort)
      }
      if (this.pollTimeoutMs > 0) {
        waiter.timer = setTimeout(() => finish(null), this.pollTimeoutMs)
        waiter.timer.unref?.()
      }
      signal?.addEventListener?.('abort', onAbort, { once: true })
      this.waiters.set(clientId, waiter)
      this.pump()
    })
  }

  /**
   * Refresh the state of an open long-poll without replacing it.
   * @param {string} clientId - page identity.
   * @param {object} state - visibility, focus, permission, and desktop facts.
   * @returns {boolean} whether an open poll was updated.
   */
  updateState(clientId, state) {
    const waiter = this.waiters.get(clientId)
    if (waiter === undefined) return false
    waiter.state = normalizeState(state)
    return true
  }

  /**
   * Queue one click target for the next connected page. Clicks take priority
   * over notifications because they come from the user acting on a toast.
   * @param {object} target - click target, normally containing a session id.
   * @returns {boolean} whether the click was queued.
   */
  click(target) {
    if (this.disposed) return false
    this.clicks.push(target)
    this.pump()
    return true
  }

  /**
   * Queue one notification for a connected page. The result settles when the
   * page acknowledges the call to the native notification API, or when no page
   * appears and no acknowledgement arrives in time.
   * @param {object} payload - content and click target for the page.
   * @returns {Promise<{ ok: boolean, error?: string }>} delivery outcome.
   */
  deliver(payload) {
    if (this.disposed) return Promise.resolve({ ok: false, error: 'disposed' })
    const delivery = {
      id: randomUUID(),
      payload,
      resolve: undefined,
      timer: undefined,
      clientId: undefined,
      settled: false,
    }
    const result = new Promise((resolve) => {
      delivery.resolve = resolve
    })
    this.queue.push(delivery)
    this.pump()
    return result
  }

  /**
   * Record a page's display result for one delivered notification.
   * @param {string} clientId - page that acknowledged.
   * @param {string} id - delivery id from the poll response.
   * @param {boolean} ok - whether a native notification was created.
   * @param {string} [error] - display error code.
   * @returns {{ ok: boolean, settled?: boolean, error?: string }} acknowledgement outcome.
   */
  ack(clientId, id, ok, error) {
    const delivery = this.inFlight.get(id)
    if (delivery === undefined) return { ok: true, settled: false }
    if (delivery.clientId !== clientId) return { ok: false, error: 'client-mismatch' }
    clearTimeout(delivery.timer)
    this.inFlight.delete(id)
    this.settle(delivery, ok === true ? { ok: true } : { ok: false, error: normalizeError(error) })
    this.pump()
    return { ok: true, settled: true }
  }

  /** Settle every open poll and pending delivery, then stop accepting work. */
  dispose() {
    if (this.disposed) return
    this.disposed = true
    for (const waiter of [...this.waiters.values()]) {
      clearTimeout(waiter.timer)
      waiter.cleanup?.()
      waiter.resolve(null)
    }
    this.waiters.clear()
    clearTimeout(this.queueTimer)
    this.queueTimer = undefined
    clearTimeout(this.clickTimer)
    this.clickTimer = undefined
    this.clicks = []
    for (const delivery of this.queue) {
      clearTimeout(delivery.timer)
      this.settle(delivery, { ok: false, error: 'disposed' })
    }
    this.queue = []
    for (const delivery of this.inFlight.values()) {
      clearTimeout(delivery.timer)
      this.settle(delivery, { ok: false, error: 'disposed' })
    }
    this.inFlight.clear()
  }

  /** Remove one page's poll without assigning a notification. */
  dropWaiter(clientId) {
    const waiter = this.waiters.get(clientId)
    if (waiter === undefined) return
    this.waiters.delete(clientId)
    clearTimeout(waiter.timer)
    waiter.cleanup?.()
    waiter.resolve(null)
    this.pump()
  }

  /** Assign queued work and arm the no-page timeout only while fully idle. */
  pump() {
    this.assignClicks()
    this.assignQueued()
    const idle = this.queue.length > 0 && this.waiters.size === 0 && this.inFlight.size === 0
    if (!idle) {
      clearTimeout(this.queueTimer)
      this.queueTimer = undefined
    } else if (this.queueTimer === undefined) {
      this.queueTimer = setTimeout(() => {
        this.queueTimer = undefined
        if (this.disposed || this.waiters.size > 0 || this.inFlight.size > 0) return
        const queued = this.queue
        this.queue = []
        for (const delivery of queued) this.settle(delivery, { ok: false, error: 'no-local-client' })
      }, this.waitForClientMs)
      this.queueTimer.unref?.()
    }
    if (this.clicks.length === 0) {
      clearTimeout(this.clickTimer)
      this.clickTimer = undefined
    } else if (this.waiters.size === 0 && this.clickTimer === undefined) {
      this.clickTimer = setTimeout(() => {
        this.clickTimer = undefined
        this.clicks = []
        this.pump()
      }, this.clickWaitMs)
      this.clickTimer.unref?.()
    }
  }

  /** Hand queued clicks to available pages; clicks need no acknowledgement. */
  assignClicks() {
    while (!this.disposed && this.clicks.length > 0 && this.waiters.size > 0) {
      const waiter = this.pickWaiter()
      if (waiter === undefined) break
      const click = this.clicks.shift()
      waiter.cleanup?.()
      waiter.resolve({ click })
    }
  }

  /** Hand queued notifications to the best available pages, one per poll. */
  assignQueued() {
    while (!this.disposed && this.queue.length > 0 && this.waiters.size > 0) {
      const waiter = this.pickWaiter()
      if (waiter === undefined) break
      const delivery = this.queue.shift()
      this.assign(delivery, waiter)
    }
  }

  /** Pick and remove the page that should show the next notification. */
  pickWaiter() {
    let chosen
    for (const waiter of this.waiters.values()) {
      if (preferred(waiter.state, chosen?.state)) chosen = waiter
    }
    if (chosen === undefined) return undefined
    this.waiters.delete(chosen.clientId)
    return chosen
  }

  /** Send one queued delivery to a page and start its acknowledgement deadline. */
  assign(delivery, waiter) {
    clearTimeout(delivery.timer)
    delivery.clientId = waiter.clientId
    this.inFlight.set(delivery.id, delivery)
    waiter.cleanup?.()
    waiter.resolve({ id: delivery.id, notification: delivery.payload })
    delivery.timer = setTimeout(() => {
      if (this.inFlight.get(delivery.id) !== delivery) return
      this.inFlight.delete(delivery.id)
      this.settle(delivery, { ok: false, error: 'not-acknowledged' })
      this.pump()
    }, this.ackTimeoutMs)
    delivery.timer.unref?.()
  }

  /** Resolve one delivery exactly once. */
  settle(delivery, result) {
    if (delivery.settled) return
    delivery.settled = true
    delivery.resolve(result)
  }
}
