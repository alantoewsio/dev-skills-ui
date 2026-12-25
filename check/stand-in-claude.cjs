// A stand-in for `claude` that never ends its turn and starts a new program
// of its own every 100 ms, each out of the group Node ends with itself: the
// hardest thing to end with the app. RUN is the check's folder, which every
// process has in its command line, to be found by.
const { spawn } = require('node:child_process')
const { appendFileSync } = require('node:fs')
const { join } = require('node:path')

const args = process.argv.slice(2)
const run = process.env.RUN
const print = line => process.stdout.write(`${JSON.stringify(line)}\n`)

if (args.includes('--version')) {
  console.log('2.1.353 (Claude Code)')
} else if (args.includes('auth')) {
  print({ loggedIn: true, authMethod: 'claude.ai' })
} else {
  const start = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', run, 'the-child'], { stdio: 'ignore', detached: true, windowsHide: true })

  process.stdout.on('error', () => undefined)
  process.stdin.on('error', () => undefined).resume()
  print({ type: 'system', subtype: 'init', cwd: process.cwd(), session_id: '00000000-0000-4000-8000-000000000001', tools: ['Read'], mcp_servers: [], model: 'claude-haiku-5-5', permissionMode: 'dontAsk' })
  appendFileSync(join(run, 'harness.jsonl'), `${JSON.stringify({ pid: process.pid, electron: Object.keys(process.env).filter(name => /electron/i.test(name)) })}\n`)
  start()
  setInterval(start, 100)
}
