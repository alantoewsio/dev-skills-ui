// Packages the app, unpacked, into out/dev-skills-<system>-<architecture>:
//
//   npm run package                 for this machine's architecture
//   npm run package -- x64 arm64    for those named
//
// The server and the shell ship as the TypeScript they are: Electron's own
// Node.js runs it. Only koffi is needed beside them, for the architecture
// packaged.

import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { packager } from '@electron/packager'
import { build } from 'vite'

const root = join(import.meta.dirname, '..')
const arches = process.argv.length > 2 ? process.argv.slice(2) : [process.arch]
const { devDependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const npm = process.env.npm_execpath

if (npm === undefined) {
  throw new Error('Run this as npm run package.')
}

await build({ root: join(root, 'client'), configFile: join(root, 'vite.config.ts'), logLevel: 'warn' })

for (const arch of arches) {
  const stage = join(root, 'stage', arch)

  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })

  for (const name of ['LICENSE', 'package.json', 'package-lock.json', 'assets', 'dist', 'server', 'setup', 'shell']) {
    cpSync(join(root, name), join(stage, name), { recursive: true, filter: path => !/[\\/](server|setup)[\\/]test$|\.iss$/.test(path) })
  }

  // No scripts: koffi's native file comes ready made, as a package of its own.
  execFileSync(process.execPath, [npm, 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', `--os=${process.platform}`, `--cpu=${arch}`], { cwd: stage, stdio: 'inherit' })

  const [folder] = await packager({
    dir: stage,
    out: join(root, 'out'),
    name: 'dev-skills',
    platform: process.platform,
    arch,
    electronVersion: devDependencies.electron,
    // The system loads a native file only from a real folder.
    asar: { unpack: '**/*.node' },
    overwrite: true,
    prune: false,
    quiet: true,
    icon: join(root, 'assets', 'icon.ico'),
    win32metadata: { CompanyName: 'alantoewsio', FileDescription: 'dev-skills UI', ProductName: 'dev-skills UI' },
  })

  console.log(folder)
}
