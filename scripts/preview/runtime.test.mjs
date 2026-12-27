import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import test from 'node:test'

import {
  DshPreviewRuntime, cleanupPreviewRuntime, dshVersion, previewPatch, previewRuntimeRoot,
  resolveDshBin, scenarioRuntimePath,
} from './runtime.mjs'

function fixtureDir(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function desktopCli(root) {
  return join(root, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd')
}

function writeDesktopCli(root) {
  const cli = desktopCli(root)
  mkdirSync(dirname(cli), { recursive: true })
  writeFileSync(cli, '')
  return cli
}

function longPath(target) {
  const absolute = resolve(target)
  if (process.platform !== 'win32') return absolute
  return absolute.startsWith('\\\\') ? `\\\\?\\UNC\\${absolute.slice(2)}` : `\\\\?\\${absolute}`
}

function removeTree(target) {
  rmSync(longPath(target), { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
}

test('DSH_BIN takes precedence over automatic discovery', () => {
  assert.equal(resolveDshBin({ DSH_BIN: 'D:\\tools\\dsh.cmd' }, 'win32'), 'D:\\tools\\dsh.cmd')
})

test('Windows discovery follows DSH_NODE_EXECUTABLE', (t) => {
  const appRoot = join(fixtureDir(t, 'dsh-preview-desktop-'), 'DeepSeek Harness')
  const cli = writeDesktopCli(appRoot)
  assert.equal(resolveDshBin({ DSH_NODE_EXECUTABLE: join(appRoot, 'DeepSeek Harness.exe') }, 'win32'), cli)
})

test('Windows discovery falls back to the per-user install location', (t) => {
  const localAppData = fixtureDir(t, 'dsh-preview-local-')
  const appRoot = join(localAppData, 'Programs', 'DeepSeek Harness')
  const cli = writeDesktopCli(appRoot)
  assert.equal(resolveDshBin({ LOCALAPPDATA: localAppData }, 'win32'), cli)
})

test('Windows discovery falls back to dsh when no Desktop install is present', () => {
  assert.equal(resolveDshBin({}, 'win32'), 'dsh')
  assert.equal(resolveDshBin({}, 'linux'), 'dsh')
})

test('Windows .cmd shims run with spaces in their path', { skip: process.platform !== 'win32' }, async (t) => {
  const dir = fixtureDir(t, 'dsh-preview-cmd-')
  const shim = join(dir, 'dsh shim.cmd')
  writeFileSync(shim, '@echo off\r\necho fixture-dsh-1.2.3\r\n')
  assert.equal(await dshVersion(shim), 'fixture-dsh-1.2.3')
})

test('preview runtime paths use fixed short hashes without the raw branch or scenario names', (t) => {
  const repo = fixtureDir(t, 'dsh-preview-repo-')
  const branch = `feature/${'very-long-branch-name-'.repeat(3)}`
  const scenarioId = `scenario-${'very-long-scenario-name-'.repeat(3)}`
  const pluginDir = join(repo, 'plugins', 'dsh-notify')

  const stableRoot = previewRuntimeRoot(repo, branch)
  const runtimeDir = scenarioRuntimePath(repo, scenarioId, { branch, pluginDir })

  assert.equal(previewRuntimeRoot(repo, branch), stableRoot, 'the same checkout and branch must stay stable')
  assert.equal(scenarioRuntimePath(repo, scenarioId, { branch, pluginDir }), runtimeDir, 'the same plugin and scenario must stay stable')
  assert.match(basename(stableRoot), /^dsh-[0-9a-f]{12}$/)
  assert.match(basename(runtimeDir), /^[0-9a-f]{12}$/)
  assert.ok(runtimeDir.startsWith(stableRoot + sep))
  assert.equal(
    runtimeDir.length,
    join(tmpdir(), 'dsh-000000000000', '000000000000').length,
    'the path shape must stay at the OS temp directory plus two fixed-length hash segments',
  )
  assert.ok(runtimeDir.length <= 150, `preview runtime path is unexpectedly long (${runtimeDir.length}): ${runtimeDir}`)
  assert.doesNotMatch(runtimeDir, /very-long-branch-name/)
  assert.doesNotMatch(runtimeDir, /very-long-scenario-name/)
  assert.equal(runtimeDir.includes(scenarioId), false)
})

test('preview runtime paths do not collide across worktrees, branches, plugins, or scenarios', (t) => {
  const repo = fixtureDir(t, 'dsh-preview-one-')
  const otherRepo = fixtureDir(t, 'dsh-preview-two-')
  const pluginDir = join(repo, 'plugins', 'dsh-notify')
  const otherPluginDir = join(repo, 'plugins', 'dsh-bark')
  const branch = 'preview-isolation'

  const first = scenarioRuntimePath(repo, 'first', { branch, pluginDir })
  const second = scenarioRuntimePath(repo, 'second', { branch, pluginDir })
  const otherPlugin = scenarioRuntimePath(repo, 'first', { branch, pluginDir: otherPluginDir })
  const otherBranch = scenarioRuntimePath(repo, 'first', { branch: 'other-branch', pluginDir })
  const otherWorktree = scenarioRuntimePath(otherRepo, 'first', { branch, pluginDir: join(otherRepo, 'plugins', 'dsh-notify') })

  assert.equal(new Set([first, second, otherPlugin, otherBranch, otherWorktree]).size, 5)
  assert.ok(second.startsWith(previewRuntimeRoot(repo, branch) + sep))
  assert.ok(otherPlugin.startsWith(previewRuntimeRoot(repo, branch) + sep))
  assert.ok(otherBranch.startsWith(previewRuntimeRoot(repo, 'other-branch') + sep))
  assert.ok(otherWorktree.startsWith(previewRuntimeRoot(otherRepo, branch) + sep))
})

test('preview runtime paths distinguish companion plugin sets', (t) => {
  const repo = fixtureDir(t, 'dsh-preview-companions-')
  const pluginDir = join(repo, 'plugins', 'dsh-auto-review-feedback')
  const notifyDir = join(repo, 'plugins', 'dsh-notify')
  const relayDir = join(repo, 'plugins', 'dsh-relay')
  const options = { branch: 'companions', pluginDir }

  const single = scenarioRuntimePath(repo, 'unified', options)
  const withNotify = scenarioRuntimePath(repo, 'unified', { ...options, pluginDirs: [pluginDir, notifyDir] })
  const withRelay = scenarioRuntimePath(repo, 'unified', { ...options, pluginDirs: [pluginDir, relayDir] })

  assert.equal(new Set([single, withNotify, withRelay]).size, 3)
  assert.ok(withNotify.startsWith(previewRuntimeRoot(repo, 'companions') + sep))
})

test('generated preview patch isolates the default workspace and preserves scenario patches', (t) => {
  const root = fixtureDir(t, 'dsh-preview-patch-')
  const runtimeDir = scenarioRuntimePath(root, 'patch-scenario', {
    branch: 'patch-branch',
    pluginDir: join(root, 'plugin'),
  })
  const scenarioPatch = [
    { id: 'notify', config: { enabled: false, routes: { local: { approval: false } } } },
    { id: 'ui-settings-models', config: { credentialOnboarding: true } },
  ]
  const before = JSON.stringify(scenarioPatch)
  const patch = previewPatch(runtimeDir, scenarioPatch)
  const workspaceConfig = patch[0]

  assert.deepEqual(workspaceConfig, {
    id: 'workspace-controller',
    config: { documentsDirectory: resolve(runtimeDir) },
  })
  const defaultWorkspace = join(workspaceConfig.config.documentsDirectory, 'deepseek-harness', 'default-workspace')
  assert.ok(defaultWorkspace.startsWith(resolve(runtimeDir) + sep))
  assert.deepEqual(patch.slice(1), scenarioPatch)
  assert.equal(JSON.stringify(scenarioPatch), before, 'generating the baseline must not mutate the scenario patch')

  const deliberateOverride = {
    id: 'workspace-controller',
    config: { documentsDirectory: join(root, 'explicit-scenario-directory') },
  }
  const overridden = previewPatch(runtimeDir, [deliberateOverride, ...scenarioPatch])
  assert.equal(overridden.at(-1), scenarioPatch.at(-1))
  assert.deepEqual(overridden.slice(1), [deliberateOverride, ...scenarioPatch])
  assert.ok(overridden.indexOf(deliberateOverride) > overridden.indexOf(workspaceConfig))
})

test('preview cleanup removes paths longer than 260 characters and refuses paths outside the temp root', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-preview-cleanup-'))
  t.after(() => removeTree(root))
  const branch = 'cleanup-branch'
  const pluginDir = join(root, 'plugin')
  const runtimeDir = scenarioRuntimePath(root, 'long-path-scenario', { branch, pluginDir })
  const siblingDir = scenarioRuntimePath(root, 'other-scenario', { branch, pluginDir })
  const previewRoot = previewRuntimeRoot(root, branch)
  const outsideDir = join(root, 'outside-preview-root')

  mkdirSync(longPath(runtimeDir), { recursive: true })
  mkdirSync(longPath(siblingDir), { recursive: true })
  writeFileSync(join(siblingDir, 'keep.txt'), 'sibling')
  mkdirSync(outsideDir, { recursive: true })
  writeFileSync(join(outsideDir, 'keep.txt'), 'outside')

  let nested = runtimeDir
  for (let index = 0; index < 7; index += 1) {
    nested = join(nested, `dsh-preview-long-path-segment-${index}`)
  }
  const sessionLog = join(nested, 'session.v4.jsonl.zstd')
  mkdirSync(longPath(nested), { recursive: true })
  writeFileSync(longPath(sessionLog), 'preview session log')
  assert.ok(sessionLog.length > 260, `expected a path above MAX_PATH, got ${sessionLog.length} characters`)

  const scenarioId = 'long-path-scenario'
  assert.throws(
    () => cleanupPreviewRuntime(root, outsideDir, { branch, pluginDir, scenarioId }),
    /outside preview runtime root/,
  )
  assert.throws(
    () => cleanupPreviewRuntime(root, previewRoot, { branch, pluginDir, scenarioId }),
    /outside preview runtime root/,
  )
  assert.throws(
    () => cleanupPreviewRuntime(root, siblingDir, { branch, pluginDir, scenarioId }),
    /different preview runtime/,
  )
  assert.equal(readFileSync(join(outsideDir, 'keep.txt'), 'utf8'), 'outside')
  assert.equal(readFileSync(join(siblingDir, 'keep.txt'), 'utf8'), 'sibling')

  cleanupPreviewRuntime(root, runtimeDir, { branch, pluginDir, scenarioId })
  assert.equal(existsSync(longPath(runtimeDir)), false)
  assert.equal(existsSync(longPath(sessionLog)), false)
  assert.equal(existsSync(longPath(previewRoot)), true, 'the shared preview root stays while a sibling scenario exists')
  assert.equal(readFileSync(join(siblingDir, 'keep.txt'), 'utf8'), 'sibling')

  cleanupPreviewRuntime(root, siblingDir, { branch, pluginDir, scenarioId: 'other-scenario' })
  assert.equal(existsSync(longPath(previewRoot)), false, 'the empty per-checkout root is pruned')
  assert.equal(existsSync(outsideDir), true)
  assert.equal(readFileSync(join(outsideDir, 'keep.txt'), 'utf8'), 'outside')
})

test('stopping a runtime removes its disposable directory', async (t) => {
  const root = fixtureDir(t, 'dsh-preview-stop-')
  const branch = 'stop-branch'
  const runtime = new DshPreviewRuntime({
    root,
    pluginDir: join(root, 'plugin'),
    pluginName: 'fixture-plugin',
    kitDir: join(root, 'kit'),
    dshBin: 'fixture-dsh',
    scenario: { id: 'stop-cleanup' },
    branch,
    dshVersion: 'fixture',
    pluginVersion: '0.0.0',
    build: false,
  })
  mkdirSync(runtime.runtimeDir, { recursive: true })
  writeFileSync(join(runtime.runtimeDir, 'status.json'), '{}')

  await runtime.stop()

  assert.equal(existsSync(runtime.runtimeDir), false)
  assert.equal(existsSync(previewRuntimeRoot(root, branch)), false)
})
