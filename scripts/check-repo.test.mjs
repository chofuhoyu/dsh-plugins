import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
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

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), 'check-repo.sh')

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

function manifest(name, version) {
  return `${JSON.stringify({
    name,
    version,
    dsh: { bundle: { patch: 'cordis.patch.yml' } },
  }, null, 2)}\n`
}

function createRepository(t) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-check-repo-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  const origin = join(root, 'origin.git')
  const work = join(root, 'work')
  git(root, ['init', '--bare', '--initial-branch=main', origin])
  git(root, ['init', '--initial-branch=main', work])
  for (const [key, value] of [
    ['user.name', 'Check Repo Test'],
    ['user.email', 'check-repo@example.invalid'],
    ['commit.gpgsign', 'false'],
    ['core.autocrlf', 'false'],
  ]) {
    git(work, ['config', key, value])
  }

  mkdirSync(join(work, 'scripts'), { recursive: true })
  writeFileSync(join(work, 'scripts', 'check-repo.sh'), readFileSync(scriptPath, 'utf8'))
  chmodSync(join(work, 'scripts', 'check-repo.sh'), 0o755)
  writeFileSync(join(work, 'package.json'), `${JSON.stringify({
    name: 'check-repo-test',
    private: true,
  }, null, 2)}\n`)
  writeFileSync(join(work, 'plugins.txt'), `${origin.replace(/\.git$/u, '')}\n`)
  mkdirSync(join(work, 'plugins', 'demo'), { recursive: true })
  writeFileSync(join(work, 'plugins', 'demo', 'package.json'), manifest('dsh-demo', '1.0.0'))
  writeFileSync(join(work, 'plugins', 'demo', 'index.js'), 'export const value = 1\n')

  git(work, ['add', '.'])
  git(work, ['commit', '-m', '[feat] Seed the check-repo fixture', '-m', 'Create a repository accepted by check-repo.'])
  git(work, ['remote', 'add', 'origin', origin])
  git(work, ['push', '-u', 'origin', 'main'])
  git(work, ['switch', '-c', 'task'])
  git(work, ['branch', '--set-upstream-to=origin/main', 'task'])

  return { root, origin, work }
}

function commitIndex(work) {
  mkdirSync(join(work, 'icons'), { recursive: true })
  writeFileSync(join(work, 'index.json'), '{"format":1}\n')
  writeFileSync(join(work, 'icons', 'demo.svg'), '<svg/>\n')
  git(work, ['add', 'index.json', 'icons/demo.svg'])
  git(work, ['commit', '-m', '[index] Refresh the market index', '-m', 'Exercise check-repo with a pending generated index.'])
}

function advanceOriginMain(work) {
  git(work, ['switch', 'main'])
  writeFileSync(join(work, 'plugins', 'demo', 'other.js'), 'export const other = true\n')
  git(work, ['add', 'plugins/demo/other.js'])
  git(work, ['commit', '-m', '[feat] Advance main during the index refresh', '-m', 'Exercise check-repo with a concurrently advanced main.'])
  git(work, ['push', 'origin', 'main'])
  git(work, ['switch', 'task'])
}

function runCheck(work) {
  return spawnSync('sh', ['scripts/check-repo.sh'], {
    cwd: work,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
}

test('check-repo accepts a pending market index commit', t => {
  const repo = createRepository(t)
  commitIndex(repo.work)

  const result = runCheck(repo.work)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /check-repo: ok/)
})

test('check-repo accepts a pending index commit after merging an advanced main', t => {
  const repo = createRepository(t)
  commitIndex(repo.work)
  advanceOriginMain(repo.work)
  git(repo.work, ['fetch', 'origin'])
  git(repo.work, ['merge', '--no-edit', 'origin/main'])

  const result = runCheck(repo.work)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /check-repo: ok/)
})

test('check-repo still rejects an unpushed plugin commit', t => {
  const repo = createRepository(t)
  commitIndex(repo.work)
  writeFileSync(join(repo.work, 'plugins', 'demo', 'extra.js'), 'export const extra = true\n')
  git(repo.work, ['add', 'plugins/demo/extra.js'])
  git(repo.work, ['commit', '-m', '[feat] Leave a plugin change unpushed', '-m', 'Exercise check-repo source detection.'])

  const result = runCheck(repo.work)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /unpushed commit\(s\) beyond the market index/)
})

test('check-repo rejects a merge that brings an unpushed plugin commit', t => {
  const repo = createRepository(t)
  commitIndex(repo.work)
  git(repo.work, ['switch', '-c', 'unpushed-source'])
  writeFileSync(join(repo.work, 'plugins', 'demo', 'local.js'), 'export const local = true\n')
  git(repo.work, ['add', 'plugins/demo/local.js'])
  git(repo.work, ['commit', '-m', '[feat] Leave a local plugin change', '-m', 'Exercise check-repo with an unpushed merge parent.'])
  git(repo.work, ['switch', 'task'])
  git(repo.work, ['merge', '--no-edit', 'unpushed-source'])

  const result = runCheck(repo.work)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /unpushed commit\(s\) beyond the market index/)
})
