// Browse… on the Projects page, over a fake API: where it shows, what a
// picked folder opens, and when that starts a Setup run.
import * as React from 'react'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { App } from '../App.tsx'
import { ask, fakeApi, PROJECT, roundOf, setupWith, turnOf } from './fake-api.ts'
import type { Project, SkillRun } from '../../server/types.ts'

const PROBLEM = 'No docs/agents/issue-tracker.md here.'
const OPENED = { ...PROJECT, missing: false, behind: null, lastUsedAt: '', branches: [], commits: [], runs: [], prs: [], issues: [], ideas: [], labels: [], release: { since: null, rows: [], merged: 0, untracked: [] }, tests: null, trackerProblem: null } as Project
const NEEDS_SETUP = { ...OPENED, trackerProblem: PROBLEM }
const ROUND_1 = roundOf('Found it.', ask('Q1', 'Issue tracker'))

let api: ReturnType<typeof fakeApi>
const user = () => userEvent.setup()

const visit = (path: string) =>
  act(() => {
    history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })

// The app on the Projects page, in its window, whose dialog picks `project`.
const mount = (project: Project, setup: SkillRun | null = null) => {
  api = fakeApi(null, { setup })
  api.canBrowse = true
  api.project = project
  api.browse = async () => ({ slug: 'app' })
  vi.stubGlobal('fetch', api.fetch)

  return render(<React.StrictMode><App /></React.StrictMode>)
}

const starts = () => api.sent.filter(one => one.method === 'POST' && one.path === '/_/api/projects/app/runs')
const browse = () => screen.findByRole('button', { name: 'Browse…' })
const modal = () => screen.findByRole('dialog', { name: 'Set up dev skills' })
const setupButton = (name: string) => screen.findByRole('button', { name })

beforeEach(() => {
  sessionStorage.clear()
  visit('/')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('in the app’s window the Projects page has a primary Browse…, and no command to type', async () => {
  mount(OPENED)
  expect(await browse()).toHaveClass('btn-primary')
  expect(screen.queryByText('dev-skills <folder>')).toBeNull()
})

test('in another browser there is no Browse…, and the command is told', async () => {
  api = fakeApi()
  vi.stubGlobal('fetch', api.fetch)
  render(<App />)
  expect(await screen.findByText('dev-skills <folder>')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Browse…' })).toBeNull()
})

test('picking a project that needs setup opens it and starts one Setup run, in its modal', async () => {
  mount(NEEDS_SETUP)
  await user().click(await browse())
  expect(within(await modal()).getByText(/is reading the project/)).toBeTruthy()
  expect(location.pathname).toBe('/app/')
  expect(starts().map(one => one.body)).toEqual([{ skill: 'setup', isBillingAccepted: false }])
})

test('picking a project that is set up opens it and starts nothing', async () => {
  mount(OPENED)
  await user().click(await browse())
  expect(await setupButton('Re-run setup')).toBeTruthy()
  expect(location.pathname).toBe('/app/')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(starts()).toHaveLength(0)
})

test('picking a project with an unfinished Setup run opens that run', async () => {
  mount(OPENED, setupWith(turnOf(null, ROUND_1)))
  await user().click(await browse())
  expect(await within(await modal()).findByText('Issue tracker')).toBeTruthy()
  expect(starts()).toHaveLength(0)
})

test('a stopped setup is not started again by coming back to the project', async () => {
  mount(NEEDS_SETUP)
  const u = user()

  await u.click(await browse())
  await u.click(within(await modal()).getByRole('button', { name: 'Stop' }))
  await u.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Stop setup' }))
  await within(await modal()).findByText(/This setup was stopped/)
  await u.click(within(await modal()).getByRole('button', { name: 'Close' }))
  // It opened by itself, so closing it leaves the focus on its button.
  await waitFor(() => expect(document.activeElement).toHaveTextContent('Set up dev skills'))
  visit('/')
  await browse()
  visit('/app/')
  expect(await setupButton('Set up dev skills')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(starts()).toHaveLength(1)
})

test('leaving before the project has loaded starts no setup on a later visit', async () => {
  mount(NEEDS_SETUP)
  let load: () => void = () => undefined
  const loaded = new Promise<void>(resolve => (load = resolve))
  const { fetch } = api

  vi.stubGlobal('fetch', async (...given: Parameters<typeof fetch>) => {
    if (String(given[0]).startsWith('/_/api/projects/app')) {
      await loaded
    }

    return fetch(...given)
  })
  await user().click(await browse())
  await waitFor(() => expect(location.pathname).toBe('/app/'))
  visit('/')
  load()
  await browse()
  visit('/app/')
  expect(await setupButton('Set up dev skills')).toBeTruthy()
  expect(starts()).toHaveLength(0)
})

test('billing is asked before the automatic start goes on', async () => {
  mount(NEEDS_SETUP)
  api.isApiKey = true
  const u = user()

  await u.click(await browse())
  const dialog = await modal()

  expect(await within(dialog).findByRole('alert')).toHaveTextContent('billed to it')
  expect(api.setup).toBeNull()
  await u.click(within(dialog).getByRole('button', { name: 'Go on anyway' }))
  await waitFor(() => expect(api.setup).not.toBeNull())
})

test('Browse… is busy while the dialog is open, and cancelling it changes nothing', async () => {
  mount(OPENED)
  let cancel: () => void = () => undefined

  api.browse = () => new Promise(resolve => (cancel = () => resolve({ slug: null })))
  const u = user()
  const button = await browse()

  await u.click(button)
  expect(button).toHaveAttribute('aria-busy', 'true')
  expect(button).toHaveAttribute('aria-disabled', 'true')
  await u.click(button)
  expect(api.sent.filter(one => one.path === '/_/api/browse')).toHaveLength(1)
  cancel()
  await waitFor(() => expect(button).not.toHaveAttribute('aria-busy', 'true'))
  expect(location.pathname).toBe('/')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a refused folder is told on the page, until the next try', async () => {
  mount(OPENED)
  const u = user()

  api.browse = async () => ({ error: 'C:/notes is not in a git repository, so there is no project to open.' })
  await u.click(await browse())
  expect(await screen.findByRole('alert')).toHaveTextContent('not in a git repository')
  expect(location.pathname).toBe('/')
  api.browse = async () => ({ slug: null })
  await u.click(await browse())
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})

test('after a reload, a setup held at the billing question says it has not started', async () => {
  mount(NEEDS_SETUP)
  api.isApiKey = true
  await user().click(await browse())
  await within(await modal()).findByRole('alert')
  cleanup()
  render(<App />)
  expect(await within(await modal()).findByText(/Setup hasn’t started/)).toBeTruthy()
  expect(within(await modal()).queryByText('Starting setup…')).toBeNull()
  expect(starts()).toHaveLength(1)
})

test('a pick that takes a while does not pull the user back from a project they opened meanwhile', async () => {
  mount(OPENED)
  let picked: () => void = () => undefined

  api.browse = () => new Promise(resolve => (picked = () => resolve({ slug: 'app' })))
  await user().click(await browse())
  visit('/other/')
  await act(async () => {
    picked()
    await new Promise(resolve => setTimeout(resolve, 20))
  })
  expect(location.pathname).toBe('/other/')
})
