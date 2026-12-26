/**
 * Preview-only DSH plugin. It is installed into an isolated preview profile by
 * scripts/preview/runner.mjs and never belongs to a published plugin package.
 *
 * The runner passes the selected scenario directory and status path in the
 * environment. This plugin imports the scenario entry only when one is
 * selected, applies its fake data through the API below, and reports the
 * result to the runner-owned control page.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { seedPreviewHistory } from './seed.js'

export const name = 'preview-kit'

function writeStatus(file, value) {
  if (!file) return
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify({ at: Date.now(), ...value }, null, 2)}\n`)
  } catch (error) {
    console.error(`preview-kit: could not write status: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function readJsonBody(request) {
  let text
  try {
    text = await request.text()
  } catch {
    return { ok: false, error: 'bad-request' }
  }
  if (Buffer.byteLength(text, 'utf8') > 16 * 1024) return { ok: false, error: 'payload-too-large' }
  try {
    return { ok: true, value: text === '' ? {} : JSON.parse(text) }
  } catch {
    return { ok: false, error: 'bad-request' }
  }
}

/**
 * Send one preview-only local notification whose click target is the session
 * that owns the row button. The notification travels through the real
 * dsh-notify hub, so it uses whichever local transport the current client has:
 * browser Web Notifications or the Windows Desktop toast bridge.
 */
async function notifySession(ctx, request) {
  const body = await readJsonBody(request)
  if (!body.ok) return jsonResponse(400, { ok: false, error: body.error })
  const value = body.value !== null && typeof body.value === 'object' ? body.value : {}
  const sessionId = typeof value.sessionId === 'string' ? value.sessionId : ''
  if (sessionId === '' || sessionId.length > 512 || /[\u0000-\u001f\u007f]/u.test(sessionId)) {
    return jsonResponse(400, { ok: false, error: 'invalid-session' })
  }
  if (ctx.get('notify') === undefined) return jsonResponse(503, { ok: false, error: 'notify-unavailable' })
  if (typeof ctx.waterfall !== 'function') return jsonResponse(503, { ok: false, error: 'waterfall-unavailable' })

  const rawTitle = typeof value.displayTitle === 'string' ? value.displayTitle.trim() : ''
  const title = rawTitle === '' ? sessionId : rawTitle.slice(0, 120)
  const reason = `预览测试：点击通知回到「${title}」`
  const workspace = process.env.DSH_PREVIEW_WORKSPACE_DIR ?? ''
  // sessionVars falls back to the basename of header.cwd when no title service
  // knows this synthetic agent session. A title-shaped cwd keeps the toast
  // heading recognizable in the preview without touching the real session.
  const heading = rawTitle !== '' && !/[\\/]/u.test(rawTitle) ? title : workspace
  const agent = {
    id: `preview-kit:${sessionId}`,
    status: 'idle',
    session: {
      id: sessionId,
      header: {
        cwd: heading,
        origin: 'root',
        delegationDepth: 0,
      },
    },
  }
  try {
    await ctx.waterfall('approval/request', {
      agent,
      toolName: 'preview-kit',
      callId: `preview-kit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      reason,
      displayReason: {
        en: `Preview test: click the notification to return to "${title}"`,
        zh: reason,
      },
    }, async () => 'allowed-once')
  } catch (error) {
    return jsonResponse(500, { ok: false, error: messageOf(error) })
  }
  return jsonResponse(200, { ok: true })
}

function scenarioEntry(scenarioDir) {
  try {
    const manifest = JSON.parse(readFileSync(join(scenarioDir, 'scenario.json'), 'utf8'))
    const entry = typeof manifest.entry === 'string' && manifest.entry ? manifest.entry : './scenario.mjs'
    const full = resolve(scenarioDir, entry)
    if (!full.startsWith(resolve(scenarioDir) + sep) && full !== resolve(scenarioDir)) {
      throw new Error('scenario entry leaves the scenario directory')
    }
    return full
  } catch (error) {
    throw new Error(`invalid scenario manifest: ${messageOf(error)}`)
  }
}

function waitFor(ctx, name, timeoutMs = 15_000) {
  return new Promise((resolveService, rejectService) => {
    const deadline = Date.now() + timeoutMs
    const timer = setInterval(() => {
      let found
      try { found = ctx.get(name) } catch { found = undefined }
      if (found !== undefined) {
        clearInterval(timer)
        resolveService(found)
        return
      }
      if (Date.now() >= deadline) {
        clearInterval(timer)
        rejectService(new Error(`service ${JSON.stringify(name)} did not appear within ${timeoutMs}ms`))
      }
    }, 50)
  })
}

function previewApi(ctx, scenarioDir, cleanups) {
  return {
    ctx,
    scenarioDir,
    pluginDir: resolve(scenarioDir, '..', '..', '..'),
    dshHome: process.env.DSH_HOME,
    waitFor: (serviceName, timeoutMs) => waitFor(ctx, serviceName, timeoutMs),
    waterfall: (event, payload, fallback) => ctx.waterfall(event, payload, fallback),
    emit: (event, payload) => {
      if (typeof ctx.emit !== 'function') throw new Error('this DSH Context has no emit()')
      return ctx.emit(event, payload)
    },
    readFixture: (file) => readFileSync(join(scenarioDir, 'fixtures', file)),
    readJson: (file) => JSON.parse(readFileSync(join(scenarioDir, 'fixtures', file), 'utf8')),
    cleanup: (dispose) => {
      if (typeof dispose === 'function') cleanups.push(dispose)
    },
    log: (message) => console.log(`[preview-kit] ${message}`),
  }
}

export function apply(ctx) {
  const scenarioDir = process.env.DSH_PREVIEW_SCENARIO
  const statusFile = process.env.DSH_PREVIEW_STATUS
  const scenarioId = process.env.DSH_PREVIEW_SCENARIO_ID || null
  const cleanups = []

  ctx.inject(['connection'], (scope) => {
    scope.effect(() => {
      const connection = scope.get('connection')
      if (connection === undefined) return
      try {
        return connection.fetch.register({
          path: '/api/preview-kit/notify-session',
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: request => notifySession(ctx, request),
        })
      } catch (error) {
        console.error(`preview-kit: could not register the session notification route: ${messageOf(error)}`)
      }
    }, 'preview-kit: session notification route')
  })

  ctx.effect(() => {
    void (async () => {
      if (process.env.DSH_PREVIEW_WORKSPACE_DIR) {
        await seedPreviewHistory(ctx, {
          waitFor: (name, timeoutMs) => waitFor(ctx, name, timeoutMs),
          log: (message) => console.log(`[preview-kit] ${message}`),
        })
      }
      if (!scenarioDir) {
        writeStatus(statusFile, { ok: true, scenarioId: null, applied: false, message: 'no scenario selected' })
        return
      }
      if (!existsSync(scenarioDir)) throw new Error(`scenario directory does not exist: ${scenarioDir}`)
      const entry = scenarioEntry(scenarioDir)
      const module = await import(`${pathToFileURL(entry).href}?preview=${Date.now()}`)
      const applyScenario = typeof module.apply === 'function' ? module.apply : module.default
      if (typeof applyScenario !== 'function') {
        writeStatus(statusFile, { ok: true, scenarioId, applied: false, message: 'scenario has no apply step' })
        return
      }
      const api = previewApi(ctx, scenarioDir, cleanups)
      await applyScenario(api)
      writeStatus(statusFile, { ok: true, scenarioId, applied: true, message: 'scenario applied' })
    })().catch((error) => {
      writeStatus(statusFile, { ok: false, scenarioId, applied: false, error: messageOf(error) })
      console.error(`[preview-kit] scenario failed: ${messageOf(error)}`)
    })
    return () => {
      for (const dispose of cleanups.splice(0)) {
        try { dispose() } catch {}
      }
    }
  }, 'preview-kit: scenario')
}
