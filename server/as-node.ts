// Runs a script on the app's own runtime, as `node <script>` would:
//
//   ELECTRON_RUN_AS_NODE=1 dev-skills.exe as-node.ts <script> [<argument> ...]
//
// The variable is needed to get here, and is gone before the script starts.

import Module from 'node:module'

delete process.env.ELECTRON_RUN_AS_NODE
process.argv.splice(1, 1)
Module.runMain()
