#!/usr/bin/env node
/**
 * Publish one or more plugin versions as a single release commit at the tip of
 * a task branch.
 *
 * The script is run from a clean task worktree during /ship or /ship-noclean.
 * It never changes the version in feature commits: it reads the version from
 * the current local `main`, appends a separate `[release]` commit above the
 * already-tested task branch tip, fast-forwards local `main` to that commit,
 * and pushes `main` from the main checkout. Each released plugin then gets a
 * `<package-name>@<version>` tag at the release commit; tags are pushed only
 * after the main push succeeds, so they always name a commit on origin/main.
 * Multiple plugins share one commit and one fast-forward.
 *
 * A short-lived lock in the Git common directory serializes version selection
 * between scripts. Other Git operations remain optimistic: if `main` moved and
 * is no longer an ancestor of the task branch, the script aborts and the agent
 * must merge the latest `main` into the task branch and run the script again.
 */
import { spawnSync } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const USAGE = `Usage: node scripts/release-plugin.mjs <plugin-directory> [<plugin-directory> ...] [options]

Run from a clean task worktree during a ship delivery. The task branch must
contain the current local main. Feature commits must not change the plugin's
version; this script reads versions from main and adds one release commit for
all listed plugins.

Options:
  --note <text>         Single-plugin release note; repeat for multiple bullets
  --notes-file <file>   Single-plugin raw Markdown section body for CHANGELOG.md
  --notes-dir <dir>     Multi-plugin notes directory containing a non-empty
                        <plugin-directory>.md file for every listed plugin
  --message <text>      Commit body; defaults to the notes. With multiple
                        plugins it is prepended above the version summary
  --part <part>         patch (default), minor, or major applied to every
                        listed plugin; non-patch only when explicitly requested
  --date <YYYY-MM-DD>   Date in the changelog heading (default: today)
  --lock-timeout-ms <n> How long to wait for another release script (default: 120000)
  --help                Show this help

One plugin uses the subject [release] Bump <name> to <version>. Multiple plugins
share [release] Bump <count> plugins, with every name, old/new version, and note
in the body and each plugin's changelog updated separately.

Every released plugin gets the tag <package-name>@<version> at the release
commit. An existing local or origin tag makes the script fail before it changes
main. Tags are pushed after the main push succeeds.

Single-plugin mode accepts --note, --notes-file, or --message as before. Any
plugin with CHANGELOG.md requires release notes. Multi-plugin mode requires
--notes-dir and rejects --note/--notes-file; every plugin's notes file is
required even when it has no CHANGELOG.md.
`

function fail(message) {
  process.stderr.write(`release-plugin: ${message}\n`)
  process.exitCode = 1
  throw new ReleaseError(message)
}

class ReleaseError extends Error {}

function runGit(args, { cwd, input, env, allowFailure = false } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    input,
    encoding: 'utf8',
    env: env ? { ...process.env, ...env } : process.env,
    maxBuffer: 32 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0 && !allowFailure) {
    const detail = `${result.stderr || result.stdout || ''}`.trim()
    throw new Error(`git ${args.join(' ')} failed${detail ? `: ${detail}` : ''}`)
  }
  return result
}

function gitText(args, options) {
  return runGit(args, options).stdout.trim()
}

function parseArgs(argv) {
  const options = {
    plugins: [],
    notes: [],
    notesFile: null,
    notesDir: null,
    message: null,
    part: 'patch',
    date: localDate(),
    lockTimeoutMs: 120000,
    help: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      options.help = true
      continue
    }
    if (arg === '--note' || arg === '--notes-file' || arg === '--notes-dir' || arg === '--message'
      || arg === '--part' || arg === '--date' || arg === '--lock-timeout-ms') {
      const value = argv[index + 1]
      if (value === undefined) fail(`${arg} requires a value`)
      index += 1
      if (arg === '--note') {
        if (!value.trim()) fail('--note must not be empty')
        options.notes.push(value.trim())
      } else if (arg === '--notes-file') {
        if (options.notesFile !== null) fail('--notes-file may only be passed once')
        options.notesFile = resolve(process.cwd(), value)
      } else if (arg === '--notes-dir') {
        if (options.notesDir !== null) fail('--notes-dir may only be passed once')
        options.notesDir = resolve(process.cwd(), value)
      } else if (arg === '--message') {
        if (!value.trim()) fail('--message must not be empty')
        options.message = value.trim()
      } else if (arg === '--part') {
        if (!['patch', 'minor', 'major'].includes(value)) {
          fail('--part must be patch, minor, or major')
        }
        options.part = value
      } else if (arg === '--date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('--date must use YYYY-MM-DD')
        options.date = value
      } else if (arg === '--lock-timeout-ms') {
        const parsed = Number(value)
        if (!Number.isInteger(parsed) || parsed < 0) fail('--lock-timeout-ms must be a non-negative integer')
        options.lockTimeoutMs = parsed
      }
      continue
    }
    if (arg.startsWith('-')) fail(`unknown option ${arg}`)
    options.plugins.push(arg)
  }

  if (!options.help && options.plugins.length === 0) {
    fail('pass at least one plugin directory name (for example, dsh-notify)')
  }
  return options
}

function localDate(now = new Date()) {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseVersion(text, label) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(text)
  if (!match) fail(`${label} version "${text}" is not a plain x.y.z version`)
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) }
}

function bumpVersion(version, part) {
  if (part === 'major') return `${version.major + 1}.0.0`
  if (part === 'minor') return `${version.major}.${version.minor + 1}.0`
  return `${version.major}.${version.minor}.${version.patch + 1}`
}

function sleepSync(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

function processIsAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

function readLockInfo(lockPath) {
  try {
    return JSON.parse(readFileSync(lockPath, 'utf8'))
  } catch {
    return null
  }
}

function acquireLock(lockPath, timeoutMs) {
  const token = randomUUID()
  const startedAt = Date.now()
  for (;;) {
    try {
      const descriptor = openSync(lockPath, 'wx')
      try {
        writeFileSync(descriptor, JSON.stringify({
          pid: process.pid,
          hostname: hostname(),
          token,
          startedAt: new Date().toISOString(),
        }))
      } finally {
        closeSync(descriptor)
      }
      return {
        release() {
          try {
            const current = readLockInfo(lockPath)
            if (current && current.token === token) unlinkSync(lockPath)
          } catch {
            // The lock was already removed by an operator or a stale-lock cleanup.
          }
        },
      }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }

    const holder = readLockInfo(lockPath)
    if (holder && holder.hostname === hostname() && Number.isInteger(holder.pid)
      && !processIsAlive(holder.pid)) {
      try {
        const again = readLockInfo(lockPath)
        if (again && again.token === holder.token) unlinkSync(lockPath)
      } catch {
        // Another waiter may already have replaced the stale lock; loop and retry.
      }
      continue
    }

    if (Date.now() - startedAt >= timeoutMs) {
      const who = holder ? `pid ${holder.pid} on ${holder.hostname}` : 'another process'
      fail(`timed out waiting for the release lock ${lockPath} (held by ${who})`)
    }
    sleepSync(100)
  }
}

function normalizeNotes(text) {
  return text.replace(/\r\n/g, '\n').trim()
}

function insertChangelogSection(existing, version, date, body) {
  const text = existing.replace(/\r\n/g, '\n')
  const heading = /^# Changelog[^\n]*\n/.exec(text)
  const title = heading ? heading[0].trimEnd() : '# Changelog'
  let rest = heading ? text.slice(heading[0].length) : text
  rest = rest.replace(/^\n+/, '')
  let output = `${title}\n\n## ${version} — ${date}\n\n${body}\n`
  if (rest.trim()) output += `\n${rest.replace(/\s+$/, '')}\n`
  return output
}

function readOptionalFile(ref, path, cwd) {
  const result = runGit(['cat-file', '-e', `${ref}:${path}`], { cwd, allowFailure: true })
  if (result.status !== 0) return null
  return runGit(['show', `${ref}:${path}`], { cwd }).stdout
}

function findMainCheckout(repoRoot) {
  const output = gitText(['worktree', 'list', '--porcelain'], { cwd: repoRoot })
  const entries = []
  let current = null
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) {
      if (current) entries.push(current)
      current = null
      continue
    }
    if (line.startsWith('worktree ')) {
      if (current) entries.push(current)
      current = { path: resolve(line.slice('worktree '.length)), branch: null }
    } else if (current && line.startsWith('branch ')) {
      current.branch = line.slice('branch '.length)
    }
  }
  if (current) entries.push(current)
  const mainEntries = entries.filter(entry => entry.branch === 'refs/heads/main')
  if (mainEntries.length !== 1) fail('could not locate exactly one checkout of local main')
  return mainEntries[0].path
}

function hasMarker(mainPath, marker) {
  return runGit(['rev-parse', '--verify', '--quiet', marker], {
    cwd: mainPath,
    allowFailure: true,
  }).status === 0
}

function ensureMainCheckoutReady(mainPath) {
  const branch = runGit(['symbolic-ref', '--quiet', '--short', 'HEAD'], {
    cwd: mainPath,
    allowFailure: true,
  }).stdout.trim()
  if (branch !== 'main') fail(`main checkout ${mainPath} is not on main`)
  const status = runGit(['status', '--porcelain', '--untracked-files=all'], { cwd: mainPath }).stdout
  if (status.trim()) fail(`main checkout ${mainPath} is not clean; refusing to fast-forward it`)
  for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'REBASE_HEAD']) {
    if (hasMarker(mainPath, marker)) fail(`main checkout ${mainPath} has an unfinished Git operation (${marker})`)
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(USAGE)
    return
  }

  const taskPath = resolve(gitText(['rev-parse', '--show-toplevel'], { cwd: process.cwd() }))
  const taskBranch = runGit(['symbolic-ref', '--quiet', '--short', 'HEAD'], {
    cwd: taskPath,
    allowFailure: true,
  }).stdout.trim()
  if (!taskBranch) fail('run this script from a checked-out task branch, not a detached HEAD')
  if (taskBranch === 'main') fail('run this script from the task worktree, not from the main checkout')

  const seenPlugins = new Set()
  for (const pluginDir of options.plugins) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pluginDir)) fail(`invalid plugin directory "${pluginDir}"`)
    if (seenPlugins.has(pluginDir)) fail(`plugin directory "${pluginDir}" was passed more than once`)
    seenPlugins.add(pluginDir)
    const taskManifestPath = join(taskPath, 'plugins', pluginDir, 'package.json')
    if (!existsSync(taskManifestPath)) {
      fail(`plugins/${pluginDir}/package.json does not exist in the task worktree`)
    }
  }

  const multiple = options.plugins.length > 1
  if (multiple) {
    if (options.notes.length > 0 || options.notesFile !== null) {
      fail('--note and --notes-file are only for a single plugin; use --notes-dir for multiple plugins')
    }
    if (options.notesDir === null) {
      fail('multiple plugins require --notes-dir with one <plugin-directory>.md notes file per plugin')
    }
    if (!existsSync(options.notesDir) || !statSync(options.notesDir).isDirectory()) {
      fail(`notes directory does not exist: ${options.notesDir}`)
    }
  } else if (options.notesDir !== null) {
    fail('--notes-dir is only for releasing multiple plugins in one commit')
  }

  const mainPath = findMainCheckout(taskPath)
  if (mainPath === taskPath) fail('the task worktree is the main checkout; use a task worktree')
  const commonDir = resolve(taskPath, gitText(['rev-parse', '--git-common-dir'], { cwd: taskPath }))
  const lock = acquireLock(join(commonDir, 'release-plugin.lock'), options.lockTimeoutMs)
  let tempDirectory = null
  try {
    const taskStatus = runGit(['status', '--porcelain', '--untracked-files=all'], { cwd: taskPath }).stdout
    if (taskStatus.trim()) {
      fail('the task worktree is not clean; commit or restore tracked changes before releasing')
    }
    ensureMainCheckoutReady(mainPath)

    const ancestor = runGit(['merge-base', '--is-ancestor', 'refs/heads/main', 'HEAD'], {
      cwd: taskPath,
      allowFailure: true,
    })
    if (ancestor.status === 1) {
      fail('local main is not an ancestor of the task branch; merge the latest main into the task branch, re-run its checks, and try again')
    }
    if (ancestor.status !== 0) throw new Error(`git merge-base --is-ancestor failed: ${ancestor.stderr.trim()}`)

    const releases = []
    const updatedFiles = new Map()
    for (const pluginDir of options.plugins) {
      const pluginRelative = `plugins/${pluginDir}`
      const manifestRelative = `${pluginRelative}/package.json`
      const taskPackageText = readOptionalFile('HEAD', manifestRelative, taskPath)
      if (taskPackageText === null) fail(`${pluginRelative}/package.json does not exist in the task worktree`)
      const mainPackageText = readOptionalFile('refs/heads/main', manifestRelative, taskPath)
      if (mainPackageText === null) fail(`${pluginRelative}/package.json does not exist at local main`)
      const taskPackage = JSON.parse(taskPackageText)
      const mainPackage = JSON.parse(mainPackageText)
      if (typeof taskPackage.name !== 'string' || !taskPackage.name) fail(`${pluginRelative}/package.json has no package name`)
      if (taskPackage.version !== mainPackage.version) {
        fail(`the task branch changes ${pluginRelative} version from ${mainPackage.version} to ${taskPackage.version}; feature commits must not change the version. Restore it from main and try again`)
      }
      const oldVersion = mainPackage.version

      const changedPaths = runGit(['diff', '--name-only', 'refs/heads/main', 'HEAD', '--', pluginRelative], {
        cwd: taskPath,
      }).stdout.split(/\r?\n/).filter(Boolean)
      if (changedPaths.length === 0) fail(`${pluginRelative} has no changes since main; refusing to bump an unchanged plugin`)

      let notesBody = null
      if (multiple) {
        const notesPath = join(options.notesDir, `${pluginDir}.md`)
        if (!existsSync(notesPath) || !statSync(notesPath).isFile()) {
          fail(`notes file does not exist for multiple-plugin release: ${notesPath}`)
        }
        notesBody = normalizeNotes(readFileSync(notesPath, 'utf8'))
        if (!notesBody) fail(`the notes file is empty: ${notesPath}`)
      } else if (options.notesFile !== null) {
        if (options.notes.length > 0) fail('use either --note or --notes-file, not both')
        if (!existsSync(options.notesFile)) fail(`notes file does not exist: ${options.notesFile}`)
        notesBody = normalizeNotes(readFileSync(options.notesFile, 'utf8'))
        if (!notesBody) fail('the notes file is empty')
      } else if (options.notes.length > 0) {
        notesBody = options.notes.map(note => `- ${note.replace(/\r?\n/g, '\n    ')}`).join('\n')
      }

      const changelogPath = `${pluginRelative}/CHANGELOG.md`
      const changelogText = readOptionalFile('HEAD', changelogPath, taskPath)
      if (changelogText !== null && !notesBody) {
        fail(`${changelogPath} exists; provide release notes with --note or --notes-file`)
      }

      const current = parseVersion(oldVersion, pluginRelative)
      const nextVersion = bumpVersion(current, options.part)
      releases.push({
        taskPackage,
        oldVersion,
        nextVersion,
        notesBody,
      })

      const newPackageText = `${JSON.stringify({ ...taskPackage, version: nextVersion }, null, 2)}\n`
      updatedFiles.set(manifestRelative, newPackageText)

      const lockPath = `${pluginRelative}/package-lock.json`
      const lockText = readOptionalFile('HEAD', lockPath, taskPath)
      if (lockText !== null) {
        const lockData = JSON.parse(lockText)
        if (lockData.version === oldVersion) lockData.version = nextVersion
        if (lockData.packages && lockData.packages[''] && lockData.packages[''].version === oldVersion) {
          lockData.packages[''].version = nextVersion
        }
        updatedFiles.set(lockPath, `${JSON.stringify(lockData, null, 2)}\n`)
      }

      if (changelogText !== null) {
        updatedFiles.set(changelogPath, insertChangelogSection(changelogText, nextVersion, options.date, notesBody))
      }
    }

    const tags = releases.map(release => {
      const name = `${release.taskPackage.name}@${release.nextVersion}`
      return { name, ref: `refs/tags/${name}` }
    })
    const seenTags = new Set()
    for (const tag of tags) {
      if (seenTags.has(tag.ref)) fail(`plugin release would create the duplicate tag ${tag.name}`)
      seenTags.add(tag.ref)
      if (runGit(['check-ref-format', tag.ref], { cwd: taskPath, allowFailure: true }).status !== 0) {
        fail(`release tag ${tag.name} is not a valid Git tag name`)
      }
      const local = runGit(['rev-parse', '--verify', '--quiet', tag.ref], { cwd: taskPath, allowFailure: true })
      if (local.status === 0) fail(`tag ${tag.name} already exists locally; refusing to release`)
    }
    const remoteTags = runGit(['ls-remote', '--tags', '--refs', 'origin', ...tags.map(tag => tag.ref)], {
      cwd: taskPath,
      allowFailure: true,
    })
    if (remoteTags.status !== 0) {
      const detail = `${remoteTags.stderr || remoteTags.stdout || ''}`.trim()
      fail(`cannot check origin for release tags${detail ? `: ${detail}` : ''}`)
    }
    const originTagRefs = new Set(remoteTags.stdout.split(/\r?\n/).filter(Boolean).map(line => line.split('\t')[1]))
    const existingTags = tags.filter(tag => originTagRefs.has(tag.ref)).map(tag => tag.name)
    if (existingTags.length > 0) {
      fail(`release tag(s) already exist on origin: ${existingTags.join(', ')}; refusing to release`)
    }

    let subject
    let commitBody
    if (!multiple) {
      const [release] = releases
      subject = `[release] Bump ${release.taskPackage.name} to ${release.nextVersion}`
      commitBody = options.message ?? release.notesBody
      if (!commitBody) fail('provide release notes with --note or --notes-file, or a commit body with --message')
    } else {
      subject = `[release] Bump ${releases.length} plugins`
      const versionLines = releases.map(release =>
        `- ${release.taskPackage.name} ${release.oldVersion} -> ${release.nextVersion}`).join('\n')
      const noteSections = releases.map(release =>
        `### ${release.taskPackage.name}\n\n${release.notesBody}`)
      commitBody = [
        ...(options.message === null ? [] : [options.message]),
        versionLines,
        ...noteSections,
      ].join('\n\n')
    }

    tempDirectory = mkdtempSync(join(tmpdir(), 'dsh-release-plugin-'))
    const gitIndexEnv = { GIT_INDEX_FILE: join(tempDirectory, 'index') }
    runGit(['read-tree', 'HEAD'], { cwd: taskPath, env: gitIndexEnv })
    for (const [filePath, content] of updatedFiles) {
      const blob = gitText(['hash-object', '-w', '--stdin'], { cwd: taskPath, input: content })
      runGit(['update-index', '--add', '--cacheinfo', '100644', blob, filePath], {
        cwd: taskPath,
        env: gitIndexEnv,
      })
    }
    const tree = gitText(['write-tree'], { cwd: taskPath, env: gitIndexEnv })
    const message = `${subject}\n\n${commitBody}\n`
    const parent = gitText(['rev-parse', 'HEAD'], { cwd: taskPath })
    const releaseCommit = gitText(['commit-tree', tree, '-p', parent, '-F', '-'], {
      cwd: taskPath,
      input: message,
    })

    const oldMain = gitText(['rev-parse', 'refs/heads/main'], { cwd: taskPath })
    const merge = runGit(['merge', '--ff-only', releaseCommit], { cwd: mainPath, allowFailure: true })
    if (merge.status !== 0) {
      const detail = `${merge.stderr || merge.stdout || ''}`.trim()
      fail(`local main could not fast-forward to ${releaseCommit}; another ship may have advanced or dirtied it. Merge the latest main into the task branch, re-run checks, and try again. Nothing was released; the release commit was not attached to any ref.${detail ? `\n${detail}` : ''}`)
    }
    if (gitText(['rev-parse', 'refs/heads/main'], { cwd: taskPath }) !== releaseCommit) {
      throw new Error('main did not fast-forward to the release commit')
    }

    const push = runGit(['push', 'origin', 'main'], { cwd: mainPath, allowFailure: true })
    if (push.status !== 0) {
      const detail = `${push.stderr || push.stdout || ''}`.trim()
      fail(`local main is now at release commit ${releaseCommit} (was ${oldMain}), but pushing origin/main failed. No release tags were created or pushed; the intended tags are ${tags.map(tag => tag.name).join(', ')}. Do not run the bump again; reconcile origin/main, push this existing release commit, then create and push its release tags.${detail ? `\n${detail}` : ''}`)
    }

    for (const tag of tags) {
      const created = runGit(['tag', tag.name, releaseCommit], { cwd: taskPath, allowFailure: true })
      if (created.status !== 0) {
        const detail = `${created.stderr || created.stdout || ''}`.trim()
        fail(`origin/main was pushed at ${releaseCommit}, but creating tag ${tag.name} failed. Do not run the bump again; create and push the release tag(s) at that commit: ${tags.map(item => item.name).join(', ')}.${detail ? `\n${detail}` : ''}`)
      }
    }

    const pushedTags = []
    const failedTags = []
    for (const tag of tags) {
      const tagPush = runGit(['push', 'origin', tag.ref], { cwd: mainPath, allowFailure: true })
      if (tagPush.status !== 0) {
        failedTags.push({ tag, detail: `${tagPush.stderr || tagPush.stdout || ''}`.trim() })
      } else {
        pushedTags.push(tag.name)
      }
    }
    if (failedTags.length > 0) {
      const missing = failedTags.map(({ tag, detail }) => `- ${tag.name}${detail ? `: ${detail}` : ''}`).join('\n')
      fail(`origin/main and ${pushedTags.length} release tag(s) were pushed at ${releaseCommit}, but pushing these release tag(s) failed:\n${missing}\nDo not run the bump again; push each missing tag at ${releaseCommit} (for example, git -C ${mainPath} push origin <tag>) and do not generate the index until they are on origin.`)
    }

    process.stdout.write([
      ...releases.map(release =>
        `release-plugin: bumped ${release.taskPackage.name} ${release.oldVersion} -> ${release.nextVersion}`),
      ...tags.map(tag => `release-plugin: tagged ${tag.name} at ${releaseCommit}`),
      `release-plugin: release commit ${releaseCommit}`,
      `release-plugin: pushed origin/main and ${tags.length} release tag(s) from ${mainPath}`,
      'release-plugin: next: in the task worktree run `git merge --ff-only main` to pick up the release commit and tags',
      '',
    ].join('\n'))
  } finally {
    lock.release()
    if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true })
  }
}

try {
  main()
} catch (error) {
  if (!(error instanceof ReleaseError)) {
    process.stderr.write(`release-plugin: ${error && error.stack ? error.stack : error}\n`)
    process.exitCode = 1
  }
}
