/**
 * Execute the built client artifact exactly as the DSH module loader does:
 * evaluate the closure-factory wrapper with a fake `window.__ModuleLoader__`,
 * materialize the factory with Node's require (React is a loader baseline),
 * then run its `apply` against a minimal client context.
 *
 * The DSH 0.4 module contract also carries lazy stylesheet metadata. This
 * verifies that the artifact registers `meta: () => ({ stylesheets })` with
 * package-relative paths and deferred CSS text, never installs styles during
 * factory execution, leaves React to the loader, and that a renderer-like
 * style owner updates text on HMR and removes the style on unload.
 *
 * Run after `npm run build`:
 *   node scripts/verify-client-bundle.mjs
 */
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import { JSDOM } from 'jsdom'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
let row
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(value) { row = value },
    },
  },
  console,
  setTimeout,
  clearTimeout,
  AbortController,
  URL,
  URLSearchParams,
  Response,
  Request,
  TextEncoder,
}
vm.runInNewContext(source, sandbox, { filename: 'lib/client.js' })

if (row === undefined) throw new Error('client bundle did not call window.__ModuleLoader__.load')
if (row.id !== 'dsh-auto-review-feedback') throw new Error(`unexpected bundle id ${String(row.id)}`)
if (typeof row.factory !== 'function') throw new Error('client bundle factory is missing')
if (typeof row.meta !== 'function') throw new Error('client bundle metadata factory is missing')

if (source.split('window.__ModuleLoader__.load(').length !== 2) {
  throw new Error('client bundle must register exactly one module-loader row')
}
if (/installStyles|autoReviewFeedback|createElement\((['"])style\1\)/.test(source)) {
  throw new Error('client bundle still installs styles manually')
}
const externalRequires = new Set([...source.matchAll(/require\((["'])([^"']+)\1\)/g)].map(match => match[2]))
for (const expected of ['react', 'react/jsx-runtime', 'react-dom']) {
  if (!externalRequires.has(expected)) throw new Error(`client bundle does not leave ${expected} external`)
}
for (const specifier of externalRequires) {
  if (specifier.startsWith('.') || specifier.startsWith('@deepseek-ai/')) {
    throw new Error(`client bundle unexpectedly requires ${specifier}`)
  }
}

const meta = row.meta()
const stylesheets = meta?.stylesheets
if (typeof stylesheets !== 'object' || stylesheets === null) throw new Error('meta() did not return stylesheets')
const sheetPaths = Object.keys(stylesheets)
if (sheetPaths.length !== 1 || sheetPaths[0] !== 'src/client/styles.css') {
  throw new Error(`unexpected stylesheet metadata keys: ${JSON.stringify(sheetPaths)}`)
}
const descriptor = stylesheets['src/client/styles.css']
if (descriptor === null || typeof descriptor !== 'object' || typeof descriptor.text !== 'function') {
  throw new Error('stylesheet descriptor has no deferred text(context) producer')
}
const css = descriptor.text({ asset: reference => reference })
if (typeof css !== 'string' || !css.includes('.arf-root') || !css.includes('.arf-review-surface')
  || !css.includes('--arf-font-size:') || !css.includes('prefers-reduced-motion')) {
  throw new Error('stylesheet metadata does not carry the compiled card styles')
}
if (css.includes('data-auto-review-feedback')) throw new Error('stylesheet metadata still carries the legacy marker')

const require = createRequire(import.meta.url)
const moduleExports = row.factory(require)
if (!Array.isArray(moduleExports.inject) || !moduleExports.inject.includes('slots')
  || !moduleExports.inject.includes('locale') || !moduleExports.inject.includes('shortcuts')) {
  throw new Error('client bundle exports an unexpected inject list')
}
if (typeof moduleExports.apply !== 'function') throw new Error('client bundle does not export apply')

const registrations = []
const errors = []
const context = {
  effect(callback) {
    const disposer = callback()
    return typeof disposer === 'function' ? disposer : () => {}
  },
  locale: {
    register() { return () => {} },
    getSnapshot() { return { active: 'zh', locales: [], revision: 0 } },
    resolveText(text) { return text.en },
  },
  shortcuts: { observeFixedInput() { return () => {} } },
  slots: {
    inject(_owner, callback) {
      const disposer = callback()
      return typeof disposer === 'function' ? disposer : () => {}
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => { registrations.splice(registrations.indexOf(registrations.at(-1)), 1) }
    },
    onEntryError(listener) {
      errors.push(listener)
      return () => { errors.splice(errors.indexOf(listener), 1) }
    },
  },
}

const config = {
  protocol: 1,
  enabled: true,
  noteEnabled: true,
  noteForNonReviewApprovals: false,
  noteMaxChars: 2000,
  forwardMode: 'ask',
  defaultForward: true,
  maxForwardChars: 8000,
  targetLanguage: 'ui',
  resolvedTargetLanguage: 'zh-CN',
  showOriginal: true,
  translate: true,
  translateForForward: true,
  annotate: true,
  annotationTimeoutMs: 15000,
  maxAnnotations: 8,
  translationProvider: 'llm',
  translationTimeoutMs: 10000,
  reviewerReasonPattern: '^Auto review denied tool "(?<tool>[^"]+)"(?:: (?<reason>[\\s\\S]+))?$',
}
sandbox.fetch = async () => Response.json(config)
moduleExports.apply(context)
await new Promise(resolve => setTimeout(resolve, 0))

const registration = registrations.find(row => row.options.name === 'conversation.composer')
if (registration === undefined) throw new Error('client bundle did not register the composer entry')
if (registration.options.priority !== 0) throw new Error('client bundle composer entry is not priority 0')
if (!registrations.some(row => row.options.name === 'shell.overlay' && row.options.id === 'auto-review-feedback.toast')) {
  throw new Error('client bundle did not register the toast overlay')
}
if (typeof registration.options.select !== 'function') throw new Error('chain entry has no selector')
const selected = registration.options.select({
  pendingInteraction: {
    kind: 'approval',
    key: 'approval:1',
    sessionId: 's',
    toolName: 'probe',
    callId: 'c',
    reason: 'Auto review denied tool "probe": because',
    answerable: true,
    answer: async () => {},
  },
})
if (selected?.review?.reason !== 'because') throw new Error('client bundle selector did not elect the review ask')

// Mirror the DSH renderer's document style ownership: keyed by package + path,
// text refreshed on record replacement, and elements removed on unload.
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>')
const document = dom.window.document
const container = document.head
const installed = new Map()
function syncStyles(records) {
  const requested = new Map()
  for (const record of records) {
    if (typeof record.meta !== 'function') continue
    for (const [path, sheet] of Object.entries(record.meta().stylesheets ?? {})) {
      requested.set(`${record.ownerId}\0${path}`, { ownerId: record.ownerId, path, css: sheet.text({ asset: reference => reference }) })
    }
  }
  for (const [key, element] of installed) {
    if (requested.has(key)) continue
    element.remove()
    installed.delete(key)
  }
  for (const [key, entry] of requested) {
    let element = installed.get(key)
    if (element === undefined) {
      element = document.createElement('style')
      element.setAttribute('data-plugin', entry.ownerId)
      element.setAttribute('data-path', entry.path)
      container.appendChild(element)
      installed.set(key, element)
    }
    element.textContent = entry.css
  }
}
const owner = {
  id: 'dsh-auto-review-feedback',
  ownerId: 'dsh-auto-review-feedback',
  meta: row.meta,
  isolation: { script: false, style: false },
  edges: [],
}
syncStyles([owner])
const styles = [...container.querySelectorAll('style[data-plugin]')]
if (styles.length !== 1) throw new Error(`renderer style lifecycle installed ${styles.length} styles`)
if (styles[0].getAttribute('data-plugin') !== 'dsh-auto-review-feedback'
  || styles[0].getAttribute('data-path') !== 'src/client/styles.css'
  || !styles[0].textContent.includes('.arf-card')) {
  throw new Error('renderer style lifecycle lost the package/path ownership attributes')
}
const replacementText = `${css}\n.arf-hmr-probe { color: red; }`
syncStyles([{
  ...owner,
  meta: () => ({ stylesheets: { 'src/client/styles.css': { text: () => replacementText } } }),
}])
if (container.querySelectorAll('style[data-plugin]').length !== 1) {
  throw new Error('renderer style lifecycle duplicated the style after replacement')
}
if (!container.querySelector('style[data-plugin]').textContent.includes('.arf-hmr-probe')) {
  throw new Error('renderer style lifecycle did not refresh the replaced stylesheet text')
}
syncStyles([])
if (container.querySelectorAll('style[data-plugin]').length !== 0) {
  throw new Error('renderer style lifecycle left styles behind after unload')
}

console.log('client bundle OK: wrapper, lazy stylesheet metadata, React externals, priority-0 selection, and style lifecycle verified')
