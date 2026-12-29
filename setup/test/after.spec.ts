import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { readAppSettings } from '../../server/app-settings.ts'
import { realFiles } from '../../server/deps.ts'
import { runProgram } from '../../server/run-program.ts'
import { install } from '../../server/test/real-programs.ts'
import type { HarnessId } from '../../server/types.ts'
import { afterInstall, dataFolder } from '../after.ts'

type State = { marketplace: string | null; installed: string | null; offline?: boolean; scope?: string }

const NONE: State = { marketplace: null, installed: null }

// A machine with the harnesses given, each with what it has of the plugin.
const setUp = async (harnesses: Partial<Record<HarnessId, State>>) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-setup-')))
  const bin = join(root, 'bin')
  const dataDir = join(root, 'data')
  const state = join(root, 'state')

  after(() => rm(root, { recursive: true, force: true }))
  await mkdir(bin)
  await mkdir(dataDir)

  for (const [name, has] of Object.entries(harnesses)) {
    await copyFile(join(import.meta.dirname, 'stand-in-harness.cjs'), join(bin, `${name}.cjs`))
    await install(bin, name, join(bin, `${name}.cjs`))
    await writeFile(`${state}-${name}.json`, JSON.stringify(has))
  }

  // Windows may spell it Path, and two of them would leave the wrong one first.
  const inherited = Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH')
  const env = { ...Object.fromEntries(inherited), PATH: bin, HARNESS_STATE: state }

  return {
    dataDir,
    run: (choices: { harness?: HarnessId | null; isPinned?: boolean } = {}) =>
      afterInstall({ harnesses: Object.keys(harnesses) as HarnessId[], harness: null, isPinned: false, ...choices }, { run: runProgram, env, dataDir }),
    ran: async (name: HarnessId) => (await readFile(`${state}-${name}.json.log`, 'utf8')).trim().split('\n'),
    saved: async () => JSON.parse(await readFile(join(dataDir, 'skill-run-settings.json'), 'utf8')) as unknown,
  }
}

test('a missing plugin is installed in each harness, with its marketplace', async () => {
  const machine = await setUp({ claude: NONE, codex: NONE })

  assert.deepEqual(await machine.run(), ['Claude: installed the dev-skills plugin 1.3.2.', 'Codex: installed the dev-skills plugin 1.3.2.'])
})

test('an outdated plugin is updated in each harness', async () => {
  const old = { marketplace: '1.0.0', installed: '1.0.0' }
  const machine = await setUp({ claude: old, codex: old })

  assert.deepEqual(await machine.run(), ['Claude: updated the dev-skills plugin from 1.0.0 to 1.3.2.', 'Codex: updated the dev-skills plugin from 1.0.0 to 1.3.2.'])
})

test('a current plugin stays, and its marketplace is not added again', async () => {
  const current = { marketplace: '1.3.2', installed: '1.3.2' }
  const machine = await setUp({ claude: current, codex: current })

  assert.deepEqual(await machine.run(), ['Claude: the dev-skills plugin 1.3.2 is up to date.', 'Codex: the dev-skills plugin 1.3.2 is up to date.'])
  assert.ok(!(await machine.ran('claude')).some(line => line.includes('marketplace add')))
})

test('offline, a plugin that is there is kept, and a missing one is told with how to install it', async () => {
  const machine = await setUp({ claude: { marketplace: '1.0.0', installed: '1.0.0', offline: true }, codex: { ...NONE, offline: true } })
  const [claude = '', codex = ''] = await machine.run()

  assert.match(claude, /^Claude: kept the dev-skills plugin 1\.0\.0\. .*could not resolve host/)
  assert.match(codex, /^Codex: .*could not be installed: .*codex plugin marketplace add alantoewsio\/skills, then codex plugin add dev-skills@dev-skills\.$/)
})

test("a plugin Claude has for one project only is not the user's", async () => {
  const machine = await setUp({ claude: { marketplace: '1.3.2', installed: '1.0.0', scope: 'project' } })

  assert.deepEqual(await machine.run(), ['Claude: installed the dev-skills plugin 1.3.2.'])
})

test('the default harness is saved where the app reads it, beside what was there', async () => {
  const machine = await setUp({})
  const projects = [{ path: 'C:\\code\\one', harness: 'claude' }]

  await writeFile(join(machine.dataDir, 'skill-run-settings.json'), JSON.stringify({ machine: { enabled: true, harness: 'claude', models: { codex: 'gpt' } }, projects }))
  assert.deepEqual(await machine.run({ harness: 'codex' }), [])
  assert.deepEqual(await machine.saved(), { machine: { enabled: true, harness: 'codex', models: { codex: 'gpt' } }, projects })
})

test('with no harness nothing is chosen, and the install still succeeds', async () => {
  const machine = await setUp({})

  assert.deepEqual(await machine.run(), [])
  await assert.rejects(machine.saved(), /ENOENT/)
})

test('settings that cannot be read are told and left alone', async () => {
  const machine = await setUp({})

  await writeFile(join(machine.dataDir, 'skill-run-settings.json'), '{ oops')
  assert.match((await machine.run({ harness: 'codex' })).join(), /could not be saved/)
  assert.equal(await readFile(join(machine.dataDir, 'skill-run-settings.json'), 'utf8'), '{ oops')
})

test('the taskbar icon is left to the app to ask for, until an install without it', async () => {
  const machine = await setUp({})
  const isAsked = async () => (await readAppSettings(realFiles, machine.dataDir)).askToPin

  await machine.run({ isPinned: true })
  assert.equal(await isAsked(), true)
  await machine.run({ isPinned: false })
  assert.equal(await isAsked(), false)
})

test("the data folder is the app's own", () => {
  assert.equal(dataFolder({ APPDATA: 'C:\\Users\\dana\\AppData\\Roaming' }, 'C:\\Users\\dana'), join('C:\\Users\\dana\\AppData\\Roaming', 'dev-skills-ui'))
  assert.ok(dataFolder({ DEV_SKILLS_UI_DATA: join(tmpdir(), 'other') }, 'home').endsWith('other'))
})
