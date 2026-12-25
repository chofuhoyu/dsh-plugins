/**
 * Browser half of the DSH Relay bundle: a settings section for pairing this
 * profile with the relay server, and the native session-panel section showing
 * the current session's link. It talks only to `/api/relay` routes.
 */

window.__ModuleLoader__.load({
  id: 'dsh-relay',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } = React

    /** Locale namespace owned by this plugin. */
    const NS = 'relay'

    /** Route prefix the Host registers; relative to the page document. */
    const API = 'api/relay'

    const en = {
      'relay.title': 'Relay connection',
      'relay.desc': 'Connect this DSH profile to a relay server and open its live sessions from any browser. Pairing creates this profile’s own instance identity; notifications can optionally include the session link.',
      'relay.url': 'Relay address',
      'relay.label': 'Instance name',
      'relay.code': 'Connection key',
      'relay.codePlaceholder': 'Paste a one-time key generated in the relay admin console',
      'relay.keyNamesInstance': 'The instance name comes from the connection key — set it in the admin console when generating the key. Renaming the instance there updates this page.',
      'relay.pair': 'Pair and connect',
      'relay.pairing': 'Pairing…',
      'relay.unpair': 'Unpair',
      'relay.unpairConfirm': 'Click again to unpair',
      'relay.reconnect': 'Reconnect',
      'relay.connected': 'Connected',
      'relay.connecting': 'Connecting',
      'relay.reconnecting': 'Reconnecting',
      'relay.unpaired': 'Not paired',
      'relay.unauthorized': 'Revoked or unauthorized',
      'relay.error': 'Connection error',
      'relay.instanceId': 'Instance ID',
      'relay.admin': 'Open admin console',
      'relay.privateNote': 'The private key is generated on this device and kept in the DSH credential store. It never appears in this page or in logs.',
      'relay.pairSuccess': 'Paired. Connecting to the relay…',
      'relay.unpairSuccess': 'Unpaired from relay.',
      'relay.copy': 'Copy',
      'relay.copied': 'Copied',
      'relay.open': 'Open',
      'relay.panelTitle': 'DSH Relay',
      'relay.panelLink': 'Session link',
      'relay.panelNoLink': 'The relay is online. A link will be created for this session.',
      'relay.reset': 'Reset link',
      'relay.resetConfirm': 'Click again to invalidate the old link',
      'relay.resetDone': 'Link reset. Old pages are now invalid.',
      'relay.panelUnpaired': 'Relay is not paired. Configure it in Settings → DSH Relay.',
      'relay.panelOffline': 'The relay is offline; actions are paused.',
      'relay.lastSync': 'Connection status updates automatically.',
      'relay.lastConnected': 'Last connected',
      'relay.linkForSession': 'Anyone with this link can view this session and interact with it while this DSH is online.',
      'relay.panelMore': 'Details',
      'relay.panelRefresh': 'Refresh relay status',
      'relay.panelRefreshing': 'Refreshing relay status…',
      'relay.loading': 'Loading relay status…',
      'relay.nav': 'DSH Relay',
    }

    const zh = {
      'relay.title': '中继连接',
      'relay.desc': '把当前 DSH profile 连接到中继服务器，从浏览器查看实时会话、处理审批与继续对话。每个 profile 都有独立的实例身份；通知也可以附带该会话的链接。',
      'relay.url': '中继地址',
      'relay.label': '实例名称',
      'relay.code': '连接密钥',
      'relay.codePlaceholder': '粘贴中继管理后台生成的一次性连接密钥',
      'relay.keyNamesInstance': '实例名称来自连接密钥——在管理后台生成密钥时填写。之后在管理后台重命名实例，这里也会同步更新。',
      'relay.pair': '配对并连接',
      'relay.pairing': '配对中…',
      'relay.unpair': '解除配对',
      'relay.unpairConfirm': '再次点击确认解除配对',
      'relay.reconnect': '重新连接',
      'relay.connected': '已连接',
      'relay.connecting': '连接中',
      'relay.reconnecting': '重连中',
      'relay.unpaired': '未配对',
      'relay.unauthorized': '已撤销或鉴权失败',
      'relay.error': '连接错误',
      'relay.instanceId': '实例 ID',
      'relay.admin': '打开管理后台',
      'relay.privateNote': '私钥在本机生成并保存在 DSH 凭据库中，不会显示在这个页面，也不会进入日志。',
      'relay.pairSuccess': '配对成功，正在连接中继…',
      'relay.unpairSuccess': '已解除配对。',
      'relay.copy': '复制',
      'relay.copied': '已复制',
      'relay.open': '打开',
      'relay.panelTitle': 'DSH Relay',
      'relay.panelLink': '会话链接',
      'relay.panelNoLink': '中继在线，将为当前会话申请链接。',
      'relay.reset': '重置会话链接',
      'relay.resetConfirm': '再次点击确认重置，旧链接会立即失效',
      'relay.resetDone': '链接已重置，旧页面已失效。',
      'relay.panelUnpaired': '尚未配对中继，请在「设置 → DSH 中继」中完成配对。',
      'relay.panelOffline': '中继当前离线，所有操作暂停。',
      'relay.lastSync': '连接状态会自动更新。',
      'relay.lastConnected': '最近连接',
      'relay.linkForSession': '拿到链接的人都可以查看此会话并与 AI 交互，前提是当前 DSH 在线。',
      'relay.panelMore': '详细信息',
      'relay.panelRefresh': '刷新中继状态',
      'relay.panelRefreshing': '正在刷新中继状态…',
      'relay.loading': '正在读取中继状态…',
      'relay.nav': 'DSH 中继',
    }

    const CSS = `
.relay-page { display:flex; flex-direction:column; gap:14px; max-width:720px; padding:2px 0 0; color:var(--dsw-alias-label-primary); }
.relay-header { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.relay-header-copy { display:flex; flex-direction:column; gap:4px; min-width:0; }
.relay-title { margin:0; font-size:16px; line-height:24px; font-weight:500; }
.relay-intro { margin:0; font-size:14px; line-height:22px; color:var(--dsw-alias-label-tertiary); }
.relay-pills { display:flex; flex-wrap:wrap; gap:8px; margin-top:6px; }
.relay-pill { display:inline-flex; align-items:center; gap:6px; padding:2px 10px; border-radius:999px; border:0.5px solid var(--dsw-alias-border-l2); font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.relay-pill::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; opacity:.8; }
.relay-pill.ok { color:var(--dsw-alias-state-success-primary); }
.relay-pill.warn { color:var(--dsw-alias-state-warn-primary); }
.relay-pill.muted { color:var(--dsw-alias-label-tertiary); }
.relay-card { border:0.5px solid var(--dsw-alias-settings-card-stroke); background:var(--dsw-alias-settings-card-fill); border-radius:var(--dsw-radius-xl); padding:0 16px; }
.relay-card-head { padding:14px 0 2px; }
.relay-card-title { margin:0; font-size:14px; line-height:20px; font-weight:500; }
.relay-card-desc { margin:2px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.relay-row { display:flex; align-items:center; justify-content:space-between; gap:20px; padding:12px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); }
.relay-row:last-child { border-bottom:none; }
.relay-row-stack { flex-direction:column; align-items:stretch; gap:8px; }
.relay-row-copy { flex:1; min-width:0; }
.relay-row-label { font-size:14px; line-height:20px; }
.relay-row-desc { margin-top:2px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.relay-row-control { flex:0 0 auto; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.relay-row-stack .relay-row-control { flex:1 1 auto; flex-direction:column; align-items:stretch; gap:8px; }
.relay-row-stack .relay-input, .relay-row-stack .relay-select { width:100%; }
.relay-input, .relay-select, .relay-textarea { box-sizing:border-box; border:0.5px solid var(--dsw-alias-border-l4); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); font-family:inherit; font-size:13px; line-height:20px; padding:6px 10px; min-height:32px; }
.relay-input { width:280px; max-width:100%; }
.relay-input-small { width:92px; text-align:right; }
.relay-select { width:190px; max-width:100%; }
.relay-textarea { width:100%; resize:vertical; min-height:76px; }
.relay-input:focus-visible, .relay-select:focus-visible, .relay-textarea:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:0; border-color:transparent; }
.relay-input::placeholder, .relay-textarea::placeholder { color:var(--dsw-alias-label-dimmed); }
.relay-tiles { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; padding:12px 0; }
.relay-tile { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:10px 12px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); }
.relay-tile-copy { min-width:0; }
.relay-tile-label { font-size:13px; line-height:19px; }
.relay-tile-desc { margin-top:2px; font-size:12px; line-height:17px; color:var(--dsw-alias-label-secondary); }
.relay-vars { padding:12px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); }
.relay-vars-head { display:flex; align-items:baseline; justify-content:space-between; gap:12px; flex-wrap:wrap; }
.relay-vars-title { font-size:13px; line-height:19px; }
.relay-vars-target { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.relay-vars-target strong { font-weight:500; color:var(--dsw-alias-label-secondary); }
.relay-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
.relay-chip { border:0.5px solid var(--dsw-alias-border-l2); border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font-family:inherit; font-size:12px; line-height:18px; padding:2px 9px; cursor:pointer; }
.relay-chip:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
.relay-chip[data-active='true'] { border-color:var(--dsw-alias-state-business-primary); color:var(--dsw-alias-label-primary); }
.relay-chip:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:1px; }
.relay-var { display:inline-flex; }
.relay-var-card { position:fixed; z-index:80; box-sizing:border-box; width:280px; max-width:calc(100vw - 16px); display:flex; flex-direction:column; gap:6px; padding:10px 12px; border:0.5px solid var(--dsw-alias-border-l3); border-radius:var(--dsw-radius-lg); background:var(--dsw-alias-settings-card-fill); box-shadow:var(--dsw-shadow-lv2); pointer-events:none; }
.relay-var-card-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
.relay-var-card-name { font-size:13px; line-height:19px; font-weight:500; color:var(--dsw-alias-label-primary); }
.relay-var-card-desc { margin:0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.relay-var-example { display:flex; flex-direction:column; gap:2px; padding:6px 8px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-1); }
.relay-var-example-label { font-size:11px; line-height:16px; color:var(--dsw-alias-label-tertiary); }
.relay-var-example-value { font-size:12px; line-height:18px; white-space:pre-wrap; word-break:break-word; color:var(--dsw-alias-label-primary); }
.relay-visually-hidden { position:absolute; width:1px; height:1px; margin:-1px; padding:0; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0; }
.relay-vars-note { margin-top:6px; }
.relay-content-tail { padding:12px 0; }
.relay-content-actions { display:flex; justify-content:flex-end; margin-top:8px; }
.relay-preview { padding:10px 12px; border:0.5px dashed var(--dsw-alias-border-l3); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-1); }
.relay-preview-label { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); margin-bottom:6px; }
.relay-preview-title { font-size:14px; line-height:20px; font-weight:500; }
.relay-preview-body { margin:6px 0 0; font-family:inherit; font-size:13px; line-height:20px; white-space:pre-wrap; word-break:break-word; color:var(--dsw-alias-label-secondary); }
.relay-switch { position:relative; flex:0 0 auto; width:36px; height:20px; padding:2px; border:0; border-radius:999px; background:var(--dsw-alias-border-l3); cursor:pointer; }
.relay-switch[aria-checked='true'] { background:var(--dsw-alias-brand-primary); }
.relay-switch:disabled { opacity:.5; cursor:default; }
.relay-switch:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px; }
.relay-switch-thumb { display:block; width:16px; height:16px; border-radius:50%; background:var(--dsw-alias-label-primary-foreground); transition:transform 120ms ease; }
.relay-switch[aria-checked='true'] .relay-switch-thumb { transform:translateX(16px); }
.relay-btn { box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; height:32px; padding:0 12px; border:none; border-radius:var(--dsw-radius-md); background:transparent; color:var(--dsw-alias-label-primary); font-family:inherit; font-size:13px; line-height:20px; text-align:center; vertical-align:middle; cursor:pointer; }
.relay-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover); }
.relay-btn:disabled { opacity:.4; cursor:not-allowed; }
.relay-btn.danger { color:var(--dsw-alias-state-error-primary); }
.relay-btn.small { height:28px; padding:0 10px; font-size:12px; }
.relay-notice { font-size:12px; line-height:18px; white-space:pre-wrap; }
.relay-notice.success { color:var(--dsw-alias-state-success-primary); }
.relay-notice.warn { color:var(--dsw-alias-state-warn-primary); }
.relay-notice.error { color:var(--dsw-alias-state-error-primary); }
.relay-hint { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.relay-warn { color:var(--dsw-alias-state-warn-primary); }
.relay-code { font-family:var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, monospace); font-size:12px; }
.relay-footer { display:flex; align-items:center; gap:12px; padding-top:12px; border-top:0.5px solid var(--dsw-alias-border-l1); }
.relay-recent { list-style:none; margin:0; padding:0; }
.relay-recent-item { display:flex; align-items:baseline; gap:10px; padding:6px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); font-size:12px; line-height:18px; }
.relay-recent-item:last-child { border-bottom:none; }
.relay-recent-time { color:var(--dsw-alias-label-tertiary); font-variant-numeric:tabular-nums; }
.relay-recent-kind { color:var(--dsw-alias-label-primary); }
.relay-recent-ok { color:var(--dsw-alias-state-success-primary); }
.relay-recent-fail { color:var(--dsw-alias-state-error-primary); }
.relay-recent-error { color:var(--dsw-alias-label-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.relay-recent-counts { display:flex; flex-wrap:wrap; gap:12px; margin:8px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.relay-loading { padding:12px 0; font-size:14px; line-height:22px; color:var(--dsw-alias-label-secondary); }
.relay-error-box { border:0.5px solid var(--dsw-alias-state-error-primary); border-radius:var(--dsw-radius-md); padding:12px; font-size:13px; line-height:20px; white-space:pre-wrap; }
.relay-error-box .relay-btn { margin-top:8px; }
.relay-form { display:flex; flex-direction:column; gap:10px; padding:12px 0; }
.relay-field { display:flex; flex-direction:column; gap:4px; }
.relay-label { font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.relay-form .relay-input { width:100%; box-sizing:border-box; }
.relay-inline { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.relay-inline .relay-input { flex:1 1 260px; min-width:0; }
.relay-status { display:flex; align-items:center; gap:8px; font-size:13px; line-height:20px; font-weight:500; }
.relay-dot { width:8px; height:8px; border-radius:50%; background:var(--dsw-alias-label-tertiary); flex:0 0 auto; }
.relay-dot.connected { background:var(--dsw-alias-state-success-primary); box-shadow:0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, transparent); }
.relay-dot.busy { background:var(--dsw-alias-state-warn-primary); }
.relay-dot.bad { background:var(--dsw-alias-state-error-primary); }
.relay-meta { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.6fr); gap:8px 16px; padding:10px 0 4px; }
.relay-meta-label { display:block; font-size:11px; line-height:16px; color:var(--dsw-alias-label-tertiary); }
.relay-meta-value { display:block; font-size:12px; line-height:18px; color:var(--dsw-alias-label-primary); word-break:break-all; }
.relay-note { margin:8px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.relay-error { color:var(--dsw-alias-state-error-primary); font-size:12px; line-height:18px; }
.relay-linkbox { display:flex; align-items:center; gap:6px; padding:6px 8px 6px 10px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-1); }
.relay-link { flex:1; min-width:0; font-size:12px; line-height:18px; word-break:break-all; color:var(--dsw-alias-label-primary); text-decoration:none; }
.relay-link:hover { text-decoration:underline; }
.relay-link-head { display:flex; align-items:center; gap:6px; min-height:20px; }
.relay-link-title { font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.relay-help { display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; padding:0; border:0.5px solid var(--dsw-alias-border-l3); border-radius:50%; background:transparent; color:var(--dsw-alias-label-tertiary); font-family:inherit; font-size:11px; line-height:1; cursor:help; user-select:none; }
.relay-help:hover, .relay-help:focus-visible { color:var(--dsw-alias-label-primary); border-color:var(--dsw-alias-border-l4); outline:none; }
.relay-tip { position:fixed; z-index:1100; left:0; top:0; display:inline-flex; align-items:safe center; width:max-content; max-width:min(280px, calc(100vw - 24px)); max-height:calc(100vh - 24px); box-sizing:border-box; overflow:auto; padding:3px 7px; border:0; border-radius:var(--dsw-radius-sm); background:var(--dsw-alias-tooltip-bg); color:var(--dsw-alias-tooltip-label); font-size:13px; line-height:20px; white-space:pre-line; overflow-wrap:break-word; pointer-events:none; animation:relay-tip-in 150ms var(--ds-ease-in-out); }
@keyframes relay-tip-in { from { opacity:0; } }
@media (prefers-reduced-motion: reduce) { .relay-tip { animation:none; } }
.relay-panel .relay-copy { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; width:32px; height:32px; padding:0; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); color:var(--dsw-alias-label-secondary); }
.relay-copy svg { display:block; }
.relay-panel .relay-copy:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
.relay-panel .relay-copy.is-copied { color:var(--dsw-alias-state-success-primary); border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 38%, transparent); }
.relay-panel { display:flex; flex-direction:column; gap:8px; padding:4px 12px 10px; }
.relay-panel-row { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.relay-panel-copy { min-width:0; flex:1; }
.relay-panel-title { font-size:13px; line-height:20px; font-weight:500; }
.relay-panel-desc { margin:2px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.relay-panel-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-top:6px; }
.relay-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-label-tertiary); font-size:12px; font-weight:400; }
.relay-panel .relay-refresh { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; width:32px; height:32px; padding:0; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); color:var(--dsw-alias-label-secondary); }
.relay-refresh svg { display:block; }
.relay-panel .relay-refresh:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
.relay-panel .relay-refresh.is-spinning svg { animation:relay-refresh-spin 800ms linear infinite; }
@keyframes relay-refresh-spin { to { transform:rotate(360deg); } }
.relay-panel-empty { display:flex; flex-direction:column; align-items:flex-start; gap:4px; }
.relay-panel-empty .relay-panel-desc { margin:0; }
.relay-panel .relay-panel-actions { margin-top:0; }
.relay-panel .relay-meta { grid-template-columns:minmax(0,1fr); gap:4px; padding:0; }
.relay-panel .relay-meta-row { display:flex; align-items:baseline; justify-content:space-between; gap:12px; }
.relay-panel .relay-meta-row dt { flex:0 0 auto; white-space:nowrap; }
.relay-panel .relay-meta-row dd { min-width:0; text-align:right; }
.relay-panel .relay-meta-value { font-size:11.5px; line-height:17px; }
.relay-meta dt, .relay-meta dd { margin:0; }
.relay-more { display:flex; flex-direction:column; gap:2px; padding-top:6px; border-top:0.5px solid var(--dsw-alias-border-l1); }
.relay-more > summary { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:2px 0; color:var(--dsw-alias-label-tertiary); font-size:12px; line-height:18px; cursor:pointer; list-style:none; }
.relay-more > summary::-webkit-details-marker { display:none; }
.relay-more > summary:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px; border-radius:var(--dsw-radius-sm); }
.relay-more-caret { display:inline-flex; align-items:center; justify-content:center; transition:transform 120ms ease; }
.relay-more-caret svg { display:block; width:16px; height:16px; }
.relay-more[open] .relay-more-caret { transform:rotate(180deg); }
.relay-more-body { display:flex; flex-direction:column; gap:8px; padding-top:4px; }
.relay-detail-actions { display:flex; align-items:stretch; gap:6px; }
.relay-panel .relay-detail-actions > * { flex:1 1 0; min-width:0; min-height:34px; height:auto; padding:5px 6px; justify-content:center; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); font-size:12px; line-height:1.35; text-align:center; white-space:normal; }
.relay-panel .relay-detail-actions > .danger { border-color:var(--dsw-alias-state-error-primary); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color:var(--dsw-alias-state-error-primary); }
.relay-panel .relay-detail-actions > .danger:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent); }
.relay-btn-link { color:var(--dsw-alias-label-primary); text-decoration:none; }
@media (max-width: 620px) {
  .relay-tiles { grid-template-columns:1fr; }
  .relay-row { align-items:flex-start; flex-direction:column; gap:8px; }
  .relay-row-control { width:100%; }
  .relay-input, .relay-select { width:100%; }
  .relay-footer { align-items:flex-start; flex-direction:column; }
}
`


    async function api(path, { method = 'GET', body, timeout = 15_000 } = {}) {
      const response = await fetch(`${API}/${path}`, {
        method,
        headers: body === undefined
          ? { accept: 'application/json' }
          : { accept: 'application/json', 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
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
        error.status = response.status
        error.payload = payload
        throw error
      }
      return payload
    }


    /** One card section with a heading. */
    function Card({ title, description, children }) {
      return h('section', { className: 'relay-card' },
        h('div', { className: 'relay-card-head' },
          h('h3', { className: 'relay-card-title' }, title),
          description !== undefined ? h('p', { className: 'relay-card-desc' }, description) : null),
        children)
    }


    /** One inline notice line. */
    function Notice({ kind = 'success', children }) {
      return h('div', { className: `relay-notice ${kind}`, role: 'status' }, children)
    }


    /** Visual state for one relay connection snapshot. */
    function relayStatusInfo(status, t) {
      const state = status?.state ?? 'unpaired'
      if (state === 'connected') return { label: t('relay.connected'), cls: 'connected' }
      if (state === 'connecting') return { label: t('relay.connecting'), cls: 'busy' }
      if (state === 'reconnecting') return { label: t('relay.reconnecting'), cls: 'busy' }
      if (state === 'unauthorized' || state === 'revoked') return { label: t('relay.unauthorized'), cls: 'bad' }
      if (state === 'error') return { label: t('relay.error'), cls: 'bad' }
      return { label: t('relay.unpaired'), cls: '' }
    }

    /**
     * Compute a fixed position for the relay help bubble around its anchor. It
     * prefers the space below, flips above when that is full, then tries the
     * sides, and stays inside the viewport margin.
     * @param anchor - anchor viewport rectangle.
     * @param width - bubble width.
     * @param height - bubble height.
     * @returns fixed left and top offsets for the bubble.
     */
    function placeRelayTooltip(anchor, width, height) {
      const margin = 12
      const gap = 8
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      width = Math.min(width, Math.max(0, viewportWidth - margin * 2))
      height = Math.min(height, Math.max(0, viewportHeight - margin * 2))
      const clampX = (x) => Math.max(margin, Math.min(x, viewportWidth - margin - width))
      const clampY = (y) => Math.max(margin, Math.min(y, viewportHeight - margin - height))
      const centerX = anchor.left + (anchor.right - anchor.left - width) / 2
      const centerY = anchor.top + (anchor.bottom - anchor.top - height) / 2
      const candidates = [
        { left: clampX(centerX), top: anchor.bottom + gap },
        { left: clampX(centerX), top: anchor.top - gap - height },
        { left: anchor.right + 10, top: clampY(centerY) },
        { left: anchor.left - 10 - width, top: clampY(centerY) },
      ]
      for (const candidate of candidates) {
        if (candidate.left >= margin && candidate.top >= margin
          && candidate.left + width <= viewportWidth - margin
          && candidate.top + height <= viewportHeight - margin) return candidate
      }
      return { left: clampX(candidates[0].left), top: clampY(candidates[0].top) }
    }

    /** Relay pairing and connection card on the plugin settings page. */
    function RelaySettingsCard({ t }) {
      const [status, setStatus] = useState(undefined)
      const [relayUrl, setRelayUrl] = useState('https://dsh.ryohai.fun')
      const [code, setCode] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [unpairArmed, setUnpairArmed] = useState(false)
      const mounted = useRef(true)
      const urlInitialized = useRef(false)

      const load = useCallback(async () => {
        try {
          const result = await api('status')
          if (!mounted.current) return
          setStatus(result.status)
          if (!urlInitialized.current && typeof result.status?.relayUrl === 'string') {
            setRelayUrl(result.status.relayUrl)
            urlInitialized.current = true
          }
          setError(current => current.startsWith('无法读取状态') ? '' : current)
        } catch (caught) {
          if (mounted.current) setError(`无法读取状态：${caught.message}`)
        }
      }, [])

      useEffect(() => {
        mounted.current = true
        void load()
        const timer = setInterval(() => { void load() }, 2200)
        return () => { mounted.current = false; clearInterval(timer) }
      }, [load])

      useEffect(() => {
        if (!unpairArmed) return undefined
        const timer = setTimeout(() => setUnpairArmed(false), 4000)
        return () => clearTimeout(timer)
      }, [unpairArmed])

      const pair = async (event) => {
        event?.preventDefault?.()
        if (busy) return
        setBusy(true); setError(''); setNotice('')
        try {
          await api('pair', { method: 'POST', body: { code: code.trim(), relayUrl: relayUrl.trim() }, timeout: 25_000 })
          setCode('')
          setNotice(t('relay.pairSuccess'))
          await load()
        } catch (caught) {
          setError(caught.message)
          await load()
        } finally {
          if (mounted.current) setBusy(false)
        }
      }

      const reconnect = async () => {
        setError(''); setNotice('')
        try { const result = await api('reconnect', { method: 'POST' }); setStatus(result.status) } catch (caught) { setError(caught.message) }
      }

      const unpair = async () => {
        if (!unpairArmed) { setUnpairArmed(true); return }
        setBusy(true); setError(''); setNotice('')
        try {
          const result = await api('unpair', { method: 'POST', timeout: 15_000 })
          setStatus(result.status); setUnpairArmed(false); setNotice(t('relay.unpairSuccess'))
        } catch (caught) { setError(caught.message) } finally { if (mounted.current) setBusy(false) }
      }

      if (status === undefined) {
        return h(Card, { title: t('relay.title'), description: t('relay.desc') },
          h('div', { className: 'relay-loading' }, error || t('relay.loading')))
      }

      const info = relayStatusInfo(status, t)
      const configured = typeof status.instanceId === 'string' && status.instanceId !== ''
      const adminUrl = `${String(relayUrl || status.relayUrl || 'https://dsh.ryohai.fun').replace(/\/+$/, '')}/`
      return h(Card, { title: t('relay.title'), description: t('relay.desc') },
        error ? h('div', { className: 'relay-error', role: 'alert', style: { paddingTop: '8px' } }, error) : null,
        notice ? h(Notice, { kind: 'success' }, notice) : null,
        !configured
          ? h('form', { className: 'relay-form', onSubmit: pair },
            h('label', { className: 'relay-field' },
              h('span', { className: 'relay-label' }, t('relay.url')),
              h('input', {
                className: 'relay-input', type: 'url', spellCheck: false, required: true,
                value: relayUrl, placeholder: 'https://dsh.ryohai.fun',
                onChange: event => setRelayUrl(event.target.value),
              })),
            h('label', { className: 'relay-field' },
              h('span', { className: 'relay-label' }, t('relay.code')),
              h('input', {
                className: 'relay-input', type: 'password', autoComplete: 'off', spellCheck: false, required: true,
                value: code, placeholder: t('relay.codePlaceholder'),
                onChange: event => setCode(event.target.value),
              })),
            h('p', { className: 'relay-note', style: { margin: '0' } }, t('relay.keyNamesInstance')),
            h('div', { className: 'relay-inline' },
              h('button', { type: 'submit', className: 'relay-btn primary', disabled: busy }, busy ? t('relay.pairing') : t('relay.pair')),
              h('a', { className: 'relay-btn relay-btn-link', href: adminUrl, target: '_blank', rel: 'noopener noreferrer' }, t('relay.admin'))),
            h('p', { className: 'relay-note' }, t('relay.privateNote')))
          : h('div', null,
            h('div', { className: 'relay-status', style: { paddingTop: '12px' } },
              h('span', { className: `relay-dot ${info.cls}`, 'aria-hidden': true }),
              h('span', null, info.label)),
            status.lastError ? h('div', { className: 'relay-error' }, status.lastError) : null,
            h('div', { className: 'relay-meta' },
              h('div', null,
                h('span', { className: 'relay-meta-label' }, t('relay.label')),
                h('span', { className: 'relay-meta-value' }, status.label || '—')),
              h('div', null,
                h('span', { className: 'relay-meta-label' }, t('relay.instanceId')),
                h('code', { className: 'relay-meta-value' }, status.instanceId)),
              h('div', null,
                h('span', { className: 'relay-meta-label' }, t('relay.url')),
                h('span', { className: 'relay-meta-value' }, status.relayUrl)),
              h('div', null,
                h('span', { className: 'relay-meta-label' }, t('relay.lastConnected')),
                h('span', { className: 'relay-meta-value' }, status.lastConnectedAt
                  ? new Date(status.lastConnectedAt).toLocaleString()
                  : '—'))),
            h('div', { className: 'relay-inline', style: { paddingTop: '8px' } },
              info.cls !== 'connected' && info.cls !== 'bad'
                ? h('button', { type: 'button', className: 'relay-btn', onClick: reconnect }, t('relay.reconnect'))
                : null,
              h('button', { type: 'button', className: 'relay-btn', disabled: busy, onClick: unpair }, unpairArmed ? t('relay.unpairConfirm') : t('relay.unpair')),
              h('a', { className: 'relay-btn relay-btn-link', href: adminUrl, target: '_blank', rel: 'noopener noreferrer' }, t('relay.admin'))),
            h('p', { className: 'relay-note' }, t('relay.privateNote'))))
    }

    /** Native DSH session-panel section showing connection state and the link for this session. */
    function RelaySessionPanel({ sessionId, t, useDocumentPortal }) {
      const Portal = useDocumentPortal()
      const [status, setStatus] = useState(undefined)
      const [link, setLink] = useState(undefined)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState(false)
      const [copyState, setCopyState] = useState('')
      const [refreshing, setRefreshing] = useState(false)
      const [helpPinned, setHelpPinned] = useState(false)
      const [helpHover, setHelpHover] = useState(false)
      const [resetArmed, setResetArmed] = useState(false)
      const helpTipId = useId()
      const helpButtonRef = useRef(null)
      const helpTipRef = useRef(null)
      const helpOpen = helpPinned || helpHover
      const mounted = useRef(true)
      const loadSeq = useRef(0)

      const closeHelp = useCallback(() => {
        setHelpHover(false)
        setHelpPinned(false)
      }, [])

      const onHelpKeyDown = useCallback((event) => {
        if (event.key === 'Escape') closeHelp()
      }, [closeHelp])

      const load = useCallback(async () => {
        const seq = ++loadSeq.current
        let phase = 'status'
        try {
          const statusResult = await api('status')
          if (!mounted.current || seq !== loadSeq.current) return
          const next = statusResult.status
          setStatus(next)
          if (next.connected) {
            phase = 'link'
            const linkResult = await api(`session-link?sessionId=${encodeURIComponent(sessionId)}`, { timeout: 20_000 })
            if (!mounted.current || seq !== loadSeq.current) return
            setLink(linkResult)
            setError('')
          } else if (next.state === 'unpaired' || next.state === 'unauthorized' || next.state === 'revoked') {
            setLink(undefined)
            setError('')
          }
        } catch (caught) {
          if (!mounted.current || seq !== loadSeq.current) return
          setError(caught.message)
          if (phase === 'link') {
            // The Host drops the relay socket when this request times out, so
            // read its status now rather than leaving "connected" beside the
            // error until the next poll.
            try {
              const statusResult = await api('status')
              if (mounted.current && seq === loadSeq.current) setStatus(statusResult.status)
            } catch {}
          }
        }
      }, [sessionId])

      useEffect(() => {
        mounted.current = true
        void load()
        const timer = setInterval(() => { void load() }, 2300)
        return () => { mounted.current = false; clearInterval(timer) }
      }, [load])

      useEffect(() => {
        if (!resetArmed) return undefined
        const timer = setTimeout(() => setResetArmed(false), 4500)
        return () => clearTimeout(timer)
      }, [resetArmed])

      useLayoutEffect(() => {
        if (!helpOpen) return undefined
        const anchor = helpButtonRef.current
        const tip = helpTipRef.current
        if (anchor === null || tip === null) return undefined
        const place = () => {
          const next = placeRelayTooltip(anchor.getBoundingClientRect(), tip.offsetWidth, tip.offsetHeight)
          tip.style.left = `${next.left}px`
          tip.style.top = `${next.top}px`
          tip.style.visibility = 'visible'
        }
        place()
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
        observer?.observe(tip)
        const onPointerDown = (event) => {
          if (event.target instanceof Node && anchor.contains(event.target)) return
          closeHelp()
        }
        document.addEventListener('pointerdown', onPointerDown)
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => {
          observer?.disconnect()
          document.removeEventListener('pointerdown', onPointerDown)
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [helpOpen, closeHelp])

      const refreshNow = async () => {
        if (refreshing) return
        setRefreshing(true)
        const started = Date.now()
        try { await load() } finally {
          const remaining = 550 - (Date.now() - started)
          if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining))
          if (mounted.current) setRefreshing(false)
        }
      }

      const copy = async () => {
        if (!link?.url) return
        let copied = false
        try {
          await navigator.clipboard.writeText(link.url)
          copied = true
        } catch {
          try {
            const textarea = document.createElement('textarea')
            textarea.value = link.url
            textarea.setAttribute('readonly', '')
            textarea.style.position = 'fixed'
            textarea.style.opacity = '0'
            document.body.append(textarea)
            textarea.select()
            copied = document.execCommand('copy')
            textarea.remove()
          } catch { copied = false }
        }
        if (!copied) { setError(t('relay.copy') + '失败'); return }
        setError('')
        setCopyState('copied')
        setTimeout(() => { if (mounted.current) setCopyState('') }, 2200)
      }

      const reset = async () => {
        if (!resetArmed) { setResetArmed(true); return }
        setBusy(true); setError(''); setNotice('')
        try {
          const result = await api('session-link/reset', { method: 'POST', body: { sessionId }, timeout: 20_000 })
          setLink(result); setResetArmed(false); setNotice(t('relay.resetDone'))
        } catch (caught) { setError(caught.message) } finally { if (mounted.current) setBusy(false) }
      }

      const state = status?.state ?? 'unpaired'
      const info = relayStatusInfo(status, t)
      const relayError = state === 'connected' ? error : (status?.lastError || error)
      const configured = typeof status?.instanceId === 'string' && status.instanceId !== ''
      const adminUrl = `${String(status?.relayUrl || 'https://dsh.ryohai.fun').replace(/\/+$/, '')}/`
      const refreshIcon = h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M20 11a8 8 0 0 0-14.8-4M4 4v4h4M4 13a8 8 0 0 0 14.8 4M20 20v-4h-4' }))
      const copyIcon = h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }), h('path', { d: 'M5 15V6a2 2 0 0 1 2-2h9' }))
      const checkIcon = h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'm5 12.5 4.5 4.5L19 7.5' }))
      const chevronIcon = h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'm6 9 6 6 6-6' }))
      const meta = configured
        ? h('dl', { className: 'relay-meta' },
          h('div', { className: 'relay-meta-row' },
            h('dt', { className: 'relay-meta-label' }, t('relay.instanceId')),
            h('dd', null, h('code', { className: 'relay-meta-value' }, status.instanceId))),
          h('div', { className: 'relay-meta-row' },
            h('dt', { className: 'relay-meta-label' }, t('relay.url')),
            h('dd', { className: 'relay-meta-value' }, status.relayUrl)),
          h('div', { className: 'relay-meta-row' },
            h('dt', { className: 'relay-meta-label' }, t('relay.lastConnected')),
            h('dd', { className: 'relay-meta-value' }, status.lastConnectedAt ? new Date(status.lastConnectedAt).toLocaleString() : '—')))
        : null
      return h(React.Fragment, null,
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('div', { className: 'relay-panel' },
          h('div', { className: 'relay-panel-row' },
            h('div', { className: 'relay-panel-copy' },
              h('div', { className: 'relay-status' },
                h('span', { className: `relay-dot ${info.cls}`, 'aria-hidden': true }),
                h('span', null, status === undefined ? t('relay.loading') : info.label),
                status?.label ? h('span', { className: 'relay-name', title: status.label }, status.label) : null)),
            h('button', {
              type: 'button', className: `relay-btn small relay-refresh${refreshing ? ' is-spinning' : ''}`,
              onClick: () => { void refreshNow() }, disabled: refreshing, 'aria-busy': refreshing ? 'true' : 'false',
              'aria-label': refreshing ? t('relay.panelRefreshing') : t('relay.panelRefresh'),
              title: refreshing ? t('relay.panelRefreshing') : t('relay.panelRefresh'),
            }, refreshIcon)),
          state === 'unpaired'
            ? h('div', { className: 'relay-panel-empty' },
              h('p', { className: 'relay-panel-desc' }, t('relay.panelUnpaired')),
              h('a', { className: 'relay-btn small relay-btn-link', href: adminUrl, target: '_blank', rel: 'noopener noreferrer' }, t('relay.admin')))
            : null,
          relayError ? h('div', { className: 'relay-error', role: 'alert' }, relayError) : null,
          notice ? h('div', { className: 'relay-panel-desc', style: { color: 'var(--dsw-alias-state-success-primary)' } }, notice) : null,
          info.cls !== 'connected' && state !== 'unpaired'
            ? h('p', { className: 'relay-panel-desc' }, state === 'reconnecting' || state === 'connecting' ? t('relay.reconnecting') + '…' : t('relay.panelOffline'))
            : null,
          link?.url
            ? h(React.Fragment, null,
              h('div', { className: 'relay-link-head' },
                h('span', { className: 'relay-link-title' }, t('relay.panelLink')),
                h('button', {
                  ref: helpButtonRef, type: 'button', className: 'relay-help', 'aria-label': t('relay.linkForSession'),
                  'aria-describedby': helpOpen ? helpTipId : undefined,
                  onMouseEnter: () => setHelpHover(true), onMouseLeave: () => setHelpHover(false),
                  onFocus: () => setHelpHover(true),
                  onBlur: () => { setHelpHover(false); setHelpPinned(false) },
                  onClick: () => setHelpPinned((open) => !open),
                }, '?'),
                helpOpen
                  ? h(Portal, { onKeyDown: onHelpKeyDown }, h('span', {
                    ref: helpTipRef, id: helpTipId, className: 'relay-tip', role: 'tooltip',
                    style: { visibility: 'hidden' },
                  }, t('relay.linkForSession')))
                  : null),
              h('div', { className: 'relay-linkbox' },
                h('a', { className: 'relay-link', href: link.url, target: '_blank', rel: 'noopener noreferrer', title: link.url }, link.url),
                h('button', {
                  type: 'button', className: `relay-btn small relay-copy${copyState === 'copied' ? ' is-copied' : ''}`,
                  onClick: copy, 'aria-label': copyState === 'copied' ? t('relay.copied') : t('relay.copy'),
                  title: copyState === 'copied' ? t('relay.copied') : t('relay.copy'),
                }, copyState === 'copied' ? checkIcon : copyIcon)))
            : info.cls === 'connected'
              ? h('p', { className: 'relay-panel-desc' }, t('relay.panelNoLink'))
              : null,
          configured
            ? h('details', { className: 'relay-more' },
              h('summary', null,
                h('span', null, t('relay.panelMore')),
                h('span', { className: 'relay-more-caret', 'aria-hidden': true }, chevronIcon)),
              h('div', { className: 'relay-more-body' },
                meta,
                h('div', { className: 'relay-detail-actions' },
                  link?.url
                    ? h('button', { type: 'button', className: 'relay-btn small danger', disabled: busy || state !== 'connected', onClick: reset }, resetArmed ? t('relay.resetConfirm') : t('relay.reset'))
                    : null,
                  h('a', { className: 'relay-btn small relay-btn-link', href: adminUrl, target: '_blank', rel: 'noopener noreferrer' }, t('relay.admin')))))
            : null))
    }


    /** Settings page: the relay settings card inside the standard page shell. */
    function RelayPage({ t }) {
      return h('div', { className: 'relay-page' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('header', { className: 'relay-header' },
          h('div', { className: 'relay-header-copy' },
            h('h2', { className: 'relay-title' }, t('relay.title')),
            h('p', { className: 'relay-intro' }, t('relay.desc')))),
        h(RelaySettingsCard, { t }))
    }

    /** Nav glyph for the relay settings section. */
    function RelayIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('path', { d: 'M10 14a1 1 0 0 0 1.5 0l3-3a3.5 3.5 0 0 0-5-5l-1.7 1.7' }),
      h('path', { d: 'M14 10a1 1 0 0 0-1.5 0l-3 3a3.5 3.5 0 0 0 5 5l1.7-1.7' }))
    }

    /**
     * Mount the relay settings page, its navigation icon, and the session panel.
     * @param {object} ctx - Client plugin context.
     */
    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'relay: dictionaries')
      ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'relay',
        order: 27,
        label: () => t('relay.nav'),
        locale: NS,
      }, RelayPage)), 'relay: settings page')
      ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'relay',
      }, RelayIcon)), 'relay: settings icon')
      ctx.effect(() => ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
        name: 'conversation.session.panel.section',
        id: 'relay',
        order: 80,
        label: () => t('relay.panelTitle'),
        locale: NS,
      }, props => h(RelaySessionPanel, { ...props, t }))), 'relay: session panel')
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
