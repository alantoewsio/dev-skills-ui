// Sees to it that a harness has the dev-skills plugin, and its newest version,
// with the harness's own commands. The plugin's list is read before and after,
// so what is told is what is there, whatever the commands print.

import type { Runner } from '../server/deps.ts'
import { harnessEnv } from '../server/programs.ts'
import type { Env } from '../server/programs.ts'
import type { HarnessId } from '../server/types.ts'

const PLUGIN = 'dev-skills@dev-skills'
const MARKETPLACE = 'dev-skills'
const SOURCE = 'alantoewsio/skills'

export type PluginOutcome =
  | { state: 'installed' | 'current'; version: string }
  | { state: 'updated'; version: string; from: string }
  // It is there, but whether it is the newest could not be found out.
  | { state: 'unchecked'; version: string; why: string }
  | { state: 'failed'; why: string }

type Has = { version: string; isOn: boolean }
type Row = Record<string, unknown>

type Commands = {
  name: string
  // The plugin as the harness lists it for the user, or null.
  read: (listed: unknown) => Has | null
  refresh: readonly string[]
  install: readonly string[]
  update: readonly string[]
}

const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((one): one is Row => typeof one === 'object' && one !== null) : [])
const has = (row: Row | undefined): Has | null => (row === undefined ? null : { version: String(row.version ?? 'unknown'), isOn: row.enabled !== false })

// Checked against Claude Code 2.1.358 and codex-cli 0.167.0.
const COMMANDS: Record<HarnessId, Commands> = {
  claude: {
    name: 'Claude',
    // One made for a single project is not the user's.
    read: listed => has(rows(listed).find(one => one.id === PLUGIN && one.scope === 'user')),
    refresh: ['claude', 'plugin', 'marketplace', 'update', MARKETPLACE],
    install: ['claude', 'plugin', 'install', PLUGIN, '--scope', 'user'],
    update: ['claude', 'plugin', 'update', PLUGIN, '--scope', 'user'],
  },
  codex: {
    name: 'Codex',
    read: listed => has(rows((listed as { installed?: unknown } | null)?.installed).find(one => one.pluginId === PLUGIN)),
    refresh: ['codex', 'plugin', 'marketplace', 'upgrade', MARKETPLACE],
    install: ['codex', 'plugin', 'add', PLUGIN],
    // Codex has no update: adding it again takes the marketplace's version.
    update: ['codex', 'plugin', 'add', PLUGIN],
  },
}

export const harnessName = (id: HarnessId): string => COMMANDS[id].name

export const byHand = (id: HarnessId): string => `${id} plugin marketplace add ${SOURCE}, then ${COMMANDS[id].install.join(' ')}`

const lastLine = (text: string): string => text.trim().split(/\r?\n/).at(-1)?.trim() ?? ''

export const seeToPlugin = async (id: HarnessId, { run, env, cwd }: { run: Runner; env: Env; cwd: string }): Promise<PluginOutcome> => {
  const { read, refresh, install, update } = COMMANDS[id]
  const options = { cwd, env: harnessEnv(env) }

  const list = async (): Promise<{ plugin: Has | null } | { why: string }> => {
    const result = await run([id, 'plugin', 'list', '--json'], options)

    try {
      if (result.code === 0) {
        return { plugin: read(JSON.parse(result.stdout)) }
      }
    } catch {
      // Told below.
    }

    return { why: lastLine(result.stderr) || `${id} plugin list could not be read` }
  }

  // Null when it worked, else why not.
  const tryTo = async (command: readonly string[]): Promise<string | null> => {
    const result = await run(command, options)

    return result.code === 0 ? null : lastLine(result.stderr) || lastLine(result.stdout) || `${command.join(' ')} failed`
  }

  const before = await list()

  if ('why' in before) {
    return { state: 'failed', why: before.why }
  }

  // A marketplace that is there already may be the user's own checkout, so
  // the one on GitHub is added only where there is none to refresh.
  let problem = await tryTo(refresh)

  if (problem !== null && before.plugin === null) {
    problem = await tryTo([id, 'plugin', 'marketplace', 'add', SOURCE])
  }

  if (problem === null) {
    problem = await tryTo(before.plugin === null ? install : update)
  }

  const after = await list()
  const plugin = 'why' in after ? null : after.plugin

  if (before.plugin === null) {
    return plugin === null ? { state: 'failed', why: problem ?? 'it is still not in the list of plugins' } : { state: 'installed', version: plugin.version }
  }

  if (plugin !== null && plugin.version !== before.plugin.version) {
    return { state: 'updated', version: plugin.version, from: before.plugin.version }
  }

  return problem === null ? { state: 'current', version: before.plugin.version } : { state: 'unchecked', version: before.plugin.version, why: problem }
}
