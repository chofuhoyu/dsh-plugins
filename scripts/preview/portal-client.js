/**
 * Browser-side controller for the loopback preview control page.
 *
 * Activating, restarting and stopping a scenario all go through fetch() and
 * replace only the live regions of the page. The document itself is never
 * reloaded, so the reader keeps their scroll position. The card they clicked
 * also stays at the same viewport offset if the updated page changes height.
 */
(() => {
  'use strict'

  const doc = document
  const root = doc.documentElement
  const announcer = doc.getElementById('announcer')
  let busy = false

  function announce(message) {
    if (!announcer) return
    announcer.textContent = ''
    window.setTimeout(() => { announcer.textContent = message }, 30)
  }

  function showPageError(message) {
    const alert = doc.getElementById('page-error')
    if (!alert) return
    alert.textContent = message || ''
    alert.hidden = !message
  }

  function scenarioSelector(id) {
    return '.scenario[data-scenario="' + id + '"]'
  }

  function updateUrl(active) {
    const next = active && active.scenarioId
      ? location.pathname + '?scenario=' + encodeURIComponent(active.scenarioId)
      : location.pathname
    if (location.pathname + location.search !== next) {
      history.replaceState(null, '', next)
    }
  }

  function openDetails() {
    const open = new Set()
    for (const details of doc.querySelectorAll('#scenarios details[data-details]')) {
      if (details.open) open.add(details.dataset.details)
    }
    return open
  }

  /**
   * Replace the server-rendered live regions while keeping the clicked card at
   * its viewport offset, so an update never throws the reader back to page top.
   */
  function applyPage(html, anchorSelector, focusSelector) {
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    const wasOpen = openDetails()
    const previousActiveId = doc.querySelector('.scenario.is-active')?.dataset.scenario ?? null
    const anchorBefore = anchorSelector ? doc.querySelector(anchorSelector) : null
    const anchorTop = anchorBefore ? anchorBefore.getBoundingClientRect().top : null

    for (const selector of ['#current', '#scenarios', '#library-problems']) {
      const target = doc.querySelector(selector)
      const source = parsed.querySelector(selector)
      if (target && source) target.innerHTML = source.innerHTML
    }
    doc.title = parsed.title

    const errorSource = parsed.querySelector('#page-error')
    showPageError(errorSource ? errorSource.textContent.trim() : '')

    // Keep details the reader opened themselves, but let the previously
    // active scenario fold up again when another scenario becomes current.
    for (const details of doc.querySelectorAll('#scenarios details[data-details]')) {
      const id = details.dataset.details
      if (wasOpen.has(id) && id !== previousActiveId) details.open = true
    }

    if (anchorTop !== null) {
      const anchorAfter = doc.querySelector(anchorSelector)
      if (anchorAfter) {
        const delta = anchorAfter.getBoundingClientRect().top - anchorTop
        if (Math.abs(delta) > 0.5) window.scrollBy(0, delta)
      }
    }

    if (focusSelector) {
      const focusTarget = doc.querySelector(focusSelector)
      if (focusTarget && typeof focusTarget.focus === 'function') {
        focusTarget.focus({ preventScroll: true })
      }
    }
  }

  function lockActions() {
    for (const button of doc.querySelectorAll('button[data-action]')) {
      button.dataset.previewDisabled = button.disabled ? '1' : '0'
      button.disabled = true
    }
  }

  function unlockActions() {
    for (const button of doc.querySelectorAll('button[data-action]')) {
      if (button.dataset.previewDisabled === undefined) continue
      button.disabled = button.dataset.previewDisabled === '1'
      delete button.dataset.previewDisabled
    }
  }

  function pendingMarkup(label) {
    return '<span class="pending-inline" role="status"><span class="spinner" aria-hidden="true"></span><span data-pending-text>' + label + '</span></span>'
  }

  async function run(trigger, action, scenarioId, restart) {
    busy = true
    root.classList.add('is-busy')
    doc.body.setAttribute('aria-busy', 'true')
    showPageError('')

    const anchorSelector = scenarioId ? scenarioSelector(scenarioId) : '#current'
    const card = doc.querySelector(anchorSelector)
    if (card && card.tagName === 'ARTICLE') card.classList.add('is-pending')

    const actions = trigger.closest('.scenario-actions, .current-actions')
    const originalActions = actions ? actions.innerHTML : ''
    const label = action === 'stop' ? '正在关闭…' : restart ? '正在重启…' : '正在启动…'
    if (actions) actions.innerHTML = pendingMarkup(label)
    const pendingText = actions ? actions.querySelector('[data-pending-text]') : null

    let seconds = 0
    const timer = window.setInterval(() => {
      seconds += 1
      if (pendingText) pendingText.textContent = label + ' ' + seconds + 's'
    }, 1000)

    lockActions()
    announce(label.replace('…', ''))

    try {
      const endpoint = action === 'stop' ? '/__preview/stop' : '/__preview/activate'
      const payload = action === 'stop' ? {} : { scenario: scenarioId, restart: restart === true }
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })

      let data
      try {
        data = await response.json()
      } catch {
        throw new Error('控制页返回了无法解析的响应（HTTP ' + response.status + '）')
      }
      if (!response.ok) {
        throw new Error(data && data.error ? data.error : '控制页请求失败（HTTP ' + response.status + '）')
      }

      const focusSelector = scenarioId
        ? scenarioSelector(scenarioId) + ' [data-primary]'
        : '#current [data-focus]'
      applyPage(data.html, anchorSelector, focusSelector)
      updateUrl(data.active)

      if (data.ok) {
        if (action === 'stop') announce('预览已关闭')
        else announce('场景已就绪：' + (data.title || scenarioId))
      } else {
        announce('启动失败：' + (data.error || '未知错误'))
      }
    } catch (error) {
      if (actions) actions.innerHTML = originalActions
      if (card) card.classList.remove('is-pending')
      const message = error instanceof Error ? error.message : String(error)
      showPageError(message)
      announce('操作失败：' + message)
    } finally {
      window.clearInterval(timer)
      busy = false
      root.classList.remove('is-busy')
      doc.body.removeAttribute('aria-busy')
      unlockActions()
    }
  }

  doc.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('button[data-action]') : null
    if (!target || busy || target.disabled) return
    event.preventDefault()
    const action = target.dataset.action
    if (action !== 'activate' && action !== 'stop') return
    void run(target, action, target.dataset.scenario || '', target.dataset.restart === '1')
  })
})()
