// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'
import { DocumentStyles } from '@deepseek-ai/dsh-client-ui-renderer/src/client/styles/document-styles.js'

const cleanups = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()()
  document.body.innerHTML = ''
})

/** Evaluate the built artifact the way the browser module loader does. */
function loadArtifact() {
  const source = readFileSync(resolve(process.cwd(), 'lib/client.js'), 'utf8')
  let row
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { row = value } } },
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
  if (row === undefined) throw new Error('client bundle did not register a module row')
  return row
}

describe('DSH 0.4 client module metadata', () => {
  it('registers lazy package-relative stylesheet metadata without manual DOM installs', () => {
    const row = loadArtifact()
    expect(row.id).toBe('dsh-auto-review-feedback')
    expect(typeof row.factory).toBe('function')
    expect(typeof row.meta).toBe('function')
    const meta = row.meta()
    expect(Object.keys(meta.stylesheets ?? {})).toEqual(['src/client/styles.css'])
    const descriptor = meta.stylesheets['src/client/styles.css']
    expect(typeof descriptor.text).toBe('function')
    const css = descriptor.text({ asset: reference => reference })
    expect(css).toContain('.arf-root')
    expect(css).toContain('.arf-review-surface')
    expect(css).toContain('--arf-font-size:')
    expect(css).not.toContain('data-auto-review-feedback')

    // The factory resolves React through the injected require and does not
    // need a document to materialize the plugin exports.
    const exports = row.factory(createRequire(import.meta.url))
    expect(exports.inject).toEqual(['slots', 'locale', 'shortcuts', 'layout', 'uiWorkspace'])
    expect(typeof exports.apply).toBe('function')
  })

  it('lets the 0.4 renderer own install, HMR replacement, and unload cleanup', () => {
    const row = loadArtifact()
    const container = document.createElement('div')
    document.body.appendChild(container)
    let records = [{
      id: 'dsh-auto-review-feedback',
      ownerId: 'dsh-auto-review-feedback',
      edges: [],
      isolation: { script: false, style: false },
      meta: row.meta,
    }]
    const listeners = new Set()
    const modules = {
      subscribeModules(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      activeRecords: () => records,
      resolveAsset: reference => reference,
    }
    const styles = new DocumentStyles(container, modules)
    cleanups.push(() => { styles.dispose() })
    styles.mount()

    const installed = () => [...container.querySelectorAll('style[data-plugin]')]
    expect(installed()).toHaveLength(1)
    expect(installed()[0].getAttribute('data-plugin')).toBe('dsh-auto-review-feedback')
    expect(installed()[0].getAttribute('data-path')).toBe('src/client/styles.css')
    const originalCss = installed()[0].textContent
    expect(originalCss).toContain('.arf-card')

    // HMR/live replacement: same package and path, new text. The renderer must
    // update the existing element instead of duplicating or retaining stale CSS.
    records = [{
      ...records[0],
      meta: () => ({
        stylesheets: {
          'src/client/styles.css': { text: () => `${originalCss}\n.arf-hmr-probe { color: red; }` },
        },
      }),
    }]
    for (const listener of listeners) listener()
    expect(installed()).toHaveLength(1)
    expect(installed()[0].textContent).toContain('.arf-hmr-probe')

    // Removing the module removes every style it owned.
    records = []
    for (const listener of listeners) listener()
    expect(installed()).toHaveLength(0)
  })
})
