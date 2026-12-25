import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { runProgram } from '../run-program.ts'
import { realStreamer } from '../stream-program.ts'
import { isRunning } from './real-programs.ts'

// What becomes of the programs a program started, once it has ended by
// itself. Real processes: this is what the job object, or the process group,
// is for.

const folder = async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-test-')))

  after(() => rm(dir, { recursive: true, force: true, maxRetries: 10 }))

  return dir
}

// Starts a program that lives on, says which one, and ends.
const LEAVES_ONE = `
  const left = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform === 'win32', windowsHide: true })
  left.unref()
  require('node:fs').writeFileSync('left.pid', String(left.pid))
`
const leftBy = async (dir: string) => Number(await readFile(join(dir, 'left.pid'), 'utf8'))
const isGone = async (pid: number) => {
  for (let tries = 0; tries < 80 && isRunning(pid); tries += 1) {
    await wait(25)
  }

  return !isRunning(pid)
}

test('what a harness left running ends when the harness ends by itself', async () => {
  const cwd = await folder()
  const end = await realStreamer([process.execPath, '-e', LEAVES_ONE], { cwd, env: process.env, input: '', onLine: () => undefined }).done

  assert.deepEqual(end, { code: 0, stderr: '' })
  assert.equal(await isGone(await leftBy(cwd)), true)
})

test("what a command of the server's own left running lives on, as git's maintenance does", async () => {
  const cwd = await folder()
  const { code } = await runProgram([process.execPath, '-e', LEAVES_ONE], { cwd })
  const left = await leftBy(cwd)

  await wait(200)
  assert.equal(code, 0)
  assert.equal(isRunning(left), true)
  process.kill(left, 'SIGKILL')
})

test('a program that is missing is told as not found, with a signal and without', async () => {
  const cwd = await folder()

  for (const signal of [undefined, new AbortController().signal]) {
    const ran = await runProgram([join(cwd, 'no-such.exe')], { cwd, signal })

    assert.equal(ran.isNotFound, true)
    assert.notEqual(ran.code, 0)
  }
})
