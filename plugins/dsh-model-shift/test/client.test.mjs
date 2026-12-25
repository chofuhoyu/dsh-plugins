import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

function loadClient({ exposeCatalogHelpers = false } = {}) {
  let definition
  const React = {
    createContext: () => ({}),
    createElement() {},
    useContext() { return null },
    useState() {},
    useEffect() {},
    useCallback() {},
    useMemo() {},
    useRef() {},
    Fragment: {},
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    Intl, Date, Math, JSON, Object, Array, String, Number, Boolean, Error, RegExp,
  }
  let source = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  if (exposeCatalogHelpers) {
    const marker = "    return {\n      name: 'dsh-model-shift',"
    assert.ok(source.includes(marker), 'client return marker must stay discoverable for the test hook')
    source = source.replace(marker,
      "    return {\n      __catalogHelpers: { providerNames, modelsOf, targetInCatalog },\n      name: 'dsh-model-shift',")
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  const exports = definition.factory((id) => {
    if (id === 'react') return React
    if (id === 'react-dom') return { createPortal() {} }
    throw new Error(`unexpected client import: ${id}`)
  })
  return { definition, exports }
}

test('client module registers its id, locale dictionaries, and both slots', () => {
  const { definition, exports } = loadClient()
  assert.equal(definition.id, 'dsh-model-shift')
  assert.equal(exports.name, 'dsh-model-shift')
  assert.deepEqual(Array.from(exports.inject), ['slots', 'locale'])

  let dictionaries
  const registered = []
  const locale = {
    register(ns, dicts) {
      assert.equal(ns, 'dsh-model-shift')
      dictionaries = dicts
      return () => {}
    },
    bind() { return (key) => dictionaries.en[key] || key },
  }
  const slots = {
    inject(_name, callback) { callback() },
    register(options, component) { registered.push({ options, component }) },
  }
  exports.apply({
    locale,
    slots,
    effect(fn) { fn() },
  })

  assert.ok(dictionaries.zh)
  assert.ok(dictionaries.en)
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort())
  assert.equal(dictionaries.zh.timeModePeak, 'DeepSeek 官方忙时')
  assert.match(dictionaries.zh.officialRuleNote, /09:00–12:00/)
  assert.equal(dictionaries.en.timeModeOffpeak, 'DeepSeek official off-peak')
  assert.match(dictionaries.zh.subtitle, /自动保存/)
  assert.match(dictionaries.zh.chooseAvailable, /可用/)
  assert.match(dictionaries.zh.noCatalog, /可用的模型/)
  assert.match(dictionaries.en.noCatalog, /No usable models/)
  assert.match(dictionaries.en.manualOverrideNote, /one-off override/)
  assert.equal(dictionaries.zh.badgeManual, '排班 · 手动临时')
  assert.equal(dictionaries.en.badgePinned, 'Shift · pinned')
  assert.deepEqual(registered.map(({ options }) => [options.name, options.id]), [
    ['settings.section', 'model-shift'],
    ['settings.section.icon', 'model-shift'],
    ['conversation.input.right', 'model-shift-badge'],
  ])
  for (const { options, component } of registered) {
    assert.equal(typeof component, 'function')
    assert.equal(options.label(), 'Model shift')
    assert.equal(options.locale, 'dsh-model-shift')
    if (options.inject) {
      assert.equal(typeof options.inject, 'function')
      assert.equal(typeof options.inject().t, 'function')
    }
  }
})

test('model selectors never re-add a provider or model that the probe excluded', () => {
  const { exports } = loadClient({ exposeCatalogHelpers: true })
  const { providerNames, modelsOf, targetInCatalog } = exports.__catalogHelpers
  const catalog = [{
    provider: 'volcengine',
    models: [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' }],
  }]

  assert.deepEqual(Array.from(providerNames(catalog)), ['volcengine'])
  assert.ok(!providerNames(catalog).includes('volcengine-live'))
  assert.deepEqual(Array.from(modelsOf(catalog, 'volcengine')), [
    { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
  ])
  assert.deepEqual(Array.from(modelsOf(catalog, 'volcengine-live')), [])

  assert.equal(targetInCatalog({ provider: 'volcengine', model: 'deepseek-v4.1-flash' }, catalog), true)
  assert.equal(targetInCatalog({ provider: 'volcengine-live', model: 'deepseek-v4.1-flash' }, catalog), false)
  assert.equal(targetInCatalog({ provider: 'volcengine', model: 'retired' }, catalog), false)
  assert.equal(targetInCatalog({ provider: 'volcengine', model: 'deepseek-v4.1-flash' }, []), false)
  assert.equal(targetInCatalog({ provider: '', model: '' }, []), true)
})
