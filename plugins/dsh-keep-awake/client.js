/**
 * Browser half of DSH Keep Awake: one persistent switch over the macOS sleep
 * setting, shown in the session header, the new-session row, and the session
 * panel. All three views share one polling store and the Host's
 * `/api/keep-awake` routes.
 */

window.__ModuleLoader__.load({
  id: 'dsh-keep-awake',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace owned by this plugin. */
    const NS = 'keep-awake'

    /** Route prefix the Host registers; relative to the page document. */
    const API = 'api/keep-awake'

    const IDLE_POLL_MS = 10_000
    const ACTIVE_POLL_MS = 1_000
    const NETWORK_RETRY_MS = 4_000

    const zh = {
      'label': '防休眠',
      'switchName': '防休眠：合盖后保持这台 Mac 唤醒',
      'switchDescription': '会暂停整台 Mac 的自动休眠，开启需要管理员授权；开启期间请勿将 Mac 放进包里。',
      'on': '已开启',
      'off': '未开启',
      'pendingEnabling': '授权中…',
      'pendingDisabling': '恢复中…',
      'primaryOn': '系统不会休眠',
      'primaryOff': '系统会正常休眠',
      'primaryUnknown': '无法读取休眠状态',
      'detailOn': '合盖后保持唤醒，DSH 可以继续运行。关闭开关或退出 DSH 时恢复休眠。',
      'detailExternal': '合盖后保持唤醒。系统休眠限制不是当前 DSH 开启的；关闭时会再次请求管理员授权。',
      'detailOff': '开启后禁止系统休眠，合盖也保持唤醒。开启时需要管理员授权。',
      'detailUnknown': '无法读取 macOS 当前的休眠设置。',
      'detailEnabling': '请在 macOS 管理员授权窗口中输入密码；不想继续时在系统窗口点「取消」。',
      'detailDisabling': '正在恢复系统的正常休眠。',
      'warning': '开启期间请勿将 Mac 放进包里；使用电池时同样生效。',
      'scope': '这是系统级设置，会暂停整台 Mac 的自动休眠。',
      'helperNote': '管理员授权启动了只执行休眠设置的后台助手；关闭开关或退出 DSH 时它会恢复休眠。',
      'preview': '预览模式：不会修改这台 Mac 的真实休眠设置。',
      'announceOn': '防休眠已开启。合盖后系统保持唤醒，DSH 可以继续运行。',
      'announceOff': '防休眠已关闭。系统恢复正常休眠。',
      'announceEnabling': '防休眠：等待管理员授权。',
      'announceDisabling': '防休眠：正在恢复系统休眠。',
      'announceUnknown': '防休眠：无法读取当前休眠状态。',
      'error.denied': '已取消管理员授权。',
      'error.auth': '管理员授权失败。',
      'error.authTimeout': '管理员授权超时。',
      'error.timeout': '系统休眠设置没有及时生效。',
      'error.helper': '系统休眠设置没有生效。',
      'error.read': '无法读取 macOS 的休眠设置。',
      'error.power': 'macOS 拒绝了休眠设置命令。',
      'error.unsupported': '这个开关只能在 macOS 上使用。',
      'error.network': '无法连接 DSH 主机。',
      'error.default': '操作失败。',
      'short.denied': '已取消授权',
      'short.auth': '授权失败',
      'short.authTimeout': '授权超时',
      'short.timeout': '设置超时',
      'short.helper': '设置未生效',
      'short.read': '读取失败',
      'short.power': '命令失败',
      'short.unsupported': '仅支持 macOS',
      'short.network': '连接失败',
      'short.default': '操作失败',
    }

    const en = {
      'label': 'Keep awake',
      'switchName': 'Keep awake: keep this Mac awake with the lid closed',
      'switchDescription': 'Stops automatic sleep for the whole Mac. Enabling asks for administrator approval; do not put the Mac in a bag while it is on.',
      'on': 'On',
      'off': 'Off',
      'pendingEnabling': 'Waiting for admin…',
      'pendingDisabling': 'Restoring…',
      'primaryOn': 'Sleep is disabled',
      'primaryOff': 'Sleep works normally',
      'primaryUnknown': 'Sleep state unavailable',
      'detailOn': 'Stays awake with the lid closed so DSH can keep running. Sleep returns when you turn the switch off or quit DSH.',
      'detailExternal': 'Stays awake with the lid closed. Sleep was disabled outside this DSH instance; turning it off asks for administrator approval again.',
      'detailOff': 'Prevents system sleep, including with the lid closed, so DSH can keep running. Enabling asks for administrator approval.',
      'detailUnknown': 'Could not read the macOS sleep setting.',
      'detailEnabling': 'Enter your administrator password in the macOS authorization window; choose Cancel there to stop.',
      'detailDisabling': 'Restoring normal system sleep.',
      'warning': 'Do not put the Mac in a bag while this is on; it applies on battery too.',
      'scope': 'This is a system-wide setting that stops automatic sleep for the whole Mac.',
      'helperNote': 'Administrator approval starts a background helper that only changes the sleep setting; it restores sleep when you turn the switch off or quit DSH.',
      'preview': 'Preview mode: the real sleep setting on this Mac is not changed.',
      'announceOn': 'Keep awake is on. The Mac stays awake with the lid closed so DSH can keep running.',
      'announceOff': 'Keep awake is off. System sleep works normally.',
      'announceEnabling': 'Keep awake: waiting for administrator approval.',
      'announceDisabling': 'Keep awake: restoring system sleep.',
      'announceUnknown': 'Keep awake: the current sleep state is unavailable.',
      'error.denied': 'Administrator approval was canceled.',
      'error.auth': 'Administrator approval failed.',
      'error.authTimeout': 'Administrator approval timed out.',
      'error.timeout': 'The sleep setting did not change in time.',
      'error.helper': 'The sleep setting was not applied.',
      'error.read': 'Could not read the macOS sleep setting.',
      'error.power': 'macOS rejected the sleep setting command.',
      'error.unsupported': 'This switch only works on macOS.',
      'error.network': 'Could not reach the DSH host.',
      'error.default': 'The operation failed.',
      'short.denied': 'Approval canceled',
      'short.auth': 'Approval failed',
      'short.authTimeout': 'Approval timed out',
      'short.timeout': 'Timed out',
      'short.helper': 'Not applied',
      'short.read': 'Read failed',
      'short.power': 'Command failed',
      'short.unsupported': 'macOS only',
      'short.network': 'Host unreachable',
      'short.default': 'Failed',
    }

    const CSS = `
.kaw-chip { appearance:none; display:inline-flex; align-items:center; gap:6px; box-sizing:border-box; height:28px; min-width:0; max-width:220px; padding:0 8px 0 9px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-sm); background:transparent; color:var(--dsw-alias-label-secondary); font-family:inherit; font-size:13px; font-weight:500; line-height:20px; white-space:nowrap; cursor:pointer; }
.kaw-chip[data-on='true'] { color:var(--dsw-alias-label-primary); border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 15%, transparent); }
.kaw-chip[data-tone='error'] { color:var(--dsw-alias-state-error-primary); border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); }
.kaw-chip[aria-disabled='true'] { cursor:default; opacity:.72; }
.kaw-chip[data-pending='true'] { cursor:progress; }
.kaw-chip:focus-visible { outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); outline-offset:2px; }
@media (hover: hover) {
  .kaw-chip[data-on='true']:hover:not([aria-disabled='true']) { background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 21%, transparent); }
  .kaw-chip[data-tone='error']:hover:not([aria-disabled='true']) { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); }
  .kaw-chip:not([data-on='true']):not([data-tone='error']):hover:not([aria-disabled='true']) { background:var(--dsw-alias-interactive-bg-hover); }
}
.kaw-glyph { display:inline-flex; flex:none; align-items:center; justify-content:center; width:16px; height:16px; }
.kaw-chip[data-on='true'] .kaw-glyph { color:var(--dsw-alias-state-warn-primary); }
.kaw-label { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.kaw-track { position:relative; flex:none; box-sizing:border-box; width:24px; height:14px; border-radius:999px; corner-shape:round; background:var(--dsw-alias-border-l2); transition:background-color 140ms ease; }
.kaw-track[data-on='true'] { background:var(--dsw-alias-state-warn-primary); }
.kaw-thumb { position:absolute; top:2px; left:2px; width:10px; height:10px; border-radius:50%; corner-shape:round; background:var(--dsw-alias-label-primary); transition:transform 140ms ease; }
.kaw-track[data-on='true'] .kaw-thumb { transform:translateX(10px); }
.kaw-sr { position:absolute; width:1px; height:1px; margin:-1px; padding:0; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0; pointer-events:none; }
.kaw-section { display:flex; flex-direction:column; gap:8px; padding:6px 6px 2px; }
.kaw-card { display:flex; align-items:flex-start; gap:10px; padding:10px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-2); }
.kaw-card[data-on='true'] { border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-2)); }
.kaw-card-copy { display:flex; flex:1 1 auto; flex-direction:column; gap:2px; min-width:0; }
.kaw-card-state { font-size:13px; line-height:20px; font-weight:600; color:var(--dsw-alias-label-primary); }
.kaw-card-detail { font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.kaw-switch { appearance:none; position:relative; flex:none; box-sizing:border-box; width:40px; height:24px; margin:1px 0 0; padding:0; border:0; border-radius:999px; corner-shape:round; background:var(--dsw-alias-border-l2); cursor:pointer; transition:background-color 140ms ease; }
.kaw-switch[aria-checked='true'] { background:var(--dsw-alias-state-warn-primary); }
.kaw-switch[aria-disabled='true'] { cursor:default; opacity:.6; }
.kaw-switch:focus-visible { outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); outline-offset:2px; }
.kaw-switch-thumb { position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; corner-shape:round; background:var(--dsw-alias-label-primary); transition:transform 140ms ease; }
.kaw-switch[aria-checked='true'] .kaw-switch-thumb { transform:translateX(16px); }
.kaw-warning { display:flex; align-items:flex-start; gap:6px; padding:7px 8px; border:0.5px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); border-radius:var(--dsw-radius-md); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, transparent); color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; }
.kaw-warning-icon { flex:none; display:inline-flex; margin-top:1px; color:var(--dsw-alias-state-warn-primary); }
.kaw-error { margin:0; color:var(--dsw-alias-state-error-primary); font-size:12px; line-height:18px; }
.kaw-meta { margin:0; color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:16px; }
.kaw-preview { margin:0; color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:16px; }
@media (prefers-reduced-motion: reduce) {
  .kaw-track, .kaw-thumb, .kaw-switch, .kaw-switch-thumb { transition:none; }
}
`

    const INITIAL = Object.freeze({
      loading: true,
      supported: false,
      enabled: null,
      managed: false,
      pending: null,
      simulated: false,
      errorCode: null,
      requesting: false,
      requestDirection: null,
    })

    let snapshot = INITIAL
    const listeners = new Set()
    let timer = null
    let pollGeneration = 0
    let liveCode = null
    const liveListeners = new Set()
    let livePrimed = false
    let lastPhase = 'loading'
    let visibilityWatched = false

    function publish(patch) {
      const next = { ...snapshot, ...patch }
      const phase = phaseOf(next)
      snapshot = next
      if (!livePrimed) {
        if (!next.loading) {
          livePrimed = true
          lastPhase = phase
        }
      } else if (phase !== lastPhase) {
        lastPhase = phase
        if (phase !== 'loading' && phase !== 'unsupported') setLiveCode(phase)
      }
      for (const listener of [...listeners]) listener()
    }

    function setLiveCode(code) {
      if (liveCode === code) return
      liveCode = code
      for (const listener of [...liveListeners]) listener()
    }

    function subscribeLive(listener) {
      liveListeners.add(listener)
      return () => {
        liveListeners.delete(listener)
      }
    }

    function getLiveCode() {
      return liveCode
    }

    function errorKind(code) {
      switch (code) {
        case 'authorization-cancelled': return 'denied'
        case 'authorization-failed': return 'auth'
        case 'authorization-timeout': return 'authTimeout'
        case 'enable-timeout':
        case 'disable-timeout': return 'timeout'
        case 'helper-failed': return 'helper'
        case 'state-read-failed':
        case 'status-failed': return 'read'
        case 'power-command-failed': return 'power'
        case 'unsupported': return 'unsupported'
        case 'network': return 'network'
        default: return 'default'
      }
    }

    function visibleError(status) {
      return typeof status.errorCode === 'string' && status.errorCode !== '' ? status.errorCode : null
    }

    function pendingOf(status) {
      if (status.pending === 'enabling' || status.pending === 'disabling') return status.pending
      return status.requesting ? status.requestDirection : null
    }

    function phaseOf(status) {
      if (status.loading) return 'loading'
      if (!status.supported && visibleError(status) === null) return 'unsupported'
      const pending = pendingOf(status)
      if (pending !== null) return pending
      const code = visibleError(status)
      if (code !== null) return `error:${code}`
      if (status.enabled === null) return 'unknown'
      return status.enabled ? 'on' : 'off'
    }

    function applyServerStatus(status, extra = {}) {
      const source = status !== null && typeof status === 'object' ? status : {}
      const code = typeof source.errorCode === 'string' && source.errorCode !== '' ? source.errorCode : null
      publish({
        loading: false,
        supported: source.supported === true,
        enabled: typeof source.enabled === 'boolean' ? source.enabled : null,
        managed: source.managed === true,
        pending: source.pending === 'enabling' || source.pending === 'disabling' ? source.pending : null,
        simulated: source.simulated === true,
        errorCode: code,
        requestDirection: null,
        ...extra,
      })
    }

    function applyNetworkError(error) {
      const code = typeof error?.code === 'string' && error.code !== '' ? error.code : 'network'
      publish({
        loading: false,
        requesting: false,
        requestDirection: null,
        pending: null,
        errorCode: code,
      })
    }

    async function api(path, { method = 'GET', timeout = 10_000 } = {}) {
      const response = await fetch(`${API}/${path}`, {
        method,
        headers: { accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeout),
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
        throw error
      }
      return payload
    }

    function schedule(delay) {
      if (timer !== null) clearTimeout(timer)
      timer = null
      if (listeners.size === 0) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (!snapshot.loading && snapshot.supported === false && snapshot.errorCode === null) return
      const wait = delay ?? (
        snapshot.pending !== null || snapshot.requesting
          ? ACTIVE_POLL_MS
          : snapshot.errorCode === 'network'
            ? NETWORK_RETRY_MS
            : IDLE_POLL_MS
      )
      timer = setTimeout(() => {
        timer = null
        void poll()
      }, wait)
    }

    async function poll() {
      if (listeners.size === 0) return
      if (snapshot.requesting) {
        schedule(ACTIVE_POLL_MS)
        return
      }
      const generation = ++pollGeneration
      try {
        const payload = await api('status')
        if (generation !== pollGeneration) return
        applyServerStatus(payload?.status, { requesting: false })
      } catch (error) {
        if (generation !== pollGeneration) return
        applyNetworkError(error)
      }
      schedule()
    }

    function subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) {
        watchVisibility()
        schedule(0)
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          unwatchVisibility()
          if (timer !== null) clearTimeout(timer)
          timer = null
        }
      }
    }

    function watchVisibility() {
      if (visibilityWatched || typeof document === 'undefined') return
      document.addEventListener('visibilitychange', onVisibilityChange)
      visibilityWatched = true
    }

    function unwatchVisibility() {
      if (!visibilityWatched || typeof document === 'undefined') return
      document.removeEventListener('visibilitychange', onVisibilityChange)
      visibilityWatched = false
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        if (timer !== null) clearTimeout(timer)
        timer = null
        return
      }
      schedule(0)
    }

    function getSnapshot() {
      return snapshot
    }

    async function toggle() {
      if (snapshot.loading || snapshot.requesting || snapshot.pending !== null || snapshot.enabled === null) return
      const action = snapshot.enabled === true ? 'disable' : 'enable'
      const generation = ++pollGeneration
      publish({
        requesting: true,
        requestDirection: action === 'enable' ? 'enabling' : 'disabling',
        errorCode: null,
      })
      try {
        const payload = await api(action, { method: 'POST', timeout: 15_000 })
        if (generation !== pollGeneration) return
        applyServerStatus(payload?.status, { requesting: false })
      } catch (error) {
        if (generation !== pollGeneration) return
        applyNetworkError(error)
      }
      schedule()
    }

    function useKeepAwake() {
      return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    }

    function MoonIcon({ size = 15 }) {
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', {
        d: 'M19.6 14.9A8.3 8.3 0 0 1 9.1 4.4 8.7 8.7 0 1 0 19.6 14.9Z',
        fill: 'currentColor', fillOpacity: 0.14,
      }))
    }

    function SunIcon({ size = 15 }) {
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('circle', { cx: 12, cy: 12, r: 3.8, fill: 'currentColor', fillOpacity: 0.16 }),
      h('path', { d: 'M12 2.7v2.2M12 19.1v2.2M2.7 12h2.2M19.1 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6' }))
    }

    function WarningIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M12 3.6 21 19.4H3L12 3.6Z' }),
      h('path', { d: 'M12 9.2v4.4M12 16.6v.1' }))
    }

    function chipLabel(status, t) {
      const pending = pendingOf(status)
      if (pending === 'enabling') return `${t('label')} · ${t('pendingEnabling')}`
      if (pending === 'disabling') return `${t('label')} · ${t('pendingDisabling')}`
      const code = visibleError(status)
      if (code !== null) return `${t('label')} · ${t(`short.${errorKind(code)}`)}`
      if (status.enabled === null) return `${t('label')} · ${t('short.read')}`
      if (status.enabled) return `${t('label')} · ${t('on')}`
      return t('label')
    }

    function chipTitle(status, t) {
      const pending = pendingOf(status)
      if (pending === 'enabling') return t('detailEnabling')
      if (pending === 'disabling') return t('detailDisabling')
      const code = visibleError(status)
      if (code !== null) return t(`error.${errorKind(code)}`)
      if (status.enabled === null) return t('detailUnknown')
      if (!status.enabled) return t('detailOff')
      return `${status.managed ? t('detailOn') : t('detailExternal')} ${t('warning')}`
    }

    function ToggleChip({ t, variant }) {
      const status = useKeepAwake()
      const descriptionId = React.useId()
      if (status.loading) return null
      if (!status.supported && visibleError(status) === null) return null
      const pending = pendingOf(status)
      const errorCode = visibleError(status)
      const on = status.enabled === true
      const busy = pending !== null || status.requesting
      const unknown = status.enabled === null
      const blocked = busy || unknown
      return h(React.Fragment, null,
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('button', {
          type: 'button',
          role: 'switch',
          className: 'kaw-chip',
          'data-keep-awake': variant,
          'data-on': on ? 'true' : 'false',
          'data-pending': busy ? 'true' : undefined,
          'data-tone': errorCode !== null ? 'error' : undefined,
          'data-unknown': unknown ? 'true' : undefined,
          'aria-checked': on,
          'aria-busy': busy ? 'true' : undefined,
          'aria-disabled': blocked ? 'true' : undefined,
          'aria-describedby': descriptionId,
          title: chipTitle(status, t),
          onClick: () => {
            if (blocked) return
            void toggle()
          },
        },
        h('span', { className: 'kaw-glyph', 'data-icon': on ? 'sun' : 'moon' }, on ? h(SunIcon) : h(MoonIcon)),
        h('span', { className: 'kaw-label' }, chipLabel(status, t)),
        h('span', { className: 'kaw-track', 'data-on': on ? 'true' : 'false', 'aria-hidden': true },
          h('span', { className: 'kaw-thumb' }))),
        h('span', { id: descriptionId, className: 'kaw-sr' }, t('switchDescription')))
    }

    function KeepAwakePanel({ t }) {
      const status = useKeepAwake()
      const id = React.useId()
      if (status.loading) return null
      if (!status.supported && visibleError(status) === null) return null
      const pending = pendingOf(status)
      const errorCode = visibleError(status)
      const on = status.enabled === true
      const busy = pending !== null || status.requesting
      const unknown = status.enabled === null
      const blocked = busy || unknown
      const stateId = `${id}-state`
      const detailId = `${id}-detail`
      const warningId = `${id}-warning`
      const errorId = `${id}-error`
      const describedBy = [stateId, detailId, on ? warningId : null, errorCode !== null ? errorId : null]
        .filter(value => value !== null)
        .join(' ')
      let primary
      let detail
      if (pending === 'enabling') {
        primary = t('pendingEnabling')
        detail = t('detailEnabling')
      } else if (pending === 'disabling') {
        primary = t('pendingDisabling')
        detail = t('detailDisabling')
      } else if (status.enabled === null) {
        primary = t('primaryUnknown')
        detail = t('detailUnknown')
      } else if (status.enabled) {
        primary = t('primaryOn')
        detail = status.managed ? t('detailOn') : t('detailExternal')
      } else {
        primary = t('primaryOff')
        detail = t('detailOff')
      }
      return h('div', { className: 'kaw-section', 'data-keep-awake': 'panel' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('div', { className: 'kaw-card', 'data-on': on ? 'true' : 'false' },
          h('div', { className: 'kaw-card-copy' },
            h('div', { id: stateId, className: 'kaw-card-state' }, primary),
            h('div', { id: detailId, className: 'kaw-card-detail' }, detail)),
          h('button', {
            type: 'button',
            role: 'switch',
            className: 'kaw-switch',
            'aria-checked': on,
            'aria-label': t('switchName'),
            'aria-busy': busy ? 'true' : undefined,
            'aria-disabled': blocked ? 'true' : undefined,
            'aria-describedby': describedBy,
            title: chipTitle(status, t),
            onClick: () => {
              if (blocked) return
              void toggle()
            },
          }, h('span', { className: 'kaw-switch-thumb', 'aria-hidden': true }))),
        on ? h('div', { id: warningId, className: 'kaw-warning' },
          h('span', { className: 'kaw-warning-icon' }, h(WarningIcon)),
          h('span', null, t('warning'))) : null,
        errorCode !== null ? h('p', { id: errorId, className: 'kaw-error' }, t(`error.${errorKind(errorCode)}`)) : null,
        h('p', { className: 'kaw-meta' }, t('scope')),
        status.enabled && status.managed && !status.simulated
          ? h('p', { className: 'kaw-meta' }, t('helperNote'))
          : null,
        status.simulated ? h('p', { className: 'kaw-preview' }, t('preview')) : null)
    }

    const HIDDEN_STYLE = Object.freeze({
      position: 'absolute',
      width: '1px',
      height: '1px',
      margin: '-1px',
      padding: 0,
      overflow: 'hidden',
      clip: 'rect(0 0 0 0)',
      whiteSpace: 'nowrap',
      border: 0,
      pointerEvents: 'none',
    })

    function liveText(code, t) {
      if (code === 'on') return t('announceOn')
      if (code === 'off') return t('announceOff')
      if (code === 'enabling') return t('announceEnabling')
      if (code === 'disabling') return t('announceDisabling')
      if (code === 'unknown') return t('announceUnknown')
      if (typeof code === 'string' && code.startsWith('error:')) {
        return t(`error.${errorKind(code.slice(6))}`)
      }
      return ''
    }

    function KeepAwakeAnnouncer({ t }) {
      const code = React.useSyncExternalStore(subscribeLive, getLiveCode, getLiveCode)
      return h('span', {
        role: 'status',
        'aria-live': 'polite',
        'aria-atomic': 'true',
        'data-keep-awake': 'announcer',
        style: HIDDEN_STYLE,
      }, liveText(code, t))
    }

    /**
     * Register the two compact switch places, the session-panel section, and
     * the single root-owned live region for switch status announcements.
     * @param {object} ctx - Client plugin context.
     */
    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'keep-awake: dictionaries')
      ctx.effect(() => ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
        name: 'conversation.session.header.utilities',
        id: 'keep-awake',
        order: -20,
        label: () => t('label'),
        locale: NS,
      }, props => h(ToggleChip, { ...props, t, variant: 'header' }))), 'keep-awake: session header')
      ctx.effect(() => ctx.slots.inject('conversation.hero.options', () => ctx.slots.register({
        name: 'conversation.hero.options',
        id: 'keep-awake',
        order: 10,
        label: () => t('label'),
        locale: NS,
      }, props => h(ToggleChip, { ...props, t, variant: 'hero' }))), 'keep-awake: new session row')
      ctx.effect(() => ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
        name: 'conversation.session.panel.section',
        id: 'keep-awake',
        order: 20,
        label: () => t('label'),
        locale: NS,
      }, props => h(KeepAwakePanel, { ...props, t }))), 'keep-awake: session panel')
      ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'keep-awake-announcer',
        order: 1000,
        label: () => t('label'),
        locale: NS,
      }, props => h(KeepAwakeAnnouncer, { ...props, t }))), 'keep-awake: status announcements')
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
