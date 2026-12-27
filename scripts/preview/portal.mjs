import { createServer } from 'node:http'
import { join, relative } from 'node:path'

import { escapeHtml, sourceChip, stepsHtml } from './control/page.mjs'
import { createPreviewControl } from './control/server.mjs'

function formatTime(value) {
  if (!value) return ''
  try { return new Date(value).toLocaleString() } catch { return String(value) }
}

function describePatch(patch) {
  const parts = []
  for (const entry of patch) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    if (Array.isArray(entry.insert)) {
      const ids = entry.insert
        .map(row => row && typeof row === 'object' ? (row.id ?? row.name) : '')
        .filter(value => typeof value === 'string' && value)
      parts.push(`插入 ${ids.join('、') || '条目'}`)
    } else if (typeof entry.id === 'string') {
      const fields = Object.keys(entry).filter(key => key !== 'id')
      parts.push(`覆盖 ${entry.id}${fields.length ? `（${fields.join('、')}）` : ''}`)
    }
  }
  return parts.join('；')
}

function patchHtml(patch) {
  if (!Array.isArray(patch) || patch.length === 0) {
    return '<p class="muted">这个场景的 manifest 没有声明 <code>patch</code>；DSH 使用当前分支与默认配置。</p>'
  }
  const summary = describePatch(patch)
  return `<p>manifest 声明了 ${patch.length} 个 patch 条目${summary ? `：${escapeHtml(summary)}` : ''}。它们只在本次隔离的 DSH 中作为 <code>--patch</code> 覆盖层生效。</p>
    <details class="raw-fold">
      <summary>查看 patch JSON</summary>
      <pre><code>${escapeHtml(JSON.stringify(patch, null, 2))}</code></pre>
    </details>`
}

function runtimeHtml(status, warning) {
  let kit
  if (!status) kit = '<span class="kit-state warn">preview kit 尚未回报状态</span>'
  else if (!status.ok) kit = '<span class="kit-state error">preview kit 失败</span>'
  else if (status.applied === false) kit = '<span class="kit-state">preview kit 无需 apply</span>'
  else kit = '<span class="kit-state ok">preview kit 已应用</span>'
  const at = status?.at ? ` <span class="muted">· ${escapeHtml(formatTime(status.at))}</span>` : ''
  return `<div class="runtime">
      <div class="runtime-line">${sourceChip('运行时')} ${kit}${at}</div>
      ${status?.message ? `<div class="runtime-message">${escapeHtml(status.message)}</div>` : ''}
      ${status?.error ? `<div class="error-text">${escapeHtml(status.error)}</div>` : ''}
      ${warning ? `<div class="warning-text">${escapeHtml(warning)}</div>` : ''}
    </div>`
}

function runtimeDetails(active) {
  const rows = []
  if (active.runtimeDir) rows.push(['运行时目录', active.runtimeDir])
  if (active.logFile) rows.push(['DSH 日志', active.logFile])
  if (rows.length === 0) return ''
  return `<details class="fold">
      <summary>运行详情与日志路径</summary>
      <dl class="kv">${rows.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd><code>${escapeHtml(value)}</code></dd>`).join('')}</dl>
    </details>`
}

function rootPhase(state) {
  if (!state) return 'idle'
  if (state.error) return 'error'
  if (state.starting || !state.dshUrl) return 'starting'
  return 'ready'
}

function rootModel({ meta, catalog, active, actionError }) {
  const phase = rootPhase(active)
  const activeScenario = catalog.scenarios.find(item => item.id === active?.scenarioId)
  const pluginFact = [{
    name: meta.pluginName,
    version: meta.pluginVersion,
    primary: true,
  }, ...(meta.companionPlugins ?? [])].map(plugin => {
    const manifestChip = plugin.primary
      ? ` ${sourceChip('package.json', { manifest: true, title: '当前分支的插件 manifest：plugins/<name>/package.json' })}`
      : ''
    return `<strong>${escapeHtml(plugin.name)}</strong> <span class="version">${escapeHtml(plugin.version)}</span>${manifestChip}`
  }).join('<br>')
  const current = active
    ? {
        phase,
        scenarioId: active.scenarioId,
        title: activeScenario?.title || active.scenarioId || '未知场景',
        missing: !activeScenario,
        error: active.error,
        startingCopy: '正在准备隔离的 DSH 环境并应用这个场景。首次构建可能需要更久；完成后这里会出现“打开 DSH”。',
        readyNote: '隔离的 DSH 正在运行',
        targets: active.dshUrl
          ? [{ label: '打开 DSH', href: active.dshUrl, primary: true, newTab: true }]
          : [],
        canStop: true,
        extraHtml: phase === 'ready'
          ? `${runtimeHtml(active.status, active.warning)}${runtimeDetails(active)}`
          : '',
      }
    : {
        phase: 'idle',
        idleTitle: '选择一个场景开始',
        idleCopy: '在下面的场景库中点击“激活此场景”。每个场景都在独立的 DSH 环境中运行；切换场景不会刷新这个页面，也不会把你带回页首。',
      }

  return {
    documentTitle: `${meta.pluginName} · DSH Preview`,
    eyebrow: 'DSH Preview',
    localPill: '127.0.0.1 · 本机控制页',
    title: meta.pluginName,
    lede: '用当前分支的插件运行一个隔离的 DSH 预览。只有你显式选中的场景才会启动；其他场景只是这里的 manifest 条目。',
    facts: [
      {
        label: '插件',
        html: pluginFact,
      },
      {
        label: '分支',
        html: `<code>${escapeHtml(meta.branch)}</code> ${sourceChip('git worktree')}`,
      },
      {
        label: 'DSH',
        html: `${escapeHtml(meta.dshVersion)} ${sourceChip('本机 CLI')}`,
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
        detailsSummary: '预期、步骤与 manifest 配置',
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
          {
            label: '配置覆盖',
            source: 'manifest · patch',
            html: patchHtml(scenario.patch),
          },
        ],
      }
    }),
    problems: catalog.problems,
    actionError,
    library: {
      noteHtml: '标题、说明、预期、步骤与 patch 来自当前分支的 <code>scenario.json</code>。未激活的场景只被读取，不会执行。',
      emptyHtml: '当前分支还没有预览场景。场景放在 <code>plugins/&lt;name&gt;/preview/scenarios/&lt;id&gt;/</code>。',
    },
    env: {
      rows: [
        ['worktree', meta.root],
        ['场景库', meta.scenarioRoot],
      ],
      noteHtml: `标注说明：${sourceChip('package.json', { manifest: true })} 是当前分支的插件 manifest；${sourceChip('scenario.json', { manifest: true })} 是当前分支的场景 manifest（每个场景目录一份）；${sourceChip('运行时')} 是 preview runner 在这次运行中产生的状态、地址与日志。`,
    },
    footer: '这个控制页由 preview runner 提供，只监听本机回环地址；它不属于插件的发布包，也不存在于生产环境。',
  }
}

/**
 * A loopback control page for plugin previews. The runner owns every lifecycle
 * decision; the shared control handler renders the catalog and asks the
 * controller to activate, restart or stop one scenario.
 */
export function createPortal({ controller }) {
  const control = createPreviewControl({
    controller,
    view: { phase: rootPhase, model: rootModel },
  })

  const server = createServer((request, response) => {
    control.handle(request, response).then((handled) => {
      if (handled) return
      if (!response.headersSent) {
        response.writeHead(404, {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        })
      }
      response.end('not found')
    }).catch((error) => {
      if (!response.headersSent) {
        response.writeHead(500, {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        })
      }
      response.end(error instanceof Error ? error.stack ?? error.message : String(error))
    })
  })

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
