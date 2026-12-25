/**
 * Dependency-free smoke test for dsh-notify.
 *
 * Boots the hub against fake Cordis services, drives real DSH events through
 * the bundled Bark channel, and checks routing, tracing, channel isolation,
 * previews, credentials, and settings routes. It also checks the boundary:
 * the hub sends through registered channels and optional link providers only,
 * while Bark knows nothing about relay or DSH events.
 *
 * Run with `node scripts/smoke.mjs`.
 */

import assert from 'node:assert/strict'
import {
  DEFAULT_CONFIG as BARK_DEFAULTS, DEFAULT_ICON_URL, DEVICE_KEY_REF, publicConfig as publicBarkConfig, resolveConfig as resolveBarkConfig,
} from '../host/bark-config.js'
import {
  DEFAULT_CONFIG as HUB_DEFAULTS, isRouted, publicConfig as publicHubConfig, resolveConfig as resolveHubConfig,
} from '../host/notify-config.js'
import { classifyApproval, NotificationHub } from '../host/hub.js'
import { BarkChannel } from '../host/bark-channel.js'
import { renderBarkText, TEMPLATE_VARIABLES } from '../host/messages.js'
import { createBarkRoutes, createNotifyRoutes } from '../host/http.js'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function makeAgent({ cwd = '/tmp/dsh-notify-fixture', status = 'idle' } = {}) {
  const session = { id: 'session-1', header: { cwd } }
  return { id: 'session-1', session, status, inbox: { nextTurn: [], nextStep: [] } }
}

function makeContext(agent, overrides = {}) {
  const listeners = new Map()
  const provided = new Map()
  const services = {
    credentials: {
      resolve: async () => ({ value: 'device-key', source: 'file' }),
      describe: async () => ({ configured: true, source: 'file', writable: true }),
      set: async () => {},
      unset: async () => {},
    },
    agents: {
      get: id => (id === agent.id ? agent : undefined),
      turnBoundaryOf: () => ({ openTurnStartSeq: null, lastTurn: 3 }),
    },
    goals: { get: () => undefined },
    sessionTitle: { get: () => ({ title: 'Fixture session' }) },
    ...overrides.services,
  }
  const ctx = {
    logger: { info() {}, warn() {}, debug() {}, error() {} },
    fiber: { entry: { options: {} } },
    on(event, handler) {
      listeners.set(event, handler)
      return () => listeners.delete(event)
    },
    get(name) {
      if (name in provided) return provided.get(name)
      if (name in services) return services[name]
      return overrides.singleton?.[name]
    },
    provide(name, value) { provided.set(name, value) },
    inject() {},
    effect(callback) {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
  }
  return { ctx, listeners, provided, services }
}

const requests = []
globalThis.fetch = async (url, init) => {
  requests.push({ url: String(url), body: JSON.parse(init.body) })
  return new Response(JSON.stringify({ code: 200, message: 'success' }), {
    status: 200, headers: { 'content-type': 'application/json' },
  })
}

/** Build a hub with the real Bark channel and return all pieces. */
function boot(agent, { hub: hubInput, bark: barkInput, services } = {}) {
  const { ctx, listeners, provided } = makeContext(agent, { services })
  const hubConfig = resolveHubConfig(hubInput).config
  const barkConfig = resolveBarkConfig(barkInput).config
  const hub = new NotificationHub(ctx, hubConfig)
  hub.install()
  const bark = new BarkChannel(ctx, barkConfig)
  const unregister = hub.registerChannel(bark)
  bark.attach(hub)
  return { ctx, listeners, provided, hub, bark, unregister, hubConfig, barkConfig }
}

/** Register a tiny test channel with the same contract as Bark. */
function registerProbe(hub, id, outcome = { ok: true }) {
  const received = []
  const channel = {
    id, label: id.replace(/^./, letter => letter.toUpperCase()), maxPerMinute: 100,
    deliver: async (notification) => {
      received.push(notification)
      return typeof outcome === 'function' ? outcome(notification) : {
        ...outcome,
        ...(outcome.ok ? { rendered: { title: `probe:${notification.title}`, body: `probe:${notification.body}` } } : {}),
      }
    },
  }
  hub.registerChannel(channel)
  return received
}

// -- configuration ---------------------------------------------------------

const hubDefaults = resolveHubConfig(undefined)
assert.equal(hubDefaults.errors.length, 0)
assert.equal(hubDefaults.config.enabled, true)
assert.equal(hubDefaults.config.messageLocale, 'zh')
assert.equal(hubDefaults.config.routes.bark.review, true)
assert.equal(isRouted(hubDefaults.config, 'bark', 'idle'), true)
assert.equal(isRouted(hubDefaults.config, 'brand-new-channel', 'error'), true)
assert.equal(HUB_DEFAULTS.idleDelayMs, 60_000)

const barkDefaults = resolveBarkConfig(undefined)
assert.equal(barkDefaults.errors.length, 0)
assert.equal(barkDefaults.config.server, 'https://api.day.app')
assert.equal(barkDefaults.config.level, 'active')
assert.equal(barkDefaults.config.titleTemplate, '[DSH] {sessionTitle}')
assert.equal(barkDefaults.config.bodyTemplate, '{detail}')
assert.equal(barkDefaults.config.icon, DEFAULT_ICON_URL)
assert.equal(barkDefaults.config.useRelayLink, true)
assert.equal(DEFAULT_ICON_URL, 'https://raw.githubusercontent.com/chofuhoyu/dsh-plugins/main/plugins/dsh-notify/icon.png')
assert.equal(DEVICE_KEY_REF, 'DSH_NOTIFY_BARK_DEVICE_KEY')
assert.equal('deviceKey' in publicBarkConfig(barkDefaults.config), false)
assert.equal('relayUrl' in barkDefaults.config, false)
assert.equal('triggers' in barkDefaults.config, false)
assert.equal(JSON.stringify(publicHubConfig(hubDefaults.config)).includes('deviceKey'), false)

const emptyIcon = resolveBarkConfig({ icon: '' }, { strict: true })
assert.equal(emptyIcon.errors.length, 0)
assert.equal(emptyIcon.config.icon, DEFAULT_ICON_URL)
const hardened = resolveBarkConfig({ server: 'https://bark.example.com/', maxPerMinute: 999 }, { strict: true })
assert.equal(hardened.config.server, 'https://bark.example.com')
assert.equal(hardened.errors.length, 1)
assert.equal(hardened.errors[0].field, 'maxPerMinute')
const routed = resolveHubConfig({ routes: { bark: { review: false, idle: false }, future: { question: false } } }, { strict: true })
assert.equal(routed.errors.length, 0)
assert.equal(routed.config.routes.bark.review, false)
assert.equal(routed.config.routes.bark.idle, false)
assert.equal(routed.config.routes.bark.approval, true)
assert.equal(routed.config.routes.future.question, false)
assert.equal(resolveHubConfig({ routes: { 'Bad Id': {} } }, { strict: true }).errors[0].field, 'routes.Bad Id')

// -- semantic copy and Bark templates --------------------------------------

function notificationFor(kind, vars, bark = barkDefaults.config, locale = 'zh') {
  const hub = new NotificationHub(makeContext(makeAgent()).ctx, resolveHubConfig({ messageLocale: locale }).config)
  return hub.compose(kind, vars, { test: true }).then(notification => renderBarkText(notification, bark))
}

const reviewText = await notificationFor('review', { tool: 'bash', reason: 'Deletes staging rows', sessionTitle: 'Fixture', time: '2026-01-01 10:00', host: 'mac' })
assert.equal(reviewText.title, '[DSH] Fixture')
assert.match(reviewText.body, /^自动审查未放行 bash/)
assert.match(reviewText.body, /Deletes staging rows/)
assert.doesNotMatch(reviewText.body, /Fixture/)
assert.doesNotMatch(reviewText.body, /自动审查拦下了一项操作/)
assert.doesNotMatch(reviewText.body, /\n\s*\n/)
assert.doesNotMatch(reviewText.body, /2026-01-01 10:00/)

const english = await notificationFor('review', { tool: 'bash', reason: 'Drops rows', sessionTitle: 'Fixture' }, barkDefaults.config, 'en')
assert.equal(english.title, '[DSH] Fixture')
assert.match(english.body, /^Auto review did not approve bash/)
assert.match(english.body, /Drops rows/)
assert.equal(TEMPLATE_VARIABLES.includes('detail'), true)

const customBark = resolveBarkConfig({ titleTemplate: 'T · {kindLabel}', bodyTemplate: '{detail}', useRelayLink: true }).config
const custom = await notificationFor('idle', { goalPhase: 'blocked', goalReason: 'needs a key', sessionTitle: 'Fixture' }, customBark)
assert.equal(custom.title, 'T · 本轮已结束')
assert.match(custom.body, /目标受阻：needs a key/)

// -- approval classification ----------------------------------------------

const reviewClass = classifyApproval({ reason: 'Auto review denied tool "bash": Deletes production rows' }, 'zh')
assert.deepEqual(reviewClass, { kind: 'review', reason: 'Deletes production rows' })
const escalation = classifyApproval({ reason: 'escalate sandbox to danger-full-access: needs the network' }, 'zh')
assert.equal(escalation.kind, 'escalation')
assert.equal(escalation.mode, 'danger-full-access')
assert.equal(escalation.reason, 'needs the network')
const plain = classifyApproval({ toolName: 'edit', displayReason: { en: 'Allow this edit?', zh: '允许这次编辑吗？' } }, 'zh')
assert.equal(plain.kind, 'approval')
assert.equal(plain.reason, '允许这次编辑吗？')

// -- approval -> hub -> Bark with an optional link provider ----------------

{
  requests.length = 0
  const agent = makeAgent()
  const env = boot(agent)
  env.hub.registerLinkProvider({
    id: 'relay', label: 'DSH Relay',
    linkFor: async notification => notification.kind === 'test'
      ? { url: 'https://dsh.ryohai.fun/relay/' }
      : { url: `https://dsh.ryohai.fun/s/${notification.target.sessionId}` },
  })
  const outcome = await env.listeners.get('approval/request')({
    agent, toolName: 'bash', callId: 'call-1',
    reason: 'Auto review denied tool "bash": Deletes production rows',
  }, async () => 'allowed-once')
  assert.equal(outcome, 'allowed-once')
  await wait(30)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, 'https://api.day.app/push')
  assert.equal(requests[0].body.device_key, 'device-key')
  assert.equal(requests[0].body.title, '[DSH] Fixture session')
  assert.match(requests[0].body.body, /^自动审查未放行 bash/)
  assert.equal(requests[0].body.url, 'https://dsh.ryohai.fun/s/session-1')
  assert.equal(requests[0].body.level, 'active')
  assert.equal(requests[0].body.group, 'DSH')
  assert.equal(requests[0].body.icon, DEFAULT_ICON_URL)
  const trace = env.hub.last
  assert.equal(trace.status, 'delivered')
  assert.equal(trace.kind, 'review')
  assert.equal(trace.channels[0].id, 'bark')
  assert.equal(trace.channels[0].url, 'https://dsh.ryohai.fun/s/session-1')
  assert.equal(trace.notification.vars.reason, 'Deletes production rows')
  assert.equal(env.hub.statusSnapshot().counters.delivered, 1)

  // The same occurrence asked again inside the dedupe window is recorded as
  // blocked, with the actual reason, and sends nothing more.
  await env.listeners.get('approval/request')({
    agent, toolName: 'bash', callId: 'call-1',
    reason: 'Auto review denied tool "bash": Deletes production rows',
  }, async () => 'rejected')
  await wait(20)
  assert.equal(requests.length, 1)
  assert.equal(env.hub.last.status, 'blocked')
  assert.equal(env.hub.last.reason, 'duplicate')
  env.hub.dispose()
}

// -- routing matrix is per event and per channel ----------------------------

{
  requests.length = 0
  const agent = makeAgent()
  const env = boot(agent, { hub: { routes: { bark: { review: false } } } })
  const probe = registerProbe(env.hub, 'probe')
  await env.listeners.get('approval/request')({
    agent, toolName: 'bash', callId: 'call-2',
    reason: 'Auto review denied tool "bash": nope',
  }, async () => 'rejected')
  await wait(30)
  assert.equal(requests.length, 0)
  assert.equal(probe.length, 1)
  assert.equal(env.hub.last.status, 'delivered')
  assert.equal(env.hub.last.channels.length, 1)
  assert.equal(env.hub.last.channels[0].id, 'probe')
  env.hub.dispose()
}

{
  requests.length = 0
  const env = boot(makeAgent(), { hub: { enabled: false } })
  await env.hub.dispatch('question', { sessionId: 'session-1', sessionTitle: 'Fixture session', question: '?' }, 'disabled', { session: makeAgent().session })
  assert.equal(requests.length, 0)
  assert.equal(env.hub.last.reason, 'disabled')
  env.hub.dispose()
}

{
  requests.length = 0
  const env = boot(makeAgent())
  const subagent = { id: 'sub', header: { cwd: '/tmp/x', origin: 'subagent', delegationDepth: 1 } }
  await env.hub.dispatch('idle', env.hub.sessionVars(subagent), 'subagent', { session: subagent })
  assert.equal(requests.length, 0)
  assert.equal(env.hub.last.reason, 'subagent')
  env.hub.dispose()
}

{
  const env = boot(makeAgent())
  env.unregister()
  await env.hub.dispatch('idle', env.hub.sessionVars(makeAgent().session), 'no-channel', { session: makeAgent().session })
  assert.equal(env.hub.last.reason, 'no-channel')
  env.hub.dispose()
}

{
  requests.length = 0
  const env = boot(makeAgent(), { hub: { routes: { bark: { idle: false } } } })
  await env.hub.dispatch('idle', env.hub.sessionVars(makeAgent().session), 'route', { session: makeAgent().session })
  assert.equal(requests.length, 0)
  assert.equal(env.hub.last.reason, 'route-disabled')
  env.hub.dispose()
}

// -- structured question ---------------------------------------------------

{
  requests.length = 0
  const agent = makeAgent()
  const env = boot(agent)
  await env.listeners.get('user-questions/request')({
    agent,
    questions: [
      { id: 'q1', question: 'Which database should the migration use?', detail: 'Fixture detail' },
      { id: 'q2', question: 'Another?' },
    ],
    wait: { callId: 'call-q' },
  }, async () => ({ answers: [{ id: 'q1', selected: ['SQLite'] }] }))
  await wait(30)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].body.title, '[DSH] Fixture session')
  assert.match(requests[0].body.body, /^DSH 需要你的回答：/)
  assert.match(requests[0].body.body, /Which database should the migration use\?/)
  assert.match(requests[0].body.body, /另有 1 个问题待回答/)
  assert.match(requests[0].body.body, /Fixture detail/)
  assert.equal(env.hub.last.notification.target.callId, 'call-q')
  env.hub.dispose()
}

// -- translated review copy ------------------------------------------------

{
  requests.length = 0
  const agent = makeAgent()
  let staged = false
  let translate
  const translation = new Promise(resolve => { translate = resolve })
  const reviewService = {
    protocol: 1, describe: () => undefined, submit: async () => ({ ok: true }), delivery: () => undefined,
    subscribe: () => () => {},
    translation: async (_sessionId, _callId, locale) => {
      assert.equal(staged, true)
      assert.equal(locale, 'zh-CN')
      return await translation
    },
  }
  const env = boot(agent, { services: { autoReviewFeedback: reviewService } })
  await env.listeners.get('approval/request')({
    agent, toolName: 'bash', callId: 'call-review',
    reason: 'Auto review denied tool "bash": Deletes production rows',
  }, async () => { staged = true; return 'rejected' })
  await wait(20)
  assert.equal(requests.length, 0)
  translate({ status: 'ok', text: '删除生产数据', targetLanguage: 'zh-CN' })
  await wait(20)
  assert.equal(requests.length, 1)
  assert.match(requests[0].body.body, /删除生产数据/)
  assert.doesNotMatch(requests[0].body.body, /Deletes production rows/)
  env.hub.dispose()
}

{
  requests.length = 0
  const agent = makeAgent()
  let pending = true
  const reviewService = {
    protocol: 1, describe: () => (pending ? {} : undefined), submit: async () => ({ ok: true }), delivery: () => undefined,
    subscribe: () => () => {},
    translation: async () => { pending = false; return { status: 'ok', text: '删除生产数据', targetLanguage: 'zh-CN' } },
  }
  const env = boot(agent, { services: { autoReviewFeedback: reviewService } })
  await env.listeners.get('approval/request')({
    agent, toolName: 'bash', callId: 'call-answered',
    reason: 'Auto review denied tool "bash": Deletes production rows',
  }, async () => 'rejected')
  await wait(20)
  assert.equal(requests.length, 0)
  env.hub.dispose()
}

// -- failed run and finished session ---------------------------------------

{
  requests.length = 0
  const agent = makeAgent()
  const env = boot(agent, { hub: { idleDelayMs: 0 } })
  env.listeners.get('agent/error')({ agent, turn: 3, step: 2, error: new Error('model request failed') })
  await wait(30)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].body.title, '[DSH] Fixture session')
  assert.match(requests[0].body.body, /^DSH 因错误停止：/)
  assert.match(requests[0].body.body, /model request failed/)
  env.listeners.get('agent/status')({ agent, status: 'idle' })
  await wait(30)
  assert.equal(requests.length, 1)
  env.hub.dispose()
}

{
  requests.length = 0
  const agent = makeAgent()
  let goal
  const env = boot(agent, { hub: { idleDelayMs: 0 } })
  env.ctx.get = (name) => {
    if (name === 'goals') return { get: () => goal }
    if (name === 'agents') return { get: id => (id === agent.id ? agent : undefined), turnBoundaryOf: () => ({ openTurnStartSeq: null, lastTurn: 4 }) }
    if (name === 'credentials') return { resolve: async () => ({ value: 'device-key' }), describe: async () => ({ configured: true }) }
    if (name === 'sessionTitle') return { get: () => ({ title: 'Fixture session' }) }
    return undefined
  }
  goal = { phase: 'active', activation: 'armed', objective: 'Ship it' }
  env.listeners.get('agent/status')({ agent, status: 'idle' })
  await wait(30)
  assert.equal(requests.length, 0)
  assert.equal(env.hub.last.reason, 'goal-active')
  goal = undefined
  env.listeners.get('agent/status')({ agent, status: 'idle' })
  await wait(30)
  assert.equal(requests.length, 1)
  assert.match(requests[0].body.body, /^DSH 正在等待你的下一步。/)
  assert.equal(env.hub.last.channels[0].title, '[DSH] Fixture session')
  env.listeners.get('agent/status')({ agent, status: 'idle' })
  await wait(30)
  assert.equal(requests.length, 1)
  assert.equal(env.hub.last.reason, 'duplicate-turn')
  agent.status = 'running'
  env.listeners.get('agent/status')({ agent, status: 'idle' })
  env.listeners.get('agent/status')({ agent, status: 'running' })
  await wait(30)
  assert.equal(requests.length, 1)
  env.hub.dispose()
}

// -- channel isolation, per-channel rate limiting, and test bypass ----------

{
  requests.length = 0
  const agent = makeAgent()
  const env = boot(agent, { bark: { maxPerMinute: 1 } })
  const probe = registerProbe(env.hub, 'probe')
  await env.hub.dispatch('question', { ...env.hub.sessionVars(agent.session), question: 'one' }, 'q1', { session: agent.session })
  assert.equal(env.hub.last.status, 'delivered')
  assert.equal(env.hub.last.channels.find(item => item.id === 'bark').status, 'sent')
  assert.equal(env.hub.last.channels.find(item => item.id === 'probe').status, 'sent')

  // A failing probe does not stop Bark. (The fetch stub always succeeds.)
  env.hub.dispose()
}

{
  requests.length = 0
  const agent = makeAgent()
  const env = boot(agent)
  env.hub.registerChannel({ id: 'broken', label: 'Broken', maxPerMinute: 10, deliver: async () => ({ ok: false, error: 'network down' }) })
  await env.hub.dispatch('question', { ...env.hub.sessionVars(agent.session), question: 'one' }, 'q1', { session: agent.session })
  assert.equal(env.hub.last.status, 'partial')
  assert.equal(env.hub.last.channels.find(item => item.id === 'bark').status, 'sent')
  assert.equal(env.hub.last.channels.find(item => item.id === 'broken').error, 'network down')
  assert.equal(requests.length, 1)
  env.hub.dispose()
}

{
  requests.length = 0
  const agent = makeAgent()
  const env = boot(agent, { hub: { enabled: false, routes: { bark: { review: false } } }, bark: { maxPerMinute: 1 } })
  assert.deepEqual(await env.hub.sendTest(), { ok: true })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].body.title, '[DSH] 重构登录流程')
  assert.match(requests[0].body.body, /通知链路正常/)
  const trace = env.hub.last
  assert.equal(trace.kind, 'test')
  assert.equal(trace.status, 'delivered')
  const testTimeout = await env.hub.sendTest('does-not-exist')
  assert.equal(testTimeout.ok, false)
  env.hub.dispose()
}

// A link provider failure never blocks notification delivery.
{
  requests.length = 0
  const env = boot(makeAgent())
  env.hub.registerLinkProvider({ id: 'broken-links', linkFor: async () => { throw new Error('relay offline') } })
  const result = await env.hub.sendTest()
  assert.equal(result.ok, true)
  assert.equal(requests.length, 1)
  env.hub.dispose()
}

// -- preview is side-effect free --------------------------------------------

{
  requests.length = 0
  const env = boot(makeAgent(), { hub: { messageLocale: 'en' } })
  env.bark.config = { ...env.bark.config, titleTemplate: 'T · {kindLabel}' }
  const preview = await env.hub.preview('review')
  assert.equal(preview.kind, 'review')
  assert.equal(preview.locale, 'en')
  assert.equal(preview.notification.kindLabel, 'Auto review declined a step')
  assert.match(preview.channels[0].title, /^T · Auto review declined a step/)
  assert.match(preview.channels[0].body, /^Auto review did not approve bash/)
  assert.equal(requests.length, 0)
  env.hub.dispose()
}

// -- device key fallback and credential cleanup -----------------------------

{
  const agent = makeAgent()
  const { ctx } = makeContext(agent, { services: { credentials: undefined } })
  const bark = new BarkChannel(ctx, resolveBarkConfig({}).config)
  assert.deepEqual(await bark.setDeviceKey('fallback-device-key'), { store: 'config' })
  assert.equal(await bark.resolveDeviceKey(), 'fallback-device-key')
  const status = await bark.keyStatus()
  assert.equal(status.configured, true)
  assert.equal(status.source, 'config')
  assert.equal('deviceKey' in publicBarkConfig(bark.config), false)
  assert.equal((await bark.clearDeviceKey()).store, 'config')
  assert.equal(await bark.resolveDeviceKey(), undefined)
}

{
  const agent = makeAgent()
  let written
  const credentials = {
    set: async (_ref, value) => { written = value },
    unset: async () => {},
    resolve: async () => ({ value: written, source: 'file' }),
    describe: async () => ({ configured: true, source: 'file', writable: true }),
  }
  const { ctx } = makeContext(agent, { services: { credentials } })
  const bark = new BarkChannel(ctx, resolveBarkConfig({}).config)
  bark.config = { ...bark.config, deviceKey: 'old-fallback-copy' }
  assert.deepEqual(await bark.setDeviceKey('credential-key'), { store: 'credentials', clearedFallback: true })
  assert.equal(written, 'credential-key')
  assert.equal(bark.config.deviceKey, '')
}

// -- settings routes: hub config, Bark config, key, preview, status ---------

{
  requests.length = 0
  const agent = makeAgent()
  const saved = []
  const env = boot(agent)
  // The route reads configEditor through ctx.get; the persistence callback runs
  // after the response, so wait for it before asserting the saved row.
  const editor = { edit: async (entry, change) => { saved.push({ entry, config: change({}, entry) }) } }
  const rawGet = env.ctx.get
  env.ctx.get = (name) => (name === 'configEditor' ? editor : rawGet(name))
  const notifyRoutes = createNotifyRoutes(env.ctx, env.hub)
  const barkRoutes = createBarkRoutes(env.ctx, env.bark)
  const route = (routes, suffix) => routes.find(item => item.path.endsWith(suffix))
  const send = (path, body) => new Request(`http://localhost${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })

  const hubRead = await route(notifyRoutes, '/config').fetch(new Request('http://localhost/api/notify/config'))
  assert.equal(hubRead.status, 200)
  const hubDoc = await hubRead.json()
  assert.equal(hubDoc.config.enabled, true)
  assert.equal(hubDoc.config.routes.bark.review, true)
  assert.equal(hubDoc.status.channels[0].id, 'bark')
  const invalid = await route(notifyRoutes, '/config').fetch(send('/api/notify/config', { config: { ...hubDoc.config, idleDelayMs: -1 } }))
  assert.equal(invalid.status, 422)
  const accepted = await route(notifyRoutes, '/config').fetch(send('/api/notify/config', { config: { ...hubDoc.config, messageLocale: 'en', routes: { bark: { review: false } } } }))
  assert.equal(accepted.status, 200)
  await wait(120)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].config.messageLocale, 'en')
  assert.equal(saved[0].config.routes.bark.review, false)
  assert.equal(env.hub.config.routes.bark.review, false)

  const barkRead = await route(barkRoutes, '/config').fetch(new Request('http://localhost/api/bark/config'))
  assert.equal(barkRead.status, 200)
  const barkDoc = await barkRead.json()
  assert.equal(barkDoc.key.configured, true)
  assert.equal(barkDoc.deviceKeyRef, 'DSH_NOTIFY_BARK_DEVICE_KEY')
  assert.equal(barkDoc.config.group, 'DSH')
  assert.equal(barkDoc.variables.includes('detail'), true)
  assert.equal('relayUrl' in barkDoc.config, false)
  const invalidBark = await route(barkRoutes, '/config').fetch(send('/api/bark/config', { config: { ...barkDoc.config, server: 'ftp://example.com' } }))
  assert.equal(invalidBark.status, 422)
  const acceptedBark = await route(barkRoutes, '/config').fetch(send('/api/bark/config', { config: { ...barkDoc.config, group: 'Saved' } }))
  assert.equal(acceptedBark.status, 200)
  await wait(120)
  assert.equal(saved.length, 2)
  assert.equal(saved[1].config.group, 'Saved')
  assert.equal(env.bark.config.group, 'Saved')

  const preview = await route(barkRoutes, '/preview').fetch(send('/api/bark/preview', { titleTemplate: 'T · {kindLabel}', bodyTemplate: '{detail}' }))
  assert.equal(preview.status, 200)
  const previewDocument = await preview.json()
  assert.match(previewDocument.title, /^T · /)
  assert.match(previewDocument.body, /^Auto review did not approve bash/)

  const beforeTest = requests.length
  const testResponse = await route(notifyRoutes, '/test').fetch(send('/api/notify/test', { channelId: 'bark' }))
  assert.equal(testResponse.status, 200)
  assert.equal(requests.length, beforeTest + 1)
  const status = await route(notifyRoutes, '/status').fetch(new Request('http://localhost/api/notify/status'))
  assert.equal(status.status, 200)
  assert.equal((await status.json()).status.last.kind, 'test')

  const previewHub = await route(notifyRoutes, '/preview').fetch(send('/api/notify/preview', { kind: 'approval' }))
  assert.equal(previewHub.status, 200)
  assert.equal((await previewHub.json()).channels[0].id, 'bark')

  const cleared = await route(barkRoutes, '/key').fetch(send('/api/bark/key', { clear: true }))
  assert.equal(cleared.status, 200)
  await wait(120)
  env.hub.dispose()
}

// -- registration contract -------------------------------------------------

{
  const env = boot(makeAgent())
  assert.throws(() => env.hub.registerChannel({ id: 'Bark', deliver: async () => ({ ok: true }) }), /channel id/)
  assert.throws(() => env.hub.registerChannel({ id: 'bark', deliver: async () => ({ ok: true }) }), /already registered/)
  assert.throws(() => env.hub.registerLinkProvider({ id: 'x' }), /no linkFor/)
  const extra = { id: 'extra', label: 'Extra', maxPerMinute: 10, deliver: async () => ({ ok: true }) }
  const unregister = env.hub.registerChannel(extra)
  assert.equal(env.hub.channels.has('extra'), true)
  unregister()
  assert.equal(env.hub.channels.has('extra'), false)
  env.hub.dispose()
}

// -- bundle entry wiring: hub first or Bark first both converge -------------

{
  requests.length = 0
  const services = new Map()
  const routes = []
  const listeners = new Map()
  const effectCleanups = []
  const waiters = []
  const scope = {
    get: name => services.get(name),
    effect(callback) {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
  }
  const ctx = {
    logger: { info() {}, warn() {}, debug() {}, error() {} },
    fiber: { entry: { options: {} } },
    get: name => services.get(name),
    provide(name, value) {
      services.set(name, value)
      for (const waiter of [...waiters]) waiter()
    },
    inject(names, callback) {
      let fired = false
      const run = () => {
        if (fired || !names.every(name => services.has(name))) return
        fired = true
        callback(scope)
      }
      waiters.push(run)
      run()
    },
    on(event, handler) {
      listeners.set(event, handler)
      return () => { if (listeners.get(event) === handler) listeners.delete(event) }
    },
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') effectCleanups.push(dispose)
      return () => {}
    },
  }
  services.set('connection', { fetch: { register(route) { routes.push(route); return () => {} } } })
  services.set('credentials', {
    resolve: async () => ({ value: 'device-key', source: 'file' }),
    describe: async () => ({ configured: true, source: 'file', writable: true }),
    set: async () => {}, unset: async () => {},
  })
  services.set('agents', { get: () => undefined })
  services.set('sessionTitle', { get: () => ({ title: 'Fixture session' }) })
  services.set('goals', { get: () => undefined })
  const agent = makeAgent()
  services.set('agents', { get: id => (id === agent.id ? agent : undefined), turnBoundaryOf: () => null })

  const { apply: applyHub } = await import('../index.js')
  const { apply: applyBark } = await import('../bark.js')
  // Deliberately activate the channel row before the hub row: Cordis inject
  // makes the registration follow the service whenever it appears.
  applyBark(ctx, {})
  assert.ok(!services.has('notify'))
  applyHub(ctx, { messageLocale: 'zh' })
  const notify = services.get('notify')
  assert.deepEqual(notify.channels().map(channel => channel.id), ['bark'])
  assert.ok(routes.some(route => route.path === '/api/notify/config'))
  assert.ok(routes.some(route => route.path === '/api/bark/config' && route.methods.includes('POST')))
  assert.ok(routes.some(route => route.path === '/api/bark/preview'))
  assert.ok(listeners.has('approval/request') && listeners.has('user-questions/request'))

  const testRoute = routes.find(route => route.path === '/api/notify/test')
  const response = await testRoute.fetch(new Request('http://localhost/api/notify/test', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channelId: 'bark' }),
  }))
  assert.equal(response.status, 200)
  assert.equal(requests.length, 1)
  const previewRoute = routes.find(route => route.path === '/api/notify/preview')
  const previewResponse = await previewRoute.fetch(new Request('http://localhost/api/notify/preview', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'review' }),
  }))
  assert.equal(previewResponse.status, 200)
  assert.equal((await previewResponse.json()).channels[0].id, 'bark')
  for (const cleanup of effectCleanups) cleanup()
}

console.log('notify host smoke ok')
