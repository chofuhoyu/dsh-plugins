import { createServer } from 'node:http'

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function formatTime(value) {
  if (!value) return ''
  try { return new Date(value).toLocaleString() } catch { return String(value) }
}

function stepsHtml(steps) {
  if (!steps?.length) return ''
  return `<ol class="steps">${steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>`
}

function scenarioCard(scenario, active) {
  const isActive = active?.scenarioId === scenario.id && !active?.error
  const href = `/__preview?scenario=${encodeURIComponent(scenario.id)}`
  return `<article class="scenario${isActive ? ' active' : ''}">
    <div class="scenario-head">
      <div>
        <h2>${escapeHtml(scenario.title)}</h2>
        <code>${escapeHtml(scenario.id)}</code>
      </div>
      ${isActive ? '<span class="badge">当前场景</span>' : ''}
    </div>
    ${scenario.description ? `<p>${escapeHtml(scenario.description)}</p>` : ''}
    ${scenario.expect ? `<p class="expect"><strong>预期：</strong>${escapeHtml(scenario.expect)}</p>` : ''}
    ${stepsHtml(scenario.steps)}
    <a class="button secondary" href="${href}">${isActive ? '重新打开' : '激活此场景'}</a>
  </article>`
}

function page({ meta, catalog, active, status, warning, logFile }) {
  const scenarios = catalog.scenarios
  const activeScenario = scenarios.find(item => item.id === active?.scenarioId)
  const problems = catalog.problems
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(meta.pluginName)} · DSH Preview</title>
  <style>
    :root { color-scheme: light dark; --bg: #f6f5f1; --card: #fff; --ink: #24211c; --muted: #6f6a60; --line: #ddd8cc; --accent: #2c6a55; --accent-soft: #e6f1ec; --danger: #a33b32; }
    @media (prefers-color-scheme: dark) { :root { --bg: #171714; --card: #22211d; --ink: #f2efe6; --muted: #b8b1a3; --line: #39362f; --accent: #8ecbb6; --accent-soft: #20382f; --danger: #ff9b91; } }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    main { max-width: 980px; margin: 0 auto; padding: 32px 20px 64px; }
    header { margin-bottom: 28px; }
    h1 { margin: 0 0 6px; font-size: 24px; }
    h2 { margin: 0; font-size: 17px; }
    code { color: var(--muted); font-size: 12px; }
    a { color: var(--accent); }
    .meta { color: var(--muted); font-size: 13px; display: grid; gap: 4px; margin-top: 12px; }
    .meta code { overflow-wrap: anywhere; }
    .grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr); gap: 20px; align-items: start; }
    @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
    .panel { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 18px; }
    .panel + .panel { margin-top: 16px; }
    .active-panel { border-color: var(--accent); }
    .badge { display: inline-block; border-radius: 999px; padding: 2px 9px; background: var(--accent-soft); color: var(--accent); font-size: 12px; white-space: nowrap; }
    .button { display: inline-flex; align-items: center; justify-content: center; min-height: 36px; padding: 7px 13px; border-radius: 9px; background: var(--accent); color: var(--card); text-decoration: none; font-weight: 600; margin-top: 12px; }
    .button.secondary { background: transparent; color: var(--accent); border: 1px solid var(--accent); }
    .button.danger { background: var(--danger); color: #fff; }
    .muted { color: var(--muted); }
    .error { color: var(--danger); white-space: pre-wrap; overflow-wrap: anywhere; }
    .expect { padding: 10px 12px; background: var(--accent-soft); border-radius: 9px; }
    .steps { margin: 10px 0 0; padding-left: 22px; }
    .scenario { border-top: 1px solid var(--line); padding: 16px 0; }
    .scenario:first-of-type { border-top: 0; padding-top: 0; }
    .scenario.active { background: var(--accent-soft); margin: 0 -12px; padding: 16px 12px; border-radius: 10px; border-top-color: transparent; }
    .scenario-head { display: flex; justify-content: space-between; gap: 12px; align-items: start; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .actions .button { margin-top: 0; }
    .note { font-size: 13px; color: var(--muted); margin-top: 18px; }
    .pill-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  </style>
</head>
<body>
<main>
  <header>
    <h1>${escapeHtml(meta.pluginName)} · DSH Preview</h1>
    <div class="muted">当前分支的插件代码与场景库；旧的场景只有在这里被显式选中后才会生效。</div>
    <div class="meta">
      <div>分支：<strong>${escapeHtml(meta.branch)}</strong> · DSH ${escapeHtml(meta.dshVersion)} · 插件 ${escapeHtml(meta.pluginVersion)}</div>
      <div>worktree：<code>${escapeHtml(meta.root)}</code></div>
      <div>场景库：<code>${escapeHtml(meta.scenarioRoot)}</code></div>
    </div>
  </header>
  <div class="grid">
    <section class="panel active-panel">
      <h2>当前预览</h2>
      ${active?.error
        ? `<p class="error">${escapeHtml(active.error)}</p>`
        : activeScenario
          ? `<p><strong>${escapeHtml(activeScenario.title)}</strong></p>
             <p class="muted">场景 <code>${escapeHtml(activeScenario.id)}</code></p>
             ${status ? `<div class="muted">preview kit：${status.ok ? '已应用' : '失败'}${status.applied === false ? '（无 apply 步骤）' : ''} · ${escapeHtml(formatTime(status.at))}</div>` : ''}
             ${status?.message ? `<p class="muted">${escapeHtml(status.message)}</p>` : ''}
             ${status?.error ? `<p class="error">${escapeHtml(status.error)}</p>` : ''}
             ${warning ? `<p class="error">${escapeHtml(warning)}</p>` : ''}
             ${active.dshUrl ? `<a class="button" href="${escapeHtml(active.dshUrl)}" target="_blank" rel="noreferrer">打开 DSH</a>` : '<p class="error">DSH 还没有就绪。</p>'}
             <div class="actions" style="margin-top: 12px">
               <a class="button secondary" href="/__preview?scenario=${encodeURIComponent(activeScenario.id)}&restart=1">重启此场景</a>
             </div>
             ${active.logFile ? `<p class="note">DSH 日志：<code>${escapeHtml(active.logFile)}</code></p>` : ''}`
          : '<p class="muted">尚未选择场景。DSH 尚未启动；选择一个场景后才会创建隔离的 mock DSH。</p>'}
    </section>
    <section class="panel">
      <h2>场景库</h2>
      <p class="muted">场景来自当前 worktree。这里只读取 manifest；未选中的场景不会加载或执行。</p>
      ${scenarios.length === 0 ? '<p class="muted">这个插件当前没有场景。</p>' : scenarios.map(item => scenarioCard(item, active)).join('')}
      ${problems.length > 0 ? `<div class="error"><p>以下场景无效：</p>${problems.map(item => `<div><code>${escapeHtml(item.id)}</code>：${escapeHtml(item.message)}</div>`).join('')}</div>` : ''}
    </section>
  </div>
  <p class="note">这个控制页由 preview runner 提供，只监听本机回环地址；它不属于插件的发布包，也不存在于生产环境。</p>
</main>
</body>
</html>`
}

/**
 * A loopback control page. The runner owns every lifecycle decision; the page
 * only renders the catalog and asks the controller to activate one scenario.
 */
export function createPortal({ controller }) {
  let activation = Promise.resolve()

  const activate = (id, restart) => {
    const next = activation.then(() => controller.activate(id, { restart }))
    activation = next.catch(() => {})
    return next
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (!response.headersSent) {
        response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      }
      response.end(error instanceof Error ? error.stack ?? error.message : String(error))
    })
  })

  async function handle(request, response) {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (url.pathname !== '/__preview') {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      response.end('not found')
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' })
      response.end('method not allowed')
      return
    }

    const id = url.searchParams.get('scenario') || ''
    const restart = url.searchParams.get('restart') === '1'
    let active = controller.getActive()
    if (id) {
      if (!active || active.scenarioId !== id || active.error || restart) {
        try {
          await activate(id, restart)
          const location = `/__preview?scenario=${encodeURIComponent(id)}`
          response.writeHead(303, { location, 'cache-control': 'no-store' })
          response.end()
          return
        } catch (error) {
          active = {
            scenarioId: id,
            error: error instanceof Error ? error.message : String(error),
          }
          controller.setActive(active)
        }
      } else {
        active = controller.getActive()
      }
    }

    const catalog = controller.scan()
    const state = controller.getActive()
    const html = page({
      meta: controller.meta(),
      catalog,
      active: state,
      status: state?.status,
      warning: state?.warning,
      logFile: state?.logFile,
    })
    if (request.method === 'HEAD') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      response.end()
      return
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    response.end(html)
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
      return new Promise(resolveClose => server.close(() => resolveClose()))
    },
  }
}
