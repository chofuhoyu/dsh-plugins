import { readFileSync } from 'node:fs'

const CLIENT_SCRIPT = readFileSync(new URL('./client.js', import.meta.url), 'utf8')

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * Small visible provenance chip. The manifest chips use the accent colour so
 * the reader can tell which text came from the branch's package.json or
 * scenario.json and which came from the preview runtime.
 */
export function sourceChip(label, { manifest = false, title = '' } = {}) {
  const kind = manifest ? ' is-manifest' : ''
  const hint = title ? ` title="${escapeHtml(title)}"` : ''
  return `<span class="source${kind}"${hint}>${escapeHtml(label)}</span>`
}

export function stepsHtml(steps) {
  if (!steps?.length) return '<p class="muted">manifest 未填写操作步骤。</p>'
  return `<ol class="steps">${steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>`
}

function targetLink(target, { small = false } = {}) {
  const classes = ['button', small ? 'small' : '', target.primary ? 'primary' : '']
    .filter(Boolean)
    .join(' ')
  const attrs = []
  if (target.primary) attrs.push('data-primary')
  if (target.newTab) attrs.push('target="_blank" rel="noreferrer"')
  const arrows = target.newTab ? ' <span aria-hidden="true">↗</span>' : ''
  return `<a class="${classes}" href="${escapeHtml(target.href)}"${attrs.length ? ` ${attrs.join(' ')}` : ''}>${escapeHtml(target.label)}${arrows}</a>`
}

function actionButton({ label, scenarioId, restart = false, primary = false, small = false }) {
  const classes = ['button', small ? 'small' : '', primary ? 'primary' : '']
    .filter(Boolean)
    .join(' ')
  const attrs = [
    `data-action="activate"`,
    `data-scenario="${escapeHtml(scenarioId)}"`,
  ]
  if (restart) attrs.push('data-restart="1"')
  if (primary) attrs.push('data-primary')
  return `<button type="button" class="${classes}" ${attrs.join(' ')}>${escapeHtml(label)}</button>`
}

function scenarioCard(scenario, current) {
  const isCurrent = current.phase !== 'idle' && current.scenarioId === scenario.id
  const isError = isCurrent && current.phase === 'error'
  const isStarting = isCurrent && current.phase === 'starting'
  const isReady = isCurrent && current.phase === 'ready'
  const manifestChip = sourceChip('scenario.json', {
    manifest: true,
    title: scenario.manifestTitle,
  })

  let badge = ''
  if (isCurrent) {
    badge = isError
      ? '<span class="badge-current is-error">启动失败</span>'
      : '<span class="badge-current">当前场景</span>'
  }

  let actions
  if (isReady) {
    actions = [
      ...current.targets.map(target => targetLink(target, { small: true })),
      actionButton({ label: '重启', scenarioId: scenario.id, restart: true, small: true }),
    ].join('')
  } else if (isStarting) {
    actions = '<button type="button" class="button small" disabled><span class="spinner" aria-hidden="true"></span>启动中…</button>'
  } else if (isError) {
    actions = actionButton({
      label: '重试',
      scenarioId: scenario.id,
      restart: true,
      primary: true,
      small: true,
    })
  } else {
    actions = actionButton({
      label: '激活此场景',
      scenarioId: scenario.id,
      primary: true,
      small: true,
    })
  }

  const description = scenario.description
    ? `<p class="scenario-desc" title="来自 scenario.json · description">${escapeHtml(scenario.description)}</p>`
    : ''
  const detailsOpen = isCurrent && !isError ? ' open' : ''
  const sections = (scenario.sections ?? []).map(section => `<div class="field">
          <h4>${escapeHtml(section.label)} <span class="field-source">${escapeHtml(section.source)}</span></h4>
          ${section.html}
        </div>`).join('')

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
      <summary>${escapeHtml(scenario.detailsSummary ?? '预期、步骤与 manifest 配置')} ${manifestChip}</summary>
      <div class="scenario-details-body">
        ${sections}
      </div>
    </details>
  </article>`
}

function currentHtml(current) {
  if (current.phase === 'idle') {
    return `<div class="current-head">
        <span class="eyebrow">当前预览</span>
        <span class="status-chip idle">未启动</span>
      </div>
      <h2 id="current-title" tabindex="-1" data-focus>${escapeHtml(current.idleTitle || '选择一个场景开始')}</h2>
      <p class="current-copy">${escapeHtml(current.idleCopy || '')}</p>`
  }

  const id = String(current.scenarioId ?? '')
  const title = current.title || id || '未知场景'
  const missing = current.missing ? ' <span class="muted">· 不在当前场景库中</span>' : ''

  if (current.phase === 'error') {
    return `<div class="current-head">
        <span class="eyebrow">当前预览</span>
        <span class="status-chip error">启动失败</span>
      </div>
      <h2 id="current-title" tabindex="-1" data-focus>${escapeHtml(title)}</h2>
      <p class="current-sub"><code>${escapeHtml(id)}</code>${missing}</p>
      <p class="error-text">${escapeHtml(current.error)}</p>
      <div class="current-actions">
        ${actionButton({
          label: '重试',
          scenarioId: id,
          restart: true,
          primary: true,
        })}
      </div>`
  }

  if (current.phase === 'starting') {
    return `<div class="current-head">
        <span class="eyebrow">当前预览</span>
        <span class="status-chip busy"><span class="spinner" aria-hidden="true"></span>正在启动</span>
      </div>
      <h2 id="current-title" tabindex="-1" data-focus>${escapeHtml(title)}</h2>
      <p class="current-sub"><code>${escapeHtml(id)}</code>${missing}</p>
      <p class="current-copy">${escapeHtml(current.startingCopy || '正在准备隔离的预览环境并应用这个场景。')}</p>`
  }

  const targets = current.targets.map(target => targetLink(target)).join('')
  const restart = actionButton({
    label: '重启场景',
    scenarioId: id,
    restart: true,
  })
  const stop = current.canStop === false
    ? ''
    : '<button type="button" class="button ghost" data-action="stop">关闭预览</button>'
  const readyNote = current.readyNote
    ? ` <span class="muted">· ${escapeHtml(current.readyNote)}</span>`
    : ''

  return `<div class="current-head">
      <span class="eyebrow">当前预览</span>
      <span class="status-chip ok"><span class="dot" aria-hidden="true"></span>已就绪</span>
    </div>
    <h2 id="current-title" tabindex="-1" data-focus>${escapeHtml(title)}</h2>
    <p class="current-sub"><code>${escapeHtml(id)}</code>${missing}${readyNote}</p>
    <div class="current-actions">
      ${targets}
      ${restart}
      ${stop}
    </div>
    ${current.extraHtml || ''}`
}

function problemsHtml(problems) {
  if (!problems.length) return ''
  return `<div class="alert error">
      <strong>有 ${problems.length} 个场景 manifest 无效</strong>
      <ul>${problems.map(item => `<li><code>${escapeHtml(item.id)}</code>：${escapeHtml(item.message)}</li>`).join('')}</ul>
    </div>`
}

/**
 * Render the shared scenario control page. The preview that owns the page
 * supplies product-specific metadata and scenario content; layout, actions and
 * browser-side switching stay identical across previews.
 */
export function renderPreviewControlPage(model) {
  const current = model.current
  const scenarios = model.scenarios
  const problems = model.problems
  const facts = model.facts ?? []
  const empty = scenarios.length === 0 ? (model.library.emptyHtml || '') : ''
  const pageError = model.actionError
    ? `<div id="page-error" class="page-error" role="alert">${escapeHtml(model.actionError)}</div>`
    : '<div id="page-error" class="page-error" role="alert" hidden></div>'
  const env = model.env
    ? `<details class="panel env">
    <summary>环境、路径与来源标注</summary>
    <div class="env-body">
      <dl class="kv">${model.env.rows.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd><code>${escapeHtml(value)}</code></dd>`).join('')}</dl>
      <p>${model.env.noteHtml}</p>
    </div>
  </details>`
    : ''

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(model.documentTitle)}</title>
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
      <span class="eyebrow">${escapeHtml(model.eyebrow)}</span>
      <span class="local-pill">${escapeHtml(model.localPill || '127.0.0.1 · 本机控制页')}</span>
    </div>
    <h1>${escapeHtml(model.title)}</h1>
    <p class="lede">${escapeHtml(model.lede)}</p>
    <dl class="facts">
      ${facts.map(fact => `<div class="fact"><dt>${escapeHtml(fact.label)}</dt><dd>${fact.html}</dd></div>`).join('')}
    </dl>
  </header>

  ${pageError}
  <noscript><p class="page-error">这个控制页需要 JavaScript 才能就地切换场景；也可以直接打开 <code>/__preview?scenario=&lt;id&gt;</code>。</p></noscript>

  <section id="current" class="panel current" aria-labelledby="current-title">
    ${currentHtml(current)}
  </section>

  <section class="panel library" aria-labelledby="library-title">
    <div class="library-head">
      <div>
        <h2 id="library-title">场景库</h2>
        <p class="library-note">${model.library.noteHtml}</p>
      </div>
      <span class="count">${scenarios.length} 个场景</span>
    </div>
    <div id="scenarios">${scenarios.map(scenario => scenarioCard(scenario, current)).join('')}${empty}</div>
    <div id="library-problems">${problemsHtml(problems)}</div>
  </section>

  ${env}

  <footer class="page-footer">${escapeHtml(model.footer)}</footer>
</main>
<div id="announcer" class="sr-only" aria-live="polite" aria-atomic="true"></div>
<script>${CLIENT_SCRIPT}</script>
</body>
</html>`
}
