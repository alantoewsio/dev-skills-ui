// Starts a harness for the server and ends it when the server is gone.
// Elsewhere than on Windows, where a job object does this (in-job.ts).
//
//   node guard.ts <program> [<argument> ...]
//
// The harness has this process's own stdin, stdout and stderr, so the server
// reads it as if there were nothing in between. The server holds the other
// end of a fourth pipe and never writes to it: it closes when the server
// ends in any way, killed outright included, and then the harness and
// everything it started is ended too: they are in the group this process
// leads. Without this, a harness could go on working, and writing, with
// nobody watching it.

import { spawn } from 'node:child_process'
import { Socket } from 'node:net'

import { endGroup } from './end-group.ts'
import { envFor } from './programs.ts'

const [file = '', ...args] = process.argv.slice(2)
const harness = spawn(file, args, { stdio: 'inherit', env: envFor(file, process.env) })
// This process is in the group, and ends with it.
const endAll = () => endGroup(process.pid)

harness.on('error', error => {
  process.stderr.write(error.message)
  process.exitCode = 1
  server.destroy()
})
// What the harness left running is ended by the server (guarded.ts), which is
// then there to do it.
harness.on('exit', code => process.exit(code ?? 1))

const server = new Socket({ fd: 3 })

server.on('error', endAll).on('close', endAll).resume()
