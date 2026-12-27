/**
 * Browser half of DSH Keep Awake: one persistent switch over the macOS sleep
 * setting, shown in the session header and the new-session row. Both views
 * share one polling store and the Host's `/api/keep-awake` routes.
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
    const NOTICE_MS = 2_000

    const zh = {
      'label': '防休眠',
      'on': '已开启',
      'off': '已关闭',
      'pendingEnabling': '授权中',
      'pendingDisabling': '恢复中',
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
      'leftoverTitle': '防休眠不由本次 DSH 管理',
      'leftoverStatus': '未管理',
      'leftoverAria': '防休眠，未管理',
      'leftoverBody': '可能来自上次遗留或其他程序。',
      'leftoverCauses': '常见原因：上次 DSH 异常退出时没有恢复，另一个 DSH 进程，或其他程序/手动设置。',
      'leftoverExit': '此状态下退出 DSH 不会修改休眠设置。',
      'leftoverInterference': '恢复系统休眠会关闭当前系统级防休眠，可能影响其他程序有意保持的防休眠。',
      'leftoverReset': '恢复系统休眠',
      'leftoverResetHint': '需要管理员授权。恢复后开关恢复可用，可重新由本插件开启并管理。',
    }

    const en = {
      'label': 'Keep awake',
      'on': 'On',
      'off': 'Off',
      'pendingEnabling': 'Waiting for admin',
      'pendingDisabling': 'Restoring',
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
      'leftoverTitle': 'Sleep prevention is not managed by this DSH',
      'leftoverStatus': 'Unmanaged',
      'leftoverAria': 'Keep awake, unmanaged',
      'leftoverBody': 'It may be left over from a previous run or enabled by another program.',
      'leftoverCauses': 'Likely causes: a previous DSH exited without restoring sleep, another DSH process, or another program or manual setting.',
      'leftoverExit': 'Leaving DSH in this state does not change the sleep setting.',
      'leftoverInterference': 'Restoring system sleep turns off the current system-wide sleep prevention and may affect other programs that intentionally keep it on.',
      'leftoverReset': 'Restore system sleep',
      'leftoverResetHint': 'Requires administrator approval. After restoring, the switch becomes available and can be enabled and managed by this plugin again.',
    }

    const CSS = `
.kaw-control { position:relative; display:inline-flex; align-items:center; min-width:0; max-width:220px; }
.kaw-chip { appearance:none; display:inline-flex; align-items:center; gap:0; box-sizing:border-box; height:28px; min-width:0; max-width:100%; padding:0 8px 0 9px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-sm); background:transparent; color:var(--dsw-alias-label-secondary); font-family:inherit; font-size:13px; font-weight:500; line-height:20px; white-space:nowrap; user-select:none; cursor:pointer; transition:background-color 140ms ease, color 140ms ease, border-color 140ms ease; }
.kaw-chip[data-on='true'] { color:var(--dsw-alias-label-primary); border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 15%, transparent); }
.kaw-chip[data-leftover='true'] { color:var(--dsw-alias-label-tertiary); border-color:var(--dsw-alias-border-l2); background:transparent; }
.kaw-chip[data-leftover='true'] .kaw-glyph { color:var(--dsw-alias-label-tertiary); }
.kaw-chip[data-leftover='true'] .kaw-track { background:var(--dsw-alias-border-l2); }
.kaw-chip[data-leftover='true'] .kaw-hint { color:var(--dsw-alias-state-error-primary); }
.kaw-chip[aria-disabled='true'] { cursor:default; opacity:.72; }
.kaw-chip[data-pending='true'] { cursor:progress; }
.kaw-chip:focus-visible { outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); outline-offset:2px; }
@media (hover: hover) {
  .kaw-chip[data-on='true']:hover:not([aria-disabled='true']) { background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 21%, transparent); }
  .kaw-chip:not([data-on='true']):hover:not([aria-disabled='true']) { background:var(--dsw-alias-interactive-bg-hover); }
}
.kaw-glyph { display:inline-flex; flex:none; align-items:center; justify-content:center; width:16px; height:16px; margin-right:6px; }
.kaw-chip[data-on='true'] .kaw-glyph { color:var(--dsw-alias-state-warn-primary); }
.kaw-label { display:inline-block; flex:none; min-width:0; margin-right:6px; overflow:hidden; text-overflow:ellipsis; }
.kaw-hint { display:inline-flex; flex:none; align-items:center; gap:6px; min-width:0; max-width:0; margin-right:0; overflow:hidden; color:var(--dsw-alias-label-tertiary); opacity:0; transform:translateX(-2px); transition:max-width 260ms cubic-bezier(.25,.1,.25,1), margin-right 260ms cubic-bezier(.25,.1,.25,1), opacity 160ms ease, transform 260ms cubic-bezier(.25,.1,.25,1); }
.kaw-chip[data-expanded='true'] .kaw-hint { max-width:160px; margin-right:6px; opacity:1; transform:none; }
.kaw-sep { flex:none; }
.kaw-hint-text { flex:none; white-space:nowrap; }
.kaw-track { position:relative; flex:none; box-sizing:border-box; width:24px; height:14px; border-radius:999px; corner-shape:round; background:var(--dsw-alias-border-l2); transition:background-color 140ms ease; }
.kaw-track[data-on='true'] { background:var(--dsw-alias-state-warn-primary); }
.kaw-thumb { position:absolute; top:2px; left:2px; width:10px; height:10px; border-radius:50%; corner-shape:round; background:var(--dsw-alias-label-primary); transition:transform 140ms ease; }
.kaw-track[data-on='true'] .kaw-thumb { transform:translateX(10px); }
.kaw-card { position:absolute; z-index:100; top:calc(100% + 12px); right:0; box-sizing:border-box; width:min(300px, calc(100vw - 24px)); padding:12px 14px; border:0.5px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); border-radius:var(--dsw-radius-lg); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, var(--dsw-alias-bg-layer-1)); color:var(--dsw-alias-label-primary); box-shadow:var(--dsw-elevation-panel); opacity:0; visibility:hidden; pointer-events:none; transform:translateY(-4px); transition:opacity 140ms ease, transform 140ms ease, visibility 140ms ease; text-align:start; white-space:normal; }
.kaw-card::before { content:''; position:absolute; left:0; right:0; top:-12px; height:12px; }
.kaw-control[data-leftover='true']:hover .kaw-card,
.kaw-control[data-leftover='true']:focus-within .kaw-card { opacity:1; visibility:visible; pointer-events:auto; transform:none; }
.kaw-card-title { margin:0 0 6px; color:var(--dsw-alias-state-error-primary); font-size:13px; font-weight:600; line-height:20px; }
.kaw-card-body { margin:0 0 6px; color:var(--dsw-alias-label-primary); font-size:12px; line-height:18px; }
.kaw-card-causes { margin:0 0 6px; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; }
.kaw-card-exit { margin:0 0 6px; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; }
.kaw-card-interference { margin:0 0 10px; color:var(--dsw-alias-label-primary); font-size:12px; line-height:18px; font-weight:500; }
.kaw-card-error { margin:0 0 8px; color:var(--dsw-alias-label-error); font-size:12px; line-height:18px; }
.kaw-reset { appearance:none; display:flex; align-items:center; justify-content:center; width:100%; height:32px; padding:0 12px; border:0.5px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 60%, transparent); border-radius:var(--dsw-radius-sm); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 36%, var(--dsw-alias-bg-layer-1)); color:var(--dsw-alias-label-primary); user-select:none; font:inherit; font-size:13px; font-weight:600; line-height:20px; cursor:pointer; }
.kaw-reset:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 48%, var(--dsw-alias-bg-layer-1)); }
.kaw-reset:focus-visible { outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); outline-offset:2px; }
.kaw-reset:disabled { opacity:.6; cursor:default; }
.kaw-card-hint { margin:8px 0 0; color:var(--dsw-alias-label-secondary); font-size:11px; line-height:16px; }
@media (prefers-reduced-motion: reduce) {
  .kaw-chip, .kaw-track, .kaw-thumb, .kaw-hint, .kaw-card { transition:none; }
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
      notice: null,
      noticeActive: false,
    })

    let snapshot = INITIAL
    const listeners = new Set()
    let timer = null
    let noticeTimer = null
    let pollGeneration = 0
    let liveCode = null
    const liveListeners = new Set()
    let livePrimed = false
    let lastPhase = 'loading'
    let visibilityWatched = false

    function clearNoticeTimer() {
      if (noticeTimer !== null) clearTimeout(noticeTimer)
      noticeTimer = null
    }

    function armNoticeTimer() {
      clearNoticeTimer()
      noticeTimer = setTimeout(() => {
        noticeTimer = null
        if (!snapshot.noticeActive) return
        publish({ noticeActive: false })
      }, NOTICE_MS)
    }

    function noticeForPhase(phase) {
      if (typeof phase === 'string' && phase.startsWith('error:')) return phase
      if (phase === 'unknown') return 'unknown'
      return null
    }

    function noticeForTransition(previous, previousPhase, phase) {
      const enabling = previousPhase === 'enabling' || (previous.requesting && previous.requestDirection === 'enabling')
      const disabling = previousPhase === 'disabling' || (previous.requesting && previous.requestDirection === 'disabling')
      if (phase === 'on' && enabling) return 'on'
      if (phase === 'off' && disabling) return 'off'
      return noticeForPhase(phase)
    }

    function publish(patch) {
      const previous = snapshot
      const next = { ...snapshot, ...patch }
      const phase = phaseOf(next)
      let live = null
      if (!livePrimed) {
        if (!next.loading) {
          livePrimed = true
          lastPhase = phase
          const initial = noticeForPhase(phase)
          next.notice = initial
          next.noticeActive = initial !== null
          if (initial !== null) armNoticeTimer()
        }
      } else if (phase !== lastPhase) {
        lastPhase = phase
        if (phase !== 'loading' && phase !== 'unsupported') live = phase
        const notice = noticeForTransition(previous, phaseOf(previous), phase)
        if (notice !== null) {
          next.notice = notice
          next.noticeActive = true
          armNoticeTimer()
        } else {
          next.noticeActive = false
          clearNoticeTimer()
        }
      }
      snapshot = next
      if (live !== null) setLiveCode(live)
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

    function noticeText(code, t) {
      if (code === null) return ''
      if (code === 'on') return t('on')
      if (code === 'off') return t('off')
      if (code === 'unknown') return t('short.read')
      if (code.startsWith('error:')) return t(`short.${errorKind(code.slice(6))}`)
      return ''
    }

    function leftoverOf(status) {
      return status.enabled === true && status.managed === false && status.pending !== 'enabling'
    }

    function ToggleChip({ t, variant }) {
      const status = useKeepAwake()
      const elementId = React.useId()
      if (status.loading) return null
      if (!status.supported && visibleError(status) === null) return null
      const pending = pendingOf(status)
      const notice = status.notice
      const noticeActive = status.noticeActive === true
      const on = status.enabled === true
      const busy = pending !== null || status.requesting
      const unknown = status.enabled === null
      const leftover = leftoverOf(status)
      const blocked = busy || unknown || leftover
      const expanded = leftover || pending !== null || noticeActive
      const hint = leftover
        ? t('leftoverStatus')
        : pending === 'enabling'
          ? t('pendingEnabling')
          : pending === 'disabling'
            ? t('pendingDisabling')
            : noticeText(notice, t)
      const cardBodyId = `${elementId}-body`
      return h(React.Fragment, null,
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('span', { className: 'kaw-control', 'data-leftover': leftover ? 'true' : undefined },
          h('button', {
            type: 'button',
            role: 'switch',
            className: 'kaw-chip',
            'data-keep-awake': variant,
            'data-on': on ? 'true' : 'false',
            'data-pending': busy ? 'true' : undefined,
            'data-expanded': expanded ? 'true' : undefined,
            'data-unknown': unknown ? 'true' : undefined,
            'data-leftover': leftover ? 'true' : undefined,
            'aria-label': leftover ? t('leftoverAria') : t('label'),
            'aria-describedby': leftover ? cardBodyId : undefined,
            'aria-checked': on,
            'aria-busy': busy ? 'true' : undefined,
            'aria-disabled': blocked ? 'true' : undefined,
            onClick: () => {
              if (blocked) return
              void toggle()
            },
          },
          h('span', { className: 'kaw-glyph', 'data-icon': on ? 'sun' : 'moon' }, on ? h(SunIcon) : h(MoonIcon)),
          h('span', { className: 'kaw-label' }, t('label')),
          h('span', { className: 'kaw-hint', 'aria-hidden': expanded ? undefined : 'true' },
            hint === ''
              ? null
              : h(React.Fragment, null,
                h('span', { className: 'kaw-sep', 'aria-hidden': true }, '·'),
                h('span', { className: 'kaw-hint-text' }, hint))),
          h('span', { className: 'kaw-track', 'data-on': on ? 'true' : 'false', 'aria-hidden': true },
            h('span', { className: 'kaw-thumb' }))),
          leftover
            ? h('div', { className: 'kaw-card', role: 'group', 'aria-label': t('leftoverTitle') },
              h('p', { className: 'kaw-card-title' }, t('leftoverTitle')),
              h('p', { className: 'kaw-card-body', id: cardBodyId }, t('leftoverBody')),
              h('p', { className: 'kaw-card-causes' }, t('leftoverCauses')),
              h('p', { className: 'kaw-card-exit' }, t('leftoverExit')),
              h('p', { className: 'kaw-card-interference' }, t('leftoverInterference')),
              status.errorCode !== null
                ? h('p', { className: 'kaw-card-error', role: 'alert' }, t(`error.${errorKind(status.errorCode)}`))
                : null,
              h('button', {
                type: 'button',
                className: 'kaw-reset',
                disabled: busy,
                onClick: () => {
                  if (busy) return
                  void toggle()
                },
              }, busy ? t('pendingDisabling') : t('leftoverReset')),
              h('p', { className: 'kaw-card-hint' }, t('leftoverResetHint')))
            : null))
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
     * Register the two compact switch places and the single root-owned live
     * region for switch status announcements.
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
