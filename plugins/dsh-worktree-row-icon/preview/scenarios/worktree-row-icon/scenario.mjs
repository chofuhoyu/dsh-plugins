/**
 * Preview data for the row icon: stored Sessions that show how the icon
 * follows worktrees recorded in their logs. One Session started in a worktree,
 * one created and entered one with the worktree tool, one entered an existing
 * worktree with the tool, one returned to the project directory after using
 * one, and one never used one. The real worktree projections own the view
 * values; no model or remote service is used.
 */

import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const SESSION_FORMAT_VERSION = 4
const WORKTREE_BRANCH = 'preview-worktree-row-icon'
const BASE_COMMIT = '0123456789abcdef0123456789abcdef01234567'
const SESSIONS = [
  {
    id: 'preview-sample-worktree-tool-created',
    title: '示例会话：工具新建并进入工作树',
    createdAgoMs: 30_000,
    mode: 'tool-created',
    worktreeName: 'row-icon-tool-created',
    user: '用 enter_worktree 新建并进入一个工作树。',
    assistant: '这个会话通过工作树工具新建并进入工作树，因此会话行应显示分支图标。',
  },
  {
    id: 'preview-sample-worktree-tool-entered',
    title: '示例会话：工具进入已有工作树',
    createdAgoMs: 90_000,
    mode: 'tool-entered',
    worktreeName: 'row-icon-tool-entered',
    user: '用 enter_worktree 进入已有的工作树。',
    assistant: '这个会话通过工作树工具进入已有工作树，因此会话行应显示分支图标。',
  },
  {
    id: 'preview-sample-worktree-started',
    title: '示例会话：启动时在工作树中',
    createdAgoMs: 150_000,
    mode: 'started',
    worktreeName: 'row-icon-started',
    user: '确认这个会话启动时就在工作树中。',
    assistant: '这个会话在新建时就请求了工作树，因此会话行应显示分支图标。',
  },
  {
    id: 'preview-sample-worktree-left',
    title: '示例会话：曾进入工作树后退出',
    createdAgoMs: 10 * 60_000,
    mode: 'left',
    worktreeName: 'row-icon-left',
    user: '这个会话已经退出工作树了吗？',
    assistant: '这个会话曾进入工作树后回到项目目录，因此会话行仍应显示分支图标。',
  },
  {
    id: 'preview-sample-worktree-never',
    title: '示例会话：未使用工作树',
    createdAgoMs: 12 * 60_000,
    mode: 'never',
    worktreeName: 'row-icon-never',
    user: '这个会话没有使用过工作树吗？',
    assistant: '这个会话没有工作树记录，因此会话行不应显示工作树图标。',
  },
]

function createdRecord(sample, worktreePath, projectPath) {
  return {
    path: worktreePath,
    branch: WORKTREE_BRANCH,
    baseCommit: BASE_COMMIT,
    repositoryRoot: projectPath,
  }
}

function buildEvents(sample, createdAt, projectPath, worktreePath) {
  let seq = 0
  let time = createdAt
  const events = []
  const add = (type, data, extra = {}) => {
    events.push({ type, data, ...extra, seq: seq++, time: time++ })
  }

  if (sample.mode === 'started') {
    add('plugin:worktree/request', { action: 'request', from: 'refs/heads/main' }, { ignorable: true })
  }

  add('turn/start', { turn: 1 })
  add('user/message', {
    id: `${sample.id}-user-1`,
    role: 'user',
    content: [{ type: 'text', text: sample.user }],
    source: { kind: 'user' },
  }, { surfaceOp: 'append' })
  add('session/title', { title: sample.title, messageSeqs: [], source: { kind: 'user' } })

  if (sample.mode === 'started') {
    add('workspace-root/change', { cwd: worktreePath })
    add('plugin:worktree/created', createdRecord(sample, worktreePath, projectPath), { ignorable: true })
  }

  add('step/start', { turn: 1, step: 1 })
  add('assistant/message', {
    turn: 1,
    step: 1,
    message: {
      id: `${sample.id}-assistant-1`,
      role: 'assistant',
      content: [{ type: 'text', text: sample.assistant }],
      source: { kind: 'model', provider: 'preview-fixture', model: 'deterministic' },
    },
    stream: [
      { type: 'chunk', time: 0, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
      { type: 'text-chunks', time0: 0, index: 0, dt: [], texts: [sample.assistant] },
      { type: 'chunk', time: 0, chunk: { type: 'block-end', index: 0, block: { type: 'text', text: sample.assistant } } },
      { type: 'chunk', time: 0, chunk: { type: 'finish', reason: { kind: 'stop' } } },
    ],
  }, { surfaceOp: 'append' })

  if (sample.mode === 'tool-created' || sample.mode === 'left') {
    add('workspace-root/change', { cwd: worktreePath })
    add('plugin:worktree/created', createdRecord(sample, worktreePath, projectPath), { ignorable: true })
  } else if (sample.mode === 'tool-entered') {
    add('workspace-root/change', { cwd: worktreePath })
    add('plugin:worktree/entered', {
      path: worktreePath,
      branch: WORKTREE_BRANCH,
      repositoryRoot: projectPath,
    }, { ignorable: true })
  }

  if (sample.mode === 'left') add('workspace-root/change', { cwd: projectPath })

  add('step/end', { turn: 1, step: 1 })
  add('turn/end', { turn: 1, reason: { kind: 'completed' } })

  return events
}

async function waitForProjection(projections, key, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (!projections.summaryKeys().has(key)) {
    if (Date.now() >= deadline) throw new Error(`the preview did not register the ${key} projection`)
    await new Promise(resolve => setTimeout(resolve, 50))
  }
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
  await waitForProjection(projections, 'sessionWorktree')
  await waitForProjection(projections, 'worktreeRowIcon')
  preview.log('scenario: worktree and projection services are ready')

  const projectPath = workingDirectory.defaultDirectory
  const workspace = workspaceRegistry.list().find((item) => {
    try {
      return workspaceRegistry.environments.mainDirectory(item.defaultEnvironmentId) === projectPath
    } catch {
      return false
    }
  })
  if (workspace === undefined) throw new Error('the preview default workspace is unavailable')

  const now = Date.now()
  for (const sample of SESSIONS) {
    const createdAt = now - sample.createdAgoMs
    const worktreePath = sample.mode === 'never'
      ? null
      : join(dirname(projectPath), 'worktrees', sample.worktreeName)
    if (worktreePath !== null) mkdirSync(worktreePath, { recursive: true })
    let data
    try {
      preview.log(`scenario: creating ${sample.id} with header cwd ${projectPath} and worktree ${worktreePath}`)
      data = await sessionData.create({
        version: SESSION_FORMAT_VERSION,
        id: sample.id,
        createdAt,
        isSeeded: false,
        cwd: projectPath,
        delegationDepth: 0,
        agentPreset: 'standard',
      }, { seed: buildEvents(sample, createdAt, projectPath, worktreePath) })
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

  preview.log(`created worktree preview Sessions in ${projectPath}: ${SESSIONS.map(sample => sample.id).join(', ')}`)
}
