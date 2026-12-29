// Runs the server in this process, with the real programs and files. The app
// (shell/main.ts) and the command line (main.ts) both start it here; it knows
// nothing of Electron.

import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp } from './app.ts'
import { realFiles } from './deps.ts'
import type { Deps } from './deps.ts'
import { openProject } from './open-project.ts'
import { runProgram } from './run-program.ts'
import { realStreamer } from './stream-program.ts'

const CLIENT = fileURLToPath(new URL('../dist', import.meta.url))

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

const asset = async (path: string) => {
  const file = normalize(join(CLIENT, path))

  if (!file.startsWith(CLIENT + sep)) {
    return null
  }

  try {
    return { body: await readFile(file), type: TYPES[extname(file)] ?? 'application/octet-stream' }
  } catch {
    return null
  }
}

// How long closing waits for the harnesses to end. What is left then ends
// with this process (guarded.ts).
const CLOSE_MS = 2_000

// `port` 0 is any free one. Rejects when the port is taken.
export type ServeOptions = Pick<Deps, 'dataDir' | 'pluginRoot' | 'token' | 'version' | 'host' | 'port' | 'stop' | 'pickFolder'>

export type Served = {
  // Where the page is, without a slash at its end.
  origin: string
  port: number
  // Whether a Skill run or a Build is at work, and would be cut off.
  isWorking: () => boolean
  openProject: (folder: string) => ReturnType<typeof openProject>
  close: () => Promise<void>
}

export const serve = async (options: ServeOptions): Promise<Served> => {
  const server = createServer()

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, options.host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const { port } = server.address() as AddressInfo
  const deps: Deps = { ...options, port, run: runProgram, stream: realStreamer, files: realFiles, env: process.env, now: () => new Date(), asset }
  const app = createApp(deps)
  let closing: Promise<void> | null = null

  server.on('request', (request, response) => void app.handle(request, response))

  return {
    origin: `http://${options.host.includes(':') ? `[${options.host}]` : options.host}:${port}`,
    port,
    isWorking: app.isWorking,
    openProject: folder => openProject(deps, folder),
    // The harnesses end first: another server can't have the port while one
    // of them still works.
    close: () => {
      closing ??= (async () => {
        await Promise.race([app.close(), new Promise(resolve => setTimeout(resolve, CLOSE_MS).unref())])
        const closed = new Promise<void>(resolve => server.close(() => resolve()))

        server.closeAllConnections()
        await closed
      })()

      return closing
    },
  }
}
