// The app's own settings, in app-settings.json in its data folder: the access
// token it made for itself, the port it had last, and, for development, the
// plugin folder (plugin-folder.ts). A user may write in it by hand.

import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

import type { Files } from './deps.ts'

// `port` is only tried first: a browser keeps what belongs to an address.
export type AppSettings = { token: string; port: number | null; pluginFolder: string | null }

export const appSettingsPath = (dataDir: string): string => join(dataDir, 'app-settings.json')

const isPort = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1024 && value <= 65535

const readSaved = async (files: Files, path: string): Promise<Record<string, unknown>> => {
  if (!(await files.exists(path))) {
    return {}
  }

  try {
    const saved: unknown = JSON.parse(await files.read(path))

    if (typeof saved === 'object' && saved !== null && !Array.isArray(saved)) {
      return saved as Record<string, unknown>
    }
  } catch {
    // Told below. What the user wrote is not written over.
  }

  throw new Error(`${path} can't be read as JSON. Correct it (a \\ in a path is written \\\\), or delete it to start with new settings.`)
}

// The settings, with a token made and saved the first time.
export const readAppSettings = async (files: Files, dataDir: string): Promise<AppSettings> => {
  const path = appSettingsPath(dataDir)
  const saved = await readSaved(files, path)
  const hasToken = typeof saved.token === 'string' && saved.token.length >= 16
  const token = hasToken ? (saved.token as string) : randomBytes(24).toString('hex')

  if (!hasToken) {
    await files.write(path, `${JSON.stringify({ ...saved, token }, null, 2)}\n`)
  }

  return {
    token,
    port: isPort(saved.port) ? saved.port : null,
    pluginFolder: typeof saved.pluginFolder === 'string' && saved.pluginFolder.trim() !== '' ? saved.pluginFolder.trim() : null,
  }
}

export const savePort = async (files: Files, dataDir: string, port: number): Promise<void> => {
  const path = appSettingsPath(dataDir)
  const saved = await readSaved(files, path)

  if (saved.port !== port) {
    await files.write(path, `${JSON.stringify({ ...saved, port }, null, 2)}\n`)
  }
}
