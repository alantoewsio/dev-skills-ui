// Starts the packaged app with a data folder of its own, and looks at it from
// outside: its page through Chromium's DevTools protocol, its window through
// Windows, its processes by the run's folder in their command line.

import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'

const root = join(import.meta.dirname, '..')

export const exe = process.env.DEV_SKILLS_EXE ?? join(root, 'out', `dev-skills-win32-${process.arch}`, 'dev-skills.exe')

export const powershell = async script =>
  (await promisify(execFile)(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 60_000 })).stdout.trim()

export const until = async (what, look, ms = 30_000) => {
  const end = Date.now() + ms

  for (;;) {
    const found = await Promise.resolve().then(look).catch(() => null)

    if (found) {
      return found
    }

    if (Date.now() > end) {
      throw new Error(`timed out waiting for ${what}`)
    }

    await wait(50)
  }
}

export const isRunning = pid => {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

// A folder for one run, outside AppData.
export const makeRun = name => {
  const run = join(root, '.check', `${name}-${process.pid}`)

  rmSync(run, { recursive: true, force: true })
  ;['data', 'temp', 'bin'].forEach(one => mkdirSync(join(run, one), { recursive: true }))

  return run
}

// A process that has just ended may still hold the folder for a moment.
export const removeRun = async run => {
  for (let tries = 0; existsSync(run) && tries < 40; tries += 1) {
    try {
      rmSync(run, { recursive: true, force: true })
    } catch {
      await wait(250)
    }
  }

  if (existsSync(run)) {
    console.log(`the folder stays: ${run}`)
  }
}

// Every process of the run but this check, by PID and what it is.
export const processesOf = async run => {
  const found = await powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${run}') -and $_.ProcessId -ne $PID -and $_.ProcessId -ne ${process.pid} } | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; name = $_.Name; line = $_.CommandLine } } | ConvertTo-Json -Compress`,
  )

  return found === '' ? [] : [JSON.parse(found)].flat()
}

const started = []

// Ends what a failed check left: the apps started, and what names the run.
export const endAll = async run => {
  for (const pid of [...started.splice(0), ...(await processesOf(run)).map(one => one.pid)]) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // Gone already, as it should be.
    }
  }
}

export const start = (run, { args = [], env = {}, bin = false } = {}) => {
  const child = spawn(exe, [...args, '--remote-debugging-port=0'], {
    cwd: run,
    env: {
      ...process.env,
      ...env,
      ...(bin ? { PATH: `${join(run, 'bin')}${delimiter}${process.env.PATH}` } : {}),
      RUN: run,
      DEV_SKILLS_UI_DATA: join(run, 'data'),
      TEMP: join(run, 'temp'),
      TMP: join(run, 'temp'),
    },
    stdio: 'ignore',
    detached: true,
  })
  const exited = new Promise(resolve => child.once('exit', code => resolve(code)))

  started.push(child.pid)

  return { pid: child.pid, exited }
}

export const settingsOf = run => JSON.parse(readFileSync(join(run, 'data', 'app-settings.json'), 'utf8'))

export const api = async (run, path, body) => {
  const { token, port } = settingsOf(run)
  const answer = await fetch(`http://127.0.0.1:${port}/_/api/${path}`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
  })

  return answer.json()
}

// The window's page: evaluates in it, and keeps what it said went wrong.
export const pageOf = async run => {
  const file = join(run, 'data', 'browser', 'DevToolsActivePort')
  const port = (await until('DevTools', () => existsSync(file) && readFileSync(file, 'utf8').split('\n')[0])).trim()
  const target = await until('the page', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(one => one.type === 'page' && one.url.startsWith('http')))
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  const waiting = new Map()
  const errors = []
  let id = 0

  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  socket.onmessage = ({ data }) => {
    const { id: answered, result, error, method, params } = JSON.parse(data)

    if (answered !== undefined) {
      waiting.get(answered)(error ?? result)
    } else if (method === 'Runtime.exceptionThrown') {
      errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
    } else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(params.type)) {
      errors.push(`${params.type}: ${params.args.map(arg => arg.value ?? arg.description).join(' ')}`)
    } else if (method === 'Log.entryAdded' && params.entry.level === 'error') {
      errors.push(`${params.entry.text} ${params.entry.url ?? ''}`)
    }
  }

  const send = (method, params = {}) =>
    new Promise(resolve => {
      id += 1
      waiting.set(id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })

    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    }

    return result.value
  }

  await send('Runtime.enable')
  await send('Log.enable')
  await until('the page to show', () => evaluate("document.readyState === 'complete' && document.querySelector('#root')?.childElementCount > 0"))

  return {
    errors,
    evaluate,
    text: () => evaluate('document.body.innerText'),
    screenshot: async path => writeFileSync(path, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
    close: () => socket.close(),
  }
}

// Has the app's own process keep the links it would open in the user's
// browser, in place of opening them; needs a start with `--inspect=<port>`.
// Gives a way to read them, and what the window's page may do. After a start
// with `--inspect-brk=<port>` it also has the tray, kept as the app makes it.
export const mainOf = async (port, { fromStart = false } = {}) => {
  const target = await until('the inspector', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json())[0])
  const socket = new WebSocket(target.webSocketDebuggerUrl)

  await new Promise(resolve => (socket.onopen = resolve))
  const waiting = new Map()
  let id = 0
  let onPaused

  socket.onmessage = ({ data }) => {
    const { id: answered, result, error, method } = JSON.parse(data)

    if (method === 'Debugger.paused') {
      onPaused?.()
    } else if (answered !== undefined) {
      waiting.get(answered)(result ?? { exceptionDetails: error })
    }
  }

  const send = (method, params = {}) =>
    new Promise(resolve => {
      id += 1
      waiting.set(id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true })

    if (exceptionDetails) {
      throw new Error(JSON.stringify(exceptionDetails))
    }

    return result.value
  }

  if (fromStart) {
    const paused = new Promise(resolve => (onPaused = resolve))

    await send('Debugger.enable')
    await send('Runtime.runIfWaitingForDebugger')
    await paused
  }

  await evaluate("globalThis.electron = process.getBuiltinModule('module').createRequire(process.execPath)('electron'); globalThis.opened = []; electron.shell.openExternal = async url => { opened.push(url) }; 0")

  if (fromStart) {
    await evaluate('{ const { prototype } = electron.Tray; const set = prototype.setContextMenu; prototype.setContextMenu = function (menu) { globalThis.tray = this; globalThis.trayMenu = menu; return set.call(this, menu) } }; 0')
    await send('Debugger.disable')
    await until('the tray', () => evaluate("typeof tray === 'object'"))
  }

  return {
    isInTray: () => evaluate('!tray.isDestroyed() && tray.getBounds().width > 0'),
    clickTray: () => evaluate("tray.emit('click'), 0"),
    // Later, since the click may end the app or open a dialog.
    chooseInTray: label => evaluate(`setImmediate(() => trayMenu.items.find(one => one.label === ${JSON.stringify(label)}).click()), 0`),
    minimize: () => evaluate('electron.BrowserWindow.getAllWindows()[0].minimize(), 0'),
    isShown: () => evaluate('(one => one.isVisible() && !one.isMinimized())(electron.BrowserWindow.getAllWindows()[0])'),
    opened: () => evaluate('opened.splice(0)'),
    preferences: () => evaluate('(({ contextIsolation, nodeIntegration, sandbox, webSecurity }) => ({ contextIsolation, nodeIntegration, sandbox, webSecurity }))(electron.webContents.getAllWebContents()[0].getLastWebPreferences())'),
    windows: () => evaluate('electron.BrowserWindow.getAllWindows().length'),
    close: () => socket.close(),
  }
}

// As a click on the X does.
export const closeWindow = async pid => {
  const sent = await powershell(`(Get-Process -Id ${pid}).CloseMainWindow()`)

  if (sent !== 'True') {
    throw new Error(`the window could not be closed: ${sent}`)
  }
}

// The texts and buttons of a dialog of the app, or a press on one of them.
const inDialog = (pid, then) =>
  powershell(`
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $ofApp = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ProcessIdProperty, ${pid})
    $isDialog = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ClassNameProperty, '#32770')
    $dialog = [Windows.Automation.AutomationElement]::RootElement.FindFirst('Descendants', (New-Object Windows.Automation.AndCondition($ofApp, $isDialog)))
    if ($dialog) { ${then} }`)
export const dialogOf = async pid => {
  const names = await inDialog(pid, `$dialog.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name }`)

  return names === '' ? null : names.split(/\r?\n/).filter(Boolean)
}
// The button is a window of its own: it is sent a click.
export const press = (pid, name) =>
  until(`the button ${name}`, async () =>
    (await inDialog(pid, `
      Add-Type -Namespace Win -Name Button -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b);'
      $button = $dialog.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -eq '${name}' -and $_.Current.NativeWindowHandle -ne 0 } | Select-Object -First 1
      if ($button) { [Win.Button]::PostMessage([IntPtr]$button.Current.NativeWindowHandle, 0xF5, [IntPtr]0, [IntPtr]0) }`)) === 'True', 15_000)
