import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DATA, fail, fake, registryWith, when } from './harness.ts'
import type { Answer } from './harness.ts'
import type { ProjectSummary } from '../types.ts'

// The app's window, as its requests name it, and another browser.
const WINDOW = 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36 dev-skills-window'
const BROWSER = 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36'

const IN_REPO: Answer[] = [
  when(['git', 'rev-parse', '--show-toplevel'], '/work/app\n'),
  when(['gh', 'repo', 'view'], JSON.stringify({ nameWithOwner: 'acme/app', url: 'https://github.com/acme/app', defaultBranchRef: { name: 'main' } })),
]
const FILES = { '/work/app/inside/.keep': '' }

// The app, whose folder dialog gives `picked`.
const app = async (picked: string | null, options: { answers?: Answer[]; files?: Record<string, string>; userAgent?: string } = {}) => {
  let asked = 0
  const server = await fake({
    files: FILES,
    answers: IN_REPO,
    userAgent: WINDOW,
    ...options,
    pickFolder: async () => {
      asked += 1

      return picked
    },
  })

  return {
    server,
    asked: () => asked,
    canBrowse: async () => ((await (await server.get('/_/api/app')).json()) as { canBrowse: boolean }).canBrowse,
    projects: async () => ((await (await server.get('/_/api/projects')).json()) as ProjectSummary[]).map(({ slug, path }) => ({ slug, path })),
  }
}

test('browsing adds the project of the picked folder and answers where it is', async () => {
  const { server, projects } = await app('/work/app/inside')
  const answer = await server.post('/_/api/browse', {})

  assert.equal(answer.status, 200)
  assert.deepEqual(await answer.json(), { slug: 'app' })
  assert.deepEqual(await projects(), [{ slug: 'app', path: '/work/app' }])
})

test('picking a known project answers it, marked used, and adds nothing', async () => {
  const { server, projects } = await app('/work/app', { files: { ...FILES, [`${DATA}/ui-registry.json`]: registryWith({ slug: 'mine', path: '/work/app' }) } })

  assert.deepEqual(await (await server.post('/_/api/browse', {})).json(), { slug: 'mine' })
  assert.deepEqual(await projects(), [{ slug: 'mine', path: '/work/app' }])
  assert.match(server.files.get(`${DATA}/ui-registry.json`) ?? '', /"lastUsedAt": "2026-12-17T12:00:00.000Z"/)
})

test('a cancelled dialog changes nothing', async () => {
  const { server, projects } = await app(null)
  const answer = await server.post('/_/api/browse', {})

  assert.equal(answer.status, 200)
  assert.deepEqual(await answer.json(), { slug: null })
  assert.deepEqual(await projects(), [])
})

test('a folder outside any git repository is refused with the reason, and adds nothing', async () => {
  const { server, projects } = await app('/work/app', { answers: [when(['git', 'rev-parse'], fail('fatal: not a git repository'))] })
  const answer = await server.post('/_/api/browse', {})

  assert.equal(answer.status, 400)
  assert.match(((await answer.json()) as { error: string }).error, /not in a git repository/)
  assert.deepEqual(await projects(), [])
})

test('only the app’s own window can browse: another browser on the same server opens no dialog', async () => {
  assert.equal(await (await app(null)).canBrowse(), true)
  const other = await app('/work/app', { userAgent: BROWSER })

  assert.equal(await other.canBrowse(), false)
  assert.equal((await other.server.post('/_/api/browse', {})).status, 409)
  assert.equal(other.asked(), 0)
})

test('a server without the app’s window can’t browse', async () => {
  const server = await fake({ userAgent: WINDOW })

  assert.deepEqual(await (await server.get('/_/api/app')).json(), { canBrowse: false })
  assert.equal((await server.post('/_/api/browse', {})).status, 409)
})
