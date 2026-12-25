// Opening the app on a folder: the project it belongs to, added to the
// registry the first time.

import type { Deps } from './deps.ts'
import { identify } from './project.ts'
import { readRegistry, register, samePath, writeRegistry } from './registry.ts'

export const openProject = async (deps: Deps, folder: string): Promise<{ slug: string } | { problem: string }> => {
  if (!(await deps.files.exists(folder))) {
    return { problem: `There is no folder ${folder}.` }
  }

  const root = await deps.run(['git', 'rev-parse', '--show-toplevel'], { cwd: folder })

  if (root.isNotFound === true) {
    return { problem: 'There is no git program on the PATH, so no project can be opened.' }
  }

  if (root.code !== 0) {
    return { problem: `${folder} is not in a git repository, so there is no project to open.` }
  }

  const path = root.stdout.trim()
  const registry = await readRegistry(deps.files, deps.dataDir)
  // A known project opens without asking GitHub what it is.
  const found = registry.projects.find(one => samePath(one.path, path)) ?? (await identify(deps, path))
  const next = register(await readRegistry(deps.files, deps.dataDir), found, deps.now().toISOString())

  await writeRegistry(deps.files, deps.dataDir, next.registry)

  return { slug: next.slug }
}
