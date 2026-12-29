// Runs real installers of the packaged app (npm run package first):
//
//   node check/installer.mjs [<image folder>]
//
// They are test installers: apps of their own, with their own id, install
// folder, data folder, shortcut folders and releases (a server in this
// process), and stand-ins for `claude` and `codex` as the only ones on the
// PATH. The three lanes run side by side; ONLY=<lane> runs one.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

import { compile, latestOf } from '../scripts/installer.mjs'
import { endAll, exe, makeRun, processesOf, removeRun, until as untilSoon } from './app.mjs'

const root = join(import.meta.dirname, '..')
const images = process.argv[2] === undefined ? null : resolve(process.argv[2])
const payload = join(exe, '..')
const arch = process.arch
// Windows looks through a program of this size before its first start, which on
// a busy machine takes longer than the other checks ever wait.
const until = (what, look) => untilSoon(what, look, 90_000)
const NONE = { marketplace: null, installed: null }

// One PowerShell for a whole lane, since each start takes a second. A script
// goes in as one line, and its output ends with a line of its own.
const END = '<the end>'
const openShell = async () => {
  const shell = spawn(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-Command', '-'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  let printed = ''

  shell.stdout.setEncoding('utf8').on('data', text => (printed += text))

  const powershell = async script => {
    printed = ''
    shell.stdin.write(`Invoke-Expression ([Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${Buffer.from(script, 'utf16le').toString('base64')}'))); Write-Output '${END}'\n`)

    for (const end = Date.now() + 30_000; !printed.includes(END); await wait(10)) {
      assert.ok(Date.now() < end, 'PowerShell did not answer')
    }

    return printed.slice(0, printed.indexOf(END)).trim()
  }

  await powershell(`
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing
    Add-Type -Namespace Win -Name Api -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b); [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr w, IntPtr dc, uint how); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr w, uint m, IntPtr most, System.Text.StringBuilder text);'
    [void][Win.Api]::SetProcessDPIAware()
    $all = [Windows.Automation.Condition]::TrueCondition
    function In-Window($id) { [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ProcessIdProperty, $id))) }
    function Named($window) { @($window) + @($window.FindAll('Descendants', $all)) }
    function Text($one) { if ($one.Current.ClassName -match 'Memo|RichEdit') { $text = New-Object Text.StringBuilder 8000; [void][Win.Api]::SendMessage([IntPtr]$one.Current.NativeWindowHandle, 0xD, [IntPtr]8000, $text); $text.ToString() }; $one.Current.Name }`)

  return { powershell, close: () => shell.stdin.end() }
}

const setUp = async name => {
  const { powershell, close } = await openShell()
  const run = makeRun(name)
  const at = (...path) => join(run, ...path)

  ;['start', 'desktop', 'stub', 'built'].forEach(folder => mkdirSync(at(folder)))
  writeFileSync(at('stub', 'dev-skills.exe'), 'a stand-in')

  const lane = {
    powershell,
    close,
    run,
    at,
    id: `-${name}-${process.pid}`,
    app: at('app folder', 'dev-skills.exe'),
    build: (version, more = {}) =>
      compile({ version, arch, payload, output: at('built'), TestId: lane.id, DefaultDir: at('app folder'), StartFolder: at('start'), DesktopFolder: at('desktop'), Releases: 'http://127.0.0.1:9', Unpacked: '', ...more }),
    // What is on the PATH from now on, and what each has of the plugin.
    harnesses: all => {
      for (const one of ['claude', 'codex']) {
        rmSync(at('bin', `${one}.cmd`), { force: true })

        if (all[one] !== undefined) {
          copyFileSync(join(root, 'setup', 'test', 'stand-in-harness.cjs'), at('bin', `${one}.cjs`))
          writeFileSync(at('bin', `${one}.cmd`), `@ECHO off\r\nendLocal & "%_prog%"  "%dp0%\\${one}.cjs" %*\r\n`)
          writeFileSync(at(`state-${one}.json`), JSON.stringify(all[one]))
        }
      }
    },
    plugin: one => JSON.parse(readFileSync(at(`state-${one}.json`), 'utf8')).installed,
    env: () => ({
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(path|temp|tmp|electron_run_as_node)$/i.test(key))),
      PATH: `${at('bin')};${join(process.env.SystemRoot, 'System32')}`,
      TEMP: at('temp'),
      TMP: at('temp'),
      DEV_SKILLS_UI_DATA: at('data'),
      HARNESS_STATE: at('state'),
    }),
    launch: (file, args = []) => {
      const child = spawn(file, args, { cwd: run, env: lane.env(), stdio: 'ignore' })

      return { pid: child.pid, exited: new Promise(done => child.once('exit', done)) }
    },
    silent: (file, ...args) => lane.launch(file, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/LOG=${at('log.txt')}`, ...args]).exited,
    settings: name => JSON.parse(readFileSync(at('data', `${name}.json`), 'utf8')),
    icons: () => ['start', 'desktop'].filter(folder => existsSync(at(folder, `dev-skills UI${lane.id}.lnk`))),
    uninstall: () => lane.silent(at('app folder', 'unins000.exe')),
    // What Windows lists for the test app, by its version, or ''.
    listed: () => powershell(`(Get-ItemProperty -EA 0 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\dev-skills-ui${lane.id}_is1').DisplayVersion`),
  }

  return lane
}

const said = line => {
  console.log(line)
}

// ---- Installs with nobody at the screen ----

const silent = async lane => {
  const { at, app, powershell } = lane
  const [older, newer] = await Promise.all([lane.build('0.0.1'), lane.build('0.0.2')])

  lane.harnesses({ claude: NONE, codex: NONE })
  assert.equal(await lane.silent(older, '/TASKS=start,start\\taskbar', '/HARNESS=codex'), 0)
  assert.deepEqual([lane.plugin('claude'), lane.plugin('codex')], ['1.3.2', '1.3.2'])
  assert.equal(lane.settings('skill-run-settings').machine.harness, 'codex')
  assert.equal(lane.settings('app-settings').askToPin, true)
  assert.deepEqual(lane.icons(), ['start'])
  assert.equal(await lane.listed(), '0.0.1')
  said('fresh install, both harnesses, plugin missing: installed, Codex chosen, icons as asked')

  // An update with no choices given takes the last ones, and leaves nothing
  // of the older version behind.
  writeFileSync(at('app folder', 'resources', 'left-over.txt'), '')
  lane.harnesses({ claude: { marketplace: '1.0.0', installed: '1.0.0' }, codex: { marketplace: '1.3.2', installed: '1.3.2' } })
  writeFileSync(at('data', 'skill-run-settings.json'), JSON.stringify({ machine: { enabled: true, harness: 'claude' }, projects: [] }))
  assert.equal(await lane.silent(newer), 0)
  assert.deepEqual([lane.plugin('claude'), lane.plugin('codex')], ['1.3.2', '1.3.2'])
  assert.deepEqual(lane.settings('skill-run-settings'), { machine: { enabled: true, harness: 'codex' }, projects: [] })
  assert.deepEqual(lane.icons(), ['start'])
  assert.equal(existsSync(at('app folder', 'resources', 'left-over.txt')), false)
  assert.equal(await lane.listed(), '0.0.2')
  said('update: the last choices, the plugin updated, nothing left over')

  assert.notEqual(await lane.silent(older), 0)
  assert.equal(await lane.listed(), '0.0.2')
  said('an older installer does not replace a newer version unasked')

  lane.harnesses({ claude: { marketplace: '1.3.2', installed: '1.3.2' } })
  assert.equal(await lane.silent(newer, '/TASKS=desktop'), 0)
  assert.equal(lane.settings('skill-run-settings').machine.harness, 'claude')
  assert.equal(lane.settings('app-settings').askToPin, undefined)
  assert.deepEqual(lane.icons(), ['desktop'])
  said('only Claude: it is the default; icons changed on an update')

  lane.harnesses({})
  assert.equal(await lane.silent(newer), 0)
  assert.equal(lane.settings('skill-run-settings').machine.harness, 'claude')
  said('no harness: installs, and leaves the setting alone')

  // The app holds its own file while it runs.
  const open = lane.launch(app, ['--remote-debugging-port=0'])

  await until('the app', () => existsSync(at('data', 'browser')))
  assert.notEqual(await lane.silent(newer), 0)
  await powershell(`(Get-Process -Id ${open.pid}).CloseMainWindow()`)
  await open.exited
  said('an open app stops the update, and is not ended by it')

  assert.equal(await lane.uninstall(), 0)
  await until('the app folder to go', () => !existsSync(app))
  assert.deepEqual(lane.icons(), [])
  assert.equal(await lane.listed(), '')
  assert.ok(existsSync(at('data', 'app-settings.json')))
  said('uninstall: the app and its icons go, the data stays')
}

// ---- Installs through the windows ----

// The windows of the installer whose name holds `version`, as one list of
// what they show. Setup runs its wizard in a second process, from TEMP.
const windowOf = (lane, version) => {
  const { powershell } = lane
  const find = async () => Number(await powershell(`(Get-Process | Where-Object { $_.Path -like '${lane.run}*${version}*.tmp' } | Select-Object -First 1).Id`)) || undefined
  const read = async () => {
    const pid = await find()

    return pid === undefined ? [] : (await powershell(`In-Window ${pid} | ForEach-Object { Named $_ } | ForEach-Object { Text $_ } | ForEach-Object { $_ -replace '\\r?\\n', ' ' } | Where-Object { $_ }`)).split(/\r?\n/)
  }

  return {
    find,
    shows: async text => {
      let lines = []

      return until(`"${text}" in ${version}`, async () => {
        lines = await read()

        return lines.some(line => line.replaceAll('&', '').includes(text)) && lines
      }).catch(error => {
        throw new Error(`${error.message}, which shows: ${lines.join(' | ')}`)
      })
    },
    press: async name =>
      until(`the button ${name}`, async () => (await powershell(`
        $button = In-Window ${await find()} | ForEach-Object { Named $_ } | Where-Object { ($_.Current.Name -replace '&', '') -eq '${name}' -and $_.Current.NativeWindowHandle -ne 0 -and $_.Current.IsEnabled } | Select-Object -First 1
        if ($button) { [Win.Api]::PostMessage([IntPtr]$button.Current.NativeWindowHandle, 0xF5, [IntPtr]0, [IntPtr]0) }`)) === 'True'),
    // The last of two choices in a list, which has no buttons: the first Down
    // may only get to the first.
    second: async () =>
      powershell(`
        $list = In-Window ${await find()} | ForEach-Object { Named $_ } | Where-Object { $_.Current.ClassName -eq 'TNewCheckListBox' -and -not $_.Current.IsOffscreen } | Select-Object -First 1
        foreach ($key in 0x28, 0x28, 0x20) { [void][Win.Api]::PostMessage([IntPtr]$list.Current.NativeWindowHandle, 0x100, [IntPtr]$key, [IntPtr]0); [void][Win.Api]::PostMessage([IntPtr]$list.Current.NativeWindowHandle, 0x101, [IntPtr]$key, [IntPtr]0) }`),
    picture: async name =>
      images !== null &&
      powershell(`
        $window = In-Window ${await find()} | Sort-Object { -$_.Current.BoundingRectangle.Width } | Select-Object -First 1
        $at = $window.Current.BoundingRectangle
        $image = New-Object Drawing.Bitmap([int]$at.Width, [int]$at.Height)
        $graphics = [Drawing.Graphics]::FromImage($image); $dc = $graphics.GetHdc()
        [void][Win.Api]::PrintWindow([IntPtr]$window.Current.NativeWindowHandle, $dc, 2)
        $graphics.ReleaseHdc($dc); $image.Save('${join(images, `${name}.png`)}')`),
  }
}

const cancel = async (window, setup) => {
  await window.press('Cancel')
  await window.press('Yes')
  await setup.exited
}

const serveReleases = async () => {
  // latest.ini and the files of a release, as GitHub serves them.
  const release = { latest: null, file: null }
  const server = createServer((request, answer) => {
    const body = request.url === '/latest/download/latest.ini' ? release.latest : request.url.startsWith('/download/v0.0.3/') ? release.file : null

    answer.writeHead(body === null ? 404 : 200, body === null ? {} : { 'content-length': body.length }).end(body ?? undefined)
  })

  await new Promise(done => server.listen(0, '127.0.0.1', done))

  return {
    release,
    Releases: `http://127.0.0.1:${server.address().port}`,
    end: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}

const newerRelease = async lane => {
  const { release, Releases, end } = await serveReleases()
  const [current, newer] = await Promise.all([lane.build('0.0.2', { Releases }), lane.build('0.0.3', { Releases, payload: lane.at('stub') })])
  const bytes = readFileSync(newer)
  const latest = latestOf('0.0.3', [{ arch, path: newer }])
  const old = windowOf(lane, '0.0.2')
  const next = windowOf(lane, '0.0.3')

  lane.harnesses({ claude: NONE, codex: { marketplace: '1.0.0', installed: '1.0.0' } })

  // Yes: the newer one takes over, and the first ends.
  Object.assign(release, { latest: Buffer.from(latest), file: bytes })
  const handing = lane.launch(current)

  await old.shows('Version 0.0.3 of dev-skills UI is available')
  await old.picture('newer')
  await old.press('Yes')
  await next.shows('Default harness')
  await handing.exited
  assert.equal(await old.find(), undefined)
  await next.press('Cancel')
  await next.press('Yes')
  await until('the newer installer to end', async () => (await next.find()) === undefined)
  said('a newer release: downloaded, started, and the first installer closed')

  // A file that is not the one named is never started.
  release.file = Buffer.concat([bytes.subarray(0, -1), Buffer.from([bytes.at(-1) ^ 1])])
  const wrong = lane.launch(current)

  await old.shows('is available')
  await old.press('Yes')
  await old.shows('could not be downloaded and started')
  assert.equal(await next.find(), undefined)
  await old.press('OK')
  await old.shows('Default harness')
  await cancel(old, wrong)
  said('a download with another hash: refused, and the installer goes on')

  end()
}

const wizard = async lane => {
  const { at, app, powershell } = lane
  const { Releases, end } = await serveReleases()
  const current = await lane.build('0.0.2', { Releases })
  const old = windowOf(lane, '0.0.2')

  lane.harnesses({ claude: NONE, codex: { marketplace: '1.0.0', installed: '1.0.0' } })
  const setup = lane.launch(current)

  assert.ok(!(await old.shows('Default harness')).some(line => line.includes('is available')))
  await old.picture('harness')
  await old.second()
  await old.press('Next')
  await old.shows('Select Destination Location')
  await old.press('Next')
  await old.shows('Start menu')
  await old.picture('icons')
  await old.press('Next')
  const ready = await old.shows('Ready to Install')

  assert.ok(ready.length > 0)
  await old.picture('ready')
  await old.press('Install')
  await old.shows('Claude: installed the dev-skills plugin 1.3.2.')
  await old.picture('finished')
  // The icons are all ticked: the app is not to ask for a real taskbar icon.
  const settings = lane.settings('app-settings')

  assert.equal(settings.askToPin, true)
  writeFileSync(at('data', 'app-settings.json'), JSON.stringify({ ...settings, askToPin: undefined }))
  await old.press('Finish')
  await setup.exited
  assert.equal(lane.settings('skill-run-settings').machine.harness, 'codex')
  assert.deepEqual(lane.icons(), ['start', 'desktop'])
  assert.equal(lane.plugin('codex'), '1.3.2')
  const started = await until('the app to start by itself', async () => (await processesOf(lane.run)).find(one => one.name === 'dev-skills.exe' && !one.line.includes('--type=')))

  await until('its server', () => lane.settings('app-settings').port)
  await powershell(`(Get-Process -Id ${started.pid}).CloseMainWindow()`)
  await until('the app to end', async () => !(await processesOf(lane.run)).some(one => one.name === 'dev-skills.exe'))
  said('no release: the whole wizard, and the app starts at the end by default')

  // Offline, over the install: the last choice is the one ticked.
  end()
  const again = lane.launch(current)

  await old.shows('Default harness')
  await old.press('Next')
  await old.shows('Start menu')
  await old.press('Next')
  const summary = (await old.shows('Default harness:')).join(' ')

  assert.match(summary, /Default harness:\s+Codex/)
  assert.match(summary, /0\.0\.2 to 0\.0\.2/)
  await cancel(old, again)
  said('offline: goes on, with the last choice ticked')

  assert.equal(await lane.uninstall(), 0)
  await until('the app folder to go', () => !existsSync(app))
}

const only = process.env.ONLY
const lanes = await Promise.all(Object.entries({ silent, newerRelease, wizard }).filter(([name]) => !only || only === name).map(async ([name, scenario]) => ({ name, scenario, lane: await setUp(name) })))

if (images !== null) {
  mkdirSync(images, { recursive: true })
}

const outcomes = await Promise.all(
  lanes.map(async ({ name, scenario, lane }) => {
    try {
      await scenario(lane)

      return true
    } catch (error) {
      console.log(`FAILED ${name}: ${error.stack}`)
      existsSync(lane.at('log.txt')) && console.log(readFileSync(lane.at('log.txt'), 'utf8').split('\n').slice(-25).join('\n'))

      return false
    } finally {
      await endAll(lane.run)

      if (existsSync(lane.at('app folder', 'unins000.exe'))) {
        await lane.uninstall()
      }

      lane.close()
      await removeRun(lane.run)
    }
  }),
)

process.exitCode = outcomes.every(Boolean) ? 0 : 1
