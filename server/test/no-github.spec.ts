import assert from 'node:assert/strict'
import { test } from 'node:test'

import { projectFiles, repo } from './fixture.ts'
import { DATA, fail, fake, registryWith, when } from './harness.ts'
import type { Project } from '../types.ts'

// What gh says in a folder whose repo has no remote.
const NO_REMOTE = fail('no git remotes found')
const LOCAL = {
  [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app', owner: '', repo: 'app', url: '' }),
  '/repo/app/.keep': '',
}

test('a project with no GitHub repo loads with no pull requests or Issues, and says it needs setup', async () => {
  const server = await fake({ files: LOCAL, answers: [when(['gh'], NO_REMOTE), ...repo()] })
  const answer = await server.get('/_/api/projects/app?fetch=1')
  const project = (await answer.json()) as Project

  assert.equal(answer.status, 200)
  assert.deepEqual([project.prs, project.issues, project.ideas], [[], [], []])
  assert.equal(project.trackerProblem, 'No docs/agents/issue-tracker.md here.')
})

test('a repo without a commit yet loads, on the branch it will start', async () => {
  const server = await fake({
    files: LOCAL,
    answers: [
      when(['gh'], NO_REMOTE),
      when(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { code: 128, stdout: 'HEAD\n', stderr: "fatal: ambiguous argument 'HEAD': unknown revision or path not in the working tree." }),
      when(['git', 'symbolic-ref', '--short', 'HEAD'], 'trunk\n'),
      ...repo({ branches: [] }),
    ],
  })
  const answer = await server.get('/_/api/projects/app?fetch=1')

  assert.equal(answer.status, 200)
  assert.equal(((await answer.json()) as Project).local.currentBranch, 'trunk')
})

test('a project that was given a GitHub remote since still shows its Issues', async () => {
  const issue = { number: 3, title: 'Crash', state: 'OPEN', stateReason: '', labels: [], createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', author: { login: 'dana' }, body: '', comments: [] }
  const server = await fake({ files: LOCAL, answers: repo({ issues: [issue] }) })
  const project = (await (await server.get('/_/api/projects/app')).json()) as Project

  assert.deepEqual(project.issues.map(one => one.number), [3])
})

test('with a GitHub repo, gh failing is still told, not shown as an empty project', async () => {
  const files = { ...LOCAL, [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app' }) }
  const server = await fake({ files, answers: [when(['gh', 'issue', 'list'], fail('HTTP 401: Bad credentials')), ...repo()] })
  const answer = await server.get('/_/api/projects/app')

  assert.notEqual(answer.status, 200)
  assert.match(((await answer.json()) as { error: string }).error, /Bad credentials/)
})

const GITHUB = { [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app' }), '/repo/app/.keep': '' }
const UNRESOLVED = fail("GraphQL: Could not resolve to a Repository with the name 'acme/app'. (repository)")

test('a project whose GitHub repo is not there, or whose remote is gone, loads so that it can be set up', async () => {
  for (const said of [UNRESOLVED, NO_REMOTE, fail('none of the git remotes configured for this repository point to a known GitHub host.')]) {
    const server = await fake({ files: GITHUB, answers: [when(['gh'], said), ...repo()] })
    const answer = await server.get('/_/api/projects/app')

    assert.equal(answer.status, 200, said.stderr)
    assert.equal(((await answer.json()) as Project).trackerProblem, 'No docs/agents/issue-tracker.md here.')
  }
})

// GitHub says the same of a repo this login may not see.
test('a project that is set up tells that its GitHub repo can’t be found', async () => {
  const server = await fake({ files: projectFiles(), answers: [when(['gh'], UNRESOLVED), ...repo()] })
  const answer = await server.get('/_/api/projects/app')

  assert.notEqual(answer.status, 200)
  assert.match(((await answer.json()) as { error: string }).error, /Could not resolve/)
})
