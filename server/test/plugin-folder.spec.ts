import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { realFiles } from '../deps.ts'
import { findPlugin } from '../plugin-folder.ts'
import { makePlugin } from './real-programs.ts'

// A home folder where Claude Code lists `installs` of the plugin.
const setUp = async (installs: (at: (name: string) => string) => unknown[]) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-test-')))
  const at = (name: string) => join(home, name)

  after(() => rm(home, { recursive: true, force: true }))
  await Promise.all(['installed', 'one-project', 'checkout'].map(name => makePlugin(at(name))))
  await mkdir(at('.claude/plugins'), { recursive: true })
  await writeFile(at('.claude/plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'dev-skills@dev-skills': installs(at) } }))

  return { home, at }
}

const BOTH = (at: (name: string) => string) => [
  { scope: 'project', installPath: at('one-project') },
  { scope: 'user', installPath: at('installed') },
]

test('with nothing set, the plugin is the one Claude Code installed for the user', async () => {
  const { home, at } = await setUp(BOTH)

  assert.deepEqual(await findPlugin(realFiles, { env: {}, home, setting: null }), { folder: at('installed'), version: '1.2.3', from: 'installed' })
})

test('the setting goes before the installed one, and the environment before both', async () => {
  const { home, at } = await setUp(BOTH)

  assert.deepEqual(await findPlugin(realFiles, { env: {}, home, setting: at('checkout') }), { folder: at('checkout'), version: '1.2.3', from: 'settings' })
  assert.deepEqual(await findPlugin(realFiles, { env: { DEV_SKILLS_PLUGIN: at('one-project') }, home, setting: at('checkout') }), {
    folder: at('one-project'),
    version: '1.2.3',
    from: 'environment',
  })
})

test('a folder that was named and holds no such plugin is told, not passed over', async () => {
  const { home, at } = await setUp(BOTH)
  const found = await findPlugin(realFiles, { env: {}, home, setting: at('nowhere') })

  assert.match('problem' in found ? found.problem : '', /nowhere .*app-settings\.json/)
})

test('without the plugin the problem says how to get it', async () => {
  const { home } = await setUp(() => [])
  const found = await findPlugin(realFiles, { env: {}, home, setting: null })

  assert.match('problem' in found ? found.problem : '', /not installed/)
})

test('without one in Claude Code, it is the newest that Codex has installed', async () => {
  const { home, at } = await setUp(() => [])
  const cache = '.codex/plugins/cache/dev-skills/dev-skills'

  await Promise.all(['1.9.0', '1.10.0'].map(version => makePlugin(at(`${cache}/${version}`))))
  assert.deepEqual(await findPlugin(realFiles, { env: {}, home, setting: null }), { folder: at(`${cache}/1.10.0`), version: '1.2.3', from: 'installed' })
})
