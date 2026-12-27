/**
 * Build the browser half as a DSH 0.4 client module artifact: a lazy-CJS
 * closure factory registered with `window.__ModuleLoader__`, with stylesheet
 * text deferred through `meta().stylesheets` instead of installing DOM nodes
 * during factory execution. React stays an external module-table request.
 */
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transform } from 'lightningcss'
import { build, Rolldown } from 'tsdown'

const root = fileURLToPath(new URL('..', import.meta.url))
const id = 'dsh-auto-review-feedback'
const CSS_VIRTUAL_PREFIX = '\0arf-css:'
const CSS_VIRTUAL_SUFFIX = '.mjs'
const styleMarker = '/*__arfChunkStyles__*/'

/** Compiled stylesheets keyed by virtual module id, in bundle order. */
const stylesheets = new Map()

const cssPlugin = {
  name: 'arf-client-css-metadata',
  resolveId(source, importer) {
    if (importer === undefined || !source.endsWith('.css')) return null
    const file = resolve(dirname(importer), source)
    return `${CSS_VIRTUAL_PREFIX}${file}${CSS_VIRTUAL_SUFFIX}`
  },
  async load(virtualId) {
    if (!virtualId.startsWith(CSS_VIRTUAL_PREFIX) || !virtualId.endsWith(CSS_VIRTUAL_SUFFIX)) return null
    const file = virtualId.slice(CSS_VIRTUAL_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length)
    this.addWatchFile(file)
    const source = await readFile(file)
    const { code } = transform({ filename: file, code: source, minify: true })
    const path = relative(root, file).split(sep).join('/')
    stylesheets.set(virtualId, { path, text: code.toString() })
    return { code: 'export {};', moduleSideEffects: 'no-treeshake' }
  },
  renderChunk(code, chunk) {
    const first = code.indexOf(styleMarker)
    if (first < 0 || code.indexOf(styleMarker, first + styleMarker.length) >= 0) {
      throw new Error(`auto-review-feedback client build: missing or repeated style marker in ${chunk.fileName}`)
    }
    const metadata = [...stylesheets.values()].map(({ path, text }) =>
      `${JSON.stringify(path)}: { text: (context) => ${JSON.stringify(text)} }`).join(', ')
    const replacement = metadata === '' ? '' : `, meta: () => ({ stylesheets: {${metadata}} })`
    const output = new Rolldown.RolldownMagicString(code)
    output.overwrite(first, first + styleMarker.length, replacement)
    return output
  },
}

await build({
  config: false,
  cwd: root,
  name: `${id}/client`,
  entry: { client: 'src/client/index.tsx' },
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  dts: false,
  clean: false,
  sourcemap: true,
  minify: { compress: false, mangle: false },
  fixedExtension: false,
  deps: {
    neverBundle: [/^react(\/|$)/, /^react-dom(\/|$)/],
  },
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env.MODE': '"production"',
    'import.meta.env': '{"MODE":"production"}',
  },
  inputOptions: {
    resolve: {
      conditionNames: ['production', 'browser', 'import', 'module', 'default'],
    },
  },
  plugins: [cssPlugin],
  outputOptions: {
    entryFileNames: 'client.js',
    banner: () => `window.__ModuleLoader__.load({ id: ${JSON.stringify(id)}, factory: (require) => {`,
    intro: 'var module = { exports: {} }; var exports = module.exports;',
    footer: `return module.exports; }${styleMarker} });`,
  },
})
