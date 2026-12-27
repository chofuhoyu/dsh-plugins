import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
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

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), 'release-plugin.mjs')
const DATE = '2026-12-26'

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
    description: 'Release script test plugin',
    private: false,
  }, null, 2)}\n`
}

function lockfile(name, version) {
  return `${JSON.stringify({
    name,
    version,
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': {
        name,
        version,
      },
    },
  }, null, 2)}\n`
}

function createRepository(t) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-release-plugin-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  const origin = join(root, 'origin.git')
  const main = join(root, 'main')
  git(root, ['init', '--bare', origin])
  git(root, ['init', '--initial-branch=main', main])
  for (const [key, value] of [
    ['user.name', 'Release Test'],
    ['user.email', 'release@example.invalid'],
    ['commit.gpgsign', 'false'],
    ['core.autocrlf', 'false'],
  ]) {
    git(main, ['config', key, value])
  }

  const plugin = join(main, 'plugins', 'demo')
  mkdirSync(plugin, { recursive: true })
  writeFileSync(join(plugin, 'package.json'), manifest('dsh-demo', '1.2.3'))
  writeFileSync(join(plugin, 'package-lock.json'), lockfile('dsh-demo', '1.2.3'))
  writeFileSync(join(plugin, 'CHANGELOG.md'), '# Changelog\n\n## 1.2.3 — 2026-01-01\n\n- Initial release.\n')
  writeFileSync(join(plugin, 'index.js'), 'export const value = 1\n')
  git(main, ['add', '.'])
  git(main, ['commit', '-m', '[feat] Add the demo plugin', '-m', 'Seed a plugin for release script tests.'])
  git(main, ['remote', 'add', 'origin', origin])
  git(main, ['push', '-u', 'origin', 'main'])

  return {
    root,
    origin,
    main,
    worktree(branch) {
      const path = join(root, '.agents', 'worktrees', branch)
      mkdirSync(dirname(path), { recursive: true })
      git(main, ['worktree', 'add', '-b', branch, path, 'main'])
      return path
    },
  }
}

function changePlugin(worktree, file, content, message) {
  writeFileSync(join(worktree, 'plugins', 'demo', file), content)
  git(worktree, ['add', `plugins/demo/${file}`])
  git(worktree, ['commit', '-m', message, '-m', 'Exercise the release script with a real plugin change.'])
}

function addPluginFile(worktree, file, content, message) {
  writeFileSync(join(worktree, 'plugins', 'demo', file), content)
  git(worktree, ['add', `plugins/demo/${file}`])
  git(worktree, ['commit', '-m', message, '-m', 'Add a separate plugin file for a concurrent feature.'])
}

function addPluginToMain(repo, directory, name, version) {
  const plugin = join(repo.main, 'plugins', directory)
  mkdirSync(plugin, { recursive: true })
  writeFileSync(join(plugin, 'package.json'), manifest(name, version))
  writeFileSync(join(plugin, 'index.js'), `export const ${directory.replace(/\W/g, '_')} = 1\n`)
  git(repo.main, ['add', `plugins/${directory}`])
  git(repo.main, ['commit', '-m', `[feat] Add the ${name} plugin`, '-m', 'Seed another plugin for batch release tests.'])
  git(repo.main, ['push', 'origin', 'main'])
}

function changePluginAt(worktree, directory, file, content, message) {
  writeFileSync(join(worktree, 'plugins', directory, file), content)
  git(worktree, ['add', `plugins/${directory}/${file}`])
  git(worktree, ['commit', '-m', message, '-m', 'Exercise the release script with a real plugin change.'])
}

function writeNotes(repo, notes) {
  const dir = join(repo.root, 'release-notes')
  mkdirSync(dir, { recursive: true })
  for (const [plugin, text] of Object.entries(notes)) writeFileSync(join(dir, `${plugin}.md`), text)
  return dir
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

function read(worktree, relativePath) {
  return readFileSync(join(worktree, relativePath), 'utf8')
}

function show(ref, relativePath) {
  return git(ref.cwd, ['show', `${ref.name}:${relativePath}`]).stdout
}

test('release script appends a release commit, fast-forwards main, and pushes origin', t => {
  const repo = createRepository(t)
  const task = repo.worktree('task/release')
  changePlugin(task, 'index.js', 'export const value = 2\n', '[feat] Add the valued behavior')
  const testedTip = git(task, ['rev-parse', 'HEAD']).stdout.trim()

  const result = runRelease(task, ['demo', '--note', 'Add the valued behavior.', '--date', DATE])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /bumped dsh-demo 1\.2\.3 -> 1\.2\.4/)

  const main = git(repo.main, ['rev-parse', 'HEAD']).stdout.trim()
  const originMain = git(repo.main, ['rev-parse', 'origin/main']).stdout.trim()
  assert.equal(main, originMain)
  assert.equal(git(repo.main, ['log', '-1', '--format=%s']).stdout.trim(), '[release] Bump dsh-demo to 1.2.4')
  assert.deepEqual(git(repo.main, ['rev-list', '--parents', '-n', '1', 'HEAD']).stdout.trim().split(/\s+/), [main, testedTip])
  assert.equal(git(repo.main, ['status', '--porcelain']).stdout, '')
  assert.match(git(repo.main, ['log', '-1', '--format=%B']).stdout, /- Add the valued behavior\./)

  assert.deepEqual(
    git(repo.main, ['diff', '--name-only', testedTip, main]).stdout.trim().split(/\r?\n/).sort(),
    [
      'plugins/demo/CHANGELOG.md',
      'plugins/demo/package-lock.json',
      'plugins/demo/package.json',
    ],
  )
  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package.json')).version, '1.2.4')
  const lock = JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package-lock.json'))
  assert.equal(lock.version, '1.2.4')
  assert.equal(lock.packages[''].version, '1.2.4')
  assert.equal(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/index.js'), 'export const value = 2\n')
  assert.equal(
    show({ cwd: repo.main, name: 'main' }, 'plugins/demo/CHANGELOG.md'),
    `# Changelog\n\n## 1.2.4 — ${DATE}\n\n- Add the valued behavior.\n\n## 1.2.3 — 2026-01-01\n\n- Initial release.\n`,
  )

  const taskBeforeSync = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  assert.equal(taskBeforeSync, testedTip)
  assert.equal(git(task, ['status', '--porcelain']).stdout, '')
  git(task, ['merge', '--ff-only', 'main'])
  assert.equal(git(task, ['rev-parse', 'HEAD']).stdout.trim(), main)
  assert.equal(read(task, 'plugins/demo/index.js'), 'export const value = 2\n')
})

test('release script refuses a task branch that already changes the version', t => {
  const repo = createRepository(t)
  const task = repo.worktree('task/manual-version')
  const nextManifest = manifest('dsh-demo', '1.2.4')
  changePlugin(task, 'package.json', nextManifest, '[feat] Wrongly bump the version in the feature branch')
  const headBefore = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  const mainBefore = git(repo.main, ['rev-parse', 'HEAD']).stdout.trim()

  const result = runRelease(task, ['demo', '--note', 'Should be done by the script.', '--date', DATE])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /feature commits must not change the version/)
  assert.equal(git(task, ['rev-parse', 'HEAD']).stdout.trim(), headBefore)
  assert.equal(git(repo.main, ['rev-parse', 'HEAD']).stdout.trim(), mainBefore)
  assert.equal(git(repo.main, ['rev-parse', 'origin/main']).stdout.trim(), mainBefore)
  assert.equal(git(repo.main, ['status', '--porcelain']).stdout, '')
})

test('release script refuses to fast-forward a dirty main checkout', t => {
  const repo = createRepository(t)
  const task = repo.worktree('task/dirty-main')
  changePlugin(task, 'index.js', 'export const value = 2\n', '[feat] Add a feature for the dirty-main check')
  writeFileSync(join(repo.main, 'untracked-note.txt'), 'main is not clean\n')
  const taskHead = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  const mainHead = git(repo.main, ['rev-parse', 'HEAD']).stdout.trim()

  const result = runRelease(task, ['demo', '--note', 'Should not be released while main is dirty.', '--date', DATE])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /main checkout .* is not clean/)
  assert.equal(git(task, ['rev-parse', 'HEAD']).stdout.trim(), taskHead)
  assert.equal(git(task, ['status', '--porcelain']).stdout, '')
  assert.equal(git(repo.main, ['rev-parse', 'HEAD']).stdout.trim(), mainHead)
  assert.equal(git(repo.main, ['rev-parse', 'origin/main']).stdout.trim(), mainHead)
})

test('a stale task branch must merge the new main before it can take the next version', t => {
  const repo = createRepository(t)
  const taskA = repo.worktree('task/first')
  const taskB = repo.worktree('task/second')
  changePlugin(taskA, 'index.js', 'export const value = 2\n', '[feat] Ship the first feature')
  addPluginFile(taskB, 'feature-b.js', 'export const second = true\n', '[feat] Ship the second feature')

  const first = runRelease(taskA, ['demo', '--note', 'Ship the first feature.', '--date', DATE])
  assert.equal(first.status, 0, first.stderr)
  const firstRelease = git(repo.main, ['rev-parse', 'HEAD']).stdout.trim()

  const stale = runRelease(taskB, ['demo', '--note', 'Ship the second feature.', '--date', DATE])
  assert.equal(stale.status, 1)
  assert.match(stale.stderr, /local main is not an ancestor of the task branch/)
  assert.equal(git(repo.main, ['rev-parse', 'HEAD']).stdout.trim(), firstRelease)
  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package.json')).version, '1.2.4')

  git(taskB, ['merge', '--no-edit', 'main'])
  const merged = runRelease(taskB, ['demo', '--note', 'Ship the second feature.', '--date', DATE])
  assert.equal(merged.status, 0, merged.stderr)
  assert.match(merged.stdout, /bumped dsh-demo 1\.2\.4 -> 1\.2\.5/)

  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package.json')).version, '1.2.5')
  assert.equal(git(taskB, ['merge-base', '--is-ancestor', firstRelease, 'main'], { allowFailure: true }).status, 0)
  const subjects = git(repo.main, ['log', '--format=%s', 'main']).stdout
  assert.equal((subjects.match(/\[release\] Bump dsh-demo/g) ?? []).length, 2)
  assert.match(subjects, /\[feat\] Ship the first feature/)
  assert.match(subjects, /\[feat\] Ship the second feature/)
  assert.equal(git(repo.main, ['rev-parse', 'HEAD']).stdout.trim(), git(repo.main, ['rev-parse', 'origin/main']).stdout.trim())
  assert.equal(git(repo.main, ['status', '--porcelain']).stdout, '')
})

test('simultaneous release scripts produce one version and the other retries after merging main', async t => {
  const repo = createRepository(t)
  const taskA = repo.worktree('task/concurrent-a')
  const taskB = repo.worktree('task/concurrent-b')
  changePlugin(taskA, 'index.js', 'export const value = 2\n', '[feat] Ship concurrent feature A')
  addPluginFile(taskB, 'feature-b.js', 'export const concurrent = true\n', '[feat] Ship concurrent feature B')

  const args = ['demo', '--note', 'Ship a concurrent feature.', '--date', DATE]
  const results = await Promise.all([runReleaseAsync(taskA, args), runReleaseAsync(taskB, args)])
  const winners = results.filter(result => result.status === 0)
  const losers = results.filter(result => result.status === 1)
  assert.equal(winners.length, 1, JSON.stringify(results))
  assert.equal(losers.length, 1, JSON.stringify(results))
  assert.match(losers[0].stderr, /local main is not an ancestor of the task branch/)

  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package.json')).version, '1.2.4')
  assert.equal((git(repo.main, ['log', '--format=%s', 'main']).stdout.match(/\[release\] Bump dsh-demo/g) ?? []).length, 1)
  const loserTask = results[0].status === 1 ? taskA : taskB
  git(loserTask, ['merge', '--no-edit', 'main'])
  const retry = runRelease(loserTask, args)
  assert.equal(retry.status, 0, retry.stderr)
  assert.match(retry.stdout, /bumped dsh-demo 1\.2\.4 -> 1\.2\.5/)
  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package.json')).version, '1.2.5')
  assert.equal(git(repo.main, ['status', '--porcelain']).stdout, '')
  assert.equal(git(repo.main, ['rev-parse', 'HEAD']).stdout.trim(), git(repo.main, ['rev-parse', 'origin/main']).stdout.trim())
})

test('release script bumps multiple plugins in one release commit and one push', t => {
  const repo = createRepository(t)
  addPluginToMain(repo, 'other', 'dsh-other', '2.0.0')
  const task = repo.worktree('task/batch')
  changePluginAt(task, 'demo', 'index.js', 'export const value = 2\n', '[feat] Update the demo plugin for a batch release')
  changePluginAt(task, 'other', 'index.js', 'export const other = 2\n', '[feat] Update the other plugin for a batch release')
  const testedTip = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  const notes = writeNotes(repo, {
    demo: '- Demo batch note.\n',
    other: '- Other batch note.\n',
  })

  const result = runRelease(task, [
    'demo', 'other', '--part', 'minor', '--notes-dir', notes,
    '--message', 'Release the migration batch.', '--date', DATE,
  ])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /bumped dsh-demo 1\.2\.3 -> 1\.3\.0/)
  assert.match(result.stdout, /bumped dsh-other 2\.0\.0 -> 2\.1\.0/)

  const main = git(repo.main, ['rev-parse', 'HEAD']).stdout.trim()
  const originMain = git(repo.main, ['rev-parse', 'origin/main']).stdout.trim()
  assert.equal(main, originMain)
  assert.equal(git(repo.main, ['log', '-1', '--format=%s']).stdout.trim(), '[release] Bump 2 plugins')
  assert.deepEqual(git(repo.main, ['rev-list', '--parents', '-n', '1', 'HEAD']).stdout.trim().split(/\s+/), [main, testedTip])
  const body = git(repo.main, ['log', '-1', '--format=%B']).stdout
  assert.match(body, /^Release the migration batch\./m)
  assert.match(body, /- dsh-demo 1\.2\.3 -> 1\.3\.0/)
  assert.match(body, /- dsh-other 2\.0\.0 -> 2\.1\.0/)
  assert.match(body, /### dsh-demo\n\n- Demo batch note\./)
  assert.match(body, /### dsh-other\n\n- Other batch note\./)
  assert.deepEqual(
    git(repo.main, ['diff', '--name-only', testedTip, main]).stdout.trim().split(/\r?\n/).sort(),
    [
      'plugins/demo/CHANGELOG.md',
      'plugins/demo/package-lock.json',
      'plugins/demo/package.json',
      'plugins/other/package.json',
    ],
  )
  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package.json')).version, '1.3.0')
  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/other/package.json')).version, '2.1.0')
  const demoLock = JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package-lock.json'))
  assert.equal(demoLock.version, '1.3.0')
  assert.equal(demoLock.packages[''].version, '1.3.0')
  assert.equal(existsSync(join(repo.main, 'plugins', 'other', 'package-lock.json')), false)
  assert.equal(existsSync(join(repo.main, 'plugins', 'other', 'CHANGELOG.md')), false)
  assert.equal(
    show({ cwd: repo.main, name: 'main' }, 'plugins/demo/CHANGELOG.md'),
    `# Changelog\n\n## 1.3.0 — ${DATE}\n\n- Demo batch note.\n\n## 1.2.3 — 2026-01-01\n\n- Initial release.\n`,
  )
  assert.equal(read(task, 'plugins/demo/index.js'), 'export const value = 2\n')
  assert.equal(read(task, 'plugins/other/index.js'), 'export const other = 2\n')
  assert.equal(git(task, ['rev-parse', 'HEAD']).stdout.trim(), testedTip)
  assert.equal(git(task, ['status', '--porcelain']).stdout, '')
  git(task, ['merge', '--ff-only', 'main'])
  assert.equal(git(task, ['rev-parse', 'HEAD']).stdout.trim(), main)
  assert.equal(git(repo.main, ['status', '--porcelain']).stdout, '')
})

test('multiple-plugin release validates every plugin before changing main', t => {
  const repo = createRepository(t)
  addPluginToMain(repo, 'other', 'dsh-other', '2.0.0')
  const task = repo.worktree('task/batch-validation')
  changePluginAt(task, 'demo', 'index.js', 'export const value = 2\n', '[feat] Change only the demo plugin')
  const notes = writeNotes(repo, {
    demo: '- Demo note.\n',
    other: '- Other note.\n',
  })
  const taskHead = git(task, ['rev-parse', 'HEAD']).stdout.trim()
  const mainHead = git(repo.main, ['rev-parse', 'HEAD']).stdout.trim()

  const unchanged = runRelease(task, ['demo', 'other', '--notes-dir', notes, '--date', DATE])
  assert.equal(unchanged.status, 1)
  assert.match(unchanged.stderr, /plugins\/other has no changes since main; refusing to bump an unchanged plugin/)
  assert.equal(git(task, ['rev-parse', 'HEAD']).stdout.trim(), taskHead)
  assert.equal(git(task, ['status', '--porcelain']).stdout, '')
  assert.equal(git(repo.main, ['rev-parse', 'HEAD']).stdout.trim(), mainHead)
  assert.equal(git(repo.main, ['rev-parse', 'origin/main']).stdout.trim(), mainHead)
  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package.json')).version, '1.2.3')

  const wrongNotes = runRelease(task, ['demo', 'other', '--note', 'Old-style note', '--date', DATE])
  assert.equal(wrongNotes.status, 1)
  assert.match(wrongNotes.stderr, /--note and --notes-file are only for a single plugin; use --notes-dir/)

  const duplicate = runRelease(task, ['demo', 'demo', '--notes-dir', notes, '--date', DATE])
  assert.equal(duplicate.status, 1)
  assert.match(duplicate.stderr, /plugin directory "demo" was passed more than once/)
  assert.equal(git(repo.main, ['rev-parse', 'HEAD']).stdout.trim(), mainHead)
})

test('explicit base supports changes already on main and prevents a duplicate bump', t => {
  const repo = createRepository(t)
  addPluginToMain(repo, 'other', 'dsh-other', '2.0.0')
  const base = git(repo.main, ['rev-parse', 'HEAD']).stdout.trim()
  const task = repo.worktree('task/already-on-main')
  changePluginAt(task, 'demo', 'index.js', 'export const value = 2\n', '[feat] Change the demo plugin before merging')
  changePluginAt(task, 'other', 'index.js', 'export const other = 2\n', '[feat] Change the other plugin before merging')
  git(repo.main, ['merge', '--ff-only', 'task/already-on-main'])
  git(repo.main, ['push', 'origin', 'main'])
  const notes = writeNotes(repo, {
    demo: '- Demo note.\n',
    other: '- Other note.\n',
  })
  const args = ['demo', 'other', '--part', 'minor', '--notes-dir', notes, '--base', base, '--date', DATE]

  const withoutBase = runRelease(task, ['demo', 'other', '--part', 'minor', '--notes-dir', notes, '--date', DATE])
  assert.equal(withoutBase.status, 1)
  assert.match(withoutBase.stderr, /plugins\/demo has no changes since main; refusing to bump an unchanged plugin/)

  const released = runRelease(task, args)
  assert.equal(released.status, 0, released.stderr)
  const releasedMain = git(repo.main, ['rev-parse', 'HEAD']).stdout.trim()
  assert.equal(releasedMain, git(repo.main, ['rev-parse', 'origin/main']).stdout.trim())
  assert.equal(git(repo.main, ['log', '-1', '--format=%s']).stdout.trim(), '[release] Bump 2 plugins')
  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/demo/package.json')).version, '1.3.0')
  assert.equal(JSON.parse(show({ cwd: repo.main, name: 'main' }, 'plugins/other/package.json')).version, '2.1.0')
  const body = git(repo.main, ['log', '-1', '--format=%B']).stdout
  assert.match(body, /- dsh-demo 1\.2\.3 -> 1\.3\.0/)
  assert.match(body, /- dsh-other 2\.0\.0 -> 2\.1\.0/)
  assert.match(body, /### dsh-demo\n\n- Demo note\./)
  assert.match(body, /### dsh-other\n\n- Other note\./)

  git(task, ['merge', '--ff-only', 'main'])
  const duplicate = runRelease(task, args)
  assert.equal(duplicate.status, 1)
  assert.match(duplicate.stderr, /version at --base .* is .* but local main has .* choose a baseline at or after the plugin's last release/)
  assert.equal(git(repo.main, ['rev-parse', 'HEAD']).stdout.trim(), releasedMain)
  assert.equal(git(repo.main, ['rev-parse', 'origin/main']).stdout.trim(), releasedMain)
  assert.equal(git(task, ['rev-parse', 'HEAD']).stdout.trim(), releasedMain)
  assert.equal(git(repo.main, ['status', '--porcelain']).stdout, '')
})
