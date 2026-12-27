/**
 * Preview data for the row icon: two stored Sessions with the same recorded
 * worktree, one whose working directory is still inside it and one that has
 * returned to the project directory. The real worktree projection owns the
 * view value; no model or remote service is used.
 */

import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const SESSION_FORMAT_VERSION = 4
const WORKTREE_BRANCH = 'preview-worktree-row-icon'
const BASE_COMMIT = '0123456789abcdef0123456789abcdef01234567'
const SESSIONS = [
  {
    id: 'preview-sample-worktree-active',
    title: '示例会话：在自己的工作树中',
    createdAgoMs: 30_000,
    inWorktree: true,
    user: '确认这个会话正在自己的工作树中运行。',
    assistant: '这个会话的工作目录位于自己的工作树内，因此会话行应显示分支图标。',
  },
  {
    id: 'preview-sample-worktree-left',
    title: '示例会话：已回到项目目录',
    createdAgoMs: 10 * 60_000,
    inWorktree: false,
    user: '这个会话已经切换回项目目录了吗？',
    assistant: '这个会话的工作目录已经回到项目目录，因此会话行不应显示工作树图标。',
  },
]

function buildEvents({ id, title, user, assistant }, createdAt, worktreePath, projectPath) {
  let seq = 0
  let time = createdAt
  const events = []
  const add = (type, data, extra = {}) => {
    events.push({ type, data, ...extra, seq: seq++, time: time++ })
  }

  // The worktree records must precede the turn and step boundaries that lock
  // the projection. Both Sessions share the recorded creation; only the header
  // working directory differs.
  add('plugin:worktree/request', { action: 'request', from: 'refs/heads/main' }, { ignorable: true })
  add('plugin:worktree/created', {
    path: worktreePath,
    branch: WORKTREE_BRANCH,
    baseCommit: BASE_COMMIT,
    repositoryRoot: projectPath,
  }, { ignorable: true })

  add('turn/start', { turn: 1 })
  add('user/message', {
    id: `${id}-user-1`,
    role: 'user',
    content: [{ type: 'text', text: user }],
    source: { kind: 'user' },
  }, { surfaceOp: 'append' })
  add('session/title', { title, messageSeqs: [], source: { kind: 'user' } })
  add('step/start', { turn: 1, step: 1 })
  add('assistant/message', {
    turn: 1,
    step: 1,
    message: {
      id: `${id}-assistant-1`,
      role: 'assistant',
      content: [{ type: 'text', text: assistant }],
      source: { kind: 'model', provider: 'preview-fixture', model: 'deterministic' },
    },
    stream: [
      { type: 'chunk', time: 0, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
      { type: 'text-chunks', time0: 0, index: 0, dt: [], texts: [assistant] },
      { type: 'chunk', time: 0, chunk: { type: 'block-end', index: 0, block: { type: 'text', text: assistant } } },
      { type: 'chunk', time: 0, chunk: { type: 'finish', reason: { kind: 'stop' } } },
    ],
  }, { surfaceOp: 'append' })
  add('step/end', { turn: 1, step: 1 })
  add('turn/end', { turn: 1, reason: { kind: 'completed' } })

  return events
}

export default async function apply(preview) {
  preview.log('scenario: starting worktree row data')
  const sessions = await preview.waitFor('sessions', 20_000)
  const sessionData = await preview.waitFor('sessionData', 20_000)
  const workspaceRegistry = await preview.waitFor('workspaceRegistry', 20_000)
  const workingDirectory = await preview.waitFor('workingDirectory', 20_000)
  const projectionCache = await preview.waitFor('sessionProjectionCache', 20_000)
  await preview.waitFor('worktrees', 20_000)
  const projections = await preview.waitFor('sessionProjections', 20_000)
  preview.log('scenario: worktree and projection services are ready')

  if (!projections.summaryKeys().has('sessionWorktree')) {
    throw new Error('the worktree service did not register the sessionWorktree projection')
  }

  const projectPath = workingDirectory.defaultDirectory
  const workspace = workspaceRegistry.list().find((item) => {
    try {
      return workspaceRegistry.environments.mainDirectory(item.defaultEnvironmentId) === projectPath
    } catch {
      return false
    }
  })
  if (workspace === undefined) throw new Error('the preview default workspace is unavailable')

  const worktreePath = join(dirname(projectPath), 'worktrees', 'row-icon-worktree')
  mkdirSync(worktreePath, { recursive: true })

  const now = Date.now()
  for (const sample of SESSIONS) {
    const createdAt = now - sample.createdAgoMs
    const cwd = sample.inWorktree ? worktreePath : projectPath
    let data
    try {
      preview.log(`scenario: creating ${sample.id} with cwd ${cwd}`)
      data = await sessionData.create({
        version: SESSION_FORMAT_VERSION,
        id: sample.id,
        createdAt,
        isSeeded: false,
        cwd,
        delegationDepth: 0,
        agentPreset: 'standard',
      }, { seed: buildEvents(sample, createdAt, worktreePath, projectPath) })
      const session = sessions.prepare(data, { mode: 'create' })
      await data.flush()
      await projectionCache.write(session)
      await workspace.attachSession(sample.id)
      preview.log(`scenario: created ${sample.id}`)
    } catch (error) {
      preview.log(`scenario: failed for ${sample.id}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
      throw error
    } finally {
      try { await data?.close() } catch {}
    }
  }

  preview.log(`created worktree preview Sessions in ${projectPath}: active=${SESSIONS[0].id}, returned=${SESSIONS[1].id}`)
}
