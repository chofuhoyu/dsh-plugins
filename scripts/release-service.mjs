#!/usr/bin/env node
/**
 * Publish one service image pin into the server repository.
 *
 * The service's immutable image source is a dsh-plugins commit. This script
 * takes the cross-worktree lock in the server repository, verifies that the
 * candidate source commit is the current GitHub main, creates a [release]
 * Pin commit on the server repository main, pushes it to GitHub, and mirrors
 * that exact commit to the production-only Gitee repository.
 */
import { spawnSync } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const SERVICE_DEFINITIONS = {
  'dsh-relay-server': {
    manifestPath: 'k3s/manifests/apps/dsh-relay-server/deployment.yaml',
    imageRepository: 'ccr.ccs.tencentyun.com/ryohai/dsh-relay-server',
    tagSuffix: '-amd64',
  },
}

const GITEE_URL = 'git@gitee.com:rankrev/server.git'

const USAGE = `Usage: node scripts/release-service.mjs <service> --source <commit> [options]

Publish a service image pin to chofuhoyu/server. Run from a clean dsh-plugins
task worktree after the image for the current GitHub main has been pushed.

The candidate source commit must be the current GitHub origin/main commit. The
script verifies that the service source changed since the currently pinned
commit, creates a [release] Pin commit on the server repository main, pushes
that commit to GitHub, and mirrors the same commit to the production-only
Gitee repository. It never force-pushes and never edits the server task
worktree.

Arguments:
  <service>                 Service directory name under services/

Options:
  --source <commit>         Source commit used to build the candidate image
  --server-repo <path>      chofuhoyu/server checkout (default: sibling ../server
                            of the dsh-plugins main checkout)
  --gitee-url <url>         Production mirror URL (default: ${GITEE_URL})
  --lock-timeout-ms <n>     How long to wait for the server release lock (default: 120000)
  --help                    Show this help
`

class ReleaseError extends Error {}

function fail(message) {
  process.stderr.write(`release-service: ${message}\n`)
  process.exitCode = 1
  throw new ReleaseError(message)
}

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
    service: null,
    source: null,
    serverRepo: null,
    giteeUrl: process.env.DSH_GITEE_SERVER_URL ?? GITEE_URL,
    lockTimeoutMs: 120000,
    help: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      options.help = true
      continue
    }
    if (arg === '--source' || arg === '--server-repo' || arg === '--gitee-url' || arg === '--lock-timeout-ms') {
      const value = argv[index + 1]
      if (value === undefined) fail(`${arg} requires a value`)
      index += 1
      if (arg === '--source') options.source = value
      if (arg === '--server-repo') options.serverRepo = value
      if (arg === '--gitee-url') options.giteeUrl = value
      if (arg === '--lock-timeout-ms') {
        const parsed = Number(value)
        if (!Number.isInteger(parsed) || parsed < 0) fail('--lock-timeout-ms must be a non-negative integer')
        options.lockTimeoutMs = parsed
      }
      continue
    }
    if (arg.startsWith('-')) fail(`unknown option ${arg}`)
    if (options.service) fail('pass exactly one service name')
    options.service = arg
  }

  if (!options.help) {
    if (!options.service) fail('pass exactly one service name')
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(options.service)) fail(`invalid service name "${options.service}"`)
    if (!options.source) fail('--source is required')
  }
  return options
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
            // The lock was already removed by an operator or stale-lock cleanup.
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
        // Another waiter may already have replaced the stale lock; retry.
      }
      continue
    }

    if (Date.now() - startedAt >= timeoutMs) {
      const who = holder ? `pid ${holder.pid} on ${holder.hostname}` : 'another process'
      fail(`timed out waiting for the server release lock ${lockPath} (held by ${who})`)
    }
    sleepSync(100)
  }
}

function findMainCheckout(repoPath) {
  const output = gitText(['worktree', 'list', '--porcelain'], { cwd: repoPath })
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
  if (mainEntries.length !== 1) fail(`could not locate exactly one checkout of local main in ${repoPath}`)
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
  if (status.trim()) fail(`main checkout ${mainPath} is not clean; refusing to modify it`)
  for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'REBASE_HEAD']) {
    if (hasMarker(mainPath, marker)) fail(`main checkout ${mainPath} has an unfinished Git operation (${marker})`)
  }
}

function isAncestor(cwd, ancestor, descendant) {
  const result = runGit(['merge-base', '--is-ancestor', ancestor, descendant], {
    cwd,
    allowFailure: true,
  })
  if (result.status === 0) return true
  if (result.status === 1) return false
  throw new Error(`git merge-base --is-ancestor failed: ${result.stderr.trim()}`)
}

function resolveCommit(cwd, value, label) {
  const result = runGit(['rev-parse', '--verify', '--quiet', `${value}^{commit}`], {
    cwd,
    allowFailure: true,
  })
  if (result.status !== 0) fail(`${label} "${value}" is not a commit in this repository`)
  return result.stdout.trim()
}

function assertSourceIsCurrentMain(taskPath, source) {
  runGit(['fetch', '--quiet', 'origin', 'main'], { cwd: taskPath })
  const originMain = gitText(['rev-parse', 'FETCH_HEAD'], { cwd: taskPath })
  if (source !== originMain) {
    if (isAncestor(taskPath, originMain, source)) {
      fail(`candidate source ${source} contains current origin/main ${originMain} but is not merged into it; merge and push the source before releasing`)
    }
    if (isAncestor(taskPath, source, originMain)) {
      fail(`candidate source ${source} is behind current origin/main ${originMain}; merge the latest main into the task branch, re-run checks, push, and rebuild the image`)
    }
    fail(`candidate source ${source} and current origin/main ${originMain} have diverged; merge the latest main and rebuild the image`)
  }
  return originMain
}

function parseImageReference(reference) {
  const lastSlash = reference.lastIndexOf('/')
  const lastColon = reference.lastIndexOf(':')
  if (lastColon <= lastSlash) fail(`image reference "${reference}" has no tag`)
  const repository = reference.slice(0, lastColon)
  const tag = reference.slice(lastColon + 1)
  if (!tag) fail(`image reference "${reference}" has an empty tag`)
  return { repository, tag }
}

function readContainerImage(manifestText) {
  const matches = [...manifestText.matchAll(/^[ \t]*image:[ \t]*([^\r\n]+?)[ \t]*\r?$/gm)]
  if (matches.length !== 1) {
    fail(`expected exactly one image line in the service deployment, found ${matches.length}`)
  }
  let reference = matches[0][1].trim()
  if (reference.length >= 2 && ((reference.startsWith('"') && reference.endsWith('"'))
    || (reference.startsWith("'") && reference.endsWith("'")))) {
    reference = reference.slice(1, -1)
  }
  return reference
}

function replaceContainerImage(manifestText, imageReference) {
  let count = 0
  const updated = manifestText.replace(
    /^([ \t]*image:[ \t]*)[^\r\n]+?([ \t]*\r?)$/gm,
    (line, prefix, trailing) => {
      count += 1
      if (count !== 1) return line
      return `${prefix}${imageReference}${trailing}`
    },
  )
  if (count !== 1) fail(`expected exactly one image line in the service deployment, found ${count}`)
  return updated
}

function readServiceVersion(taskPath, source, service) {
  const manifestText = gitText(['show', `${source}:services/${service}/package.json`], { cwd: taskPath })
  let parsed
  try {
    parsed = JSON.parse(manifestText)
  } catch {
    fail(`services/${service}/package.json is not valid JSON at ${source}`)
  }
  if (typeof parsed.version !== 'string' || !parsed.version) {
    fail(`services/${service}/package.json has no version at ${source}`)
  }
  return parsed.version
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(USAGE)
    return
  }

  const definition = SERVICE_DEFINITIONS[options.service]
  if (!definition) fail(`unknown service "${options.service}"`)
  if (/^https?:\/\//i.test(options.giteeUrl)) {
    fail('the Gitee production mirror must use SSH, not HTTP(S) authentication')
  }

  const taskPath = resolve(gitText(['rev-parse', '--show-toplevel'], { cwd: process.cwd() }))
  const taskBranch = runGit(['symbolic-ref', '--quiet', '--short', 'HEAD'], {
    cwd: taskPath,
    allowFailure: true,
  }).stdout.trim()
  if (!taskBranch) fail('run this script from a checked-out task branch, not a detached HEAD')
  if (taskBranch === 'main') fail('run this script from the task worktree, not from the main checkout')

  let serverRepoInput = options.serverRepo
  if (!serverRepoInput) {
    const dshMain = findMainCheckout(taskPath)
    serverRepoInput = resolve(dshMain, '..', 'server')
  }
  if (!existsSync(serverRepoInput)) {
    fail(`server repository not found at ${serverRepoInput}; pass --server-repo`)
  }
  const serverMain = findMainCheckout(serverRepoInput)
  const commonDir = resolve(serverMain, gitText(['rev-parse', '--git-common-dir'], { cwd: serverMain }))
  const lock = acquireLock(join(commonDir, 'release-service.lock'), options.lockTimeoutMs)
  let tempDirectory = null

  try {
    const taskStatus = runGit(['status', '--porcelain', '--untracked-files=all'], { cwd: taskPath }).stdout
    if (taskStatus.trim()) fail('the dsh-plugins task worktree is not clean; commit or restore changes before releasing')

    runGit(['fetch', '--quiet', 'origin', 'main'], { cwd: serverMain })
    const serverOrigin = gitText(['rev-parse', 'FETCH_HEAD'], { cwd: serverMain })

    const source = resolveCommit(taskPath, options.source, 'candidate source')
    const originMain = assertSourceIsCurrentMain(taskPath, source)

    const taskHead = gitText(['rev-parse', 'HEAD'], { cwd: taskPath })
    if (!isAncestor(taskPath, taskHead, originMain)) {
      fail(`task branch HEAD ${taskHead} is not merged into current origin/main ${originMain}; push the task changes before releasing`)
    }

    const serviceVersion = readServiceVersion(taskPath, source, options.service)

    ensureMainCheckoutReady(serverMain)
    let serverHead = gitText(['rev-parse', 'refs/heads/main'], { cwd: serverMain })
    if (serverHead !== serverOrigin) {
      if (!isAncestor(serverMain, serverHead, serverOrigin)) {
        fail(`server main ${serverHead} is not up to date with origin/main ${serverOrigin}; push or reconcile the server repository before releasing`)
      }
      runGit(['merge', '--ff-only', serverOrigin], { cwd: serverMain })
      serverHead = serverOrigin
    }

    const manifestText = gitText(['show', `HEAD:${definition.manifestPath}`], { cwd: serverMain })
    const currentImage = readContainerImage(manifestText)
    const currentReference = parseImageReference(currentImage)
    if (currentReference.repository !== definition.imageRepository) {
      fail(`service deployment uses ${currentReference.repository}, expected ${definition.imageRepository}`)
    }
    if (!currentReference.tag.endsWith(definition.tagSuffix)) {
      fail(`service deployment tag ${currentReference.tag} does not end with ${definition.tagSuffix}`)
    }
    const pinnedPrefix = currentReference.tag.slice(0, -definition.tagSuffix.length)
    const pinnedSource = resolveCommit(taskPath, pinnedPrefix, `pinned image tag ${currentReference.tag}`)
    if (!isAncestor(taskPath, pinnedSource, source)) {
      fail(`current pinned source ${pinnedSource} is not an ancestor of candidate source ${source}; refusing to downgrade or replace the pin`)
    }

    if (pinnedSource !== source) {
      const changed = gitText([
        'diff',
        '--name-only',
        pinnedSource,
        source,
        '--',
        `services/${options.service}`,
      ], { cwd: taskPath })
      if (!changed.trim()) {
        fail(`services/${options.service} has no changes since the pinned source ${pinnedSource}; refusing to create a new release`)
      }
    }

    const shortSource = gitText(['rev-parse', '--short=7', source], { cwd: taskPath })
    const targetTag = `${shortSource}${definition.tagSuffix}`
    const targetImage = `${currentReference.repository}:${targetTag}`
    const alreadyPinned = pinnedSource === source

    if (!alreadyPinned) {
      const newManifest = replaceContainerImage(manifestText, targetImage)
      tempDirectory = mkdtempSync(join(tmpdir(), 'dsh-release-service-'))
      const indexEnv = { GIT_INDEX_FILE: join(tempDirectory, 'index') }
      runGit(['read-tree', 'HEAD'], { cwd: serverMain, env: indexEnv })
      const blob = gitText(['hash-object', '-w', '--stdin'], { cwd: serverMain, input: newManifest })
      runGit(['update-index', '--add', '--cacheinfo', '100644', blob, definition.manifestPath], {
        cwd: serverMain,
        env: indexEnv,
      })
      const tree = gitText(['write-tree'], { cwd: serverMain, env: indexEnv })
      const subject = `[release] Pin ${options.service} to ${shortSource}`
      const body = [
        'Pin the service image built from dsh-plugins main.',
        '',
        `Source: ${source}`,
        `Service version: ${serviceVersion}`,
        `Image: ${targetImage}`,
      ].join('\n')
      const releaseCommit = gitText(['commit-tree', tree, '-p', serverHead, '-F', '-'], {
        cwd: serverMain,
        input: `${subject}\n\n${body}\n`,
      })
      assertSourceIsCurrentMain(taskPath, source)
      const merge = runGit(['merge', '--ff-only', releaseCommit], {
        cwd: serverMain,
        allowFailure: true,
      })
      if (merge.status !== 0) {
        const detail = `${merge.stderr || merge.stdout || ''}`.trim()
        fail(`server main could not fast-forward to ${releaseCommit}; another ship may have advanced or dirtied it.${detail ? `\n${detail}` : ''}`)
      }
      const push = runGit(['push', 'origin', 'main'], {
        cwd: serverMain,
        allowFailure: true,
      })
      if (push.status !== 0) {
        const detail = `${push.stderr || push.stdout || ''}`.trim()
        fail(`server main is now at ${releaseCommit}, but pushing GitHub origin/main failed. Do not create another pin; reconcile origin/main and push this commit.${detail ? `\n${detail}` : ''}`)
      }
      serverHead = releaseCommit
    }

    const githubMain = gitText(['ls-remote', 'origin', 'refs/heads/main'], { cwd: serverMain })
      .split(/\s+/)[0]
    if (githubMain !== serverHead) {
      fail(`GitHub origin/main is ${githubMain || '(missing)'}, expected ${serverHead}`)
    }

    const giteePush = runGit(['push', options.giteeUrl, `${serverHead}:refs/heads/main`], {
      cwd: serverMain,
      allowFailure: true,
    })
    if (giteePush.status !== 0) {
      const detail = `${giteePush.stderr || giteePush.stdout || ''}`.trim()
      fail(`pushing the Gitee production mirror failed; no force push was attempted.${detail ? `\n${detail}` : ''}`)
    }
    const giteeMain = gitText(['ls-remote', options.giteeUrl, 'refs/heads/main'], { cwd: serverMain })
      .split(/\s+/)[0]
    if (giteeMain !== serverHead) {
      fail(`Gitee production main is ${giteeMain || '(missing)'}, expected ${serverHead}`)
    }

    if (alreadyPinned) {
      process.stdout.write([
        `release-service: ${options.service} already pins ${currentImage} from ${source}`,
        `release-service: server main ${serverHead} verified on GitHub and Gitee`,
        '',
      ].join('\n'))
    } else {
      process.stdout.write([
        `release-service: pinned ${options.service} to ${targetImage}`,
        `release-service: source ${source} was current origin/main`,
        `release-service: server release commit ${serverHead}`,
        `release-service: pushed server main to GitHub and Gitee`,
        '',
      ].join('\n'))
    }
  } finally {
    lock.release()
    if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true })
  }
}

try {
  main()
} catch (error) {
  if (!(error instanceof ReleaseError)) {
    process.stderr.write(`release-service: ${error && error.stack ? error.stack : error}\n`)
    process.exitCode = 1
  }
}
