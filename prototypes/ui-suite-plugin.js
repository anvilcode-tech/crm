// The Vite plugin for the in-page UI tests: puts the runner (debug-panel/extension/suite.js) and the tests of the prototype into every page of the DEV server.
// The results show in the Tests tab of the debug panel (debug-panel/tests.md).
//
//   import uiSuite from '../ui-suite-plugin.js'
//   export default { plugins: [uiSuite()] }          // the tests: <prototype>/suite/*.suite.js (a file that starts with "_" is loaded first: put helpers there)
//
// This file is in prototypes/ (not in the prototype) on purpose: every prototype imports it, and the proto containers of development/proto-env.sh see only this folder.
// Each test file runs in its own function scope (share values through window). Reload the page after editing a test file (the scripts are not part of the module graph, so there is no hot reload for them).

import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RUNNER_DIR = fileURLToPath(new URL('./debug-panel/extension/', import.meta.url))

/** @param {{ dir?: string }} [options] dir: the folder of the prototype that holds the *.suite.js files (default "suite") */
export default function uiSuite(options = {}) {
  const dirName = options.dir ?? 'suite'
  let root = process.cwd()
  const testsDir = () => join(root, dirName)
  const listTests = async () => {
    try {
      return (await readdir(testsDir())).filter((f) => f.endsWith('.suite.js')).sort()
    } catch {
      return [] // no suite folder: the Tests tab says there are no tests
    }
  }
  return {
    name: 'ui-suite',
    apply: 'serve', // never in a build
    configResolved(config) {
      root = config.root
    },
    configureServer(server) {
      server.middlewares.use('/__suite', async (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/+/, '')
        let file
        if (rel === 'suite.js') file = join(RUNNER_DIR, rel)
        else if (/^tests\/[\w.-]+\.suite\.js$/.test(rel)) file = join(testsDir(), basename(rel))
        else return next()
        try {
          let body = await readFile(file)
          // every test file runs in its own function scope, so the constants of two files never clash (share through window, like window.lab);
          // the wrapper opens on the first line and closes after the last, so the line numbers of an error are the file's own
          if (rel.startsWith('tests/')) body = `(() => {${body}\n})()\n//# sourceURL=${rel}\n`
          res.setHeader('content-type', 'text/javascript; charset=utf-8')
          res.setHeader('cache-control', 'no-store')
          res.end(body)
        } catch {
          next()
        }
      })
    },
    // classic scripts, in this order, before the app: the runner, then the test files
    async transformIndexHtml() {
      const srcs = ['/__suite/suite.js', ...(await listTests()).map((f) => `/__suite/tests/${f}`)]
      return srcs.map((src) => ({ tag: 'script', attrs: { src }, injectTo: 'head-prepend' }))
    },
  }
}
