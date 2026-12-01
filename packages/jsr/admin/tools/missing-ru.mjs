// Lists the English keys of the shared admin (packages/jsr/admin/src) that have no Russian text in packages/jsr/admin/src/ru.ts. `node tools/missing-ru.mjs` (run it in packages/jsr/admin/)
// With `--write <dictionary.ts>` it also fills the missing ones from an app's dictionary (an object exported from that file): used once to make ru.ts from teamfind's.
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const { ADMIN_RU } = await import(path.join(root, 'src/ru.ts')).catch(() => ({ ADMIN_RU: {} }))
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const files = walk(path.join(root, 'src')).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('/ru.ts'))
const unq = (s) => s.replace(/\\'/g, "'").replace(/\\"/g, '"')
const keys = new Map()
const add = (k, f) => keys.set(k, (keys.get(k) ?? new Set()).add(path.relative(root, f)))
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n') // comment lines hold examples, not texts
  for (const m of src.matchAll(/\btr\(\s*'((?:[^'\\]|\\.)*)'/g)) add(unq(m[1]), f)
  for (const m of src.matchAll(/\btr\(\s*`((?:[^`\\$]|\\.)*)`/g)) add(unq(m[1]), f)
  for (const m of src.matchAll(/\btrPlural\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) add(unq(m[2]), f)
  // label maps and nav entries: `label: 'Users'`, `title: '...'`, `description: '...'`, `emptyText`...
  for (const m of src.matchAll(/\b(?:label|title|description|placeholder|note|emptyText|action|confirm):\s*'((?:[^'\\]|\\.)*)'/g)) add(unq(m[1]), f)
  // the message of the server shown through tr(msg): the English texts of the checks of the admin API
}
const missing = [...keys.keys()].filter((k) => !(k in ADMIN_RU)).sort()
if (process.argv[2] === '--list-keys') {
  console.log(JSON.stringify([...keys.keys()].sort()))
} else {
  for (const k of missing) console.log(`${k}   (${[...keys.get(k)].join(', ')})`)
  console.log(`${keys.size} keys, ${missing.length} without Russian`)
}
