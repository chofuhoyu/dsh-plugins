import { createServer, request as httpRequest } from 'node:http'
import { join, relative } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'

import { escapeHtml, sourceChip, stepsHtml } from '../../../scripts/preview/control/page.mjs'
import { createPreviewControl, isPreviewControlPath } from '../../../scripts/preview/control/server.mjs'

const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])

function relayPhase(state) {
  if (!state) return 'idle'
  if (state.error) return 'error'
  if (state.starting || !state.upstreamOrigin) return 'starting'
  return 'ready'
}

function relayRuntimeHtml(active) {
  const rows = []
  if (active.runtimeDir) rows.push(['运行时目录', active.runtimeDir])
  const warning = active.warning
    ? `<div class="warning-text">${escapeHtml(active.warning)}</div>`
    : ''
  const details = rows.length === 0
    ? ''
    : `<details class="fold">
      <summary>运行详情</summary>
      <dl class="kv">${rows.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd><code>${escapeHtml(value)}</code></dd>`).join('')}</dl>
    </details>`
  if (!warning && !details) return ''
  return `<div class="runtime">
      <div class="runtime-line">${sourceChip('运行时')}</div>
      ${warning}
      ${details}
    </div>`
}

function relayModel({ meta, catalog, active, actionError }) {
  const phase = relayPhase(active)
  const activeScenario = catalog.scenarios.find(item => item.id === active?.scenarioId)
  const targets = (Array.isArray(active?.targets) ? active.targets : [])
    .filter(target => target && typeof target.path === 'string' && target.path !== '')
    .map((target, index) => ({
      label: String(target.label ?? '打开'),
      href: String(target.path),
      primary: index === 0,
      newTab: false,
    }))
  const current = active
    ? {
        phase,
        scenarioId: active.scenarioId,
        title: activeScenario?.title || active.scenarioId || '未知场景',
        missing: !activeScenario,
        error: active.error,
        startingCopy: '正在准备隔离的 relay server、fake DSH 和数据库。完成后这里会出现场景入口。',
        readyNote: '隔离的 relay server 正在运行',
        targets,
        canStop: true,
        extraHtml: phase === 'ready' ? relayRuntimeHtml(active) : '',
      }
    : {
        phase: 'idle',
        idleTitle: '选择一个场景开始',
        idleCopy: '尚未选择场景。真实 relay server 尚未启动；选择一个场景后才会创建隔离的数据库和 fake DSH。',
      }

  return {
    documentTitle: 'dsh-relay-server · DSH Preview',
    eyebrow: 'DSH Relay Preview',
    localPill: '127.0.0.1 · 本机控制页',
    title: 'dsh-relay-server',
    lede: '用当前分支的 relay server 和场景运行一个隔离预览。只有你显式选中的场景才会启动；其他场景只是这里的 manifest 条目。',
    facts: [
      {
        label: '服务',
        html: `<strong>dsh-relay-server</strong> <span class="version">${escapeHtml(meta.version)}</span> ${sourceChip('package.json', { manifest: true, title: '当前分支的服务 manifest：services/dsh-relay-server/package.json' })}`,
      },
      {
        label: '分支',
        html: `<code>${escapeHtml(meta.branch)}</code> ${sourceChip('git worktree')}`,
      },
    ],
    current,
    scenarios: catalog.scenarios.map(scenario => {
      const manifestPath = relative(meta.root, join(scenario.dir, 'scenario.json')).replaceAll('\\', '/')
      return {
        id: scenario.id,
        title: scenario.title,
        description: scenario.description,
        manifestTitle: `当前分支的场景 manifest：${manifestPath}`,
        detailsSummary: '预期与步骤',
        sections: [
          {
            label: '预期',
            source: 'manifest · expect',
            html: scenario.expect
              ? `<p>${escapeHtml(scenario.expect)}</p>`
              : '<p class="muted">manifest 未填写预期结果。</p>',
          },
          {
            label: '操作步骤',
            source: 'manifest · steps',
            html: stepsHtml(scenario.steps),
          },
        ],
      }
    }),
    problems: catalog.problems,
    actionError,
    library: {
      noteHtml: '标题、说明、预期与步骤来自当前分支的 <code>scenario.json</code>。未激活的场景只被读取，不会执行。',
      emptyHtml: '当前分支还没有 relay 预览场景。场景放在 <code>preview/scenarios/&lt;id&gt;/</code>。',
    },
    env: {
      rows: [
        ['worktree', meta.root],
        ['场景库', meta.scenarioRoot],
      ],
      noteHtml: `标注说明：${sourceChip('package.json', { manifest: true })} 是当前分支的服务 manifest；${sourceChip('scenario.json', { manifest: true })} 是当前分支的场景 manifest（每个场景目录一份）；${sourceChip('运行时')} 是这次 relay 预览产生的状态、地址与路径。`,
    },
    footer: '这个控制页由 relay preview 网关提供，只监听本机回环地址；它不属于生产 relay server，也不存在于生产环境。',
  }
}

function injectCookie(header, token) {
  const parts = String(header ?? '').split(';').map(part => part.trim()).filter(Boolean)
    .filter(part => !part.startsWith('dsh_relay_session='))
  parts.push(`dsh_relay_session=${encodeURIComponent(token)}`)
  return parts.join('; ')
}

function proxiedHeaders(request, token, host) {
  const headers = {}
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) continue
    if (HOP_BY_HOP.has(name.toLowerCase())) continue
    if (name.toLowerCase() === 'cookie') continue
    headers[name] = value
  }
  headers.host = host
  headers['x-forwarded-host'] = host
  headers.cookie = injectCookie(request.headers.cookie, token)
  return headers
}

function responseHeaders(upstreamHeaders) {
  const headers = {}
  for (const [name, value] of Object.entries(upstreamHeaders)) {
    if (value === undefined) continue
    if (HOP_BY_HOP.has(name.toLowerCase())) continue
    if (name.toLowerCase() === 'set-cookie') continue
    headers[name] = value
  }
  return headers
}

function upwardUrl(upstream, path) {
  return `${upstream.origin.replace(/^http/, 'ws')}${path}`
}

/**
 * Loopback preview gateway. It serves the shared control page and proxies the
 * real relay server. The browser never holds the seeded admin session cookie;
 * the gateway injects it for both HTTP and WebSocket requests.
 */
export function createPreviewGateway({ controller }) {
  const control = createPreviewControl({
    controller,
    view: { phase: relayPhase, model: relayModel },
  })

  const wss = new WebSocketServer({ noServer: true })
  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (!response.headersSent) {
        response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      }
      response.end(error instanceof Error ? error.stack ?? error.message : String(error))
    })
  })

  function rejectUpgrade(socket, status, message) {
    try {
      socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`)
    } catch {}
    socket.destroy()
  }

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (isPreviewControlPath(url.pathname)) {
      rejectUpgrade(socket, 404, 'Not Found')
      return
    }
    const upstream = controller.getUpstream()
    if (!upstream) {
      rejectUpgrade(socket, 503, 'Preview is starting; open /__preview first')
      return
    }
    const host = request.headers.host ?? '127.0.0.1'
    const headers = proxiedHeaders(request, upstream.sessionToken, host)
    for (const name of ['sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'sec-websocket-protocol']) {
      delete headers[name]
    }

    wss.handleUpgrade(request, socket, head, (client) => {
      const target = upwardUrl(upstream, url.pathname + url.search)
      const remote = new WebSocket(target, { headers })
      const queued = []
      let open = false
      client.on('message', (data, isBinary) => {
        if (open) remote.send(data, { binary: isBinary })
        else queued.push({ data, isBinary })
      })
      client.on('close', () => {
        if (remote.readyState === WebSocket.OPEN || remote.readyState === WebSocket.CONNECTING) remote.close()
      })
      client.on('error', () => {
        if (remote.readyState === WebSocket.OPEN || remote.readyState === WebSocket.CONNECTING) remote.close()
      })
      remote.on('open', () => {
        open = true
        for (const item of queued.splice(0)) remote.send(item.data, { binary: item.isBinary })
      })
      remote.on('message', (data, isBinary) => {
        if (client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary })
      })
      remote.on('close', (code, reason) => {
        try { client.close(code === 1000 ? 1000 : 1011, reason?.toString() || 'upstream closed') } catch {}
      })
      remote.on('error', () => {
        try { client.close(1011, 'upstream unavailable') } catch {}
      })
    })
  })

  async function handle(request, response) {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (await control.handle(request, response)) return
    const upstream = controller.getUpstream()
    if (!upstream) {
      if (url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) {
        response.writeHead(302, { location: '/__preview', 'cache-control': 'no-store' })
        response.end()
        return
      }
      response.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      response.end('preview relay server is not active; open /__preview and select a scenario')
      return
    }

    const host = request.headers.host ?? '127.0.0.1'
    const headers = proxiedHeaders(request, upstream.sessionToken, host)
    const upstreamUrl = new URL(upstream.origin)
    const upstreamRequest = httpRequest({
      protocol: upstreamUrl.protocol,
      hostname: upstreamUrl.hostname,
      port: upstreamUrl.port,
      method: request.method,
      path: url.pathname + url.search,
      headers,
    }, (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers ? responseHeaders(upstreamResponse.headers) : {})
      upstreamResponse.pipe(response)
    })
    upstreamRequest.on('error', () => {
      if (!response.headersSent) {
        response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        response.end('preview relay upstream unavailable')
      } else {
        response.destroy()
      }
    })
    request.pipe(upstreamRequest)
  }

  return {
    server,
    listen(host = '127.0.0.1', port = 0) {
      return new Promise((resolveListen, rejectListen) => {
        server.once('error', rejectListen)
        server.listen(port, host, () => {
          const address = server.address()
          resolveListen({
            host,
            port: typeof address === 'object' && address ? address.port : port,
          })
        })
      })
    },
    close() {
      wss.close()
      return new Promise(resolveClose => server.close(() => resolveClose()))
    },
  }
}
