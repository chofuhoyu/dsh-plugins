/**
 * Static checks for the hand-written dsh-notify client bundle:
 *
 * - the bundle parses and registers its settings page and icon;
 * - every literal `t('key')` used by the page exists in both dictionaries;
 * - the page's variable list matches the Hub's semantic template variables;
 * - every variable has a label, description and example in both dictionaries,
 *   and the examples match the Host's own sample composition.
 *
 * Run with `node scripts/check-client.mjs`.
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const CLIENT_PATH = fileURLToPath(new URL('../client.js', import.meta.url))
const MESSAGES_URL = new URL('../host/messages.js', import.meta.url)

const reactStub = {
  Fragment: Symbol('Fragment'),
  createElement() {},
  useCallback: value => value,
  useEffect() {},
  useId: () => 'notify-stub-id',
  useLayoutEffect() {},
  useRef: () => ({ current: null }),
  useState: value => [value, () => {}],
}

let plugin
const registered = []
const dictionaries = {}
globalThis.window = {
  __ModuleLoader__: {
    load(registration) {
      plugin = registration.factory(requested => (requested === 'react' ? reactStub : undefined))
    },
  },
}
globalThis.fetch = async () => ({
  ok: true,
  status: 200,
  json: async () => ({ ok: true, status: { channels: [] } }),
})

await import(new URL('../client.js', import.meta.url))
if (plugin === undefined) throw new Error('client bundle did not register a factory')

const ctx = {
  effect(callback) {
    const dispose = callback()
    return typeof dispose === 'function' ? dispose : () => {}
  },
  slots: {
    inject(_name, callback) {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    register(options, component) {
      registered.push({ options, component })
      return () => {}
    },
  },
  locale: {
    bind: () => key => key,
    register(namespace, dicts) {
      dictionaries[namespace] = dicts
      return () => {}
    },
  },
}

plugin.apply(ctx)

const namespace = 'notify'
const dicts = dictionaries[namespace]
if (dicts === undefined) throw new Error('client registered no notify locale dictionaries')
const languages = Object.keys(dicts)
if (languages.length < 2) throw new Error(`expected at least two languages, got ${languages.join(', ')}`)

// Treat source text the same on Windows even if the checkout still uses CRLF.
const fullSource = (await readFile(CLIENT_PATH, 'utf8')).replace(/\r\n/g, '\n')
const localMarker = '    // Local notification channel component.'
const localStart = fullSource.indexOf(localMarker)
if (localStart < 0) throw new Error('client does not contain the local notification component')
const localEnd = fullSource.indexOf('    /**\n     * Mount the single notification settings page', localStart)
if (localEnd < 0) throw new Error('client does not end the local notification component')
const source = fullSource.slice(0, localStart) + fullSource.slice(localEnd)
const literalKeys = new Set()
for (const match of source.matchAll(/\bt\('([^']+)'\)/g)) literalKeys.add(match[1])

const problems = []
for (const key of literalKeys) {
  for (const language of languages) {
    if (!(key in dicts[language])) problems.push(`${language}:${key} is missing`)
  }
}
// Template-built keys (the event matrix, status counters, blocked reasons).
for (const kind of ['approval', 'review', 'escalation', 'question', 'idle', 'error', 'test']) {
  for (const language of languages) {
    if (!(`kind.${kind}` in dicts[language])) problems.push(`${language}:kind.${kind} is missing`)
  }
}
for (const kind of ['approval', 'review', 'escalation', 'question', 'idle', 'error']) {
  for (const suffix of ['', 'Desc']) {
    for (const language of languages) {
      if (!(`trigger.${kind}${suffix}` in dicts[language])) problems.push(`${language}:trigger.${kind}${suffix} is missing`)
    }
  }
}
for (const key of ['raised', 'delivered', 'partial', 'failed', 'blocked']) {
  for (const language of languages) {
    if (!(`hub.records.${key}` in dicts[language])) problems.push(`${language}:hub.records.${key} is missing`)
  }
}
for (const reason of ['disabled', 'subagent', 'no-channel', 'route-disabled', 'duplicate', 'disposed', 'rate-limited', 'no-device-key', 'pending-request', 'goal-active', 'turn-open', 'input-queued', 'duplicate-turn']) {
  for (const language of languages) {
    if (!(`hub.reason.${reason}` in dicts[language])) problems.push(`${language}:hub.reason.${reason} is missing`)
  }
}

const { TEMPLATE_VARIABLES, describeNotification, renderBarkText, sampleVars } = await import(MESSAGES_URL.href)
const listMatch = source.match(/const VARIABLES = \[([\s\S]*?)\]/)
const pageVariables = listMatch === null
  ? []
  : [...listMatch[1].matchAll(/'([A-Za-z0-9_]+)'/g)].map(match => match[1])
if (pageVariables.join(',') !== TEMPLATE_VARIABLES.join(',')) {
  problems.push(`page variables do not match the Host: ${pageVariables.join(', ')}`)
}
for (const name of TEMPLATE_VARIABLES) {
  for (const language of languages) {
    for (const suffix of ['', 'Desc', 'Example']) {
      const key = `var.${name}${suffix}`
      const value = dicts[language][key]
      if (typeof value !== 'string' || value === '') problems.push(`${language}:${key} is missing`)
    }
  }
}

// The hover cards must keep showing the same values the Host composes for its
// own preview, so copy changes on either side show up here.
for (const language of languages) {
  if (language !== 'zh' && language !== 'en') continue
  const vars = sampleVars(language, '2026-11-13 13:54', 'MacBook-Pro')
  const semantic = describeNotification('review', vars, language)
  const review = renderBarkText(semantic, { titleTemplate: '', bodyTemplate: '' })
  const expected = {
    kindLabel: review.kindLabel,
    detail: review.detail,
    sessionTitle: vars.sessionTitle,
    project: vars.project,
    cwd: vars.cwd,
    tool: vars.tool,
    reason: vars.reason,
    question: vars.question,
    mode: vars.mode,
    error: vars.error,
    time: vars.time,
    host: vars.host,
    turn: String(vars.turn),
    goal: vars.goal,
  }
  for (const name of TEMPLATE_VARIABLES) {
    const key = `var.${name}Example`
    if (String(dicts[language][key]) !== String(expected[name])) {
      problems.push(`${language}:${key} does not match the Host sample`)
    }
  }
}

// The relay UI is a separate bundle: this client must not register its panel
// or call its routes any more.
for (const banned of ['bark-relay', 'RelaySettingsCard', 'RelaySessionPanel', 'api/relay']) {
  if (source.includes(banned)) problems.push(`notify client still contains relay coupling: ${banned}`)
}
if (source.includes('DSH_NOTIFY_BARK_DEVICE_KEY') === false) {
  problems.push('notify client: device key reference fallback is not updated')
}

// Key/Test feedback rows: the saved-key notice shares the centered action
// line with its buttons, and the test result renders below the description
// instead of growing the right-hand control column and squeezing the copy.
const actionsCss = source.match(/^\.bark-actions \{([^}]*)\}/m)
if (actionsCss === null
  || !/\balign-items:center\b/.test(actionsCss[1])
  || !/\bjustify-content:flex-end\b/.test(actionsCss[1])) {
  problems.push('notify client: key feedback actions must center their notice and buttons')
}
const rowDetailCss = source.match(/^\.bark-row-detail \{([^}]*)\}/m)
if (rowDetailCss === null || !/\bmin-width:0\b/.test(rowDetailCss[1])) {
  problems.push('notify client: row detail must be able to shrink inside the copy column')
}
const noticeCss = source.match(/^\.bark-notice \{([^}]*)\}/m)
if (noticeCss === null || !/\boverflow-wrap:anywhere\b/.test(noticeCss[1])) {
  problems.push('notify client: notices must wrap long error text inside the card')
}
if (source.includes("className: 'bark-actions'") === false) {
  problems.push('notify client: key feedback actions use no centered action line')
}
if (/h\(Row, \{\s*label: t\('test\.title'\),\s*description: t\('test\.desc'\),\s*detail:/.test(source) === false) {
  problems.push('notify client: test result must render as the test row detail')
}
// A retry must keep the previous result mounted while it is in flight, mark
// the feedback region busy, and keep the button width stable across labels so
// the copy column never has to reflow.
if (/setTestResult\(undefined\)/.test(source)) {
  problems.push('notify client: retrying a test must not clear the previous result')
}
if (/\bbusy: testing\b/.test(source) === false || /'aria-busy': busy \? 'true' : undefined/.test(source) === false) {
  problems.push('notify client: the test feedback region must be marked busy while sending')
}
const swapCss = source.match(/^\.bark-btn-swap \{([^}]*)\}/m)
const hiddenLabelCss = source.match(/^\.bark-btn-swap \.bark-btn-label-hidden \{([^}]*)\}/m)
if (swapCss === null || !/\bdisplay:inline-grid\b/.test(swapCss[1])
  || hiddenLabelCss === null || !/\bvisibility:hidden\b/.test(hiddenLabelCss[1])) {
  problems.push('notify client: test button labels must share one grid cell to keep the button width stable')
}
if (source.includes("'aria-busy': testing ? 'true' : undefined") === false) {
  problems.push('notify client: the sending test button must expose its busy state')
}

if (registered.length !== 2) throw new Error(`expected one settings page and one icon registration, got ${registered.length}`)
const entries = registered.filter(entry => entry.options.id === 'notify')
if (entries.length !== 2) throw new Error(`expected the settings page and icon for notify, got ${entries.length}`)
if (registered.some(entry => entry.options.id === 'notify-local')) {
  throw new Error('the local notification channel must not register its own settings section')
}
for (const marker of [
  "role: 'tablist'", "role: 'tab'", "role: 'tabpanel'",
  "'aria-selected'", "'aria-controls'", "data-notify-tab",
]) {
  if (!source.includes(marker)) throw new Error(`notification settings is missing the tab marker: ${marker}`)
}

if (problems.length > 0) {
  console.error(`client check failed:\n${problems.join('\n')}`)
  process.exitCode = 1
} else {
  console.log(`client ok: ${languages.join('/')}, ${literalKeys.size} literal keys, ${TEMPLATE_VARIABLES.length} variables, ${registered.length} registrations`)
}
