/**
 * Bark channel adapter: owns the Bark device credential, view templates and
 * transport options, receives already-composed notifications from the hub, and
 * sends one push. It listens to no DSH events and knows nothing about relay.
 */

import { hostname } from 'node:os'
import { DEVICE_KEY_REF, DEFAULT_CONFIG } from './bark-config.js'
import { sendBark } from './bark.js'
import { renderBarkText, renderTemplate, sampleVars } from './messages.js'
import { errorMessage } from './util.js'

const HOST_NAME = hostname()

function formatTime(date) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export class BarkChannel {
  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
   * @param {object} config - resolved Bark channel configuration.
   * @param {{ send?: typeof sendBark }} [options] - injectable transport for tests.
   */
  constructor(ctx, config, options = {}) {
    this.ctx = ctx
    this.config = config
    this.id = 'bark'
    this.label = 'Bark'
    this.send = options.send ?? sendBark
    this.hub = undefined
  }

  /** Per-channel transport rate limit; the hub enforces it. */
  get maxPerMinute() {
    return this.config.maxPerMinute
  }

  /** Adopt a saved configuration without rebuilding the channel instance. */
  applyConfig(config) {
    // The fallback device key belongs to the stored row, not to a page form.
    this.config = { ...config, deviceKey: this.config.deviceKey ?? '' }
  }

  /** Remember the hub for draft previews and mark the transport as ready. */
  attach(hub) {
    this.hub = hub
    this.ctx.logger.info(`notify-bark: channel ready (server ${this.config.server}; max ${this.config.maxPerMinute}/min)`)
  }

  /**
   * Render the channel view for one composed notification using drafts or the
   * effective settings.
   * @param {object} notification - composed notification.
   * @param {{ titleTemplate?: string, bodyTemplate?: string }} [draft] - template overrides.
   * @returns {{ title: string, body: string, kindLabel: string, detail: string }} push text.
   */
  render(notification, draft = {}) {
    return renderBarkText(notification, { ...this.config, ...draft })
  }

  /** Choose the tap target: a relay link from the hub first, then the template. */
  tapUrl(notification) {
    if (this.config.useRelayLink !== false) {
      const relay = notification.links?.relay?.url
      if (typeof relay === 'string' && relay !== '') return relay
    }
    return this.renderTapUrl(notification.vars)
  }

  /** Render the fallback tap target, dropping a template that produced nothing. */
  renderTapUrl(vars) {
    const template = this.config.urlTemplate
    if (typeof template !== 'string' || template.trim() === '') return undefined
    const rendered = renderTemplate(template, vars).trim()
    if (rendered === '' || rendered.includes('{')) return undefined
    return rendered
  }

  /** Preview this channel's view without sending. */
  preview(notification) {
    const rendered = this.render(notification)
    const url = this.tapUrl(notification)
    return { title: rendered.title, body: rendered.body, ...(url === undefined ? {} : { url }) }
  }

  /** Render sample copy for unsaved template drafts. */
  async draftPreview(draft = {}) {
    const locale = this.hub?.config?.messageLocale === 'en' ? 'en' : 'zh'
    const variables = sampleVars(locale, formatTime(new Date()), HOST_NAME)
    const notification = this.hub === undefined
      ? {
        kind: 'review', locale, vars: variables, kindLabel: '', detail: '',
        title: '', body: '', links: {}, target: { sessionId: '' },
      }
      : await this.hub.compose('review', variables, { test: true })
    if (this.hub === undefined) {
      return { title: variables.sessionTitle, body: '', variables }
    }
    const rendered = this.render(notification, draft)
    return { title: rendered.title, body: rendered.body, variables: notification.vars }
  }

  /**
   * Deliver one semantic notification as a Bark push. Failures are returned,
   * never thrown, and the rendered view is reported even on failure so the
   * hub's in-memory trace can show what would have been sent.
   * @param {object} notification - composed notification from the hub.
   * @returns {Promise<{ ok: boolean, error?: string, rendered?: object }>} delivery outcome.
   */
  async deliver(notification) {
    const text = this.render(notification)
    const url = this.tapUrl(notification)
    const rendered = { title: text.title, body: text.body, ...(url === undefined ? {} : { url }) }
    const key = await this.resolveDeviceKey()
    if (key === undefined) return { ok: false, error: 'no-device-key', rendered }
    const result = await this.send({
      server: this.config.server,
      deviceKey: key,
      text: { title: text.title, body: text.body },
      options: {
        sound: this.config.sound,
        level: this.config.level,
        group: this.config.group,
        icon: this.config.icon,
        url,
        call: this.config.call,
        isArchive: this.config.isArchive,
      },
    })
    if (result.ok) {
      this.ctx.logger.debug?.(`notify-bark: sent ${notification.kind} notification`)
      return { ok: true, rendered }
    }
    this.ctx.logger.warn(`notify-bark: ${notification.kind} notification failed: ${result.error}`)
    return { ok: false, error: result.error, rendered }
  }

  /**
   * Report whether a device key is stored, and where it came from.
   * @returns {Promise<{ configured: boolean, source: string | null, writable: boolean, store: string }>} credential presence.
   */
  async keyStatus() {
    const credentials = this.ctx.get('credentials')
    let credentialInfo
    if (credentials !== undefined) {
      try {
        credentialInfo = await credentials.describe(DEVICE_KEY_REF)
        if (credentialInfo.configured === true) {
          const fromEnvironment = credentialInfo.source === 'env'
          return {
            configured: true,
            source: credentialInfo.source ?? 'credential',
            writable: fromEnvironment ? false : credentialInfo.writable === true,
            store: 'credentials',
          }
        }
      } catch (error) {
        this.ctx.logger.warn(`notify-bark: could not describe ${DEVICE_KEY_REF}: ${errorMessage(error)}`)
      }
    }
    const env = process.env[DEVICE_KEY_REF]
    if (typeof env === 'string' && env.trim() !== '') {
      return { configured: true, source: 'env', writable: false, store: 'environment' }
    }
    if (this.config.deviceKey !== '') {
      return { configured: true, source: 'config', writable: true, store: 'config' }
    }
    return {
      configured: false,
      source: null,
      writable: credentialInfo === undefined || credentialInfo.writable !== false,
      store: credentials === undefined ? 'config' : 'credentials',
    }
  }

  /**
   * Store a device key, preferring the credential store so the secret stays out
   * of configuration. A profile without that service keeps the key in the row.
   * @param {string} value - Bark device key.
   * @returns {Promise<{ store: 'credentials' | 'config', reason?: string, clearedFallback?: boolean }>} where the value was stored.
   */
  async setDeviceKey(value) {
    const credentials = this.ctx.get('credentials')
    if (credentials !== undefined) {
      try {
        await credentials.set(DEVICE_KEY_REF, value)
        const clearedFallback = this.config.deviceKey !== ''
        if (clearedFallback) this.config = { ...this.config, deviceKey: '' }
        return clearedFallback ? { store: 'credentials', clearedFallback: true } : { store: 'credentials' }
      } catch (error) {
        const reason = errorMessage(error)
        this.ctx.logger.warn(`notify-bark: could not write ${DEVICE_KEY_REF} to the credential store: ${reason}`)
        this.config = { ...this.config, deviceKey: value }
        return { store: 'config', reason }
      }
    }
    this.config = { ...this.config, deviceKey: value }
    return { store: 'config' }
  }

  /**
   * Remove the stored device key from the credential store and the config fallback.
   * @returns {Promise<{ store: 'credentials' | 'config', reason?: string }>} which store was used.
   */
  async clearDeviceKey() {
    const credentials = this.ctx.get('credentials')
    let store = 'credentials'
    let reason
    if (credentials !== undefined) {
      try {
        await credentials.unset(DEVICE_KEY_REF)
      } catch (error) {
        reason = errorMessage(error)
        this.ctx.logger.warn(`notify-bark: could not clear ${DEVICE_KEY_REF} from the credential store: ${reason}`)
        store = 'config'
      }
    } else {
      store = 'config'
    }
    if (this.config.deviceKey !== '') store = 'config'
    this.config = { ...this.config, deviceKey: '' }
    return reason === undefined ? { store } : { store, reason }
  }

  /** Resolve the effective device key, preferring the credential store. */
  async resolveDeviceKey() {
    const credentials = this.ctx.get('credentials')
    if (credentials !== undefined) {
      try {
        const hit = await credentials.resolve(DEVICE_KEY_REF)
        if (typeof hit?.value === 'string' && hit.value !== '') return hit.value
      } catch (error) {
        this.ctx.logger.warn(`notify-bark: could not resolve ${DEVICE_KEY_REF}: ${errorMessage(error)}`)
      }
    }
    const env = process.env[DEVICE_KEY_REF]
    if (typeof env === 'string' && env.trim() !== '') return env.trim()
    return this.config.deviceKey !== '' ? this.config.deviceKey : undefined
  }
}

export { DEFAULT_CONFIG as DEFAULT_BARK_CONFIG }
