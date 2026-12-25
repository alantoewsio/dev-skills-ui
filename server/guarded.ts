// Starting a program so that it ends with this server, however the server
// ends, together with everything it started. On Windows a job object does
// that (in-job.ts). Elsewhere a guard process does (guard.ts), which leads a
// process group.

import { spawn } from 'node:child_process'
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { endGroup } from './end-group.ts'
import { envFor } from './programs.ts'
import type { Env } from './programs.ts'

const jobs = process.platform === 'win32' ? await import('./in-job.ts') : null

// Node 22 says on stderr that running TypeScript is experimental, where the
// program's own errors are read.
const GUARD = ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('./guard.ts', import.meta.url))]

type Options = { cwd: string; env: Env }

// `program` is what findProgram gave, then the arguments. What it left
// running when it ends by itself is ended too.
export const spawnGuarded = (program: readonly string[], { cwd, env }: Options): ChildProcessWithoutNullStreams => {
  if (jobs !== null) {
    return new jobs.InJob(program, { cwd, env: envFor(program[0], env), isRestLeft: false }) as unknown as ChildProcessWithoutNullStreams
  }

  const guard = spawn(process.execPath, [...GUARD, ...program], {
    cwd,
    env: envFor(process.execPath, env),
    // The fourth pipe is the one the guard watches.
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    // Its own process group.
    detached: true,
  })

  guard.stdio[3]?.on('error', () => undefined)
  guard.once('exit', () => endGroup(guard.pid ?? 0))

  // Its first three pipes are there, as they are without the fourth.
  return guard as ChildProcessWithoutNullStreams
}

// The same for a short command of the server's own, such as `git`. What it
// left running lives on: git's background maintenance, cut off, would leave
// its lock behind in the user's repo. Elsewhere than on Windows it is an
// ordinary child.
export const spawnCommand = (program: readonly string[], { cwd, env }: Options): ChildProcessWithoutNullStreams => {
  const [file = '', ...args] = program

  return jobs === null
    ? spawn(file, args, { cwd, env: envFor(file, env) })
    : (new jobs.InJob(program, { cwd, env: envFor(file, env), isRestLeft: true }) as unknown as ChildProcessWithoutNullStreams)
}

// Ends the program and everything it started, and settles once it is gone.
export const stopProgram = async (child: ChildProcess): Promise<void> => {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return
  }

  const ended = new Promise(resolve => child.once('exit', resolve))

  if (jobs === null) {
    endGroup(child.pid)
  }

  child.kill('SIGKILL')
  await ended
}
