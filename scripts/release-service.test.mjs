import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), 'release-service.mjs')
const SERVICE = 'dsh-relay-server'
const IMAGE_REPOSITORY = 'ccr.ccs.tencentyun.com/ryohai/dsh-relay-server'
const MANIFEST_PATH = 'k3s/manifests/apps/dsh-relay-server/deployment.yaml'

function git(cwd, args, options = {}) {
  const result = spawnSync('git', args, {
    cwd,
    input: options.input,
    encoding: 'utf8',
    env: { ...process.env, ...options.env },
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(`git ${args.join(' ')} failed in ${cwd}:\n${result.stderr}\n${result.stdout}`)
  }
  return result
}

function configure(repo) {
  for (const [key, value] of [
    ['user.name', 'Release Service Test'],
    ['user.email', 'release-service@example.invalid'],
    ['commit.gpgsign', 'false'],
    ['core.autocrlf', 'false'],
  ]) {
    git(repo, ['config', key, value])
  }
}

function servicePackage() {
  return `${JSON.stringify({
    name: SERVICE,
    version: '0.1.0',
    private: true,
  }, null, 2)}\n`
}

function deploymentManifest(shortCommit) {
  return `apiVersion: apps/v1
kind: Deployment
metadata:
  name: dsh-relay-server
  namespace: apps
spec:
  template:
    spec:
      containers:
        - name: dsh-relay-server
          image: ${IMAGE_REPOSITORY}:${shortCommit}-amd64
          imagePullPolicy: IfNotPresent
`
}

function createRepositories(t) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-release-service-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  const dshOrigin = join(root, 'dsh-origin.git')
  const dshMain = join(root, 'dsh-main')
  const serverOrigin = join(root, 'server-origin.git')
  const serverMain = join(root, 'server-main')
  const gitee = join(root, 'gitee.git')
  for (const path of [dshOrigin, serverOrigin, gitee]) {
    git(root, ['init', '--bare', '--initial-branch=main', path])
  }

  git(root, ['init', '--initial-branch=main', dshMain])
  configure(dshMain)
  mkdirSync(join(dshMain, 'services', SERVICE, 'src'), { recursive: true })
  writeFileSync(join(dshMain, 'services', SERVICE, 'package.json'), servicePackage())
  writeFileSync(join(dshMain, 'services', SERVICE, 'src', 'index.js'), 'export const value = 1\n')
  git(dshMain, ['add', '.'])
  git(dshMain, ['commit', '-m', '[feat] Add the demo service', '-m', 'Seed a service for release script tests.'])
  git(dshMain, ['remote', 'add', 'origin', dshOrigin])
  git(dshMain, ['push', '-u', 'origin', 'main'])
  const initialSource = git(dshMain, ['rev-parse', 'HEAD']).stdout.trim()
  const initialShort = git(dshMain, ['rev-parse', '--short=7', 'HEAD']).stdout.trim()

  git(root, ['init', '--initial-branch=main', serverMain])
  configure(serverMain)
  mkdirSync(join(serverMain, 'k3s', 'manifests', 'apps', SERVICE), { recursive: true })
  writeFileSync(join(serverMain, MANIFEST_PATH), deploymentManifest(initialShort))
  git(serverMain, ['add', '.'])
  git(serverMain, ['commit', '-m', '[feat] Pin the demo service', '-m', 'Seed the deployment for release script tests.'])
  git(serverMain, ['remote', 'add', 'origin', serverOrigin])
  git(serverMain, ['push', '-u', 'origin', 'main'])
  git(serverMain, ['push', gitee, 'main:main'])

  return {
    root,
    dshMain,
    serverMain,
    gitee,
    initialSource,
    worktree(branch) {
      const path = join(root, '.agents', 'worktrees', branch)
      mkdirSync(dirname(path), { recursive: true })
      git(dshMain, ['worktree', 'add', '-b', branch, path, 'main'])
      return path
    },
  }
}

function changeService(worktree, content, message) {
  writeFileSync(join(worktree, 'services', SERVICE, 'src', 'index.js'), content)
  git(worktree, ['add', `services/${SERVICE}/src/index.js`])
  git(worktree, ['commit', '-m', message, '-m', 'Exercise the service release script with a real service change.'])
}

function landOnMain(repository, branch) {
  git(repository.dshMain, ['merge', '--ff-only', branch])
  git(repository.dshMain, ['push', 'origin', 'main'])
}

function runRelease(worktree, args) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: worktree,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
}

function runReleaseAsync(worktree, args) {
  return new Promise((resolveResult, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd: worktree,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', status => resolveResult({ status, stdout, stderr }))
  })
}

function image(serverMain) {
  const text = readFileSync(join(serverMain, MANIFEST_PATH), 'utf8')
  const match = /^[ \t]*image:[ \t]*(\S+)/m.exec(text)
  assert.ok(match, 'manifest has an image line')
  return match[1]
}

function releaseArgs(repository, source) {
  return [
    SERVICE,
    '--source', source,
    '--server-repo', repository.serverMain,
    '--gitee-url', repository.gitee,
  ]
}

test('release creates a server pin commit, pushes GitHub, and mirrors Gitee', t => {
  const repository = createRepositories(t)
  const task = repository.worktree('task/release')
  changeService(task, 'export const value = 2\n', '[feat] Ship the first service change')
  const source = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  landOnMain(repository, 'task/release')

  const result = runRelease(task, releaseArgs(repository, source))
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /pushed server main to GitHub and Gitee/)

  const shortSource = git(task, ['rev-parse', '--short=7', 'HEAD']).stdout.trim()
  assert.equal(image(repository.serverMain), `${IMAGE_REPOSITORY}:${shortSource}-amd64`)
  const subject = git(repository.serverMain, ['log', '-1', '--format=%s']).stdout.trim()
  assert.equal(subject, `[release] Pin ${SERVICE} to ${shortSource}`)
  assert.match(git(repository.serverMain, ['log', '-1', '--format=%B']).stdout, /Service version: 0\.1\.0/)

  const serverHead = git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim()
  assert.equal(git(repository.serverMain, ['diff', '--name-only', 'HEAD^', 'HEAD']).stdout.trim(), MANIFEST_PATH)
  assert.equal(git(repository.serverMain, ['rev-parse', 'origin/main']).stdout.trim(), serverHead)
  assert.equal(
    git(repository.serverMain, ['ls-remote', repository.gitee, 'refs/heads/main']).stdout.split(/\s+/)[0],
    serverHead,
  )
  assert.equal(git(repository.serverMain, ['status', '--porcelain']).stdout, '')
  assert.equal(git(task, ['status', '--porcelain']).stdout, '')
  assert.equal(git(repository.dshMain, ['rev-parse', 'HEAD']).stdout.trim(), source)
})

test('release rejects a candidate that is behind or not merged into current main', t => {
  const repository = createRepositories(t)
  const firstTask = repository.worktree('task/first')
  changeService(firstTask, 'export const value = 2\n', '[feat] Ship the first service change')
  const firstSource = git(firstTask, ['rev-parse', 'HEAD']).stdout.trim()
  landOnMain(repository, 'task/first')

  const secondTask = repository.worktree('task/second')
  changeService(secondTask, 'export const value = 3\n', '[feat] Ship the second service change')
  landOnMain(repository, 'task/second')

  const before = git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim()
  const stale = runRelease(firstTask, releaseArgs(repository, firstSource))
  assert.equal(stale.status, 1)
  assert.match(stale.stderr, /behind current origin\/main/)

  const unmerged = repository.worktree('task/unmerged')
  changeService(unmerged, 'export const value = 4\n', '[feat] Keep an unmerged service change')
  const unmergedSource = git(unmerged, ['rev-parse', 'HEAD']).stdout.trim()
  const notMerged = runRelease(unmerged, releaseArgs(repository, unmergedSource))
  assert.equal(notMerged.status, 1)
  assert.match(notMerged.stderr, /contains current origin\/main .* not merged/)

  assert.equal(git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim(), before)
  assert.equal(git(repository.serverMain, ['status', '--porcelain']).stdout, '')
})

test('concurrent releases of the same source produce one pin commit and both succeed', async t => {
  const repository = createRepositories(t)
  const task = repository.worktree('task/concurrent-source')
  changeService(task, 'export const value = 2\n', '[feat] Ship a service change for concurrent releases')
  const source = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  landOnMain(repository, 'task/concurrent-source')

  const taskA = repository.worktree('task/concurrent-a')
  const taskB = repository.worktree('task/concurrent-b')
  const args = releaseArgs(repository, source)
  const results = await Promise.all([
    runReleaseAsync(taskA, args),
    runReleaseAsync(taskB, args),
  ])
  for (const result of results) assert.equal(result.status, 0, result.stderr)

  const subjects = git(repository.serverMain, ['log', '--format=%s']).stdout
  assert.equal((subjects.match(new RegExp(`\\[release\\] Pin ${SERVICE}`, 'g')) ?? []).length, 1)
  const serverHead = git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim()
  assert.equal(git(repository.serverMain, ['rev-parse', 'origin/main']).stdout.trim(), serverHead)
  assert.equal(
    git(repository.serverMain, ['ls-remote', repository.gitee, 'refs/heads/main']).stdout.split(/\s+/)[0],
    serverHead,
  )
  assert.ok(results.some(result => result.stdout.includes('already pins')))
})

test('release refuses to modify a dirty server main checkout', t => {
  const repository = createRepositories(t)
  const task = repository.worktree('task/dirty-server')
  changeService(task, 'export const value = 2\n', '[feat] Ship a service change for the dirty-server check')
  const source = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  landOnMain(repository, 'task/dirty-server')
  writeFileSync(join(repository.serverMain, 'untracked-note.txt'), 'server main is not clean\n')
  const before = git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim()

  const result = runRelease(task, releaseArgs(repository, source))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /main checkout .* is not clean/)
  assert.equal(git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim(), before)
  assert.equal(git(repository.serverMain, ['rev-parse', 'origin/main']).stdout.trim(), before)
})

test('release refuses a source with no service changes since the current pin', t => {
  const repository = createRepositories(t)
  const task = repository.worktree('task/unrelated-change')
  writeFileSync(join(task, 'README.md'), '# Unrelated root documentation\n')
  git(task, ['add', 'README.md'])
  git(task, ['commit', '-m', '[docs] Change root documentation', '-m', 'Do not release an unchanged service image.'])
  const source = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  landOnMain(repository, 'task/unrelated-change')
  const before = git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim()

  const result = runRelease(task, releaseArgs(repository, source))
  assert.equal(result.status, 1)
  assert.match(result.stderr, /has no changes since the pinned source/)
  assert.equal(git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim(), before)
})

test('release rejects an HTTP Gitee URL before touching the server repository', t => {
  const repository = createRepositories(t)
  const task = repository.worktree('task/http-gitee')
  changeService(task, 'export const value = 2\n', '[feat] Ship a service change before the HTTP Gitee check')
  const source = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  landOnMain(repository, 'task/http-gitee')
  const before = git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim()
  const result = runRelease(task, [
    SERVICE,
    '--source', source,
    '--server-repo', repository.serverMain,
    '--gitee-url', 'https://gitee.com/rankrev/server.git',
  ])

  assert.equal(result.status, 1)
  assert.match(result.stderr, /must use SSH/)
  assert.equal(git(repository.serverMain, ['rev-parse', 'HEAD']).stdout.trim(), before)
})

test('Gitee divergence stops the release without force-pushing', t => {
  const repository = createRepositories(t)
  const clone = join(repository.root, 'gitee-clone')
  git(repository.root, ['clone', repository.gitee, clone])
  configure(clone)
  writeFileSync(join(clone, 'diverged.txt'), 'gitee-only history\n')
  git(clone, ['add', '.'])
  git(clone, ['commit', '-m', '[test] Diverge Gitee main'])
  git(clone, ['push', 'origin', 'main'])
  const giteeDiverged = git(clone, ['rev-parse', 'HEAD']).stdout.trim()

  const task = repository.worktree('task/gitee-diverged')
  changeService(task, 'export const value = 2\n', '[feat] Ship a service change before the Gitee divergence check')
  const source = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  landOnMain(repository, 'task/gitee-diverged')
  const result = runRelease(task, releaseArgs(repository, source))

  assert.equal(result.status, 1)
  assert.match(result.stderr, /Gitee production mirror failed/)
  assert.match(result.stderr, /no force push was attempted/)
  assert.equal(
    git(repository.serverMain, ['ls-remote', repository.gitee, 'refs/heads/main']).stdout.split(/\s+/)[0],
    giteeDiverged,
  )
})
