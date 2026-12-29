// Which dev-skills plugin the server takes its skills from, until it asks
// each harness for its own. The first of these that is set:
//
//   1. DEV_SKILLS_PLUGIN in the environment
//   2. `pluginFolder` in app-settings.json, in the app's data folder
//   3. the plugin Claude Code has installed, from its own list
//   4. the plugin Codex has installed, from its cache
//
// One that is set and is no plugin folder is a problem to tell, not a reason
// to look further: the user meant that one.

import { join, relative, sep } from 'node:path'

import type { Files } from './deps.ts'
import type { Env } from './programs.ts'

export type Plugin = { folder: string; version: string; from: 'environment' | 'settings' | 'installed' }
export type PluginProblem = { problem: string }

const INSTALLED = 'dev-skills@dev-skills'

// The plugin's version when `folder` holds it, else null.
const versionIn = async (files: Files, folder: string): Promise<string | null> => {
  try {
    const manifest = JSON.parse(await files.read(join(folder, '.claude-plugin', 'plugin.json'))) as { name?: unknown; version?: unknown }

    return manifest.name === 'dev-skills' ? String(manifest.version ?? '0.0.0') : null
  } catch {
    return null
  }
}

// Where Claude Code says it installed the plugin; the user's own install
// before one made for a single project.
const installedFolder = async (files: Files, claudeDir: string): Promise<string | null> => {
  try {
    const list = JSON.parse(await files.read(join(claudeDir, 'plugins', 'installed_plugins.json'))) as { plugins?: Record<string, { scope?: string; installPath?: string }[]> }
    const installs = list.plugins?.[INSTALLED] ?? []

    return (installs.find(one => one.scope === 'user') ?? installs[0])?.installPath ?? null
  } catch {
    return null
  }
}

// Codex keeps the version it installed in a folder named after it, and takes
// the folder away with the plugin.
const codexFolder = async (files: Files, codexDir: string): Promise<string | null> => {
  const cache = join(codexDir, 'plugins', 'cache', 'dev-skills', 'dev-skills')
  const versions = (await files.list(cache)).flatMap(path => {
    const [version = '', ...rest] = relative(cache, path).split(sep)

    return rest.join('/') === '.claude-plugin/plugin.json' ? [version] : []
  })
  const newest = versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)

  return newest === undefined ? null : join(cache, newest)
}

export const findPlugin = async (files: Files, { env, home, setting }: { env: Env; home: string; setting: string | null }): Promise<Plugin | PluginProblem> => {
  const named = env.DEV_SKILLS_PLUGIN || null
  const folder = named ?? setting ?? (await installedFolder(files, env.CLAUDE_CONFIG_DIR || join(home, '.claude'))) ?? (await codexFolder(files, env.CODEX_HOME || join(home, '.codex')))
  const from = named !== null ? 'environment' : setting !== null ? 'settings' : 'installed'

  if (folder === null) {
    return { problem: 'The dev-skills plugin is not installed in Claude Code or Codex. Install it, or name its folder as pluginFolder in app-settings.json.' }
  }

  const version = await versionIn(files, folder)

  return version === null
    ? { problem: `There is no dev-skills plugin in ${folder} (${{ environment: 'named by DEV_SKILLS_PLUGIN', settings: 'named by pluginFolder in app-settings.json', installed: 'where Claude Code or Codex installed it' }[from]}).` }
    : { folder, version, from }
}
