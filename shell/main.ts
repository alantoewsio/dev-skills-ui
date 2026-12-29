// The desktop app: the server (server/serve.ts) in this process, and its page
// in one window. Closing the window ends both, and every agent with them;
// minimizing it puts it away in the tray (shell/tray.ts), and all goes on.
//
//   dev-skills [<folder>]     opens the project the folder belongs to
//
// A second start hands its folder to the first and ends. DEV_SKILLS_UI_DATA
// names another data folder; an app with its own data folder is an app of its
// own, so tests never meet the user's.

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { app, BrowserWindow, dialog, Menu, session, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'

import { WINDOW_AGENT } from '../server/app.ts'
import { readAppSettings, saveAskToPin, savePort } from '../server/app-settings.ts'
import { realFiles } from '../server/deps.ts'
import { findPlugin } from '../server/plugin-folder.ts'
import { serve } from '../server/serve.ts'
import type { Served, ServeOptions } from '../server/serve.ts'
import { askToPin } from './taskbar.ts'
import { addTray, showWindow } from './tray.ts'

const HOST = '127.0.0.1'

// The installer's shortcuts have the same id (setup/installer.iss), so Windows
// knows the window, a shortcut and an icon on the taskbar for one app.
const APP_ID = 'alantoewsio.dev-skills-ui'

// The folder this start was given, as a full path. What Chromium takes for
// itself starts with a dash.
const folderGiven = (): string | null => {
  const given = process.argv.slice(app.isPackaged ? 1 : 2).find(one => one !== '' && !one.startsWith('-'))

  // "C:\folder\" reaches a Windows program with the quote still on it.
  return given === undefined ? null : resolve(given.replace(/"$/, ''))
}

const isWeb = (url: string): boolean => /^https?:$/.test(URL.canParse(url) ? new URL(url).protocol : '')

// The port it had last, else a free one.
const serveOn = async (port: number | null, options: Omit<ServeOptions, 'port'>): Promise<Served> => {
  if (port !== null) {
    try {
      return await serve({ ...options, port })
    } catch {
      // Taken, or not ours to have.
    }
  }

  return serve({ ...options, port: 0 })
}

const menu = (goTo: (way: 'back' | 'forward') => void): Menu => {
  const view: MenuItemConstructorOptions[] = [
    { label: 'Back', accelerator: process.platform === 'darwin' ? 'Cmd+[' : 'Alt+Left', click: () => goTo('back') },
    { label: 'Forward', accelerator: process.platform === 'darwin' ? 'Cmd+]' : 'Alt+Right', click: () => goTo('forward') },
    { type: 'separator' },
    { role: 'reload' },
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { role: 'togglefullscreen' },
    { type: 'separator' },
    { role: 'toggleDevTools' },
  ]

  return Menu.buildFromTemplate([...(process.platform === 'darwin' ? [{ role: 'appMenu' } as const] : []), { role: 'editMenu' }, { label: 'View', submenu: view }])
}

const start = async () => {
  const dataDir = app.getPath('userData')
  const settings = await readAppSettings(realFiles, dataDir)
  const plugin = await findPlugin(realFiles, { env: process.env, home: homedir(), setting: settings.pluginFolder })
  const served = await serveOn(settings.port, {
    dataDir,
    pluginRoot: 'folder' in plugin ? plugin.folder : '',
    token: settings.token,
    version: app.getVersion(),
    host: HOST,
    stop: () => app.quit(),
    // Asked for by the window's page, so the window is there by then.
    pickFolder: async () => (await dialog.showOpenDialog(window, { title: 'Open a project folder', properties: ['openDirectory'] })).filePaths[0] ?? null,
  })

  await savePort(realFiles, dataDir, served.port)

  // Tells the server its requests from those of a browser elsewhere.
  session.defaultSession.setUserAgent(`${session.defaultSession.getUserAgent()} ${WINDOW_AGENT}`)

  const window = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 480,
    minHeight: 400,
    title: 'dev-skills UI',
    icon: join(import.meta.dirname, '..', 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  const page = window.webContents
  const isOurs = (url: string) => URL.canParse(url) && new URL(url).origin === served.origin
  // A page opened from outside brings the token once and gets the cookie.
  const signedIn = (url: string) => {
    const link = new URL(url, served.origin)

    link.searchParams.set('token', settings.token)

    return link.href
  }
  const openOutside = (url: string) => {
    if (isWeb(url)) {
      void shell.openExternal(isOurs(url) ? signedIn(url) : url)
    }
  }
  const goTo = (way: 'back' | 'forward') => (way === 'back' ? page.navigationHistory.goBack() : page.navigationHistory.goForward())
  // A dialog of a window in the tray would not be seen.
  const tell = (message: string, detail: string) => {
    showWindow(window)

    return dialog.showMessageBox(window, { type: 'warning', title: 'dev-skills UI', message, detail })
  }

  // The page may only copy text; its own clicks are all it needs else.
  session.defaultSession.setPermissionCheckHandler((_page, permission) => permission === 'clipboard-sanitized-write')
  session.defaultSession.setPermissionRequestHandler((_page, permission, answer) => answer(permission === 'clipboard-sanitized-write'))

  page.setWindowOpenHandler(({ url }) => {
    openOutside(url)

    return { action: 'deny' }
  })
  page.on('will-navigate', event => {
    if (!isOurs(event.url)) {
      event.preventDefault()
      openOutside(event.url)
    }
  })
  page.on('render-process-gone', (_event, { reason }) => {
    if (reason !== 'clean-exit') {
      page.reload()
    }
  })
  page.on('context-menu', (_event, { isEditable, selectionText, editFlags }) => {
    const items: MenuItemConstructorOptions[] = [
      ...(isEditable ? [{ role: 'cut', enabled: editFlags.canCut } as const] : []),
      ...(isEditable || selectionText !== '' ? [{ role: 'copy', enabled: editFlags.canCopy } as const] : []),
      ...(isEditable ? [{ role: 'paste', enabled: editFlags.canPaste } as const] : []),
    ]

    if (items.length > 0) {
      Menu.buildFromTemplate(items).popup({ window })
    }
  })
  // The back and forward buttons of a mouse, on Windows and Linux.
  window.on('app-command', (_event, command) => {
    if (command === 'browser-backward' || command === 'browser-forward') {
      goTo(command === 'browser-backward' ? 'back' : 'forward')
    }
  })
  Menu.setApplicationMenu(menu(goTo))

  // Opens the window on the folder's project; without one, on the homepage.
  const open = async (folder: string | null, isFirst: boolean) => {
    const opened = folder === null ? null : await served.openProject(folder).catch((error: unknown) => ({ problem: error instanceof Error ? error.message : String(error) }))
    const path = opened !== null && 'slug' in opened ? `/${encodeURIComponent(opened.slug)}/` : '/'

    // A page that is open on that project already stays as it is.
    if (isFirst || (path !== '/' && !(isOurs(page.getURL()) && new URL(page.getURL()).pathname.startsWith(path)))) {
      // Rejects when another page is opened meanwhile.
      await page.loadURL(signedIn(path)).catch(() => undefined)
    }

    if (opened !== null && 'problem' in opened) {
      await tell('That folder could not be opened.', opened.problem)
    }
  }

  const removeTray = addTray(window)
  let isAsking = false
  let isClosing = false

  // The X, Alt+F4, Exit in the tray and quitting all come here.
  window.on('close', event => {
    if (isClosing) {
      return
    }

    event.preventDefault()
    void (async () => {
      if (isAsking) {
        showWindow(window)

        return
      }

      if (served.isWorking()) {
        isAsking = true
        showWindow(window)
        const { response } = await dialog.showMessageBox(window, {
          type: 'question',
          title: 'dev-skills UI',
          message: 'A Skill run is still working.',
          detail: 'Closing ends its agent now. The run is saved, and offers Retry the next time you open the app.',
          buttons: ['Keep working', 'Close anyway'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        })

        isAsking = false

        if (response !== 1) {
          return
        }
      }

      isClosing = true
      removeTray()
      window.hide()
      await served.close()
      app.quit()
    })()
  })

  app.on('second-instance', (_event, _argv, _cwd, handed) => {
    if (isClosing) {
      return
    }

    showWindow(window)
    const { folder } = (handed ?? {}) as { folder?: unknown }

    if (typeof folder === 'string') {
      void open(folder, false)
    }
  })

  await open(folderGiven(), true)

  if ('problem' in plugin) {
    await tell('Skill runs will not work: the dev-skills plugin was not found.', `${plugin.problem}\n\nEverything else works.`)
  }

  // The user ticked the taskbar icon in the installer. Windows lets only the
  // app itself ask, and has the user confirm. It is asked once.
  if (settings.askToPin && app.isPackaged) {
    await saveAskToPin(realFiles, dataDir, false)

    if ((await askToPin().catch(() => 'cannot')) === 'cannot') {
      await tell('Windows does not let this app ask for its taskbar icon here.', 'To add it yourself, right-click the dev-skills UI icon on the taskbar while the app is open, and choose Pin to taskbar.')
    }
  }
}

if (app.isPackaged) {
  app.setAppUserModelId(APP_ID)
}

if (process.env.DEV_SKILLS_UI_DATA) {
  app.setPath('userData', resolve(process.env.DEV_SKILLS_UI_DATA))
}

// Chromium's own files apart from the server's.
app.setPath('sessionData', join(app.getPath('userData'), 'browser'))

if (app.requestSingleInstanceLock({ folder: folderGiven() })) {
  app.on('window-all-closed', () => app.quit())
  // Not awaited here: Electron is ready only once this module has run.
  void app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      dialog.showErrorBox('dev-skills UI could not start', error instanceof Error ? error.message : String(error))
      app.exit(1)
    })
} else {
  app.quit()
}
