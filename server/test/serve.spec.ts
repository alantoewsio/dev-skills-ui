import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { readAppSettings, savePort } from '../app-settings.ts'
import { realFiles } from '../deps.ts'
import { serve } from '../serve.ts'
import type { ProjectSummary } from '../types.ts'

// What the app's window uses of the server: it runs in this process, with
// real git and real files.

const folder = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-test-')))

  after(() => rm(root, { recursive: true, force: true, maxRetries: 10 }))

  return root
}

const setUp = async () => {
  const root = await folder()
  const [dataDir, project] = [join(root, 'data'), join(root, 'My Project')]

  await mkdir(join(project, 'inside'), { recursive: true })
  execFileSync('git', ['init', '--quiet', project])
  const { token } = await readAppSettings(realFiles, dataDir)
  const start = (port = 0) => serve({ dataDir, pluginRoot: '', token, version: '1.0.0', host: '127.0.0.1', port, stop: () => undefined })
  const served = await start()

  after(() => served.close())
  const projects = async () => (await (await fetch(`${served.origin}/_/api/projects`, { headers: { authorization: `Bearer ${token}` } })).json()) as ProjectSummary[]

  return { root, dataDir, project, served, start, projects }
}

test('it takes a free port, says which, and refuses one that is taken', async () => {
  const { served, start } = await setUp()

  assert.notEqual(served.port, 0)
  assert.equal(((await (await fetch(`${served.origin}/_/health`)).json()) as { port: number }).port, served.port)
  await assert.rejects(start(served.port), { code: 'EADDRINUSE' })
})

test('opening a folder adds its project once, from the folder itself or one inside it', async () => {
  const { project, served, projects } = await setUp()

  assert.deepEqual(await served.openProject(join(project, 'inside')), { slug: 'my-project' })
  assert.deepEqual(await served.openProject(project), { slug: 'my-project' })
  assert.deepEqual((await projects()).map(one => one.slug), ['my-project'])
})

test('a folder that is no project is refused with the reason, and adds nothing', async () => {
  const { root, served, projects } = await setUp()

  for (const [path, reason] of [
    [join(root, 'nowhere'), /There is no folder/],
    [root, /not in a git repository/],
  ] as const) {
    const opened = await served.openProject(path)

    assert.match('problem' in opened ? opened.problem : '', reason)
  }

  assert.deepEqual(await projects(), [])
})

test('closing lets go of the port', async () => {
  const { served, start } = await setUp()

  await served.close()
  await (await start(served.port)).close()
})

test('the app makes its own token once, and keeps what the user wrote in the settings', async () => {
  const dataDir = await folder()
  const path = join(dataDir, 'app-settings.json')

  await writeFile(path, JSON.stringify({ pluginFolder: 'C:/skills' }))
  const first = await readAppSettings(realFiles, dataDir)

  assert.match(first.token, /^[0-9a-f]{48}$/)
  assert.equal(first.port, null)
  await savePort(realFiles, dataDir, 50123)
  assert.deepEqual(await readAppSettings(realFiles, dataDir), { token: first.token, port: 50123, pluginFolder: 'C:/skills', askToPin: false })
})

test('settings that are no JSON are told and left as they are', async () => {
  const dataDir = await folder()
  const path = join(dataDir, 'app-settings.json')
  const text = '{ "pluginFolder": "C:\\skills" }'

  await writeFile(path, text)
  await assert.rejects(readAppSettings(realFiles, dataDir), /app-settings\.json can't be read/)
  assert.equal(await readFile(path, 'utf8'), text)
})
