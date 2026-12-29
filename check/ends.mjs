// What is left of the packaged app, and of a busy stand-in harness, once the
// app ends, and what a second start does:
//
//   node check/ends.mjs [<kills>] [<part of a scenario's name>]
//
// No real Claude or Codex is started: the PATH has a stand-in for `claude`
// and one for `gh`.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

import { TRACKER_DOC } from '../server/test/fixture.ts'
import { api, closeWindow, dialogOf, endAll, exe, isRunning, mainOf, makeRun, pageOf, press, powershell, processesOf, removeRun, settingsOf, start, until } from './app.mjs'

const kills = Number(process.argv[2] ?? 10)
const only = process.argv[3] ?? ''
const here = import.meta.dirname
const IDEA = { number: 42, title: 'An Idea', state: 'OPEN', stateReason: '', labels: [{ name: 'idea' }, { name: 'idea:new' }], createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', author: { login: 'dana' }, body: '', comments: [] }

const shim = (run, name, script) => {
  copyFileSync(script, join(run, 'bin', `${name}.cjs`))
  writeFileSync(join(run, 'bin', `${name}.cmd`), `@ECHO off\r\nendLocal & "%_prog%"  "%dp0%\\${name}.cjs" %*\r\n`)
}

const setUp = (name, claude = join(here, 'stand-in-claude.cjs')) => {
  const run = makeRun(name)
  const project = join(run, 'my project')
  const plugin = join(run, 'plugin')

  mkdirSync(project)
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', project])
  execFileSync('git', ['-C', project, '-c', 'user.name=Dana', '-c', 'user.email=dana@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', 'First'])
  mkdirSync(join(project, 'docs', 'agents'), { recursive: true })
  writeFileSync(join(project, 'docs', 'agents', 'issue-tracker.md'), TRACKER_DOC)
  mkdirSync(join(plugin, '.claude-plugin'), { recursive: true })
  mkdirSync(join(plugin, 'skills', 'planning', 'check-idea'), { recursive: true })
  writeFileSync(join(plugin, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'dev-skills', version: '1.3.2' }))
  writeFileSync(join(plugin, 'skills', 'planning', 'check-idea', 'SKILL.md'), '---\nname: check-idea\n---\n')
  writeFileSync(join(run, 'gh.cjs'), `const [what, how] = process.argv.slice(2); console.log(what !== 'issue' ? '[]' : how === 'list' ? ${JSON.stringify(JSON.stringify([IDEA]))} : ${JSON.stringify(JSON.stringify(IDEA))})`)
  shim(run, 'gh', join(run, 'gh.cjs'))
  shim(run, 'claude', claude)
  writeFileSync(join(run, 'data', 'app-settings.json'), JSON.stringify({ pluginFolder: plugin }))
  writeFileSync(join(run, 'data', 'skill-run-settings.json'), JSON.stringify({ machine: { enabled: true, harness: 'claude' } }))

  return { run, project }
}

const open = async (run, options = {}) => {
  const app = start(run, { bin: true, ...options })

  await until('the server', () => api(run, 'projects'))

  return app
}

const runOf = async run => (await api(run, 'projects/my-project/ideas/42/run')).run

const work = async run => {
  await until('the project', async () => (await api(run, 'projects')).length === 1)
  const { error } = await api(run, 'projects/my-project/runs', { skill: 'check', idea: 42 })

  assert.equal(error, undefined)
  // Some children of the harness are there, and more are being started.
  await until('a busy harness', async () => (await processesOf(run)).filter(one => one.line.includes('the-child')).length > 1)
}

// Nothing of the run is left, looked at twice: what was still starting too.
const nothingLeft = async (run, app) => {
  await until('the app to end', () => !isRunning(app.pid), 10_000)
  await wait(300)
  const left = await processesOf(run)

  await wait(700)
  const later = await processesOf(run)

  if (left.length + later.length > 0) {
    later.forEach(one => isRunning(one.pid) && process.kill(one.pid, 'SIGKILL'))
  }

  assert.deepEqual(later.map(one => one.name), [])

  return left.length
}

const scenarios = {
  'kill, busy': async ({ run, project }, index) => {
    const app = await open(run, { args: [project] })

    await work(run)
    await wait((index % 10) * 25)
    const before = (await processesOf(run)).length

    process.kill(app.pid, 'SIGKILL')
    const slow = await nothingLeft(run, app)
    const leaked = readFileSync(join(run, 'harness.jsonl'), 'utf8').trim().split('\n').flatMap(line => JSON.parse(line).electron)

    assert.deepEqual(leaked, [])

    return `${before} processes before${slow > 0 ? `, ${slow} still ending after 300 ms` : ''}`
  },
  'the X, busy: asks, and the run offers Retry': async ({ run, project }) => {
    const app = await open(run, { args: [project] })

    await work(run)
    await closeWindow(app.pid)
    const said = await until('the question', () => dialogOf(app.pid))

    assert.ok(said.some(text => text.includes('A Skill run is still working.')), said.join())
    await press(app.pid, 'Keep working')
    await until('the question to go', async () => (await dialogOf(app.pid)) === null)
    assert.equal(isRunning(app.pid), true)
    assert.equal((await runOf(run)).state, 'working')

    await closeWindow(app.pid)
    await until('the question', () => dialogOf(app.pid))
    await press(app.pid, 'Close anyway')
    await nothingLeft(run, app)
    assert.equal(await app.exited, 0)

    const next = await open(run, { args: [project] })

    assert.equal((await runOf(run)).state, 'interrupted')
    const page = await pageOf(run)

    await page.evaluate("location.href = '/my-project/ideas/42'; 0")
    await until('Retry on the page', async () => page.evaluate("[...document.querySelectorAll('button')].some(one => one.textContent.trim() === 'Retry')")).catch(async error => {
      throw new Error(`${error.message}: ${await page.text()}`)
    })
    page.close()
    // It is interrupted, not working: closing doesn't ask.
    await closeWindow(next.pid)
    await nothingLeft(run, next)

    return said.join(' | ')
  },
  "links and prototype pages open in the user's browser, and the page has no Node.js": async ({ run, project }) => {
    const app = await open(run, { args: ['--inspect=127.0.0.1:9333', project] })
    const page = await pageOf(run)
    const main = await mainOf(9333)
    const { port } = settingsOf(run)
    const click = async (href, target) => {
      await page.evaluate(`(() => { const link = document.createElement('a'); link.href = ${JSON.stringify(href)}; link.target = ${JSON.stringify(target)}; document.body.append(link); link.click(); link.remove() })()`)

      return (await until(`${href} to open`, async () => { const all = await main.opened(); return all.length > 0 && all }))[0]
    }
    const at = await page.evaluate('location.href')

    assert.deepEqual(await main.preferences(), { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true })
    assert.equal(await page.evaluate('typeof process + typeof require'), 'undefinedundefined')
    assert.equal(await click('https://github.com/acme/app/pull/1', '_blank'), 'https://github.com/acme/app/pull/1')
    assert.equal(await click('https://github.com/acme/app/pull/2', ''), 'https://github.com/acme/app/pull/2')
    const prototype = '/_/api/projects/my-project/ideas/42/run/prototypes/a.html'
    const outside = await click(prototype, '_blank')

    // Signed in there: the server sets the cookie and drops the token.
    assert.equal(new URL(outside).origin + new URL(outside).pathname, `http://127.0.0.1:${port}${prototype}`)
    const answer = await fetch(outside, { redirect: 'manual' })

    assert.equal(answer.status, 302)
    assert.equal(answer.headers.get('location'), prototype)
    await page.evaluate("window.open('file:///C:/Windows/win.ini'), window.open('ms-settings:'), 0")
    await wait(300)
    assert.deepEqual(await main.opened(), [])
    assert.equal(await main.windows(), 1)
    assert.equal(await page.evaluate('location.href'), at)
    // Without the cookie or the token there is nothing to see.
    assert.equal((await fetch(`http://127.0.0.1:${port}/my-project/`)).status, 401)
    main.close()
    page.close()
    await closeWindow(app.pid)
    await nothingLeft(run, app)
  },
  'minimized, it is in the tray and works on; Exit there asks, and takes the icon away': async ({ run, project }) => {
    const app = start(run, { bin: true, args: ['--inspect-brk=127.0.0.1:9334', project] })
    const main = await mainOf(9334, { fromStart: true })
    const page = await pageOf(run)
    const inTray = () => until('the window to go', async () => !(await main.isShown()))
    // Windows drops a minimize that comes while it is still restoring.
    const minimize = async () => {
      await wait(500)
      await main.minimize()
      await inTray()
    }

    assert.equal(await main.isInTray(), true)
    await powershellMinimize(app.pid)
    await inTray()
    await main.clickTray()
    await until('the window', main.isShown)

    await work(run)
    await minimize()
    await wait(1000)
    assert.equal((await runOf(run)).state, 'working')
    await main.chooseInTray('Open')
    await until('the window', main.isShown)

    await minimize()
    await main.chooseInTray('Exit')
    await until('the question', () => dialogOf(app.pid))
    assert.equal(await main.isShown(), true)
    await press(app.pid, 'Keep working')
    await until('the question to go', async () => (await dialogOf(app.pid)) === null)
    assert.equal(await main.isInTray(), true)

    await minimize()
    await main.chooseInTray('Exit')
    await until('the question', () => dialogOf(app.pid))
    main.close()
    page.close()
    await press(app.pid, 'Close anyway')
    await nothingLeft(run, app)
    assert.equal(await app.exited, 0)
  },
  'a second start opens its folder in the first and ends': async ({ run, project }) => {
    const app = await open(run)
    const page = await pageOf(run)

    await until('the homepage', async () => (await page.text()).includes('No projects yet'))
    await powershellMinimize(app.pid)
    const second = start(run, { bin: true, args: [project] })

    assert.equal(await second.exited, 0)
    await until('the project in the first', async () => (await page.evaluate('location.pathname')).startsWith('/my-project'))
    assert.equal(await isInFront(app.pid), true)
    page.close()

    const third = start(run, { bin: true, args: [run + '/nowhere'] })

    assert.equal(await third.exited, 0)
    const said = await until('the reason', () => dialogOf(app.pid))

    assert.ok(said.some(text => text.includes('There is no folder')), said.join())
    await press(app.pid, 'OK')
    await until('the dialog to go', async () => (await dialogOf(app.pid)) === null)
    await closeWindow(app.pid)
    await nothingLeft(run, app)
  },
  "Claude's command tool and npm's programs run without Node.js on the PATH": async ({ run, project }) => {
    const plan = join(run, 'plan.json')

    writeFileSync(plan, JSON.stringify({ calls: [{ argv: ['git', 'branch', '-vv'] }, { argv: ['git', 'push'] }] }))
    const git = dirname(execFileSync('where.exe', ['git.exe'], { encoding: 'utf8' }).split(/\r?\n/)[0])
    const app = await open(run, { args: [project], bin: false, env: { PATH: [join(run, 'bin'), git].join(delimiter), STAND_IN: plan } })

    await until('the project', async () => (await api(run, 'projects')).length === 1)
    assert.equal((await api(run, 'harnesses')).find(one => one.id === 'claude').state, 'signed-in')
    await api(run, 'projects/my-project/runs', { skill: 'check', idea: 42 })
    const ended = await until('the turn', async () => {
      const found = await runOf(run)

      return found.state === 'working' ? null : found
    })

    assert.equal(ended.state, 'finished', JSON.stringify(ended))
    const [listed, refused] = ended.turns[0].reply.evidence

    assert.match(listed.text, /^ok: /)
    assert.match(refused.text, /^error: /)
    const seen = JSON.parse(readFileSync(`${plan}.seen`, 'utf8'))

    assert.deepEqual(seen.env.filter(name => /electron/i.test(name)), [])
    await closeWindow(app.pid)
    await nothingLeft(run, app)
  },
}

const NATIVE = `Add-Type -Namespace Win -Name Api -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr w, int n); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr w);'`
const powershellMinimize = pid => powershell(`${NATIVE}; [void][Win.Api]::ShowWindow((Get-Process -Id ${pid}).MainWindowHandle, 6)`)
// Restored; and in front, unless Windows kept the user's own window there.
const isInFront = async pid => {
  await wait(500)
  const [isIconic, isFirst] = (await powershell(`${NATIVE}; $w = (Get-Process -Id ${pid}).MainWindowHandle; [Win.Api]::IsIconic($w); [Win.Api]::GetForegroundWindow() -eq $w`)).split(/\r?\n/)

  console.log(`     restored: ${isIconic === 'False'}, in front: ${isFirst === 'True'}`)

  return isIconic === 'False'
}

let failed = 0

for (const [name, check] of Object.entries(scenarios).filter(([one]) => one.includes(only))) {
  const times = name.startsWith('kill') ? kills : 1

  for (let index = 0; index < times; index += 1) {
    const isTool = name.startsWith("Claude's")
    const at = setUp(`ends-${name.slice(0, 5).replace(/\W/g, '')}-${index}`, isTool ? join(here, '../server/test/stand-in-claude.cjs') : undefined)

    try {
      console.log(`ok   ${name} #${index}: ${(await check(at, index)) ?? ''}`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${name} #${index}: ${error.message}`)
    } finally {
      await endAll(at.run)
      await removeRun(at.run)
    }
  }
}

console.log(`${exe}: ${failed} failed`)
process.exitCode = failed === 0 ? 0 : 1
