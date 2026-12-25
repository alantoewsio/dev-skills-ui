// The programs the server starts: where each one is, and with which
// environment. A program is always started by its full path. By its bare name
// Windows would look in the working folder first, which is the project's, so a
// `claude.exe` or `gh.exe` committed to a repo would run instead.

import { access, constants, lstat, readFile, stat } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Env = Record<string, string | undefined>

const isFile = async (path: string): Promise<boolean> => {
  try {
    if (process.platform === 'win32') {
      // lstat: a Store app's alias can't be followed, but it can be started.
      return !(await lstat(path)).isDirectory()
    }

    await access(path, constants.X_OK)

    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

// The program or script behind the .cmd shim npm puts on the PATH, which only
// a shell could run; null when there is no such shim. The script runs on this
// server's runtime, or, in the app, on the user's own Node.js where there is
// one: the script may start its own runtime again.
const behindShim = async (dir: string, name: string, env: Env): Promise<string[] | null> => {
  const shim = await readFile(join(dir, `${name}.cmd`), 'utf8').catch(() => '')
  const target = shim.match(/"%(?:~dp0|dp0%)\\([^"%]+)"\s+%\*/)?.[1]

  if (target === undefined) {
    return null
  }

  if (!/\.[cm]?js$/i.test(target)) {
    return [join(dir, target)]
  }

  const node = isElectron ? await findProgram('node.exe', env) : null

  return [...(node ?? OWN_NODE), join(dir, target)]
}

// What starts the program called `name`: its full path, after an interpreter
// where it needs one. Null when it isn't on the PATH.
export const findProgram = async (name: string, env: Env): Promise<string[] | null> => {
  if (isAbsolute(name)) {
    return [name]
  }

  if (!/^[\w.+-]+$/.test(name)) {
    return null
  }

  const path = Object.entries(env).find(([key]) => key.toUpperCase() === 'PATH')?.[1] ?? ''

  for (const dir of path.split(delimiter).filter(isAbsolute)) {
    if (process.platform !== 'win32') {
      if (await isFile(join(dir, name))) {
        return [join(dir, name)]
      }

      continue
    }

    for (const file of /\.(exe|com)$/i.test(name) ? [name] : [`${name}.exe`, `${name}.com`]) {
      if (await isFile(join(dir, file))) {
        return [join(dir, file)]
      }
    }

    const shimmed = await behindShim(dir, name, env)

    if (shimmed !== null) {
      return shimmed
    }
  }

  return null
}

// This app's own runtime runs a script when this is set, and opens the app
// again when it is not. Under plain Node.js it means nothing.
const AS_NODE = 'ELECTRON_RUN_AS_NODE'
const isElectron = process.versions.electron !== undefined

// The environment `file` is started with: only our own runtime is told to be
// Node.js, so no other program, and nothing it starts, is given the variable.
export const envFor = (file: string | undefined, env: Env): Env => {
  const rest = Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== AS_NODE))

  return isElectron && file === process.execPath ? { ...rest, [AS_NODE]: '1' } : rest
}

// What starts a Node.js script on this server's own runtime: the script and
// its arguments come after. In the app, as-node.ts takes the variable away
// again before the script runs, so what the script starts isn't given it.
export const OWN_NODE: readonly string[] = [process.execPath, ...(isElectron ? [fileURLToPath(new URL('./as-node.ts', import.meta.url))] : [])]

// The user's own Claude settings that share the session's prefix. Everything
// else with it is dropped, so a variable a later Claude Code adds is too.
const USERS_OWN =
  /^CLAUDE_(CONFIG_DIR|CODE_(USE_(BEDROCK|VERTEX|FOUNDRY)|SKIP_(BEDROCK|VERTEX|FOUNDRY)_AUTH|GIT_BASH_PATH|SHELL|CLIENT_(CERT|KEY|KEY_PASSPHRASE)))$/i

// The app may be started from a Claude Code session. A harness that inherits
// that session's variables could attach to it, or use its login.
export const harnessEnv = (env: Env): Env =>
  Object.fromEntries(Object.entries(env).filter(([name]) => USERS_OWN.test(name) || !/^(CLAUDE|AI_AGENT$)/i.test(name)))
