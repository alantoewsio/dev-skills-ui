// The packaged app on real projects, which it only reads:
//
//   node check/page.mjs <repo folder> <screenshot folder>
//
// Every section is opened by a click on its tab, and nothing may have gone
// wrong in the page. git may not reach the network, so nothing is fetched
// into the repo.

import assert from 'node:assert/strict'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

import { closeWindow, dialogOf, endAll, isRunning, makeRun, pageOf, processesOf, removeRun, settingsOf, start, until } from './app.mjs'

const [repo, shots] = process.argv.slice(2)
const run = makeRun('page')
const app = start(run, { args: [repo], env: { GIT_ALLOW_PROTOCOL: 'none', GIT_OPTIONAL_LOCKS: '0' } })

try {
  const page = await pageOf(run)

  await until('the project', async () => /Status[\s\S]*Settings/.test(await page.text()), 90_000)
  console.log('address:', await page.evaluate('location.href'))
  assert.equal(new URL(await page.evaluate('location.href')).port, String(settingsOf(run).port))
  assert.equal(await page.evaluate('typeof process + typeof require + typeof module'), 'undefinedundefinedundefined')

  for (const section of ['Status', 'Branches', 'Pull requests', 'Issues', 'Ideas', 'Settings']) {
    const clicked = await page.evaluate(`(() => { const tab = [...document.querySelectorAll('a, button, [role=tab]')].find(one => one.textContent.trim().startsWith(${JSON.stringify(section)})); tab?.click(); return tab !== undefined })()`)

    assert.equal(clicked, true, section)
    await wait(section === 'Settings' ? 6000 : 1500)
    const text = await page.text()

    console.log(`${section}: ${await page.evaluate('location.pathname')}, ${text.length} characters: ${JSON.stringify(text.slice(-160))}`)
    await page.screenshot(join(shots, `${section.toLowerCase().replace(' ', '-')}.png`))
  }

  const dialog = await dialogOf(app.pid)

  console.log('dialog:', dialog)
  console.log('page errors:', page.errors)
  assert.deepEqual(page.errors, [])
  page.close()

  const all = [app.pid, ...(await processesOf(run)).map(one => one.pid)]
  const asked = Date.now()

  await closeWindow(app.pid)
  assert.equal(await app.exited, 0)
  await until('every process to end', () => !all.some(isRunning), 5000)
  console.log(`closed: ${new Set(all).size} processes gone within ${Date.now() - asked} ms of the X`)
  assert.deepEqual(await processesOf(run), [])
} finally {
  await endAll(run)
  await removeRun(run)
}
