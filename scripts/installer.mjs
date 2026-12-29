// Packages the app and builds its Windows installer into out/installer:
//
//   npm run installer                 for this machine's architecture
//   npm run installer -- x64 arm64    for those named
//
// It needs Inno Setup 6.7 or newer; DEV_SKILLS_ISCC names an ISCC.exe that is
// not in one of its usual folders. latest.ini, beside the installers, is what
// an older installer reads from a release to find the newer one.

import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')

export const findCompiler = (env = process.env) => {
  const usual = [env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs'), env['ProgramFiles(x86)'], env.ProgramFiles].filter(Boolean).map(folder => join(folder, 'Inno Setup 6', 'ISCC.exe'))
  const found = (env.DEV_SKILLS_ISCC ? [env.DEV_SKILLS_ISCC] : usual).find(existsSync)

  if (found === undefined) {
    throw new Error('Inno Setup 6 is needed to build the installer. Install it with: winget install JRSoftware.InnoSetup')
  }

  return found
}

// Compiles setup/installer.iss with the names defined, and gives the installer.
export const compile = async ({ version, arch, payload, output, ...others }) => {
  const names = { Version: version, Arch: arch, Payload: payload, Output: output, ...others }
  const child = spawn(findCompiler(), ['/Qp', ...Object.entries(names).map(([name, value]) => `/D${name}=${value}`), join(root, 'setup', 'installer.iss')], { stdio: ['ignore', 'ignore', 'inherit'] })
  const code = await new Promise((resolve, reject) => child.on('error', reject).on('close', resolve))

  if (code !== 0) {
    throw new Error(`Inno Setup ended with ${code}.`)
  }

  return join(output, `dev-skills-ui-${version}-${arch}-setup.exe`)
}

export const latestOf = (version, installers) =>
  [
    '[release]',
    `version=${version}`,
    ...installers.flatMap(({ arch, path }) => [`[${arch}]`, `file=${path.split(/[\\/]/).at(-1)}`, `sha256=${createHash('sha256').update(readFileSync(path)).digest('hex')}`]),
    '',
  ].join('\r\n')

if (import.meta.main) {
  if (process.platform !== 'win32') {
    throw new Error('The installer is for Windows, and is built there.')
  }

  const arches = process.argv.length > 2 ? process.argv.slice(2) : [process.arch]
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const output = join(root, 'out', 'installer')

  findCompiler()
  execFileSync(process.execPath, [join(root, 'scripts', 'package.mjs'), ...arches], { stdio: 'inherit' })
  rmSync(output, { recursive: true, force: true })
  mkdirSync(output, { recursive: true })

  const installers = await Promise.all(arches.map(async arch => ({ arch, path: await compile({ version, arch, payload: join(root, 'out', `dev-skills-win32-${arch}`), output }) })))

  writeFileSync(join(output, 'latest.ini'), latestOf(version, installers))
  installers.forEach(({ path }) => console.log(path))
}
