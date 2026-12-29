// The dev-skills plugin the tests compare the server with: the folder that
// DEV_SKILLS_PLUGIN names, as for the app itself. Nothing is read from the
// skills repo in any other way.

import { existsSync } from 'node:fs'
import { join } from 'node:path'

const folder = process.env.DEV_SKILLS_PLUGIN ?? ''

// Named but not there is a mistake, such as a failed checkout in CI. Skipping
// would hide it.
if (folder !== '' && !existsSync(join(folder, '.claude-plugin', 'plugin.json'))) {
  throw new Error(`DEV_SKILLS_PLUGIN names ${folder}, which holds no plugin.`)
}

// For a test's `skip`: why it can't run, or false when it can.
export const skipWithoutPlugin: string | false = folder === '' ? 'DEV_SKILLS_PLUGIN names no dev-skills plugin folder, so there are no skills to compare with' : false

export const pluginPath = (...parts: string[]): string => join(folder, ...parts)
