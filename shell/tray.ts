// The app's icon beside the clock, on Windows. Minimizing the window puts it
// away there; a click on the icon, or Open in its menu, brings it back. It is
// there from start to end of the app, and Exit does what the window's X does.

import { join } from 'node:path'

import { Menu, Tray } from 'electron'
import type { BrowserWindow } from 'electron'

export const showWindow = (window: BrowserWindow) => {
  if (window.isMinimized()) {
    window.restore()
  }

  window.show()
  window.focus()
}

// Gives the way to take the icon away. Without one, minimizing stays as the
// system has it.
export const addTray = (window: BrowserWindow): (() => void) => {
  if (process.platform !== 'win32') {
    return () => undefined
  }

  const tray = new Tray(join(import.meta.dirname, '..', 'assets', 'icon.ico'))
  const show = () => showWindow(window)

  tray.setToolTip('dev-skills UI')
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open', click: show }, { type: 'separator' }, { label: 'Exit', click: () => window.close() }]))
  tray.on('click', show)
  window.on('minimize', () => window.hide())

  return () => tray.destroy()
}
