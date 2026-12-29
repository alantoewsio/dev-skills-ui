// A stand-in for `claude plugin` and `codex plugin`, with their output as
// Claude Code 2.1.358 and codex-cli 0.167.0 print it, shortened. HARNESS_STATE
// names a JSON file with what is installed and what the marketplace has:
//
//   { "marketplace": "1.3.2" | null, "installed": "1.0.0" | null, "offline": true }
//
// Every command is added to HARNESS_STATE.log.
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs')
const { basename } = require('node:path')

const file = `${process.env.HARNESS_STATE}-${basename(__filename, '.cjs')}.json`
const isClaude = basename(__filename, '.cjs') === 'claude'
const state = JSON.parse(readFileSync(file, 'utf8'))
const args = process.argv.slice(2)
const command = args.join(' ')
const newest = '1.3.2'
const save = change => writeFileSync(file, JSON.stringify({ ...state, ...change }))
const fail = message => {
  console.error(message)
  process.exit(1)
}

appendFileSync(`${file}.log`, `${command}\n`)

if (command === 'plugin list --json') {
  const id = 'dev-skills@dev-skills'

  if (isClaude) {
    console.log(JSON.stringify([...(state.installed ? [{ id, version: state.installed, scope: state.scope ?? 'user', enabled: true }] : []), { id: 'cc-plugin-privacy@builtin', version: 'unknown', scope: 'user', enabled: true }]))
  } else {
    console.error('WARNING: proceeding, even though we could not create PATH aliases')
    console.log(JSON.stringify({ installed: state.installed ? [{ pluginId: id, version: state.installed, installed: true, enabled: true }] : [], available: [] }))
  }
} else if (command === (isClaude ? 'plugin marketplace update dev-skills' : 'plugin marketplace upgrade dev-skills')) {
  state.marketplace === null ? fail("Error: marketplace `dev-skills` is not configured as a Git marketplace") : state.offline ? fail('Error: could not resolve host: github.com') : save({ marketplace: newest })
} else if (command === 'plugin marketplace add alantoewsio/skills') {
  state.offline ? fail('Error: could not resolve host: github.com') : save({ marketplace: newest })
} else if (command === (isClaude ? 'plugin install dev-skills@dev-skills --scope user' : 'plugin add dev-skills@dev-skills')) {
  state.marketplace === null ? fail('Error: no such marketplace') : save({ installed: state.marketplace, scope: 'user' })
} else if (isClaude && command === 'plugin update dev-skills@dev-skills --scope user') {
  state.installed === null ? fail('Plugin "dev-skills" not found') : save({ installed: state.marketplace })
} else {
  fail(`unexpected: ${command}`)
}
