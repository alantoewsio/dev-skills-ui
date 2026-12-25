// The server on its own, without the app's window, to work on the UI in a
// browser:
//
//   node server/main.ts --data <folder> [--port <n>] [--host <ip>]
//
// It takes the same settings as the app (app-settings.json in the data
// folder, DEV_SKILLS_PLUGIN) and prints the address to open. Stopping it ends
// every Skill run's harness; the runs stay saved.

import { homedir } from 'node:os'

import { readAppSettings } from './app-settings.ts'
import { realFiles } from './deps.ts'
import { findPlugin } from './plugin-folder.ts'
import { serve } from './serve.ts'

const option = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`)

  return at === -1 ? undefined : process.argv[at + 1]
}

const dataDir = option('data')

if (dataDir === undefined) {
  throw new Error('Name a data folder with --data <folder>.')
}

const settings = await readAppSettings(realFiles, dataDir)
const plugin = await findPlugin(realFiles, { env: process.env, home: homedir(), setting: settings.pluginFolder })

if ('problem' in plugin) {
  console.error(plugin.problem)
}

const stop = () => void served.close().then(() => process.exit(0))
const served = await serve({
  dataDir,
  pluginRoot: 'folder' in plugin ? plugin.folder : '',
  token: settings.token,
  version: '0.0.0-dev',
  host: option('host') ?? '127.0.0.1',
  port: Number(option('port') ?? 0),
  stop,
})

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, stop)
}

console.log(`${served.origin}/?token=${settings.token}`)
