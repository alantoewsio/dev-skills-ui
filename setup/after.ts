// What the installer (setup/installer.iss) has the installed app do once its
// files are there, on the app's own runtime:
//
//   dev-skills.exe after.ts --harnesses claude,codex --harness claude --pin yes --result <file>
//
// `--harnesses` are those found, and `--harness` the default one, left out
// when there is none. It writes what it did to the result file, one line for
// each thing, for the installer's last page. Nothing here undoes an install:
// what fails is told.

import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { saveAskToPin } from '../server/app-settings.ts'
import { realFiles } from '../server/deps.ts'
import type { Runner } from '../server/deps.ts'
import { isHarness } from '../server/harness-list.ts'
import type { Env } from '../server/programs.ts'
import { runProgram } from '../server/run-program.ts'
import { saveMachineHarness } from '../server/settings.ts'
import type { HarnessId } from '../server/types.ts'
import { byHand, harnessName, seeToPlugin } from './plugin.ts'

export type Choices = { harnesses: HarnessId[]; harness: HarnessId | null; isPinned: boolean }

// Where the app itself keeps its data (shell/main.ts), without Electron to ask.
export const dataFolder = (env: Env, home: string): string =>
  env.DEV_SKILLS_UI_DATA ? resolve(env.DEV_SKILLS_UI_DATA) : join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'dev-skills-ui')

const whyOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const pluginLine = async (id: HarnessId, deps: Parameters<typeof seeToPlugin>[1]): Promise<string> => {
  const name = harnessName(id)
  const outcome = await seeToPlugin(id, deps).catch((error: unknown) => ({ state: 'failed', why: whyOf(error) }) as const)

  switch (outcome.state) {
    case 'installed':
      return `${name}: installed the dev-skills plugin ${outcome.version}.`
    case 'updated':
      return `${name}: updated the dev-skills plugin from ${outcome.from} to ${outcome.version}.`
    case 'current':
      return `${name}: the dev-skills plugin ${outcome.version} is up to date.`
    case 'unchecked':
      return `${name}: kept the dev-skills plugin ${outcome.version}. It could not be updated: ${outcome.why}`
    case 'failed':
      return `${name}: the dev-skills plugin could not be installed: ${outcome.why}. To do it yourself, run ${byHand(id)}.`
  }
}

export const afterInstall = async ({ harnesses, harness, isPinned }: Choices, { run, env, dataDir }: { run: Runner; env: Env; dataDir: string }): Promise<string[]> => {
  await mkdir(dataDir, { recursive: true })

  // The harnesses keep their plugins apart, so neither waits for the other.
  const lines = await Promise.all(harnesses.map(id => pluginLine(id, { run, env, cwd: dataDir })))

  if (harness !== null) {
    await saveMachineHarness(realFiles, dataDir, harness).catch((error: unknown) => lines.push(`The default harness could not be saved: ${whyOf(error)}`))
  }

  await saveAskToPin(realFiles, dataDir, isPinned).catch((error: unknown) => isPinned && lines.push(`The taskbar icon could not be asked for: ${whyOf(error)}`))

  return lines
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { harnesses: { type: 'string', default: '' }, harness: { type: 'string', default: '' }, pin: { type: 'string', default: 'no' }, result: { type: 'string' } } })
  const lines = await afterInstall(
    { harnesses: values.harnesses.split(',').filter(isHarness), harness: isHarness(values.harness) ? values.harness : null, isPinned: values.pin === 'yes' },
    { run: runProgram, env: process.env, dataDir: dataFolder(process.env, homedir()) },
  )

  if (values.result !== undefined) {
    // The mark tells the installer it is UTF-8.
    await writeFile(values.result, `\uFEFF${lines.join('\r\n')}`)
  }
}
