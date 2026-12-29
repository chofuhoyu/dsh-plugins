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
  assert.equal(dictionaries.zh.officialFallback, '套餐不可用时改用官方 DeepSeek')
  assert.match(dictionaries.zh.officialFallbackDesc, /新建会话/)
  assert.match(dictionaries.en.officialFallbackDesc, /new sessions/)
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

test('session pin copy and request target the model currently in use', () => {
  let dictionaries
  const { exports } = loadClient()
  exports.apply({
    locale: {
      register(_ns, dicts) { dictionaries = dicts; return () => {} },
      bind() { return (key) => dictionaries.zh[key] || key },
    },
    slots: { inject(_name, callback) { callback() }, register() {} },
    effect(fn) { fn() },
  })
  assert.match(dictionaries.zh.sessionPinNote, /正在使用的模型/)
  assert.match(dictionaries.en.sessionPinNote, /currently using/)
  assert.match(dictionaries.zh.pinnedOverrideNote, /换模型/)
  assert.match(dictionaries.en.pinnedOverrideNote, /change models/)
  assert.ok(dictionaries.zh.sessionPinUnavailable)
  assert.ok(dictionaries.en.sessionPinUnavailable)

  const source = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(source, /call\('POST', 'pin', \{ sessionId: String\(props\.sessionId\) \}/)
  // The quick panel pins the session's actual selection; only the settings
  // rule editor and the explicit restore action still choose a model.
  assert.equal(source.match(/h\(ProviderSelect, \{/g)?.length, 2)
  assert.equal(source.match(/call\('POST', 'select', \{/g)?.length, 1)
})

test('quick-panel state colors are red for pause, yellow for overrides, green for normal scheduling', () => {
  const source = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  const rule = (selector) => {
    const line = source.split('\n').find((row) => row.startsWith(selector) && row.includes('{'))
    assert.ok(line, `missing CSS rule: ${selector}`)
    return line
  }
  assert.match(rule('.ms-btn-pause '), /state-error-primary/)
  assert.match(rule('.ms-btn-resume '), /state-success-primary/)
  assert.match(rule('.ms-btn-lg '), /height:42px/)
  assert.match(rule('.ms-badge[data-state="on"] '), /state-success-primary/)
  assert.match(rule('.ms-badge[data-state="paused"] '), /state-error-primary/)
  assert.match(rule('.ms-badge[data-state="manual"], .ms-badge[data-state="pinned"] '), /state-warn-primary/)
  assert.match(source, /ms-tag-active' : savedState === 'paused' \? 'ms-tag-danger'/)
})

test('the quick panel exposes the plan fallback switch and stays inside the viewport', () => {
  const source = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  const rule = (selector) => {
    const line = source.split('\n').find((row) => row.startsWith(selector) && row.includes('{'))
    assert.ok(line, `missing CSS rule: ${selector}`)
    return line
  }
  assert.match(rule('.ms-pop '), /box-sizing:border-box/)
  assert.match(rule('.ms-pop '), /max-height:calc\(100vh - 16px\)/)
  assert.match(source, /officialFallback: checked === true/)
  assert.match(source, /checked: fallbackEnabled/)
  assert.match(source, /const openAbove = spaceAbove >= 260 \|\| spaceAbove >= spaceBelow/)
  assert.match(source, /pos\.top !== undefined \? \{ top:/)
  assert.doesNotMatch(source, /sessionPinFollowNote/)
})

test('quick panel keeps session state and actions together, separate from global pause', () => {
  const source = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  const scheduleStart = source.indexOf("className: 'ms-pop-card ms-pop-card-schedule'")
  const sessionStart = source.indexOf("className: 'ms-pop-card ms-pop-card-session'")
  const fallbackStart = source.indexOf("className: 'ms-pop-toggle'")
  assert.ok(scheduleStart > 0 && sessionStart > scheduleStart && fallbackStart > sessionStart)
  assert.match(source, /data-scope': 'global'/)
  assert.match(source, /data-scope': 'session'/)
  const pinInSession = source.indexOf('onClick: pinCurrent', sessionStart)
  const restoreInSession = source.indexOf('onClick: restoreSchedule', sessionStart)
  assert.ok(pinInSession > sessionStart && pinInSession < fallbackStart, 'pin action must stay inside the session card')
  assert.ok(restoreInSession > sessionStart && restoreInSession < fallbackStart, 'restore action must stay inside the session card')
  assert.match(source, /call\('POST', 'unpin', \{ sessionId \}/)
  assert.doesNotMatch(source, /ms-pop-footer|ms-pop-message|popupFullRules/)
})
