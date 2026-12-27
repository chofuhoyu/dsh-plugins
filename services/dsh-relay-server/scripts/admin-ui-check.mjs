/**
 * Optional browser smoke for the unified app: registers the first passkey
 * through the real UI (Chrome virtual authenticator), lands on the session
 * directory, navigates in place between sessions and management views,
 * switches sessions from the persistent sidebar, creates a new session,
 * proves protected deep links round-trip through passkey login, and checks
 * the storage and instance pages. Screenshots are written under RELAY_UI_SHOTS
 * or the OS temp directory.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { WebSocket as NodeWebSocket } from 'ws'
import { createRelayServer } from '../src/server.js'
import { generateInstanceKeyPair, signInstanceChallenge } from '../src/crypto.js'

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  process.env.ProgramFiles && join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env.ProgramFiles && join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
]

async function until(evaluate, expression, label, timeout = 20_000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await evaluate(`Boolean(${expression})`)) return
    await sleep(80)
  }
  throw new Error(`Timed out waiting for ${label}`)
}

const browserPath = CHROME_CANDIDATES.find(path => path && existsSync(path))
if (!browserPath) {
  console.log('admin UI check skipped: no Chrome or Edge found')
  process.exit(0)
}

const dataDir = await mkdtemp(join(tmpdir(), 'dsh-relay-admin-ui-'))
const app = createRelayServer({ dataDir })
const { port } = await app.listen(0, 'localhost')
const base = `http://localhost:${port}`
app.store.setSetting('public_url', base)

// A paired instance exists before the admin logs in, so the remote view has
// something real to list once the passkey flow finishes.
const enrollment = app.store.createEnrollmentKey({ label: 'UI 测试实例', ttlMs: 60_000 })
const keyPair = generateInstanceKeyPair()
let enrollResponse = await fetch(`${base}/relay/_api/enroll`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ code: enrollment.secret, publicKey: keyPair.publicKey, pluginVersion: '0.7.0' }),
})
const enrolled = await enrollResponse.json()
assert.equal(enrollResponse.status, 200)

let viewFixture = {
  sessionId: 'ui-session', title: 'UI 会话', revision: 1, running: false,
  streamingText: '', streamingReasoningText: '', messages: [], queue: [], todos: [], stats: {},
  pending: [], hasMore: false, oldestSeq: null,
  permission: {
    current: 'workspace-write',
    defaultPreset: 'workspace-write',
    options: [
      { value: 'read-only', name: '仅只读' },
      { value: 'workspace-write', name: '工作区可写' },
      { value: 'danger-full-access', name: '完全访问' },
      { value: 'auto', name: '自动审查' },
    ],
  },
}
const now = Date.now()
const uiCatalog = {
  homeDirectory: '/Users/ui',
  workspaces: [
    {
      id: 'ws-ui', title: 'UI 工作区', path: '/Users/ui/Code/ui',
      sessions: [
        { sessionId: 'ui-session', title: 'UI 会话', updatedAt: now - 2000, running: false, blank: false, agentAvailable: true },
        { sessionId: 'ui-older', title: '较早会话', updatedAt: now - 4000, running: false, blank: false, agentAvailable: true },
      ],
    },
    {
      id: 'ws-second', title: '第二工作区', path: '/Users/ui/Code/second',
      sessions: [
        { sessionId: 'ui-newest', title: '最新会话', updatedAt: now - 1000, running: false, blank: false, agentAvailable: true },
      ],
    },
  ],
  otherSessions: [
    { sessionId: 'ui-loose', title: '未归入会话', updatedAt: now - 3000, running: false, blank: false, agentAvailable: true },
  ],
  createOptions: {
    permission: {
      options: [
        { value: 'read-only', name: 'read-only' },
        { value: 'workspace-write', name: 'workspace-write' },
        { value: 'danger-full-access', name: 'danger-full-access' },
        { value: 'auto', name: 'auto' },
      ],
      defaultPreset: 'workspace-write',
    },
    models: {
      default: { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'high' },
      groups: [
        {
          id: 'deepseek-account', name: 'DeepSeek Account',
          models: [{
            id: 'deepseek-chat', name: 'DeepSeek Chat', description: '通用模型',
            reasoning: { defaultEffort: 'high', efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }] },
          }],
        },
        {
          id: 'custom-provider', name: 'Custom Provider',
          models: [{
            id: 'custom-model', name: 'Custom Model', description: '自定义模型',
            reasoning: { defaultEffort: 'medium', efforts: [{ id: 'medium', name: '中' }, { id: 'max', name: '最大' }] },
          }],
        },
      ],
      failures: [],
    },
    worktree: { available: true },
  },
}
const sessionCreateCalls = []
const sessionPermissionCalls = []
const plugin = new NodeWebSocket(`${base.replace(/^http/, 'ws')}/relay/_plugin/ws`)
plugin.on('message', async (raw) => {
  const message = JSON.parse(raw.toString())
  if (message.type === 'challenge') {
    plugin.send(JSON.stringify({
      type: 'auth', instanceId: enrolled.instanceId,
      signature: signInstanceChallenge(keyPair.privateKey, `dsh-relay:1:${message.challenge}`),
      pluginVersion: '0.7.0', dshVersion: 'test',
    }))
  } else if (message.type === 'request') {
    let result
    let error = null
    try {
      if (message.method === 'catalog.list') {
        result = uiCatalog
      } else if (message.method === 'session.attach') {
        const sessionId = String(message.params?.sessionId || 'ui-session')
        result = { view: { ...viewFixture, sessionId, title: sessionId === 'ui-created' ? '新会话' : 'UI 会话' } }
      } else if (message.method === 'session.create') {
        sessionCreateCalls.push(message.params)
        result = { sessionId: 'ui-created', title: '新会话' }
      } else if (message.method === 'session.permission') {
        sessionPermissionCalls.push({ sessionId: String(message.params?.sessionId || ''), preset: String(message.params?.preset || '') })
        viewFixture = { ...viewFixture, permission: { ...viewFixture.permission, current: message.params.preset } }
        result = { currentValue: message.params.preset, permission: viewFixture.permission }
      } else if (message.method === 'session.history') {
        result = { messages: [], hasMore: false }
      } else {
        throw Object.assign(new Error(`unexpected ${message.method}`), { code: 'unexpected' })
      }
    } catch (caught) { error = caught }
    plugin.send(JSON.stringify({ type: 'response', id: message.id, ...(error ? { ok: false, error: { code: error.code || 'error', message: error.message } } : { ok: true, result }) }))
  }
})
await new Promise((resolve, reject) => { plugin.once('open', resolve); plugin.once('error', reject) })
for (let i = 0; i < 200 && !app.hub.instanceOnline(enrolled.instanceId); i += 1) await sleep(20)
assert.equal(app.hub.instanceOnline(enrolled.instanceId), true)

// A second paired instance proves the session-page drawer can switch
// machines without a fresh login.
const enrollment2 = app.store.createEnrollmentKey({ label: 'UI 第二实例', ttlMs: 60_000 })
const keyPair2 = generateInstanceKeyPair()
const enrollResponse2 = await fetch(`${base}/relay/_api/enroll`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ code: enrollment2.secret, publicKey: keyPair2.publicKey, pluginVersion: '0.7.0' }),
})
const enrolled2 = await enrollResponse2.json()
assert.equal(enrollResponse2.status, 200)
let slowSecondCatalog = false
const plugin2 = new NodeWebSocket(`${base.replace(/^http/, 'ws')}/relay/_plugin/ws`)
plugin2.on('message', async (raw) => {
  const message = JSON.parse(raw.toString())
  if (message.type === 'challenge') {
    plugin2.send(JSON.stringify({
      type: 'auth', instanceId: enrolled2.instanceId,
      signature: signInstanceChallenge(keyPair2.privateKey, `dsh-relay:1:${message.challenge}`),
      pluginVersion: '0.7.0', dshVersion: 'test',
    }))
  } else if (message.type === 'request') {
    let result
    try {
      if (message.method === 'catalog.list') {
        if (slowSecondCatalog) await sleep(1200)
        result = {
          homeDirectory: 'C:\\Users\\ui',
          workspaces: [{ id: 'ws-remote', title: '远端工作区', path: 'C:\\Users\\ui\\Code\\remote', sessions: [
            { sessionId: 'ui-remote-session', title: '第二实例会话', updatedAt: now - 5000, running: false, blank: false, agentAvailable: true },
          ] }],
          otherSessions: [],
          createOptions: {
            permission: {
              options: [
                { value: 'read-only', name: 'read-only' },
                { value: 'workspace-write', name: 'workspace-write' },
              ],
              defaultPreset: 'read-only',
            },
            models: {
              default: { provider: 'deepseek-account', model: 'deepseek-chat' },
              groups: [{ id: 'deepseek-account', name: 'DeepSeek Account', models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }] }],
              failures: [],
            },
          },
        }
      } else if (message.method === 'session.attach') {
        result = { view: {
          sessionId: String(message.params?.sessionId || 'ui-remote-session'),
          title: String(message.params?.sessionId || 'ui-remote-session') === 'ui-remote-created' ? '远端新会话' : '第二实例会话', revision: 1, running: false,
          streamingText: '', streamingReasoningText: '', messages: [], queue: [], todos: [], stats: {},
          pending: [], hasMore: false, oldestSeq: null,
        } }
      } else if (message.method === 'session.create') result = { sessionId: 'ui-remote-created', title: '远端新会话' }
      else if (message.method === 'session.history') result = { messages: [], hasMore: false }
      else throw Object.assign(new Error(`unexpected ${message.method}`), { code: 'unexpected' })
      plugin2.send(JSON.stringify({ type: 'response', id: message.id, ok: true, result }))
    } catch (caught) {
      plugin2.send(JSON.stringify({ type: 'response', id: message.id, ok: false, error: { code: caught.code || 'error', message: caught.message } }))
    }
  }
})
await new Promise((resolve, reject) => { plugin2.once('open', resolve); plugin2.once('error', reject) })
for (let i = 0; i < 200 && !app.hub.instanceOnline(enrolled2.instanceId); i += 1) await sleep(20)
assert.equal(app.hub.instanceOnline(enrolled2.instanceId), true)

const profileDir = await mkdtemp(join(tmpdir(), 'dsh-relay-admin-chrome-'))
const browser = spawn(browserPath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--no-default-browser-check', `--user-data-dir=${profileDir}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' })
let cdp
try {
  let debugPort
  for (let i = 0; i < 100; i += 1) {
    try {
      debugPort = Number((await readFile(join(profileDir, 'DevToolsActivePort'), 'utf8')).split('\n')[0])
      if (debugPort) break
    } catch {}
    await sleep(100)
  }
  assert.ok(debugPort, 'browser DevTools port did not open')
  let target
  for (let i = 0; i < 50; i += 1) {
    const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
    target = list.find(item => item.type === 'page')
    if (target) break
    await sleep(100)
  }
  assert.ok(target?.webSocketDebuggerUrl, 'no browser page target')
  const ws = new NodeWebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })
  let seq = 0
  const pending = new Map()
  const pageErrors = []
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString())
    if (msg.id) {
      const waiter = pending.get(msg.id)
      if (waiter) { pending.delete(msg.id); msg.error ? waiter.reject(new Error(msg.error.message)) : waiter.resolve(msg.result) }
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception')
    }
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
  cdp = { ws, send }
  const evaluate = async (expression, { userGesture = false } = {}) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result?.value
  }
  const shotsDir = process.env.RELAY_UI_SHOTS || join(tmpdir(), 'dsh-relay-ui-shots')
  await mkdir(shotsDir, { recursive: true })
  const screenshot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(shotsDir, name), Buffer.from(data, 'base64'))
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await send('WebAuthn.enable')
  const virtualAuthenticator = await send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
    },
  })
  assert.ok(virtualAuthenticator.authenticatorId)

  const initialAdminUsername = 'UI 管理员'
  let adminUsername = initialAdminUsername
  await send('Page.navigate', { url: `${base}/` })
  await until(evaluate, "document.querySelector('#setupForm')", 'first-run setup form')
  assert.equal(await evaluate("document.querySelector('#setupUsername').value"), 'chofu')
  assert.equal(await evaluate("document.querySelector('#setupUsername').tagName"), 'INPUT')
  const setupCode = app.store.getMeta('bootstrap_code')
  await evaluate(`(() => {
    const username = document.querySelector('#setupUsername');
    username.value = ${JSON.stringify(initialAdminUsername)};
    username.dispatchEvent(new Event('input', { bubbles: true }));
    const input = document.querySelector('#setupCode');
    input.value = ${JSON.stringify(setupCode)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#setupForm button[type=submit]').click();
  })()`, { userGesture: true })
  try {
    await until(evaluate, "!document.querySelector('#appShell').hidden", 'admin app after passkey registration')
  } catch (error) {
    console.log('setup alert:', await evaluate("document.querySelector('#setupAlert')?.innerText || ''"))
    console.log('page errors:', pageErrors)
    throw error
  }
  assert.equal(await evaluate('document.querySelector("#authView").hidden'), true)
  assert.equal(app.store.countAdminPasskeys(), 1)
  assert.equal(app.store.getAdminAccount()?.username, initialAdminUsername)
  assert.equal(await evaluate('location.pathname'), '/', 'sign-in lands on the session directory')
  await until(evaluate, "document.querySelector('.instance-card') && document.querySelector('.directory-panel .remote-session')", 'session-first home')
  // The instance with the newest session comes first in both selectors and is
  // the default directory, even though the other instance enrolled later.
  assert.equal(await evaluate("document.querySelector('.instance-card')?.dataset.id"), enrolled.instanceId)
  assert.equal(await evaluate("document.querySelector('.instance-card.is-active')?.dataset.id"), enrolled.instanceId)
  assert.equal(await evaluate("document.querySelector('#sideInstanceSelect option')?.value"), enrolled.instanceId)
  if (await evaluate(`!document.querySelector('.instance-card.is-active[data-id="${enrolled.instanceId}"]')`)) {
    await evaluate(`document.querySelector('[data-action="select-directory-instance"][data-id="${enrolled.instanceId}"]').click()`)
  }
  await until(evaluate, "document.querySelector('.instance-card.is-active')?.dataset.id === " + JSON.stringify(enrolled.instanceId) + " && document.querySelector('.directory-panel')?.innerText.includes('UI 工作区')", 'first instance directory selected')
  assert.match(await evaluate("document.querySelector('.instance-card.is-active').innerText"), /UI 测试实例/)
  assert.match(await evaluate("document.querySelector('.directory-panel').innerText"), /UI 工作区/)
  assert.match(await evaluate("document.querySelector('.directory-panel').innerText"), /UI 会话/)
  assert.match(await evaluate("document.querySelector('#sideSessions').innerText"), /UI 工作区/)
  const homeHierarchy = await evaluate(`(() => {
    const title = document.querySelector('#topbarTitle');
    const kicker = document.querySelector('#topbarKicker');
    const section = document.querySelector('#instancePickerTitle');
    const topbar = document.querySelector('.topbar').getBoundingClientRect();
    const description = document.querySelector('.view-head-copy p').getBoundingClientRect();
    return {
      bodyTitleCount: document.querySelectorAll('#viewRoot h1').length,
      title: title?.textContent.trim() || '',
      titleTag: title?.tagName || '',
      titleSize: parseFloat(getComputedStyle(title).fontSize),
      titleHidden: title?.hidden,
      kicker: kicker?.textContent.trim() || '',
      kickerHidden: kicker?.hidden,
      kickerInstance: kicker?.classList.contains('is-instance'),
      section: section?.textContent.trim() || '',
      sectionSize: parseFloat(getComputedStyle(section).fontSize),
      topbarHeight: topbar.height,
      topbarBottom: topbar.bottom,
      descriptionTop: description.top,
    };
  })()`)
  assert.equal(homeHierarchy.bodyTitleCount, 0, 'the session body must not repeat the page title')
  assert.equal(homeHierarchy.title, '会话')
  assert.equal(homeHierarchy.titleTag, 'H1')
  assert.ok(homeHierarchy.titleSize >= 32, 'the topbar page title keeps its large heading scale')
  assert.equal(homeHierarchy.titleHidden, false)
  assert.equal(homeHierarchy.kicker, 'SESSIONS', 'the English kicker stays as the page-title decoration')
  assert.equal(homeHierarchy.kickerHidden, false)
  assert.equal(homeHierarchy.kickerInstance, false)
  assert.equal(homeHierarchy.section, 'DSH 实例')
  assert.ok(homeHierarchy.sectionSize >= 24, 'instance section keeps its section heading scale')
  assert.ok(homeHierarchy.descriptionTop - homeHierarchy.topbarBottom <= 24, 'the page description stays close to the topbar')
  assert.ok(await evaluate(`(() => {
    const first = document.querySelector('.directory-panel .remote-session')?.getBoundingClientRect();
    return Boolean(first && first.top >= 0 && first.bottom <= innerHeight);
  })()`), 'recent sessions should be visible without scrolling at desktop size')
  // The sidebar is a flat, newest-first session list across every workspace.
  assert.equal(await evaluate("document.querySelectorAll('#sideSessions .side-workspace').length"), 0)
  assert.deepEqual(
    await evaluate("[...document.querySelectorAll('#sideSessions .side-session')].map((item) => item.dataset.sessionId)"),
    ['ui-newest', 'ui-session', 'ui-loose', 'ui-older'],
  )
  assert.equal(
    await evaluate("document.querySelector('#sideSessions .side-session-list')?.getAttribute('aria-label')"),
    '全部会话，最新在前',
  )
  // The home directory is also a flat, newest-first session list across every
  // workspace, with the workspace and path shown on each row.
  assert.deepEqual(
    await evaluate("[...document.querySelectorAll('.directory-panel [data-action=\"open-remote-session\"]')].map((item) => item.dataset.sessionId)"),
    ['ui-newest', 'ui-session', 'ui-loose', 'ui-older'],
  )
  assert.match(await evaluate("document.querySelector('.directory-panel').innerText"), /全部会话[\s\S]*按活跃时间从新到旧/)
  assert.match(await evaluate("document.querySelector('.directory-panel').innerText"), /~\/Code\/second/)
  // Session search filters by title, workspace, path, or session ID without
  // rebuilding the whole view.
  assert.equal(await evaluate(`(() => {
    const input = document.querySelector('#sessionSearch');
    input.focus();
    input.value = '第二';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    return document.querySelectorAll('#directorySessionList .remote-session').length;
  })()`), 4, 'IME composition must not filter the list')
  await sleep(260)
  assert.equal(await evaluate("document.querySelectorAll('#directorySessionList .remote-session').length"), 4, 'IME composition must not filter the list after the debounce delay')
  await evaluate(`(() => {
    const input = document.querySelector('#sessionSearch');
    input.value = '第二工作区';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  assert.equal(await evaluate("document.querySelectorAll('#directorySessionList .remote-session').length"), 4, 'typing must not rebuild the result list on every input event')
  await until(evaluate, "document.querySelectorAll('#directorySessionList .remote-session').length === 1 && document.querySelector('#directorySessionList')?.innerText.includes('最新会话')", 'session search filters the home list')
  assert.equal(await evaluate("document.querySelector('#directorySessionCount').textContent"), '1/4')
  await screenshot('desktop-session-search.png')
  // A background directory refresh must not replace the focused search input.
  await evaluate("window.__sessionSearchInput = document.querySelector('#sessionSearch'); document.querySelector('[data-action=\"refresh-directory\"]').click()")
  await sleep(600)
  assert.equal(await evaluate("document.querySelector('#sessionSearch') === window.__sessionSearchInput"), true, 'directory refresh must keep the focused search input')
  assert.equal(await evaluate("document.querySelector('#sessionSearch').value"), '第二工作区')
  assert.equal(await evaluate("document.querySelectorAll('#directorySessionList .remote-session').length"), 1)
  await evaluate(`(() => {
    const input = document.querySelector('#sessionSearch');
    input.value = 'no-such-session';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await until(evaluate, "document.querySelector('#directorySessionList')?.innerText.includes('没有匹配的会话')", 'session search empty state')
  await evaluate("document.querySelector('#directorySessionList [data-action=\"clear-session-search\"]').click()")
  await until(evaluate, "document.querySelectorAll('#directorySessionList .remote-session').length === 4 && document.querySelector('#directorySessionList')?.innerText.includes('UI 工作区')", 'session search cleared')
  assert.equal(await evaluate("document.querySelector('#directorySessionCount').textContent"), '4')
  assert.equal(await evaluate("document.querySelector('#viewRoot').hidden"), false)
  assert.equal(await evaluate("document.querySelector('#sessionView').hidden"), true)
  await screenshot('desktop-home.png')
  // Clicking a row in the home list enters the session directly, without
  // selecting a workspace first.
  await evaluate("document.querySelector('.directory-panel [data-action=\"open-remote-session\"][data-session-id=\"ui-session\"]').click()")
  await until(evaluate, "location.pathname.startsWith('/s/') && document.querySelector('#sessionTitle')?.textContent === 'UI 会话'", 'home list opens the session directly')
  // The sidebar home entries are the full-width title row and the all-sessions
  // link below the list; the list and card surface themselves are not links.
  await until(evaluate, "document.querySelector('#sideSessionTotal')?.textContent === '4'", 'sidebar session total')
  assert.equal(await evaluate("document.querySelector('#sideSessionsTitle').contains(document.querySelector('#sideOnlineCount'))"), true, 'online count must sit inside the sidebar title link')
  assert.ok(await evaluate(`(() => {
    const box = document.querySelector('#sideSessionsTitle').getBoundingClientRect();
    return box.width >= 150 && box.height >= 28;
  })()`), 'the sidebar title link must fill most of the header row')
  assert.ok(await evaluate(`(() => {
    const count = document.querySelector('#sideOnlineCount').getBoundingClientRect();
    const button = document.querySelector('.side-new-btn').getBoundingClientRect();
    return button.left - count.right >= 15;
  })()`), 'the online count must keep clear space from the new-session button')
  assert.ok(await evaluate(`(() => {
    const box = document.querySelector('.side-sessions-all').getBoundingClientRect();
    return box.width >= 200 && box.height >= 36;
  })()`), 'the all-sessions link must span the sidebar card')
  await evaluate("document.querySelector('#sideSessions').click()")
  await sleep(150)
  assert.equal(await evaluate("location.pathname.startsWith('/s/')"), true, 'the sidebar list surface must not return to the session home')
  await evaluate("document.querySelector('.side-sessions-all').click()")
  await until(evaluate, "location.pathname === '/' && document.querySelector('.directory-panel .remote-session')", 'sidebar all-sessions link returns to the session home')
  // A long directory must extend the page like the management lists. All
  // sessions are rendered in one document flow, with no nested scroll pane and
  // no viewport-height cap hiding the rest of the rows inside the card.
  const originalUiSessions = uiCatalog.workspaces[0].sessions.slice()
  uiCatalog.workspaces[0].sessions.push(...Array.from({ length: 16 }, (_, index) => ({
    sessionId: `ui-extra-${String(index).padStart(2, '0')}`,
    title: `长列表会话 ${index + 1}`,
    updatedAt: now - 10_000 - index * 1000,
    running: false,
    blank: false,
    agentAvailable: true,
  })))
  await evaluate("document.querySelector('[data-action=\"refresh-directory\"]').click()")
  await until(evaluate, "document.querySelectorAll('#directorySessionList .remote-session').length === 20", 'long session list rendered')
  const fullListLayout = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#directorySessionList .remote-session')];
    const pane = document.querySelector('.directory-session-pane');
    const panel = document.querySelector('.directory-panel');
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, document.documentElement.scrollHeight);
    const last = rows.at(-1)?.getBoundingClientRect();
    return {
      lastId: rows.at(-1)?.dataset.sessionId || '',
      scrollHeight: document.documentElement.scrollHeight,
      viewportHeight: innerHeight,
      scrollY: window.scrollY,
      paneOverflow: getComputedStyle(pane).overflowY,
      paneScrolls: pane.scrollHeight > pane.clientHeight + 1,
      panelScrolls: panel.scrollHeight > panel.clientHeight + 1,
      lastTop: last?.top ?? -1,
      lastBottom: last?.bottom ?? Infinity,
    };
  })()`)
  assert.equal(fullListLayout.lastId, 'ui-extra-15')
  assert.ok(fullListLayout.scrollHeight > fullListLayout.viewportHeight, 'the home page must grow past the viewport for a long session list')
  assert.ok(fullListLayout.scrollY > 0, 'the document itself must scroll to reach later sessions')
  assert.equal(fullListLayout.paneOverflow, 'visible', 'the session pane must not trap rows in an inner scroll area')
  assert.equal(fullListLayout.paneScrolls, false, 'the session pane must grow to show every row')
  assert.equal(fullListLayout.panelScrolls, false, 'the directory panel must not clip its session rows')
  assert.ok(fullListLayout.lastTop >= 0 && fullListLayout.lastBottom <= fullListLayout.viewportHeight + 1, 'the final session must be reachable by scrolling the page')
  await screenshot('desktop-home-full-list.png')
  await evaluate("window.scrollTo(0, 0); document.documentElement.style.scrollBehavior = ''")
  uiCatalog.workspaces[0].sessions.splice(0, uiCatalog.workspaces[0].sessions.length, ...originalUiSessions)
  await evaluate("document.querySelector('[data-action=\"refresh-directory\"]').click()")
  await until(evaluate, "document.querySelectorAll('#directorySessionList .remote-session').length === 4", 'original session list restored')

  // Admin passkeys can be renamed through the settings UI; the existing
  // rename API validates the name and the row updates in place.
  const primaryPasskey = app.store.listAdminPasskeys()[0]
  assert.ok(primaryPasskey)
  await evaluate("window.__spaMarker = 'stay'; document.querySelector('a.nav-link[data-view=\"settings\"]').click()")
  await until(evaluate, "location.pathname === '/settings' && document.querySelector('.passkey-row')", 'passkey settings list')
  assert.equal(await evaluate('window.__spaMarker'), 'stay', 'navigation must not reload the document')
  assert.match(await evaluate("document.querySelector('.passkey-row').innerText"), /通行密钥/)
  await screenshot('desktop-settings.png')
  const renamePasskeySelector = `[data-action="rename-passkey"][data-id="${primaryPasskey.id}"]`
  assert.equal(await evaluate(`Boolean(document.querySelector(${JSON.stringify(renamePasskeySelector)}))`), true)
  await evaluate(`document.querySelector(${JSON.stringify(renamePasskeySelector)}).click()`)
  await until(evaluate, "document.querySelector('#renamePasskeyForm') && document.activeElement?.id === 'passkeyRenameInput'", 'passkey rename modal')
  assert.equal(await evaluate("document.querySelector('[data-passkey-rename-submit]').disabled"), true)
  await evaluate(`(() => {
    const input = document.querySelector('#passkeyRenameInput');
    input.value = '我的主通行密钥';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  assert.equal(await evaluate("document.querySelector('[data-passkey-rename-submit]').disabled"), false)
  await evaluate("document.querySelector('[data-passkey-rename-submit]').click()")
  await until(evaluate, `document.querySelector('#modalRoot').hidden && [...document.querySelectorAll('.passkey-row strong')].some(el => el.textContent === '我的主通行密钥')`, 'renamed passkey rendered in settings')
  assert.equal(app.store.getAdminPasskey(primaryPasskey.id)?.name, '我的主通行密钥')
  assert.ok(app.store.listAudit({ type: 'admin.passkey_renamed', limit: 20 }).some(event => event.detail?.id === primaryPasskey.id && event.detail?.name === '我的主通行密钥'))

  const renamedAdminUsername = 'UI 管理员二'
  await evaluate(`(() => {
    const input = document.querySelector('#settingsAdminUsername');
    input.value = ${JSON.stringify(renamedAdminUsername)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#adminAccountForm button[type=submit]').click();
  })()`)
  await until(evaluate, `document.querySelector('#settingsAccountBadge')?.textContent.includes(${JSON.stringify(renamedAdminUsername)}) && document.querySelector('#settingsAdminUsername')?.value === ${JSON.stringify(renamedAdminUsername)}`, 'renamed admin rendered in settings')
  assert.equal(app.store.getAdminAccount()?.username, renamedAdminUsername)
  assert.ok(app.store.listAudit({ type: 'admin.renamed', limit: 20 }).some(event => event.detail?.from === initialAdminUsername && event.detail?.to === renamedAdminUsername))
  adminUsername = renamedAdminUsername

  // Unused invitations can be removed from the key list through the
  // confirmation dialog; used keys follow their instance and cannot be deleted here.
  const disposableKey = app.store.createEnrollmentKey({ label: 'UI 待删除密钥', ttlMs: 60_000 })
  await evaluate("document.querySelector('a.nav-link[data-view=\"keys\"]').click()")
  await until(evaluate, "document.querySelector('.key-label-cell')?.innerText.includes('UI 待删除密钥')", 'enrollment key ledger')
  assert.equal(await evaluate('window.__spaMarker'), 'stay', 'keys view stays in the app')
  const keysFrame = await evaluate(`(() => {
    const topbar = document.querySelector('.topbar').getBoundingClientRect();
    const description = document.querySelector('.view-head-copy p').getBoundingClientRect();
    return { topbarHeight: topbar.height, topbarBottom: topbar.bottom, descriptionTop: description.top };
  })()`)
  assert.ok(Math.abs(keysFrame.topbarHeight - homeHierarchy.topbarHeight) <= 0.5, 'topbar height is consistent between pages')
  assert.ok(
    Math.abs((keysFrame.descriptionTop - keysFrame.topbarBottom) - (homeHierarchy.descriptionTop - homeHierarchy.topbarBottom)) <= 0.5,
    'topbar-to-content spacing is consistent between pages',
  )
  assert.equal(await evaluate("Boolean(document.querySelector('[data-action=\"revoke-key\"]'))"), false)
  assert.equal(await evaluate(`Boolean(document.querySelector('[data-action="delete-key"][data-id="${disposableKey.id}"]'))`), true)
  assert.equal(await evaluate(`Boolean(document.querySelector('[data-action="delete-key"][data-id="${enrollment.id}"]'))`), false)
  assert.match(await evaluate("document.querySelector('.key-list-panel').innerText"), /随实例删除/)
  await evaluate(`document.querySelector('[data-action="delete-key"][data-id="${disposableKey.id}"]').click()`)
  await until(evaluate, "document.querySelector('[data-confirm-ok]')", 'delete-key confirmation')
  await evaluate("document.querySelector('[data-confirm-ok]').click()")
  await until(evaluate, `!document.querySelector('[data-action="delete-key"][data-id="${disposableKey.id}"]')`, 'deleted key removed from ledger')
  assert.equal(app.store.listEnrollmentKeys().some(key => key.id === disposableKey.id), false)
  assert.equal(await evaluate("document.querySelectorAll('[data-action=\"delete-key\"]').length"), 0)

  await evaluate("window.__spaMarker = 'stay'; document.querySelector('a.side-sessions-title').click()")
  await until(evaluate, "location.pathname === '/' && document.querySelector('.instance-card.is-active')", 'session home after keys')
  assert.equal(await evaluate('window.__spaMarker'), 'stay')
  assert.match(await evaluate("document.querySelector('.directory-panel').innerText"), /UI 工作区/)
  assert.match(await evaluate("document.querySelector('.directory-panel [data-action=\"open-remote-session\"][data-session-id=\"ui-session\"]').innerText"), /UI 会话/)
  // Switching the online instance updates both the home directory and the
  // persistent sidebar without leaving the document.
  await evaluate(`document.querySelector('[data-action="select-directory-instance"][data-id="${enrolled2.instanceId}"]').click()`)
  await until(evaluate, "document.querySelector('.directory-panel')?.innerText.includes('远端工作区')", 'second instance workspace in home')
  assert.match(await evaluate("document.querySelector('#sideSessions').innerText"), /远端工作区/)
  // An instance whose DSH permission catalog lacks auto review still renders
  // the explicit choices plus the follow-default choice, while the unavailable
  // Auto review entry stays disabled.
  await evaluate("document.querySelector('.directory-panel [data-action=\"new-remote-session\"]').click()")
  await until(evaluate, "location.pathname === '/new' && document.querySelector('#createSessionForm') && document.querySelector('#createInstanceSelect').value === " + JSON.stringify(enrolled2.instanceId), 'creation page follows the selected instance')
  assert.equal(await evaluate("document.querySelector('input[name=\"workspaceId\"][value=\"ws-remote\"]').checked"), true)
  assert.equal(
    await evaluate("document.querySelector('#createWorkspaceSelected .remote-workspace-path').textContent"),
    '~\\Code\\remote',
    'Windows workspace paths under the reported home directory use a tilde',
  )
  assert.equal(await evaluate("document.querySelectorAll('input[name=\"permissionPreset\"]:not(:disabled)').length"), 3)
  assert.equal(await evaluate("document.querySelector('input[name=\"permissionPreset\"][value=\"\"]').checked"), true)
  assert.equal(await evaluate("Boolean(document.querySelector('input[name=\"permissionPreset\"][value=\"auto\"]:disabled'))"), true)
  assert.match(await evaluate("document.querySelector('#createSessionForm').innerText"), /自动审查[\s\S]*未启用自动审查插件/)
  assert.equal(
    await evaluate("Boolean(document.querySelector('input[name=\"worktree\"]'))"),
    false,
    'an instance without the worktree catalog hides the worktree option',
  )
  await evaluate("document.querySelector('a.side-sessions-title').click()")
  await until(evaluate, "location.pathname === '/' && document.querySelector('.directory-panel')", 'session home from creation page')
  await evaluate(`document.querySelector('[data-action="select-directory-instance"][data-id="${enrolled.instanceId}"]').click()`)
  await until(evaluate, "document.querySelector('.directory-panel')?.innerText.includes('UI 工作区')", 'first instance workspace in home')
  assert.equal(await evaluate('window.__spaMarker'), 'stay', 'switching instances stays in the app')

  await evaluate("document.querySelector('.directory-panel [data-action=\"new-remote-session\"]').click()")
  await until(evaluate, "location.pathname === '/new' && document.querySelector('#createSessionForm')", 'session creation page')
  assert.equal(sessionCreateCalls.length, 0, 'opening the creation page must not create a session')
  assert.equal(await evaluate("document.querySelector('#createInstanceSelect').value"), enrolled.instanceId)
  assert.match(await evaluate("document.querySelector('#createSessionForm').innerText"), /只读[\s\S]*可写[\s\S]*完全访问[\s\S]*自动审查/)
  assert.equal(await evaluate("document.querySelectorAll('input[name=\"modelKey\"]').length"), 3)
  assert.deepEqual(
    await evaluate("[...document.querySelectorAll('#createWorkspaceList input[name=\"workspaceId\"]')].map(input => input.value)"),
    ['ws-second', 'ws-ui'],
    'creation page lists the workspace with the newest active session first',
  )
  assert.equal(await evaluate("document.querySelector('input[name=\"workspaceId\"][value=\"ws-second\"]').checked"), true)
  assert.equal(
    await evaluate("document.querySelector('#createWorkspaceSelected .remote-workspace-path').textContent"),
    '~/Code/second',
    'creation page shortens a home-relative workspace path',
  )
  assert.equal(await evaluate("document.querySelector('input[name=\"permissionPreset\"][value=\"\"]').checked"), true)
  assert.equal(await evaluate("document.querySelector('input[name=\"permissionPreset\"][value=\"workspace-write\"]').checked"), false)
  assert.equal(await evaluate("Boolean(document.querySelector('input[name=\"worktree\"]'))"), true)
  assert.equal(await evaluate("document.querySelector('input[name=\"worktree\"]').checked"), false)
  assert.equal(await evaluate("document.querySelector('input[name=\"modelKey\"][value=\"\"]').checked"), true)
  assert.equal(await evaluate("document.querySelector('.create-model-grid .create-model-choice').getAttribute('title')"), '通用模型')
  assert.equal(await evaluate("document.querySelector('.create-model-follow .create-model-choice').getAttribute('title')"), '不覆盖 DSH 的模型排班或默认模型；由实例决定新会话使用哪个模型。')
  assert.equal(await evaluate("document.querySelector('.create-model-choice .create-choice-copy > span:not(.sr-only)') === null"), true)
  const columnBottoms = await evaluate("[...document.querySelectorAll('.create-column')].map(column => Math.round(column.querySelector('.create-card:last-child').getBoundingClientRect().bottom))")
  assert.equal(columnBottoms.length, 2)
  assert.equal(columnBottoms[0], columnBottoms[1])
  await screenshot('desktop-new-session.png')
  await evaluate("document.querySelector('input[name=\"workspaceId\"][value=\"ws-ui\"]').closest('label').click()")
  await until(evaluate, "document.querySelector('input[name=\"workspaceId\"][value=\"ws-ui\"]').checked", 'workspace changed on creation page')
  await evaluate(`(() => {
    const input = document.querySelector('#createWorkspaceSearch');
    input.value = 'second';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await until(evaluate, "document.querySelectorAll('#createWorkspaceList input[name=\"workspaceId\"]').length === 1 && document.querySelector('#createWorkspaceList').innerText.includes('第二工作区')", 'creation workspace search')
  await evaluate("document.querySelector('input[name=\"workspaceId\"][value=\"ws-second\"]').closest('label').click()")
  await until(evaluate, "document.querySelector('input[name=\"workspaceId\"][value=\"ws-second\"]').checked", 'workspace search selects the second workspace')
  await evaluate(`(() => {
    const input = document.querySelector('#createModelSearch');
    input.value = 'custom';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await until(evaluate, "document.querySelectorAll('#createModelList input[name=\"modelKey\"]').length === 1 && document.querySelector('#createModelList').innerText.includes('Custom Model')", 'model search filters the selector')
  await evaluate("document.querySelector('input[name=\"modelKey\"][data-provider=\"custom-provider\"]').closest('label').click()")
  await until(evaluate, "document.querySelector('#createEffortSelect')?.value === 'medium'", 'model default reasoning effort selected')
  await evaluate(`(() => {
    const select = document.querySelector('#createEffortSelect');
    select.value = 'max';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  await evaluate("document.querySelector('input[name=\"permissionPreset\"][value=\"auto\"]').closest('label').click()")
  await until(evaluate, "document.querySelector('input[name=\"permissionPreset\"][value=\"auto\"]').checked && !document.querySelector('#createPermissionWarning').hidden", 'auto review selected with warning')
  await evaluate("document.querySelector('input[name=\"worktree\"]').closest('label').click()")
  await until(evaluate, "document.querySelector('input[name=\"worktree\"]').checked && document.querySelector('input[name=\"worktree\"]').closest('label').classList.contains('is-selected')", 'worktree option selected')
  assert.match(await evaluate("document.querySelector('#createPermissionWarning').innerText"), /误放行|Token/)
  await evaluate("document.querySelector('#createSessionForm button[type=submit]').click()")
  await until(evaluate, "location.pathname.startsWith('/s/')", 'new session route', 15_000)
  assert.equal(app.store.getLinkByPair(enrolled.instanceId, 'ui-created') !== undefined, true)
  assert.deepEqual(sessionCreateCalls.at(-1), {
    workspaceId: 'ws-second',
    worktree: true,
    permissionPreset: 'auto',
    model: { provider: 'custom-provider', model: 'custom-model', reasoningEffort: 'max' },
  })
  await until(evaluate, "document.querySelector('#sessionApp')?.dataset.presence === 'online'", 'new session online state')
  assert.equal(await evaluate('window.__spaMarker'), 'stay', 'creating and entering a session must not reload')
  assert.equal(await evaluate("document.querySelector('#viewRoot').hidden"), true)
  assert.equal(await evaluate("document.querySelector('#sessionView').hidden"), false)
  assert.equal(await evaluate("document.querySelector('#sessionStylesheet').media"), 'all')
  assert.match(await evaluate("document.querySelector('#sideSessions').innerText"), /UI 工作区/)
  assert.match(await evaluate("document.querySelector('#topbarKicker').textContent"), /UI 测试实例/)
  assert.equal(await evaluate("document.querySelector('#topbarKicker').classList.contains('is-instance')"), true)
  assert.equal(await evaluate("document.querySelector('#topbarTitle').hidden"), true)
  assert.equal(await evaluate("document.querySelector('#sessionTitle').hidden"), false)
  assert.equal(await evaluate("document.querySelector('#statusPill').hidden"), false)
  assert.equal(await evaluate("document.querySelector('#livePill').hidden"), true)
  await until(evaluate, "!document.querySelector('#composerPermission').hidden && document.querySelector('#permissionValue').textContent === '工作区可写'", 'session permission selector')
  await evaluate("document.querySelector('#permissionBtn').click()")
  await until(evaluate, "!document.querySelector('#permissionPopover').hidden && document.querySelectorAll('#permissionPopover .permission-menu-option').length === 4", 'session permission menu')
  await evaluate("document.querySelector('#permissionPopover [data-permission-value=\"auto\"]').click()")
  await until(evaluate, "document.querySelector('.toast-text')?.textContent.includes('审查模式已切换')", 'permission switch toast')
  await until(evaluate, "document.querySelector('#permissionValue').textContent === '自动审查'", 'permission control reflects switch')
  assert.deepEqual(sessionPermissionCalls.at(-1), { sessionId: 'ui-created', preset: 'auto' })
  const createdPath = await evaluate('location.pathname')
  await screenshot('desktop-session.png')

  // The persistent sidebar directory switches instances and enters another
  // session in place; the chat socket is remounted by the app router.
  const sidebarCardHeight = () => evaluate("document.querySelector('.side-sessions').getBoundingClientRect().height")
  const sidebarHeightBefore = await sidebarCardHeight()
  slowSecondCatalog = true
  await evaluate(`(() => { const select = document.querySelector('#sideInstanceSelect'); select.value = ${JSON.stringify(enrolled2.instanceId)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`)
  await until(evaluate, "document.querySelector('#sideSessions').innerText.includes('正在读取工作区与会话')", 'sidebar loading state')
  const sidebarHeightLoading = await sidebarCardHeight()
  assert.ok(Math.abs(sidebarHeightLoading - sidebarHeightBefore) < 0.5, `sidebar card keeps its height while loading (before ${sidebarHeightBefore}, loading ${sidebarHeightLoading})`)
  await until(evaluate, "document.querySelector('#sideSessions').innerText.includes('远端工作区')", 'second instance in sidebar')
  slowSecondCatalog = false
  const sidebarHeightLoaded = await sidebarCardHeight()
  assert.ok(Math.abs(sidebarHeightLoaded - sidebarHeightBefore) < 0.5, `sidebar card keeps its height after loading (before ${sidebarHeightBefore}, loaded ${sidebarHeightLoaded})`)
  assert.equal(await evaluate("document.querySelector('#topbarKicker').textContent"), 'UI 测试实例')
  await evaluate(`(() => { const select = document.querySelector('#sideInstanceSelect'); select.value = ${JSON.stringify(enrolled.instanceId)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`)
  await until(evaluate, "document.querySelector('#sideSessions').innerText.includes('UI 工作区')", 'first instance back in sidebar')
  await evaluate("document.querySelector('[data-action=\"side-open-session\"][data-session-id=\"ui-session\"]').click()")
  try {
    await until(evaluate, `location.pathname !== ${JSON.stringify(createdPath)} && document.querySelector('.side-session.is-current')?.innerText.includes('UI 会话')`, 'switched to the existing session from the sidebar')
  } catch (error) {
    console.log('sidebar switch debug:', await evaluate(`(() => {
      const btn = document.querySelector('[data-action="side-open-session"][data-session-id="ui-session"]');
      return { path: location.pathname, button: btn?.outerHTML, disabled: btn?.disabled, busy: window.__dbg, side: document.querySelector('#sideSessions')?.innerText, modalHidden: document.querySelector('#modalRoot')?.hidden };
    })()`))
    console.log('page errors:', pageErrors)
    throw error
  }
  await until(evaluate, "document.querySelector('#sessionTitle').textContent === 'UI 会话'", 'session header updates after client navigation')
  assert.equal(await evaluate('window.__spaMarker'), 'stay', 'switching sessions must not reload')
  const sessionPath = await evaluate('location.pathname')
  assert.match(await evaluate("document.querySelector('#sideSessions').innerText"), /UI 会话/)
  assert.equal(await evaluate("Boolean(document.querySelector('#aggregateLayer'))"), false, 'legacy aggregate layer must be gone')

  // A cold reload on a session deep link must boot the same authenticated shell
  // and let the persistent directory discover the session's instance again.
  await send('Page.navigate', { url: `${base}${sessionPath}` })
  await until(evaluate, `location.pathname === ${JSON.stringify(sessionPath)} && document.querySelector('#sessionApp')?.dataset.presence === 'online' && document.querySelector('#sideSessions')?.innerText.includes('UI 工作区')`, 'direct session deep-link reload')
  assert.equal(await evaluate("document.querySelector('#sessionStylesheet').media"), 'all')
  assert.equal(await evaluate("document.querySelector('#statusPill').hidden"), false)

  // Session -> storage is a normal in-app route change; the document survives
  // and the session stylesheet is disabled again for management views.
  await evaluate("window.__spaMarker = 'stay'; document.querySelector('a.nav-link[data-view=\"storage\"]').click()")
  await until(evaluate, "location.pathname === '/storage' && document.querySelector('.storage-instance')", 'storage panel')
  assert.equal(await evaluate('window.__spaMarker'), 'stay', 'leaving a session must not reload')
  assert.equal(await evaluate("document.querySelector('body').classList.contains('session-active')"), false)
  assert.equal(await evaluate("document.querySelector('#sessionView').hidden"), true)
  assert.equal(await evaluate("document.querySelector('#sessionStylesheet').media"), 'not all')
  assert.match(await evaluate("document.querySelector('.storage-instance').innerText"), /UI 测试实例/)

  // Browser history re-enters the session view and remounts its socket without
  // a document reload, then returns to storage the same way.
  await evaluate('history.back()')
  await until(evaluate, `location.pathname === ${JSON.stringify(sessionPath)} && document.querySelector('#sessionApp')?.dataset.presence === 'online' && document.body.classList.contains('session-active')`, 'history back remounts the session')
  assert.equal(await evaluate('window.__spaMarker'), 'stay')
  await evaluate('history.forward()')
  await until(evaluate, "location.pathname === '/storage' && document.querySelector('.storage-instance')", 'history forward returns to storage')
  assert.equal(await evaluate('window.__spaMarker'), 'stay')

  // Old `/admin/#view` bookmarks still resolve to the unified path routes.
  await send('Page.navigate', { url: `${base}/admin/#storage` })
  await until(evaluate, "location.pathname === '/storage' && document.querySelector('.storage-instance')", 'legacy hash bookmark migrated to /storage')

  // The session-link registry keeps every row action in one horizontal group,
  // exposes the full session ID, and does not reflow when a token is revealed.
  const layoutSessionId = 'session-83f2c9a1-5d4e-4b7a-9c2f-6e8d0a1b3c5d'
  const layoutTitle = '用于验证完整会话 ID 与令牌操作长标题的会话'
  app.store.ensureLink(enrolled.instanceId, layoutSessionId, layoutTitle)
  app.store.rotateLink(enrolled.instanceId, layoutSessionId, layoutTitle, 'admin')
  app.store.rotateLink(enrolled.instanceId, layoutSessionId, layoutTitle, 'admin')
  const layoutLink = app.store.getLinkByPair(enrolled.instanceId, layoutSessionId)
  const disabledSessionId = 'session-1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
  app.store.ensureLink(enrolled.instanceId, disabledSessionId, '已停用的旧会话')
  app.store.disableLinkByPair(enrolled.instanceId, disabledSessionId, 'admin')

  await evaluate("window.__spaMarker = 'stay'; document.querySelector('a.nav-link[data-view=\"links\"]').click()")
  await until(evaluate, "location.pathname === '/links' && document.querySelector('.links-panel .data-table')", 'session links registry')
  assert.equal(await evaluate('window.__spaMarker'), 'stay', 'links view stays in the app')
  assert.match(await evaluate("document.querySelector('.links-panel .instances-note').innerText"), /仍需使用管理员通行密钥登录/)
  const layoutRow = (id) => evaluate(`(() => {
    const row = [...document.querySelectorAll('.links-panel tbody tr')].find(tr => tr.innerText.includes(${JSON.stringify(id)}));
    if (!row) return null;
    const actions = [...row.querySelectorAll('.token-actions .inline-icon-btn')];
    const sessionId = row.querySelector('.link-session-id');
    const sessionCopy = row.querySelector('.link-session-line .inline-icon-btn');
    const token = row.querySelector('.token-mono');
    return {
      rowText: row.innerText,
      actions: actions.length,
      actionTops: actions.map(el => Math.round(el.getBoundingClientRect().top)),
      actionRights: actions.map(el => Math.round(el.getBoundingClientRect().right)),
      sessionId: sessionId?.textContent || '',
      sessionIdClipped: sessionId ? sessionId.scrollWidth > sessionId.clientWidth + 1 : false,
      sessionCopyTop: sessionCopy ? Math.round(sessionCopy.getBoundingClientRect().top) : 0,
      sessionIdTop: sessionId ? Math.round(sessionId.getBoundingClientRect().top) : 0,
      token: token?.textContent || '',
      revealed: token?.classList.contains('is-revealed') || false,
      tokenFont: token ? parseFloat(getComputedStyle(token).fontSize) : 0,
      sessionIdFont: sessionId ? parseFloat(getComputedStyle(sessionId).fontSize) : 0,
    };
  })()`)
  const beforeReveal = await layoutRow(layoutSessionId)
  assert.ok(beforeReveal, 'layout link row exists')
  assert.equal(beforeReveal.sessionId, layoutSessionId)
  assert.equal(beforeReveal.sessionIdClipped, false, 'session ID must be fully visible')
  assert.ok(Math.abs(beforeReveal.sessionCopyTop - beforeReveal.sessionIdTop) <= 8, 'session copy button must stay beside the session ID')
  assert.equal(beforeReveal.actions, 4)
  assert.equal(new Set(beforeReveal.actionTops).size, 1, 'token actions must share one row')
  assert.ok(beforeReveal.tokenFont >= 11, `token font size ${beforeReveal.tokenFont}`)
  assert.ok(beforeReveal.sessionIdFont >= 11, `session ID font size ${beforeReveal.sessionIdFont}`)
  assert.match(beforeReveal.rowText, /已重置 2 次/)
  assert.doesNotMatch(beforeReveal.rowText, /\bG\d+\b/)
  await evaluate(`(() => {
    const row = [...document.querySelectorAll('.links-panel tbody tr')].find(tr => tr.innerText.includes(${JSON.stringify(layoutSessionId)}));
    row.querySelector('[data-action="toggle-token"]').click();
  })()`)
  await until(evaluate, `[...document.querySelectorAll('.links-panel tbody tr')].find(tr => tr.innerText.includes(${JSON.stringify(layoutSessionId)}))?.querySelector('.token-mono.is-revealed')`, 'full token revealed')
  const afterReveal = await layoutRow(layoutSessionId)
  assert.equal(afterReveal.token, layoutLink.token)
  assert.equal(afterReveal.actions, 4)
  assert.equal(new Set(afterReveal.actionTops).size, 1, 'revealing the token must keep actions on one row')
  assert.equal(new Set(afterReveal.actionRights).size, 4, 'revealing the token must not turn actions into a square grid')
  await screenshot('desktop-links.png')

  // A signed-out browser is sent to the shared login, then returns to the
  // exact session link after authenticating with the current admin account.
  await send('Network.enable')
  await send('Network.clearBrowserCookies')
  await send('Page.navigate', { url: `${base}${sessionPath}` })
  await until(evaluate, "document.querySelector('#loginForm')", 'passkey login form')
  assert.equal(await evaluate("new URLSearchParams(location.search).get('next')"), sessionPath)
  assert.equal(await evaluate("document.querySelector('#loginUsername').textContent.trim()"), adminUsername)
  assert.equal(await evaluate("document.querySelector('#loginUsername').tagName"), 'OUTPUT')
  assert.equal(await evaluate("document.querySelector('#loginForm input[name=username]') === null"), true)
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#loginUsername')).userSelect"), 'none')
  await sleep(120)
  const usernamePoint = await evaluate(`(() => {
    const rect = document.querySelector('#loginUsername').getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: usernamePoint.x, y: usernamePoint.y, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: usernamePoint.x, y: usernamePoint.y, button: 'left', clickCount: 1 })
  assert.notEqual(await evaluate("document.activeElement?.id"), 'loginUsername')
  assert.equal(await evaluate("window.getSelection()?.toString() || ''"), '')
  await evaluate("document.querySelector('#loginForm button[type=submit]').click()", { userGesture: true })
  await until(evaluate, `location.pathname === ${JSON.stringify(sessionPath)}`, 'return to session after login')
  await until(evaluate, "document.querySelector('#sessionApp')?.dataset.presence === 'online'", 'session page online after login return')
  assert.match(await evaluate("document.querySelector('#sideSessions').innerText"), /UI 工作区/)
  assert.match(await evaluate("document.querySelector('.side-session.is-current').innerText"), /UI 会话/)

  // Phone geometry: session remains full-screen while the same sidebar becomes
  // a drawer carrying the session directory and management links.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(280)
  const mobileMenuButton = await evaluate(`(() => {
    const title = document.querySelector('#sessionTitle');
    const previous = title.textContent;
    title.textContent = '移动端超长会话标题用于检查左上角按钮是否保持圆形';
    const rect = document.querySelector('#menuBtn').getBoundingClientRect();
    title.textContent = previous;
    return { width: rect.width, height: rect.height };
  })()`)
  assert.ok(Math.abs(mobileMenuButton.width - mobileMenuButton.height) < 1, `mobile menu button must stay circular: ${JSON.stringify(mobileMenuButton)}`)
  await screenshot('mobile-session.png')
  await evaluate("document.querySelector('#menuBtn').click()", { userGesture: true })
  await until(evaluate, "document.body.classList.contains('nav-open') && document.querySelector('#sidebar').getBoundingClientRect().left >= 0", 'mobile navigation drawer open')
  await sleep(260)
  const drawerCloseButton = await evaluate(`(() => {
    const rect = document.querySelector('#sidebarClose').getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  })()`)
  assert.ok(Math.abs(drawerCloseButton.width - drawerCloseButton.height) < 1, `mobile drawer close button must stay circular: ${JSON.stringify(drawerCloseButton)}`)
  await screenshot('mobile-drawer.png')
  await evaluate("document.querySelector('a.side-sessions-title').click()")
  await until(evaluate, "location.pathname === '/' && document.querySelector('.instance-card') && !document.body.classList.contains('nav-open')", 'mobile session home')
  await sleep(250)
  await screenshot('mobile-home.png')

  // The registry must stay inside the phone viewport; long session IDs wrap
  // and the token actions still keep their single horizontal row.
  await send('Page.navigate', { url: `${base}/links` })
  await until(evaluate, `location.pathname === '/links' && [...document.querySelectorAll('.link-session-id')].some(el => el.textContent === ${JSON.stringify(layoutSessionId)})`, 'mobile session links registry')
  const mobileLinks = await evaluate(`(() => {
    const row = [...document.querySelectorAll('.links-panel tbody tr')].find(tr => tr.innerText.includes(${JSON.stringify(layoutSessionId)}));
    const actions = [...row.querySelectorAll('.token-actions .inline-icon-btn')];
    return {
      innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      actionTops: actions.map(el => Math.round(el.getBoundingClientRect().top)),
      actionCount: actions.length,
      rowRight: Math.round(row.getBoundingClientRect().right),
    };
  })()`)
  assert.ok(mobileLinks.scrollWidth <= mobileLinks.innerWidth, 'links page must not overflow the phone viewport')
  assert.equal(mobileLinks.actionCount, 4)
  assert.equal(new Set(mobileLinks.actionTops).size, 1, 'mobile token actions must share one row')
  assert.ok(mobileLinks.rowRight <= mobileLinks.innerWidth, 'link row must stay inside the phone viewport')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(200)

  // Deleting an instance from the instances page also removes its used key.
  await evaluate("window.__spaMarker = 'stay'; document.querySelector('a.nav-link[data-view=\"instances\"]').click()")
  await until(evaluate, `document.querySelector('[data-action="delete-instance"][data-id="${enrolled2.instanceId}"]')`, 'instance delete button')
  assert.equal(await evaluate('window.__spaMarker'), 'stay')
  assert.equal(await evaluate("Boolean(document.querySelector('[data-action=\"revoke-instance\"]'))"), false)
  assert.equal(await evaluate("Boolean(document.querySelector('[data-action=\"restore-instance\"]'))"), false)
  await evaluate(`document.querySelector('[data-action="delete-instance"][data-id="${enrolled2.instanceId}"]').click()`)
  await until(evaluate, "document.querySelector('[data-confirm-ok]')", 'delete-instance confirmation')
  const deleteInstanceDialog = await evaluate("document.querySelector('#modalRoot').innerText")
  assert.match(deleteInstanceDialog, /删除实例/)
  assert.match(deleteInstanceDialog, /连接密钥/)
  await evaluate("document.querySelector('[data-confirm-ok]').click()")
  await until(evaluate, `!document.querySelector('[data-action="delete-instance"][data-id="${enrolled2.instanceId}"]')`, 'deleted instance removed')
  assert.equal(app.store.getInstance(enrolled2.instanceId), undefined)
  assert.equal(app.store.listEnrollmentKeys().some(key => key.id === enrollment2.id), false)
  for (let i = 0; i < 200 && plugin2.readyState !== NodeWebSocket.CLOSED; i += 1) await sleep(20)
  assert.equal(plugin2.readyState, NodeWebSocket.CLOSED)

  // Appearance follows the OS by default, supports explicit light/dark
  // overrides, and remembers the choice in this browser.
  await evaluate("document.querySelector('a.nav-link[data-view=\"settings\"]').click()")
  await until(evaluate, "location.pathname === '/settings' && document.querySelector('.appearance-panel')", 'appearance settings')
  assert.equal(await evaluate("document.documentElement.dataset.colorMode"), 'system')
  assert.equal(await evaluate("document.documentElement.dataset.colorScheme"), await evaluate("matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'"))
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await until(evaluate, "document.documentElement.dataset.colorScheme === 'light'", 'system light mode')
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await until(evaluate, "document.documentElement.dataset.colorScheme === 'dark'", 'system dark mode')
  assert.equal(await evaluate("matchMedia('(prefers-color-scheme: dark)').matches"), true)
  await screenshot('desktop-settings-dark.png')
  await evaluate("document.querySelector('.appearance-panel [data-theme-mode-option=\"light\"]').click()")
  assert.equal(await evaluate("document.documentElement.dataset.colorMode"), 'light')
  assert.equal(await evaluate("document.documentElement.dataset.colorScheme"), 'light')
  assert.equal(await evaluate("document.querySelectorAll('.appearance-panel [data-theme-palette-option]').length"), 5)
  await evaluate("document.querySelector('.appearance-panel [data-theme-palette-option=\"tide\"]').click()")
  assert.equal(await evaluate("document.documentElement.dataset.themePalette"), 'tide')
  assert.equal(await evaluate("localStorage.getItem('dsh-relay:theme-palette')"), 'tide')
  assert.equal(await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--forest').trim()"), '#0e4652')
  await screenshot('desktop-settings-light-tide.png')
  await evaluate("document.querySelector('.appearance-panel [data-theme-mode-option=\"dark\"]').click()")
  assert.equal(await evaluate("document.documentElement.dataset.colorMode"), 'dark')
  assert.equal(await evaluate("document.documentElement.dataset.colorScheme"), 'dark')
  assert.equal(await evaluate("localStorage.getItem('dsh-relay:color-mode')"), 'dark')
  await send('Page.navigate', { url: `${base}/settings` })
  await until(evaluate, "location.pathname === '/settings' && document.querySelector('.appearance-panel')", 'appearance settings after reload')
  assert.equal(await evaluate("document.documentElement.dataset.colorScheme"), 'dark')
  assert.equal(await evaluate("document.documentElement.dataset.themePalette"), 'tide')
  assert.equal(await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--forest').trim()"), '#82d6df')
  await evaluate("document.querySelector('#themeBtn').click()")
  await until(evaluate, "!document.querySelector('#themePopover').hidden", 'topbar appearance popover')
  assert.equal(await evaluate("document.querySelector('#themePopover [data-theme-mode-option][aria-checked=\"true\"]')?.dataset.themeModeOption"), 'dark')
  assert.equal(await evaluate("document.querySelector('#themePopover [data-theme-palette-option][aria-checked=\"true\"]')?.dataset.themePaletteOption"), 'tide')
  await screenshot('desktop-theme-popover-dark.png')
  await evaluate("document.querySelector('#themePopover [data-theme-close]').click()")
  await until(evaluate, "document.querySelector('#themePopover').hidden", 'topbar appearance popover closed')

  await evaluate("document.querySelector('a.side-sessions-title').click()")
  await until(evaluate, "location.pathname === '/' && document.querySelector('.instance-card')", 'dark home')
  await screenshot('desktop-home-dark.png')
  await until(evaluate, "document.querySelector('[data-action=\"side-open-session\"][data-session-id=\"ui-session\"]')", 'dark session entry')
  await evaluate("document.querySelector('[data-action=\"side-open-session\"][data-session-id=\"ui-session\"]').click()")
  await until(evaluate, "location.pathname.startsWith('/s/') && document.querySelector('#sessionApp')?.dataset.presence === 'online'", 'dark session')
  await screenshot('desktop-session-dark.png')
  await send('Page.navigate', { url: `${base}/relay/` })
  await until(evaluate, "document.querySelector('#statusCard')", 'public status page')
  await screenshot('status-dark.png')
  await send('Network.clearBrowserCookies')
  await send('Page.navigate', { url: `${base}/` })
  await until(evaluate, "document.querySelector('#loginForm')", 'passkey login form')
  await screenshot('login-dark.png')
  assert.equal(await evaluate("document.documentElement.dataset.colorScheme"), 'dark')
  await evaluate("document.querySelector('#authThemeBtn').click()")
  await until(evaluate, "!document.querySelector('#themePopover').hidden", 'login theme popover')
  await screenshot('login-theme-popover-dark.png')
  await evaluate("document.querySelector('#themePopover [data-theme-mode-option=\"system\"]').click()")
  await evaluate("document.querySelector('#themePopover [data-theme-palette-option=\"evergreen\"]').click()")
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await until(evaluate, "document.documentElement.dataset.colorScheme === 'light'", 'system light restored')
  assert.equal(await evaluate("localStorage.getItem('dsh-relay:color-mode')"), 'system')
  assert.equal(await evaluate("localStorage.getItem('dsh-relay:theme-palette')"), 'evergreen')
  await evaluate("document.querySelector('#themePopover [data-theme-close]').click()")
  await until(evaluate, "document.querySelector('#themePopover').hidden", 'login theme popover closed')

  const errors = pageErrors.filter(error => !String(error).includes('favicon'))
  assert.deepEqual(errors, [], 'admin UI should not raise uncaught errors')
  await send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: virtualAuthenticator.authenticatorId })
  console.log('admin ui check ok')
} finally {
  try { cdp?.ws?.close() } catch {}
  try { plugin.close() } catch {}
  try { plugin2.close() } catch {}
  try { browser.kill() } catch {}
  if (browser.exitCode === null) await Promise.race([new Promise(resolve => browser.once('exit', resolve)), sleep(2500)])
  await app.close()
  await rm(dataDir, { recursive: true, force: true }).catch(() => {})
  await rm(profileDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {})
}
