/**
 * Static checks for the hand-written dsh-relay client bundle:
 * - the bundle parses and registers its settings page, icon and session panel;
 * - every literal `t('key')` exists in both dictionaries;
 * - the panel's tooltip, copy-button and dangerous-reset invariants survive.
 *
 * Run with `node scripts/check-client.mjs`.
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const CLIENT_PATH = fileURLToPath(new URL('../client.js', import.meta.url))

const reactStub = {
  Fragment: Symbol('Fragment'),
  createElement() {},
  useCallback: value => value,
  useEffect() {},
  useId: () => 'relay-stub-id',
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

const namespace = Object.keys(dictionaries)[0]
if (namespace === undefined) throw new Error('client registered no locale dictionaries')
const dicts = dictionaries[namespace]
const languages = Object.keys(dicts)
if (languages.length !== 2) throw new Error(`expected zh and en, got ${languages.join(', ')}`)

// Treat source text the same on Windows even if the checkout still uses CRLF.
const source = (await readFile(CLIENT_PATH, 'utf8')).replace(/\r\n/g, '\n')
const literalKeys = new Set()
for (const match of source.matchAll(/\bt\('([^']+)'\)/g)) literalKeys.add(match[1])
const problems = []
for (const key of literalKeys) {
  for (const language of languages) {
    if (typeof dicts[language][key] !== 'string' || dicts[language][key] === '') problems.push(`${language}:${key} is missing`)
  }
}

// The relay help bubble must leave the session panel's scrolling layer: a
// tooltip rendered inline widens the scroll range and gets clipped at its edge.
if (source.match(/const Portal = useDocumentPortal\(\)/) === null
  || source.match(/h\(Portal, \{[^}]*\}[\s\S]*?className: 'relay-tip'/) === null) {
  problems.push('relay client: the help tooltip does not use the slot document portal')
}
const tipCss = source.match(/\.relay-tip \{([^}]*)\}/)
if (tipCss === null || !/\bposition:fixed\b/.test(tipCss[1])) {
  problems.push('relay client: the help tooltip is not positioned against the viewport')
}
if (source.includes('relay-help-wrap')) problems.push('relay client: the inline help tooltip wrapper still exists')

// The copied state must not change the button's box.
const copyCss = source.match(/\.relay-panel \.relay-copy \{([^}]*)\}/)
if (copyCss === null
  || !/\bwidth:32px\b/.test(copyCss[1])
  || !/\bheight:32px\b/.test(copyCss[1])
  || !/\bpadding:0\b/.test(copyCss[1])) {
  problems.push('relay client: the copy button does not keep a fixed 32px box')
}
if (!source.includes("copyState === 'copied' ? checkIcon : copyIcon")) {
  problems.push('relay client: the copy button does not keep icon-only copied feedback')
}
if (source.includes('relay-copy-label') || source.includes('relay-copy-pop')) {
  problems.push('relay client: the copy button copied state can change its rendered box')
}

// The disclosure names what it reveals, and reset reads as a red-outlined danger.
if (dicts.zh['relay.panelMore'] !== '详细信息' || dicts.en['relay.panelMore'] !== 'Details') {
  problems.push('relay client: the details summary label is out of date')
}
const resetAction = source.match(/h\('button', \{ type: 'button', className: '([^']+)', disabled: busy \|\| state !== 'connected', onClick: reset \}/)
if (resetAction === null || !/(?:^| )danger(?: |$)/.test(resetAction[1])) {
  problems.push('relay client: the link reset button is not marked as danger')
}
const dangerCss = source.match(/\.relay-panel \.relay-detail-actions > \.danger \{([^}]*)\}/)
if (dangerCss === null
  || !dangerCss[1].includes('border-color:var(--dsw-alias-state-error-primary)')
  || !dangerCss[1].includes('color:var(--dsw-alias-state-error-primary)')) {
  problems.push('relay client: the link reset button is not styled as a subtle red-outlined danger button')
}

// Polling overlaps a 2.3s interval with a link request that may run for 20s.
// Only the newest poll may commit its result, and a failed link fetch must
// re-read the connection status.
const relayLoad = source.match(/const load = useCallback\(async \(\) => \{\n        const seq = \+\+loadSeq\.current[\s\S]*?\n      \}, \[sessionId\]\)/)
if (relayLoad === null
  || !relayLoad[0].includes('const seq = ++loadSeq.current')
  || (relayLoad[0].match(/\bseq (?:===|!==) loadSeq\.current/g) ?? []).length < 4
  || !relayLoad[0].includes("if (phase === 'link')")
  || !relayLoad[0].includes("await api('status')")) {
  problems.push('relay client: polling can commit stale results or skip the post-timeout status refresh')
}
if (!source.includes("const relayError = state === 'connected' ? error : (status?.lastError || error)")) {
  problems.push('relay client: the panel shows connection and request errors as separate states')
}

// The notification UI is a separate bundle: no Bark settings, no /api/bark.
for (const banned of ['BarkPage', '/api/bark', 'bark-relay']) {
  if (source.includes(banned)) problems.push(`relay client still contains notification coupling: ${banned}`)
}
if (!source.includes("const API = 'api/relay'")) problems.push('relay client: API prefix is not api/relay')
if (!source.includes("https://dsh.ryohai.fun")) problems.push('relay client: default relay URL is not dsh.ryohai.fun')

const ids = registered.map(entry => entry.options.id).sort()
if (ids.join(',') !== 'relay,relay,relay') throw new Error(`unexpected relay registrations: ${ids.join(', ')}`)
if (registered.length !== 3) throw new Error(`expected settings, icon and session panel registrations, got ${registered.length}`)
const slotNames = registered.map(entry => entry.options.name).sort()
if (slotNames.join(',') !== 'conversation.session.panel.section,settings.section,settings.section.icon') {
  throw new Error(`unexpected relay slots: ${slotNames.join(', ')}`)
}
// LiveShare owns the session-header utilities and chat user-before seats;
// relay must keep its own settings and session-panel entries so both bundles
// can be enabled in the same profile.
for (const reserved of ['conversation.session.header.utilities', 'conversation.chat.user.before']) {
  if (source.includes(`name: '${reserved}'`)) problems.push(`relay client registers a slot reserved for LiveShare: ${reserved}`)
}
if (source.includes("id: 'liveshare-share'")) problems.push('relay client registers the LiveShare share action id')

if (problems.length > 0) {
  console.error(`client check failed:\n${problems.join('\n')}`)
  process.exitCode = 1
} else {
  console.log(`client ok: ${languages.join('/')}, ${literalKeys.size} literal keys, ${registered.length} registrations`)
}
