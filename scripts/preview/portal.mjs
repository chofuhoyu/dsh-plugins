import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, relative } from 'node:path'

const CLIENT_SCRIPT = readFileSync(new URL('./portal-client.js', import.meta.url), 'utf8')
const JSON_BODY_LIMIT = 64 * 1024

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

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Small visible provenance chip. The manifest chips use the accent colour so
 * the reader can tell which text came from the branch's package.json or
 * scenario.json and which came from the runner at runtime.
 */
function sourceChip(label, { manifest = false, title = '' } = {}) {
  const kind = manifest ? ' is-manifest' : ''
  const hint = title ? ` title="${escapeHtml(title)}"` : ''
  return `<span class="source${kind}"${hint}>${escapeHtml(label)}</span>`
}

function stepsHtml(steps) {
  if (!steps?.length) return '<p class="muted">manifest 未填写操作步骤。</p>'
  return `<ol class="steps">${steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>`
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

function scenarioCard(scenario, active, meta) {
  const isCurrent = active?.scenarioId === scenario.id
  const isError = isCurrent && Boolean(active.error)
  const isStarting = isCurrent && Boolean(active.starting) && !isError
  const isReady = isCurrent && !isError && !isStarting && Boolean(active.dshUrl)
  const manifestPath = relative(meta.root, join(scenario.dir, 'scenario.json')).replaceAll('\\', '/')
  const manifestTitle = `当前分支的场景 manifest：${manifestPath}`
  const manifestChip = sourceChip('scenario.json', { manifest: true, title: manifestTitle })

  let badge = ''
  if (isCurrent) {
    badge = isError
      ? '<span class="badge-current is-error">启动失败</span>'
      : '<span class="badge-current">当前场景</span>'
  }

  let actions
  if (isReady) {
    actions = `<a class="button primary small" href="${escapeHtml(active.dshUrl)}" target="_blank" rel="noreferrer" data-primary>打开 DSH <span aria-hidden="true">↗</span></a>
      <button type="button" class="button small" data-action="activate" data-scenario="${escapeHtml(scenario.id)}" data-restart="1">重启</button>`
  } else if (isStarting) {
    actions = `<button type="button" class="button small" disabled><span class="spinner" aria-hidden="true"></span>启动中…</button>`
  } else if (isError) {
    actions = `<button type="button" class="button primary small" data-action="activate" data-scenario="${escapeHtml(scenario.id)}" data-restart="1" data-primary>重试</button>`
  } else {
    actions = `<button type="button" class="button primary small" data-action="activate" data-scenario="${escapeHtml(scenario.id)}" data-primary>激活此场景</button>`
  }

  const description = scenario.description
    ? `<p class="scenario-desc" title="来自 scenario.json · description">${escapeHtml(scenario.description)}</p>`
    : ''
  const detailsOpen = isCurrent && !isError ? ' open' : ''

  return `<article class="scenario${isCurrent ? ' is-active' : ''}" data-scenario="${escapeHtml(scenario.id)}">
    <div class="scenario-top">
      <div class="scenario-heading">
        <h3><span title="来自 scenario.json · title">${escapeHtml(scenario.title)}</span> ${badge}</h3>
        <div class="scenario-meta">
          <code>${escapeHtml(scenario.id)}</code>
          ${manifestChip}
        </div>
      </div>
      <div class="scenario-actions">${actions}</div>
    </div>
    ${description}
    <details class="scenario-details" data-details="${escapeHtml(scenario.id)}"${detailsOpen}>
      <summary>预期、步骤与 manifest 配置 ${manifestChip}</summary>
      <div class="scenario-details-body">
        <div class="field">
          <h4>预期 <span class="field-source">manifest · expect</span></h4>
          ${scenario.expect ? `<p>${escapeHtml(scenario.expect)}</p>` : '<p class="muted">manifest 未填写预期结果。</p>'}
        </div>
        <div class="field">
          <h4>操作步骤 <span class="field-source">manifest · steps</span></h4>
          ${stepsHtml(scenario.steps)}
        </div>
        <div class="field">
          <h4>配置覆盖 <span class="field-source">manifest · patch</span></h4>
          ${patchHtml(scenario.patch)}
        </div>
      </div>
    </details>
  </article>`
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

function currentHtml({ active, activeScenario, status, warning }) {
  if (!active) {
    return `<div class="current-head">
        <span class="eyebrow">当前预览</span>
        <span class="status-chip idle">未启动</span>
      </div>
      <h2 id="current-title" tabindex="-1" data-focus>选择一个场景开始</h2>
      <p class="current-copy">在下面的场景库中点击“激活此场景”。每个场景都在独立的 DSH 环境中运行；切换场景不会刷新这个页面，也不会把你带回页首。</p>`
  }

  const id = String(active.scenarioId ?? '')
  const title = activeScenario?.title || id || '未知场景'
  const missing = activeScenario ? '' : ' <span class="muted">· 不在当前场景库中</span>'

  if (active.error) {
    return `<div class="current-head">
        <span class="eyebrow">当前预览</span>
        <span class="status-chip error">启动失败</span>
      </div>
      <h2 id="current-title" tabindex="-1" data-focus>${escapeHtml(title)}</h2>
      <p class="current-sub"><code>${escapeHtml(id)}</code>${missing}</p>
      <p class="error-text">${escapeHtml(active.error)}</p>
      <div class="current-actions">
        <button type="button" class="button primary" data-action="activate" data-scenario="${escapeHtml(id)}" data-restart="1" data-primary>重试</button>
      </div>`
  }

  if (active.starting || !active.dshUrl) {
    return `<div class="current-head">
        <span class="eyebrow">当前预览</span>
        <span class="status-chip busy"><span class="spinner" aria-hidden="true"></span>正在启动</span>
      </div>
      <h2 id="current-title" tabindex="-1" data-focus>${escapeHtml(title)}</h2>
      <p class="current-sub"><code>${escapeHtml(id)}</code>${missing}</p>
      <p class="current-copy">正在准备隔离的 DSH 环境并应用这个场景。首次构建可能需要更久；完成后这里会出现“打开 DSH”。</p>`
  }

  return `<div class="current-head">
      <span class="eyebrow">当前预览</span>
      <span class="status-chip ok"><span class="dot" aria-hidden="true"></span>已就绪</span>
    </div>
    <h2 id="current-title" tabindex="-1" data-focus>${escapeHtml(title)}</h2>
    <p class="current-sub"><code>${escapeHtml(id)}</code>${missing} <span class="muted">· 隔离的 DSH 正在运行</span></p>
    <div class="current-actions">
      <a class="button primary" href="${escapeHtml(active.dshUrl)}" target="_blank" rel="noreferrer" data-primary>打开 DSH <span aria-hidden="true">↗</span></a>
      <button type="button" class="button" data-action="activate" data-scenario="${escapeHtml(id)}" data-restart="1">重启场景</button>
      <button type="button" class="button ghost" data-action="stop">关闭预览</button>
    </div>
    ${runtimeHtml(status, warning)}
    ${runtimeDetails(active)}`
}

function problemsHtml(problems) {
  if (!problems.length) return ''
  return `<div class="alert error">
      <strong>有 ${problems.length} 个场景 manifest 无效</strong>
      <ul>${problems.map(item => `<li><code>${escapeHtml(item.id)}</code>：${escapeHtml(item.message)}</li>`).join('')}</ul>
    </div>`
}

function page({ meta, catalog, active, status, warning, actionError = '' }) {
  const scenarios = catalog.scenarios
  const activeScenario = scenarios.find(item => item.id === active?.scenarioId)
  const problems = catalog.problems
  const results = scenarios.map(item => scenarioCard(item, active, meta)).join('')
  const empty = scenarios.length === 0
    ? '<p class="empty">当前分支还没有预览场景。场景放在 <code>plugins/&lt;name&gt;/preview/scenarios/&lt;id&gt;/</code>。</p>'
    : ''
  const pageError = actionError
    ? `<div id="page-error" class="page-error" role="alert">${escapeHtml(actionError)}</div>`
    : '<div id="page-error" class="page-error" role="alert" hidden></div>'

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(meta.pluginName)} · DSH Preview</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f2efe6; --card: #fffdf7; --card-2: #f7f4ea; --ink: #211f1a; --muted: #6b6559; --faint: #8c8578;
      --line: #dcd5c5; --line-strong: #c7bfad; --accent: #1f6a54; --accent-ink: #ffffff; --accent-soft: #e2efe8;
      --accent-line: #a6cab9; --warn: #8a5a12; --warn-soft: #f5ebd5; --danger: #a33a31; --danger-soft: #f8e5e1;
      --shadow: 0 1px 2px rgba(45, 38, 20, .05), 0 12px 32px -24px rgba(45, 38, 20, .35);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #131410; --card: #1d1f1a; --card-2: #252821; --ink: #f1eee4; --muted: #b4ae9f; --faint: #8f8a7d;
        --line: #32362c; --line-strong: #444a3c; --accent: #8bcbb3; --accent-ink: #10221a; --accent-soft: #1c332a;
        --accent-line: #3e6755; --warn: #e2b56c; --warn-soft: #3a2f1a; --danger: #ff9c92; --danger-soft: #3d2320;
        --shadow: 0 1px 2px rgba(0, 0, 0, .3), 0 14px 36px -24px rgba(0, 0, 0, .8);
      }
    }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    html { -webkit-text-size-adjust: 100%; }
    body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.6 ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
    .page { max-width: 900px; margin: 0 auto; padding: 40px 24px 72px; }
    .masthead-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
    .eyebrow { font-size: 12px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: var(--accent); }
    .local-pill { font-size: 12px; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 2px 10px; white-space: nowrap; }
    h1 { margin: 0; font-size: clamp(26px, 4vw, 34px); line-height: 1.15; letter-spacing: -.02em; }
    .lede { margin: 10px 0 0; max-width: 64ch; color: var(--muted); }
    .facts { display: flex; flex-wrap: wrap; gap: 8px 10px; margin: 18px 0 0; padding: 0; }
    .fact { display: flex; align-items: center; gap: 6px; margin: 0; background: var(--card); border: 1px solid var(--line); border-radius: 999px; padding: 5px 12px; font-size: 13px; min-width: 0; }
    .fact dt { color: var(--muted); }
    .fact dd { margin: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
    .fact .version { color: var(--muted); }
    .source { display: inline-flex; align-items: center; border: 1px solid var(--line-strong); border-radius: 999px; padding: 1px 7px; font-size: 11px; line-height: 1.45; color: var(--muted); white-space: nowrap; font-weight: 500; }
    .source.is-manifest { color: var(--accent); border-color: var(--accent-line); background: var(--accent-soft); }
    .panel { background: var(--card); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow); }
    .current { margin-top: 28px; padding: 22px 24px 24px; }
    .current-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
    .status-chip { display: inline-flex; align-items: center; gap: 7px; border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 600; white-space: nowrap; }
    .status-chip.idle { background: var(--card-2); color: var(--muted); }
    .status-chip.ok { background: var(--accent-soft); color: var(--accent); }
    .status-chip.busy { background: var(--warn-soft); color: var(--warn); }
    .status-chip.error { background: var(--danger-soft); color: var(--danger); }
    .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
    #current h2 { margin: 0 0 4px; font-size: 22px; line-height: 1.3; letter-spacing: -.01em; overflow-wrap: anywhere; }
    #current h2:focus { outline: none; }
    #current h2:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 4px; }
    .current-sub { margin: 0 0 6px; color: var(--muted); font-size: 13px; }
    .current-copy { margin: 0; color: var(--muted); max-width: 66ch; }
    .current-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
    .button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 38px; padding: 8px 15px; border-radius: 10px; border: 1px solid var(--line-strong); background: var(--card-2); color: var(--ink); font: inherit; font-size: 14px; font-weight: 600; line-height: 1.3; text-decoration: none; cursor: pointer; transition: background .15s ease, border-color .15s ease, transform .15s ease; }
    .button:hover { border-color: var(--accent); }
    .button:active { transform: translateY(1px); }
    .button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
    .button.ghost { background: transparent; border-color: transparent; color: var(--muted); }
    .button.ghost:hover { color: var(--ink); border-color: var(--line); }
    .button.small { min-height: 34px; padding: 5px 12px; font-size: 13px; }
    .button:focus-visible, summary:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .button[disabled] { opacity: .55; cursor: default; transform: none; }
    .spinner { display: inline-block; width: 12px; height: 12px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin .8s linear infinite; flex: none; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .runtime { margin-top: 18px; padding-top: 14px; border-top: 1px dashed var(--line); display: grid; gap: 5px; font-size: 13px; color: var(--muted); }
    .runtime-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
    .runtime-message { overflow-wrap: anywhere; }
    .kit-state.ok { color: var(--accent); font-weight: 600; }
    .kit-state.warn { color: var(--warn); font-weight: 600; }
    .kit-state.error { color: var(--danger); font-weight: 600; }
    .muted { color: var(--muted); }
    .error-text { margin: 8px 0 0; color: var(--danger); white-space: pre-wrap; overflow-wrap: anywhere; }
    .warning-text { margin: 8px 0 0; color: var(--warn); white-space: pre-wrap; overflow-wrap: anywhere; }
    .fold { margin-top: 12px; border-top: 1px dashed var(--line); padding-top: 10px; }
    .fold > summary, .env > summary { cursor: pointer; color: var(--muted); font-size: 13px; font-weight: 600; list-style: none; }
    .fold > summary::-webkit-details-marker, .env > summary::-webkit-details-marker, .scenario-details > summary::-webkit-details-marker, .raw-fold > summary::-webkit-details-marker { display: none; }
    .fold > summary::before, .env > summary::before, .scenario-details > summary::before, .raw-fold > summary::before { content: "＋"; display: inline-block; width: 1.25em; color: var(--accent); font-weight: 700; }
    .fold[open] > summary::before, .env[open] > summary::before, .scenario-details[open] > summary::before, .raw-fold[open] > summary::before { content: "－"; }
    .kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 14px; margin: 10px 0 0; font-size: 13px; }
    .kv dt { color: var(--muted); }
    .kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; font-size: .92em; }
    .scenario-meta code, .current-sub code, .kv code { overflow-wrap: anywhere; }
    .library { margin-top: 20px; padding: 22px 24px 10px; }
    .library-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 6px; }
    .library-head h2 { margin: 0; font-size: 18px; }
    .library-note { margin: 4px 0 0; color: var(--muted); font-size: 13px; max-width: 66ch; }
    .count { flex: none; font-size: 12px; color: var(--muted); background: var(--card-2); border: 1px solid var(--line); border-radius: 999px; padding: 2px 10px; white-space: nowrap; }
    .scenario { border-top: 1px solid var(--line); padding: 18px 0; }
    .scenario:first-child { border-top: 0; }
    .scenario:last-child { padding-bottom: 12px; }
    .scenario.is-active { margin: 0 -16px; padding: 18px 16px; border-radius: 12px; border-top-color: transparent; background: var(--accent-soft); }
    .scenario.is-active + .scenario { border-top-color: transparent; }
    .scenario.is-pending { opacity: .72; }
    .scenario-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
    .scenario-heading { min-width: 0; }
    .scenario h3 { margin: 0; font-size: 16px; line-height: 1.45; overflow-wrap: anywhere; }
    .scenario-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; font-size: 12px; color: var(--muted); }
    .badge-current { display: inline-block; margin-left: 4px; border-radius: 999px; padding: 1px 8px; background: var(--accent); color: var(--accent-ink); font-size: 11px; font-weight: 700; line-height: 1.6; vertical-align: 2px; white-space: nowrap; }
    .badge-current.is-error { background: var(--danger); color: #fff; }
    .scenario-desc { margin: 8px 0 0; color: var(--muted); font-size: 14px; max-width: 70ch; overflow-wrap: anywhere; }
    .scenario-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; flex: none; }
    .scenario-details { margin-top: 10px; }
    .scenario-details > summary { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; width: fit-content; max-width: 100%; cursor: pointer; font-size: 13px; color: var(--muted); font-weight: 600; list-style: none; }
    .scenario-details-body { margin-top: 10px; padding: 14px 16px; background: var(--card-2); border: 1px solid var(--line); border-radius: 12px; display: grid; gap: 14px; }
    .field h4 { margin: 0 0 4px; font-size: 12px; font-weight: 600; letter-spacing: .02em; color: var(--muted); display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .field p { margin: 0; overflow-wrap: anywhere; }
    .field-source { font-size: 11px; font-weight: 500; color: var(--accent); background: var(--accent-soft); border: 1px solid var(--accent-line); border-radius: 999px; padding: 0 7px; line-height: 1.6; }
    .steps { margin: 0; padding-left: 1.4em; }
    .steps li { overflow-wrap: anywhere; }
    .steps li + li { margin-top: 2px; }
    .raw-fold { margin-top: 8px; }
    .raw-fold > summary { display: inline-flex; align-items: center; cursor: pointer; color: var(--muted); font-size: 12px; font-weight: 600; list-style: none; }
    pre { margin: 8px 0 0; padding: 12px 14px; max-height: 320px; overflow: auto; border-radius: 10px; border: 1px solid var(--line); background: var(--card); font-size: 12px; line-height: 1.55; }
    .alert { border-radius: 12px; padding: 12px 14px; border: 1px solid var(--line); background: var(--card-2); margin-top: 14px; font-size: 14px; }
    .alert.error, .page-error { border-color: var(--danger); background: var(--danger-soft); color: var(--danger); }
    .alert ul { margin: 6px 0 0; padding-left: 1.3em; }
    .page-error { border: 1px solid var(--danger); border-radius: 12px; padding: 12px 14px; margin-top: 20px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .empty { color: var(--muted); margin: 12px 0 18px; }
    .env { margin-top: 20px; padding: 16px 24px; }
    .env > summary::before { width: auto; margin-right: 6px; }
    .env[open] > summary { margin-bottom: 4px; }
    .env-body { display: grid; gap: 10px; font-size: 13px; color: var(--muted); }
    .env-body p { margin: 0; max-width: 78ch; }
    .page-footer { margin-top: 24px; font-size: 12px; color: var(--faint); }
    .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
    @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } .button { transition: none; } }
    @media (max-width: 620px) {
      .page { padding: 26px 14px 48px; }
      .current, .library { padding-left: 16px; padding-right: 16px; }
      .env { padding-left: 16px; padding-right: 16px; }
      .scenario-top { flex-direction: column; gap: 10px; }
      .scenario-actions { justify-content: flex-start; }
      .scenario.is-active { margin: 0 -8px; padding-left: 8px; padding-right: 8px; }
      .library-head { flex-direction: column; gap: 6px; }
      .kv { grid-template-columns: minmax(0, 1fr); gap: 0; }
      .kv dd { margin-bottom: 8px; }
    }
  </style>
</head>
<body>
<main class="page">
  <header class="masthead">
    <div class="masthead-top">
      <span class="eyebrow">DSH Preview</span>
      <span class="local-pill">127.0.0.1 · 本机控制页</span>
    </div>
    <h1>${escapeHtml(meta.pluginName)}</h1>
    <p class="lede">用当前分支的插件运行一个隔离的 DSH 预览。只有你显式选中的场景才会启动；其他场景只是这里的 manifest 条目。</p>
    <dl class="facts">
      <div class="fact"><dt>插件</dt><dd><strong>${escapeHtml(meta.pluginName)}</strong> <span class="version">${escapeHtml(meta.pluginVersion)}</span> ${sourceChip('package.json', { manifest: true, title: '当前分支的插件 manifest：plugins/<name>/package.json' })}</dd></div>
      <div class="fact"><dt>分支</dt><dd><code>${escapeHtml(meta.branch)}</code> ${sourceChip('git worktree')}</dd></div>
      <div class="fact"><dt>DSH</dt><dd>${escapeHtml(meta.dshVersion)} ${sourceChip('本机 CLI')}</dd></div>
    </dl>
  </header>

  ${pageError}
  <noscript><p class="page-error">这个控制页需要 JavaScript 才能就地切换场景；也可以直接打开 <code>/__preview?scenario=&lt;id&gt;</code>。</p></noscript>

  <section id="current" class="panel current" aria-labelledby="current-title">
    ${currentHtml({ active, activeScenario, status, warning })}
  </section>

  <section class="panel library" aria-labelledby="library-title">
    <div class="library-head">
      <div>
        <h2 id="library-title">场景库</h2>
        <p class="library-note">标题、说明、预期、步骤与 patch 来自当前分支的 <code>scenario.json</code>。未激活的场景只被读取，不会执行。</p>
      </div>
      <span class="count">${scenarios.length} 个场景</span>
    </div>
    <div id="scenarios">${results}${empty}</div>
    <div id="library-problems">${problemsHtml(problems)}</div>
  </section>

  <details class="panel env">
    <summary>环境、路径与来源标注</summary>
    <div class="env-body">
      <dl class="kv">
        <dt>worktree</dt><dd><code>${escapeHtml(meta.root)}</code></dd>
        <dt>场景库</dt><dd><code>${escapeHtml(meta.scenarioRoot)}</code></dd>
      </dl>
      <p>标注说明：${sourceChip('package.json', { manifest: true })} 是当前分支的插件 manifest；${sourceChip('scenario.json', { manifest: true })} 是当前分支的场景 manifest（每个场景目录一份）；${sourceChip('运行时')} 是 preview runner 在这次运行中产生的状态、地址与日志。</p>
    </div>
  </details>

  <footer class="page-footer">这个控制页由 preview runner 提供，只监听本机回环地址；它不属于插件的发布包，也不存在于生产环境。</footer>
</main>
<div id="announcer" class="sr-only" aria-live="polite" aria-atomic="true"></div>
<script>${CLIENT_SCRIPT}</script>
</body>
</html>`
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = ''
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      if (settled) return
      size += Buffer.byteLength(chunk)
      if (size > JSON_BODY_LIMIT) {
        fail(new Error('request body is too large'))
        return
      }
      body += chunk
    })
    request.on('end', () => {
      if (settled) return
      try {
        const value = body.trim() === '' ? {} : JSON.parse(body)
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          throw new Error('request body must be a JSON object')
        }
        settled = true
        resolve(value)
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)))
      }
    })
    request.on('error', fail)
  })
}

function sendJson(response, status, value) {
  if (response.headersSent) return
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end(`${JSON.stringify(value)}\n`)
}

function sendText(response, status, value, extraHeaders = {}) {
  if (response.headersSent) return
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  response.end(value)
}

function isSameOrigin(request) {
  const origin = request.headers.origin
  if (!origin) return true
  try { return new URL(origin).host === request.headers.host } catch { return false }
}

/**
 * A loopback control page. The runner owns every lifecycle decision; the page
 * only renders the catalog and asks the controller to activate, restart or
 * stop one scenario. Switching happens with fetch so the page keeps its scroll
 * position and never reloads the whole document.
 */
export function createPortal({ controller }) {
  let queue = Promise.resolve()
  const inflight = new Map()

  const enqueue = (task) => {
    const run = queue.then(task)
    queue = run.catch(() => {})
    return run
  }

  const activate = (id, restart) => {
    if (!restart && inflight.has(id)) return inflight.get(id)
    const promise = enqueue(() => controller.activate(id, { restart }))
    inflight.set(id, promise)
    promise.finally(() => {
      if (inflight.get(id) === promise) inflight.delete(id)
    }).catch(() => {})
    return promise
  }

  const stop = () => enqueue(() => controller.stop())

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (!response.headersSent) {
        response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      }
      response.end(error instanceof Error ? error.stack ?? error.message : String(error))
    })
  })

  const activeSummary = (state) => state
    ? {
        scenarioId: state.scenarioId,
        status: state.error ? 'error' : state.starting || !state.dshUrl ? 'starting' : 'ready',
      }
    : null

  async function handleAction(request, response, action) {
    if (!isSameOrigin(request)) {
      sendJson(response, 403, { ok: false, error: 'cross-origin requests are not allowed' })
      return
    }
    const contentType = String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
    if (contentType !== 'application/json') {
      sendJson(response, 415, { ok: false, error: 'content-type must be application/json' })
      return
    }
    let payload
    try {
      payload = await readJsonBody(request)
    } catch (error) {
      sendJson(response, 400, { ok: false, error: messageOf(error) })
      return
    }

    let actionError = ''
    let focusId = ''
    if (action === 'stop') {
      try { await stop() } catch (error) { actionError = messageOf(error) }
    } else {
      const id = typeof payload.scenario === 'string' ? payload.scenario : ''
      if (!id) {
        sendJson(response, 400, { ok: false, error: 'scenario must be a non-empty string' })
        return
      }
      focusId = id
      try {
        await activate(id, payload.restart === true)
      } catch (error) {
        actionError = messageOf(error)
      }
      const after = controller.getActive()
      if (after?.scenarioId === id && after.error) actionError = ''
    }

    const state = controller.getActive()
    const catalog = controller.scan()
    const scenario = focusId ? catalog.scenarios.find(item => item.id === focusId) : undefined
    const html = page({
      meta: controller.meta(),
      catalog,
      active: state,
      status: state?.status,
      warning: state?.warning,
      actionError,
    })
    sendJson(response, 200, {
      ok: !actionError && !state?.error,
      error: actionError || state?.error || null,
      active: activeSummary(state),
      title: scenario?.title || state?.scenarioId || '',
      html,
    })
  }

  async function handle(request, response) {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')

    if (url.pathname === '/__preview/activate' || url.pathname === '/__preview/stop') {
      if (request.method !== 'POST') {
        sendJson(response, 405, { ok: false, error: 'method not allowed' })
        return
      }
      await handleAction(request, response, url.pathname.endsWith('/stop') ? 'stop' : 'activate')
      return
    }

    if (url.pathname !== '/__preview') {
      sendText(response, 404, 'not found')
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendText(response, 405, 'method not allowed', { allow: 'GET, HEAD' })
      return
    }

    const id = (url.searchParams.get('scenario') || '').trim()
    const restart = url.searchParams.get('restart') === '1'
    let actionError = ''

    if (id) {
      const active = controller.getActive()
      const same = active?.scenarioId === id
      const ready = same && !active.error && !active.starting && Boolean(active.dshUrl) && !restart
      if (!ready) {
        try {
          await activate(id, restart)
          response.writeHead(303, {
            location: `/__preview?scenario=${encodeURIComponent(id)}`,
            'cache-control': 'no-store',
          })
          response.end()
          return
        } catch (error) {
          actionError = messageOf(error)
          const after = controller.getActive()
          if (after?.scenarioId === id && after.error) actionError = ''
        }
      }
    }

    const state = controller.getActive()
    const html = page({
      meta: controller.meta(),
      catalog: controller.scan(),
      active: state,
      status: state?.status,
      warning: state?.warning,
      actionError,
    })
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    })
    if (request.method === 'HEAD') {
      response.end()
      return
    }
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
