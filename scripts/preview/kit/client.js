/**
 * Browser half of the preview kit.
 *
 * Adds one bell button to every listed Session row. Clicking it asks the
 * preview-kit Host to send a local notification whose click target is that
 * session. The Host raises it through the real dsh-notify hub, so the click
 * path under test is the same one real approvals use: the browser Notification
 * API in Web previews and the Windows Desktop toast bridge in the Electron app.
 */

window.__ModuleLoader__.load({
  id: 'dsh-preview-kit',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    const LABELS = {
      idle: '发送本地通知到本会话',
      sending: '正在发送本地通知…',
      sent: '通知已发送；点击通知可回到本会话',
      error: '通知发送失败，请确认 dsh-notify 本地渠道已启用',
    }

    const BUTTON_STYLE = {
      boxSizing: 'border-box',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '24px',
      height: '24px',
      padding: '0',
      border: 'none',
      borderRadius: '6px',
      background: 'transparent',
      color: 'var(--dsw-alias-label-secondary)',
      cursor: 'pointer',
      font: 'inherit',
      lineHeight: '20px',
    }

    function BellIcon() {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M6 9a6 6 0 0 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6Z' }),
      h('path', { d: 'M10 19a2.2 2.2 0 0 0 4 0' }))
    }

    function windowsDesktop() {
      try {
        const desktop = window?.dshDesktop?.protocolVersion === 1 || window?.location?.protocol === 'dsh-app:'
        const navigator = window?.navigator
        const platform = navigator?.userAgentData?.platform ?? navigator?.platform ?? ''
        const windows = /^Win/i.test(platform)
          || (typeof navigator?.userAgent === 'string' && /Windows/i.test(navigator.userAgent))
        return desktop && windows
      } catch {
        return false
      }
    }

    async function ensureLocalPermission() {
      // Windows Desktop uses the Host's native toast bridge; it never asks the
      // browser for Notification permission. Web previews use Web Notifications.
      if (windowsDesktop()) return true
      const api = typeof Notification === 'function' ? Notification : undefined
      if (api === undefined) return false
      if (api.permission === 'granted') return true
      if (api.permission === 'denied') return false
      try {
        const result = await api.requestPermission()
        return result === 'granted'
      } catch {
        return false
      }
    }

    function SessionNotifyButton({ sessionId, displayTitle }) {
      const [state, setState] = useState('idle')
      const resetTimer = useRef(undefined)

      useEffect(() => () => {
        if (resetTimer.current !== undefined) clearTimeout(resetTimer.current)
      }, [])

      const send = async (event) => {
        event.stopPropagation()
        if (state === 'sending') return
        if (resetTimer.current !== undefined) clearTimeout(resetTimer.current)
        setState('sending')
        try {
          if (!await ensureLocalPermission()) throw new Error('permission-required')
          const response = await fetch('api/preview-kit/notify-session', {
            method: 'POST',
            headers: { accept: 'application/json', 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId, displayTitle: typeof displayTitle === 'string' ? displayTitle : '' }),
            cache: 'no-store',
          })
          let payload
          try {
            payload = await response.json()
          } catch {
            payload = undefined
          }
          if (!response.ok || payload?.ok !== true) throw new Error(payload?.error ?? `HTTP ${response.status}`)
          setState('sent')
          resetTimer.current = setTimeout(() => { setState('idle') }, 1800)
        } catch {
          setState('error')
          resetTimer.current = setTimeout(() => { setState('idle') }, 4000)
        }
      }

      return h('button', {
        type: 'button',
        title: LABELS[state],
        'aria-label': LABELS[state],
        'data-preview-session-notify': sessionId,
        disabled: state === 'sending',
        style: { ...BUTTON_STYLE, color: state === 'error' ? 'var(--dsw-alias-state-error-primary)' : state === 'sent' ? 'var(--dsw-alias-state-success-primary)' : BUTTON_STYLE.color },
        onClick: event => { void send(event) },
      }, h(BellIcon))
    }

    function apply(ctx) {
      ctx.effect(() => ctx.slots.inject('sidebar.workspaces.session.row.action', () => ctx.slots.register({
        name: 'sidebar.workspaces.session.row.action',
        id: 'preview-notify',
        order: 50,
      }, SessionNotifyButton)), 'preview-kit: session notification button')
    }

    return { inject: ['slots'], apply }
  },
})
