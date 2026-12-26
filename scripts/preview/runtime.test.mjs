import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { dshVersion, resolveDshBin } from './runtime.mjs'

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
