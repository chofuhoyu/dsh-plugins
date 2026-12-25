/**
 * Browser half of the dsh-notify-local bundle: long-poll the Host for native
 * notification payloads, show them through the Notifications API so the
 * operating system displays them, and open the notification's DSH session on
 * click. A settings section reports the notification permission and can send
 * a test through the notification hub.
 */

window.__ModuleLoader__.load({
  id: 'dsh-notify-local',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    /** Locale namespace owned by this plugin. */
    const NS = 'notifyLocal'

    /** Route prefix the Host registers; relative to the page document. */
    const API = 'api/notify-local'

    /** Retry backoff while the Host route is unavailable. */
    const RETRY_MIN_MS = 500
    const RETRY_MAX_MS = 10_000

    /** Settings test deadline; the channel waits for the page to acknowledge. */
    const TEST_TIMEOUT_MS = 30_000

    /** Windows native toast setup may start PowerShell on the first delivery. */
    const TOAST_TIMEOUT_MS = 20_000

    /** Deadline for the small state, acknowledgement, and focus requests. */
    const REQUEST_TIMEOUT_MS = 10_000

    /** Copy for the page itself. */
    const en = {
      nav: 'Local notifications',
      title: 'Local notifications',
      intro: 'Show DSH notifications through the operating system and open the waiting session when one is clicked. The timing and text come from the notification hub.',
      'permission.label': 'System notification permission',
      'permission.desc': 'DSH must be allowed to show notifications. In a browser, allow them for this site when prompted.',
      'permission.granted': 'Allowed',
      'permission.default': 'Not enabled',
      'permission.denied': 'Blocked',
      'permission.unsupported': 'Unavailable',
      enable: 'Enable notifications',
      enabling: 'Requesting permission…',
      'request.failed': 'Could not request notification permission.',
      'openState.default': 'Notifications are not enabled. Allow them for this site, then try again.',
      'openState.denied': 'Notifications are blocked for this site. Allow them in the browser site settings, then reload the page.',
      'openState.unsupported': 'System notifications are not available in this client.',
      'test.title': 'Test delivery',
      'test.desc': 'Send a test through dsh-notify and this channel. A connected DSH page shows the notification.',
      'test.send': 'Send test notification',
      'test.sending': 'Sending…',
      'test.success': 'The test notification was handed to the system notification API.',
      'test.failed': 'Test notification failed',
      'test.hubMissing': 'dsh-notify is not available in this profile. Install and enable the notification hub first.',
      'test.error.no-channel': 'The notification hub has no local channel.',
      'test.error.no-local-client': 'No open DSH page can show the notification.',
      'test.error.not-acknowledged': 'The page did not confirm the notification.',
      'test.error.permission-required': 'Notification permission has not been granted.',
      'test.error.permission-denied': 'Notification permission is blocked.',
      'test.error.not-supported': 'This client does not support system notifications.',
      'test.error.display-failed': 'The browser rejected the notification.',
      'test.error.delivery-failed': 'The channel could not deliver the notification.',
      'test.error.disposed': 'The local notification channel is shutting down.',
      'test.error.toast-failed': 'The Windows toast failed to display.',
      'test.error.toast-setup-failed': 'The Windows toast click bridge could not be prepared.',
      'route.title': 'Routing and behaviour',
      'route.desc': 'Choose which events reach the local channel in Settings → Notifications. Clicking a notification opens that session.',
      'route.click': 'The click opens the session in the DSH page that displayed the notification. In DSH Desktop the window is brought back to the front as well.',
      'route.os': 'If the system still hides notifications, allow DeepSeek Harness (Desktop) or the current browser in the system notification settings.',
      'route.frontmost': 'On macOS, a banner shown while the DSH window is already in front may not deliver its click to the page; handle the waiting item directly in DSH in that case.',
    }

    const zh = {
      nav: '本地通知',
      title: '本地通知',
      intro: '通过操作系统通知中心显示 DSH 通知，点击通知会打开对应的会话。通知的产生时机和文案仍由通知中心决定。',
      'permission.label': '系统通知权限',
      'permission.desc': '需要允许 DSH 发送通知。在浏览器中，请在提示时允许此站点发送通知。',
      'permission.granted': '已允许',
      'permission.default': '尚未启用',
      'permission.denied': '已阻止',
      'permission.unsupported': '不可用',
      enable: '启用通知',
      enabling: '正在请求权限…',
      'request.failed': '无法请求通知权限。',
      'openState.default': '通知尚未启用。请允许此站点发送通知，然后重试。',
      'openState.denied': '此站点已被阻止发送通知。请在浏览器站点设置中允许通知，然后刷新页面。',
      'openState.unsupported': '当前客户端不支持系统通知。',
      'test.title': '测试投递',
      'test.desc': '通过 dsh-notify 和本地渠道发送一条测试通知。通知由已连接的 DSH 页面显示。',
      'test.send': '发送测试通知',
      'test.sending': '正在发送…',
      'test.success': '测试通知已交给系统通知接口。',
      'test.failed': '测试通知失败',
      'test.hubMissing': '当前 profile 没有可用的 dsh-notify。请先安装并启用通知中心。',
      'test.error.no-channel': '通知中心没有本地渠道。',
      'test.error.no-local-client': '没有打开的 DSH 页面可以显示通知。',
      'test.error.not-acknowledged': '页面没有确认收到通知。',
      'test.error.permission-required': '尚未授予通知权限。',
      'test.error.permission-denied': '通知权限已被阻止。',
      'test.error.not-supported': '当前客户端不支持系统通知。',
      'test.error.display-failed': '浏览器拒绝了这条通知。',
      'test.error.delivery-failed': '渠道无法投递通知。',
      'test.error.disposed': '本地通知渠道正在停止。',
      'test.error.toast-failed': 'Windows 原生通知显示失败。',
      'test.error.toast-setup-failed': 'Windows 通知点击桥接无法准备。',
      'route.title': '路由与行为',
      'route.desc': '在「设置 → 通知」中选择哪些事件发送到本地渠道。点击通知会打开对应会话。',
      'route.click': '点击通知会在显示它的 DSH 页面中打开对应会话；桌面版还会把窗口带回前台。',
      'route.os': '如果系统仍不显示通知，请在系统通知设置中允许 DeepSeek Harness（桌面版）或当前浏览器。',
      'route.frontmost': 'macOS 在 DSH 窗口已处于前台时显示的系统横幅可能不会把点击交给页面；这种情况下请直接在 DSH 窗口中处理。',
    }

    /** Page styles; every color resolves through a theme token. */
    const CSS = `
.notify-local-page { display:flex; flex-direction:column; gap:14px; max-width:720px; padding:2px 0 0; color:var(--dsw-alias-label-primary); }
.notify-local-header { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.notify-local-header-copy { display:flex; flex-direction:column; gap:4px; min-width:0; }
.notify-local-title { margin:0; font-size:16px; line-height:24px; font-weight:500; }
.notify-local-intro { margin:0; font-size:14px; line-height:22px; color:var(--dsw-alias-label-tertiary); }
.notify-local-pills { display:flex; flex-wrap:wrap; gap:8px; margin-top:6px; }
.notify-local-pill { display:inline-flex; align-items:center; gap:6px; padding:2px 10px; border-radius:999px; border:0.5px solid var(--dsw-alias-border-l2); font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.notify-local-pill::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; opacity:.8; }
.notify-local-pill.ok { color:var(--dsw-alias-state-success-primary); }
.notify-local-pill.warn { color:var(--dsw-alias-state-warn-primary); }
.notify-local-pill.muted { color:var(--dsw-alias-label-tertiary); }
.notify-local-card { border:0.5px solid var(--dsw-alias-settings-card-stroke); background:var(--dsw-alias-settings-card-fill); border-radius:var(--dsw-radius-xl); padding:0 16px; }
.notify-local-card-head { padding:14px 0 2px; }
.notify-local-card-title { margin:0; font-size:14px; line-height:20px; font-weight:500; }
.notify-local-card-desc { margin:2px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.notify-local-row { display:flex; align-items:center; justify-content:space-between; gap:20px; padding:12px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); }
.notify-local-row:last-child { border-bottom:none; }
.notify-local-row-copy { flex:1; min-width:0; }
.notify-local-row-label { font-size:14px; line-height:20px; }
.notify-local-row-desc { margin-top:2px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.notify-local-row-control { flex:0 0 auto; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.notify-local-btn { box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; height:32px; padding:0 12px; border:none; border-radius:var(--dsw-radius-md); background:transparent; color:var(--dsw-alias-label-primary); font-family:inherit; font-size:13px; line-height:20px; text-align:center; vertical-align:middle; cursor:pointer; }
.notify-local-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover); }
.notify-local-btn:disabled { opacity:.4; cursor:not-allowed; }
.notify-local-notice { font-size:12px; line-height:18px; white-space:pre-wrap; padding-bottom:12px; }
.notify-local-notice.success { color:var(--dsw-alias-state-success-primary); }
.notify-local-notice.warn { color:var(--dsw-alias-state-warn-primary); }
.notify-local-notice.error { color:var(--dsw-alias-state-error-primary); }
.notify-local-hint { margin:0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.notify-local-hint + .notify-local-hint { margin-top:6px; }
.notify-local-tail { padding:12px 0; display:flex; flex-direction:column; gap:6px; }
`

    /** One settings row. */
    function Row({ label, description, children }) {
      return h('div', { className: 'notify-local-row' },
        h('div', { className: 'notify-local-row-copy' },
          h('div', { className: 'notify-local-row-label' }, label),
          description !== undefined ? h('div', { className: 'notify-local-row-desc' }, description) : null),
        h('div', { className: 'notify-local-row-control' }, children))
    }

    /** One card section with a heading. */
    function Card({ title, description, children }) {
      return h('section', { className: 'notify-local-card' },
        h('div', { className: 'notify-local-card-head' },
          h('h3', { className: 'notify-local-card-title' }, title),
          description !== undefined ? h('p', { className: 'notify-local-card-desc' }, description) : null),
        children)
    }

    /** One inline notice line. */
    function Notice({ kind = 'success', children }) {
      return h('div', { className: `notify-local-notice ${kind}`, role: 'status' }, children)
    }

    /** The current Notifications API constructor, when the client has one. */
    function notificationApi() {
      try {
        return typeof Notification === 'function' ? Notification : undefined
      } catch {
        return undefined
      }
    }

    /** Permission state in the shape the Host and the page understand. */
    function readPermission() {
      const api = notificationApi()
      if (api === undefined) return 'unsupported'
      if (api.permission === 'granted' || api.permission === 'denied' || api.permission === 'default') return api.permission
      return 'default'
    }

    /** Ask the browser for notification permission; resolve the effective state. */
    async function requestNativePermission() {
      const api = notificationApi()
      if (api === undefined) return 'unsupported'
      try {
        const pending = api.requestPermission()
        if (pending !== undefined && typeof pending.then === 'function') await pending
      } catch {
        // The browser may refuse to prompt outside a user gesture.
      }
      return readPermission()
    }

    /** Stable identity for this page's long-polls. */
    function createClientId() {
      try {
        const id = globalThis.crypto?.randomUUID?.()
        if (typeof id === 'string' && id !== '') return id
      } catch {
        // Fall through to the timestamp-based identity.
      }
      return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    }

    const CLIENT_ID = createClientId()

    /** Whether this page is the DSH Desktop application. */
    function isDesktop() {
      try {
        if (window?.dshDesktop?.protocolVersion === 1) return true
        return window?.location?.protocol === 'dsh-app:'
      } catch {
        return false
      }
    }

    /** Whether this page runs on Windows. */
    function isWindows() {
      try {
        const navigator = window?.navigator
        if (navigator === undefined) return false
        const platform = navigator.userAgentData?.platform ?? navigator.platform ?? ''
        if (typeof platform === 'string' && /^Win/i.test(platform)) return true
        return typeof navigator.userAgent === 'string' && /Windows/i.test(navigator.userAgent)
      } catch {
        return false
      }
    }

    /** Windows Desktop uses the Host toast bridge instead of renderer notifications. */
    function usesNativeDesktop() {
      return isDesktop() && isWindows()
    }

    /** The permission that matters for the path this page will actually use. */
    function effectivePermission() {
      return usesNativeDesktop() ? 'granted' : readPermission()
    }

    /** Visibility, focus, permission, and desktop facts sent with every poll. */
    function clientState() {
      let visible = true
      let focused = false
      try { visible = document.visibilityState === 'visible' } catch {}
      try { focused = document.hasFocus?.() === true } catch {}
      return { visible, focused, permission: effectivePermission(), desktop: isDesktop() }
    }

    /** Query string carrying the page state to the long-poll route. */
    function stateQuery(clientId, state) {
      return [
        `client=${encodeURIComponent(clientId)}`,
        `visible=${state.visible ? 1 : 0}`,
        `focused=${state.focused ? 1 : 0}`,
        `permission=${encodeURIComponent(state.permission)}`,
        `desktop=${state.desktop ? 1 : 0}`,
      ].join('&')
    }

    /** POST one small JSON document to a local channel route. */
    async function postJson(path, body, signal) {
      const response = await fetch(`${API}/${path}`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
        ...(signal === undefined ? {} : { signal }),
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      if (!response.ok) {
        const error = new Error(payload?.message ?? `HTTP ${response.status}`)
        error.code = payload?.code
        error.status = response.status
        throw error
      }
      return payload
    }

    /** Push the current page state so an open long-poll ranks correctly. */
    function sendState() {
      void postJson('state', { client: CLIENT_ID, ...clientState() }, requestTimeout()).catch(() => {})
    }

    /** Tell the Host that one delivery was accepted or rejected by the browser. */
    function acknowledge(id, result) {
      return postJson('ack', {
        client: CLIENT_ID,
        id,
        ok: result.ok === true,
        ...(result.ok === true ? {} : { error: result.error }),
      }, requestTimeout()).catch(() => undefined)
    }

    /** Ask DSH Desktop to bring its primary window forward. */
    function requestFocus() {
      void postJson('focus', { desktop: true }, requestTimeout()).catch(() => {})
    }

    /** Abort one short request when the carrier stops answering. */
    function requestTimeout() {
      return typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined
    }

    /** Navigate the DSH page to the notification's session. */
    function openTargetSession(ctx, target) {
      const sessionId = typeof target?.sessionId === 'string' ? target.sessionId : ''
      if (sessionId === '') return
      const workspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined
      if (workspace === undefined || workspace === null || typeof workspace.openSession !== 'function') return
      try {
        workspace.openSession(sessionId)
      } catch (error) {
        console.warn('notify-local: could not open the notified session', error)
      }
    }

    /** Notifications currently held so their click handlers stay reachable. */
    const activeNotifications = new Set()

    /** Open the session from a native toast click and bring the window forward. */
    function handleClickTarget(ctx, target) {
      try { window.focus?.() } catch {}
      if (isDesktop()) requestFocus()
      openTargetSession(ctx, target)
    }

    /** Ask the Host Windows bridge to display one native toast. */
    async function showNativeToast(notification) {
      try {
        const result = await postJson('toast', {
          id: typeof notification.id === 'string' ? notification.id : '',
          title: typeof notification.title === 'string' ? notification.title : 'DSH',
          body: typeof notification.body === 'string' ? notification.body : '',
          target: notification.target,
        }, typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TOAST_TIMEOUT_MS) : undefined)
        if (result?.ok === true) return { ok: true }
        return {
          ok: false,
          error: typeof result?.error === 'string' && result.error !== '' ? result.error : 'toast-failed',
        }
      } catch (error) {
        return { ok: false, error: error?.status === 404 ? 'not-supported' : 'toast-failed' }
      }
    }

    /**
     * Create one native notification and install its click handler.
     * @param {object} ctx - Client plugin context.
     * @param {{ id: string, notification: object }} delivery - Host delivery.
     * @returns {Promise<{ ok: boolean, error?: string }>} whether the browser accepted it.
     */
    async function showNotification(ctx, delivery) {
      const notification = delivery?.notification !== null && typeof delivery?.notification === 'object'
        ? delivery.notification
        : {}
      if (usesNativeDesktop()) return showNativeToast(notification)
      const api = notificationApi()
      if (api === undefined) return { ok: false, error: 'not-supported' }
      if (api.permission !== 'granted') {
        return { ok: false, error: api.permission === 'denied' ? 'permission-denied' : 'permission-required' }
      }
      let instance
      try {
        instance = new api(
          typeof notification.title === 'string' && notification.title !== '' ? notification.title : 'DSH',
          {
            body: typeof notification.body === 'string' ? notification.body : '',
            tag: typeof notification.id === 'string' && notification.id !== '' ? notification.id : String(delivery?.id ?? ''),
          },
        )
      } catch {
        return { ok: false, error: 'display-failed' }
      }
      activeNotifications.add(instance)
      const cleanup = () => { activeNotifications.delete(instance) }
      instance.onclick = () => {
        cleanup()
        try { instance.close?.() } catch {}
        try { window.focus?.() } catch {}
        if (isDesktop()) requestFocus()
        openTargetSession(ctx, notification.target)
      }
      instance.onclose = cleanup
      instance.onerror = cleanup
      return { ok: true }
    }

    /**
     * Long-poll the Host and turn each delivery into a native notification.
     * @param {object} ctx - Client plugin context.
     * @returns {() => void} disposer that aborts the poll and removes listeners.
     */
    function startDelivery(ctx) {
      let disposed = false
      let controller
      let retryTimer
      let wakeRetry
      let retryDelay = RETRY_MIN_MS

      const stop = () => {
        if (disposed) return
        disposed = true
        controller?.abort()
        if (retryTimer !== undefined) clearTimeout(retryTimer)
        retryTimer = undefined
        const wake = wakeRetry
        wakeRetry = undefined
        wake?.()
      }

      const wait = ms => new Promise((resolve) => {
        wakeRetry = resolve
        retryTimer = setTimeout(() => {
          retryTimer = undefined
          wakeRetry = undefined
          resolve()
        }, ms)
      })

      const loop = async () => {
        while (!disposed) {
          controller = new AbortController()
          try {
            const state = clientState()
            const response = await fetch(`${API}/poll?${stateQuery(CLIENT_ID, state)}`, {
              method: 'GET',
              headers: { accept: 'application/json' },
              cache: 'no-store',
              signal: controller.signal,
            })
            if (disposed) return
            if (response.status === 204) {
              retryDelay = RETRY_MIN_MS
              continue
            }
            if (!response.ok) throw new Error(`notify-local poll failed with HTTP ${response.status}`)
            const delivery = await response.json()
            retryDelay = RETRY_MIN_MS
            if (delivery?.click !== undefined) {
              if (delivery.click !== null && typeof delivery.click === 'object') handleClickTarget(ctx, delivery.click)
              continue
            }
            if (delivery === null || typeof delivery !== 'object' || typeof delivery.id !== 'string') continue
            const result = await showNotification(ctx, delivery)
            await acknowledge(delivery.id, result)
          } catch {
            if (disposed) return
            await wait(retryDelay)
            retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS)
          }
        }
      }

      const onStateChange = () => {
        if (!disposed) sendState()
      }
      try {
        window.addEventListener('focus', onStateChange)
        window.addEventListener('blur', onStateChange)
        document.addEventListener('visibilitychange', onStateChange)
      } catch {
        // A headless test or an unusual carrier still gets the poll loop.
      }
      void loop()
      return () => {
        stop()
        try {
          window.removeEventListener('focus', onStateChange)
          window.removeEventListener('blur', onStateChange)
          document.removeEventListener('visibilitychange', onStateChange)
        } catch {}
      }
    }

    /** POST a test request through the notification hub. */
    async function requestTestNotification() {
      const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TEST_TIMEOUT_MS) : undefined
      const response = await fetch('api/notify/test', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ channelId: 'local' }),
        cache: 'no-store',
        ...(signal === undefined ? {} : { signal }),
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      if (!response.ok) {
        const error = new Error(payload?.message ?? `HTTP ${response.status}`)
        error.code = payload?.code
        error.status = response.status
        throw error
      }
      return payload
    }

    /** Localize one known hub test failure. */
    function testErrorText(error, t) {
      if (error?.status === 404) return t('test.hubMissing')
      switch (error?.message) {
        case 'no-channel': return t('test.error.no-channel')
        case 'no-local-client': return t('test.error.no-local-client')
        case 'not-acknowledged': return t('test.error.not-acknowledged')
        case 'permission-required': return t('test.error.permission-required')
        case 'permission-denied': return t('test.error.permission-denied')
        case 'not-supported': return t('test.error.not-supported')
        case 'display-failed': return t('test.error.display-failed')
        case 'delivery-failed': return t('test.error.delivery-failed')
        case 'disposed': return t('test.error.disposed')
        case 'toast-failed': return t('test.error.toast-failed')
        case 'toast-setup-failed': return t('test.error.toast-setup-failed')
        default: return typeof error?.message === 'string' ? error.message : t('test.error.delivery-failed')
      }
    }

    /** The settings section. */
    function LocalNotificationsPage({ t }) {
      const [permission, setPermission] = useState(effectivePermission())
      const [requesting, setRequesting] = useState(false)
      const [testing, setTesting] = useState(false)
      const [notice, setNotice] = useState(undefined)

      useEffect(() => {
        const refresh = () => { setPermission(effectivePermission()) }
        try {
          window.addEventListener('focus', refresh)
          document.addEventListener('visibilitychange', refresh)
        } catch {}
        return () => {
          try {
            window.removeEventListener('focus', refresh)
            document.removeEventListener('visibilitychange', refresh)
          } catch {}
        }
      }, [])

      const enable = async () => {
        setRequesting(true)
        setNotice(undefined)
        try {
          const next = await requestNativePermission()
          setPermission(effectivePermission())
          sendState()
          if (next === 'denied') setNotice({ kind: 'warn', text: t('openState.denied') })
          else if (next === 'unsupported') setNotice({ kind: 'warn', text: t('openState.unsupported') })
          else if (next === 'default') setNotice({ kind: 'warn', text: t('openState.default') })
        } catch {
          setNotice({ kind: 'error', text: t('request.failed') })
        } finally {
          setRequesting(false)
        }
      }

      const runTest = async () => {
        setTesting(true)
        setNotice(undefined)
        try {
          await postJson('state', { client: CLIENT_ID, ...clientState() }, requestTimeout()).catch(() => {})
          await requestTestNotification()
          setNotice({ kind: 'success', text: t('test.success') })
        } catch (error) {
          setNotice({ kind: 'error', text: `${t('test.failed')}: ${testErrorText(error, t)}` })
        } finally {
          setTesting(false)
        }
      }

      const supported = permission !== 'unsupported'
      const granted = permission === 'granted'
      const permissionLabel = granted
        ? t('permission.granted')
        : permission === 'denied'
          ? t('permission.denied')
          : permission === 'unsupported'
            ? t('permission.unsupported')
            : t('permission.default')
      const permissionClass = granted ? 'ok' : permission === 'denied' ? 'warn' : 'muted'

      return h('div', { className: 'notify-local-page' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('header', { className: 'notify-local-header' },
          h('div', { className: 'notify-local-header-copy' },
            h('h2', { className: 'notify-local-title' }, t('title')),
            h('p', { className: 'notify-local-intro' }, t('intro')),
            h('div', { className: 'notify-local-pills' },
              h('span', { className: `notify-local-pill ${permissionClass}` }, permissionLabel)))),
        h(Card, { title: t('permission.label'), description: t('permission.desc') },
          h(Row, { label: t('permission.label') },
            permission === 'default'
              ? h('button', { type: 'button', className: 'notify-local-btn', disabled: requesting, onClick: () => { void enable() } },
                requesting ? t('enabling') : t('enable'))
              : h('span', { className: 'notify-local-pill ' + permissionClass }, permissionLabel)),
          permission === 'denied' ? h(Notice, { kind: 'warn' }, t('openState.denied')) : null,
          !supported ? h(Notice, { kind: 'warn' }, t('openState.unsupported')) : null),
        h(Card, { title: t('test.title'), description: t('test.desc') },
          h(Row, { label: t('test.title') },
            h('button', { type: 'button', className: 'notify-local-btn', disabled: testing, onClick: () => { void runTest() } },
              testing ? t('test.sending') : t('test.send'))),
          notice === undefined ? null : h(Notice, { kind: notice.kind }, notice.text)),
        h(Card, { title: t('route.title') },
          h('div', { className: 'notify-local-tail' },
            h('p', { className: 'notify-local-hint' }, t('route.desc')),
            h('p', { className: 'notify-local-hint' }, t('route.click')),
            h('p', { className: 'notify-local-hint' }, t('route.os')),
            h('p', { className: 'notify-local-hint' }, t('route.frontmost')))))
    }

    /** Nav glyph for the settings section. */
    function LocalIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('rect', { x: 3, y: 4, width: 18, height: 12, rx: 2 }),
      h('path', { d: 'M8 20h8' }),
      h('path', { d: 'M12 16v4' }),
      h('circle', { cx: 18, cy: 6, r: 2.4, fill: 'currentColor', stroke: 'none' }))
    }

    /**
     * Mount the delivery loop, settings page, and navigation icon.
     * @param {object} ctx - Client plugin context.
     */
    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'notify-local: dictionaries')
      ctx.effect(() => startDelivery(ctx), 'notify-local: delivery loop')
      ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'notify-local',
        order: 28,
        label: () => t('nav'),
        locale: NS,
      }, LocalNotificationsPage)), 'notify-local: settings page')
      ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'notify-local',
      }, LocalIcon)), 'notify-local: settings icon')
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
