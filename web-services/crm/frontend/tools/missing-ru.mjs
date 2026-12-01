// Lists the English keys of the interface without a Russian text: the literals of tr(...) / trPlural(...) / <Rich text="..."> in src/,
// the titles of toast(...) / toastOk(...) / toastFail(...) (the toast translates them), the `label: '...'` of the menus and the lists of
// keys that are translated by a variable (WEEKDAYS, the quick deadlines, the workspace suggestions). node tools/missing-ru.mjs [files...]
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
// the dictionaries are imported as they are (Node strips the types of a .ts file)
const dict = path.join(root, "src/core/i18n"); const ru = {}
for (const f of fs.readdirSync(dict).filter((n) => /^ru(\..+)?\.ts$/.test(n))) Object.assign(ru, ...Object.values(await import(path.join(dict, f))))
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const files = process.argv.slice(2).length ? process.argv.slice(2).map((f) => path.resolve(f)) : walk(path.join(root, 'src')).filter((f) => /\.tsx?$/.test(f) && !f.includes('/i18n/'))
const unq = (s) => s.replace(/\\'/g, "'").replace(/\\"/g, '"')
const keys = new Map()
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  const add = (k) => keys.set(k, (keys.get(k) ?? new Set()).add(path.relative(root, f)))
  for (const m of src.matchAll(/\btr\(\s*'((?:[^'\\]|\\.)*)'/g)) add(unq(m[1]))
  for (const m of src.matchAll(/\?\? '((?:[^'\\]|\\.)*)'\)/g)) add(unq(m[1]))
  // a plural needs only its `other` form in the dictionary (it holds one|few|many)
  for (const m of src.matchAll(/\btrPlural\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) add(unq(m[2]))
  for (const m of src.matchAll(/<Rich text="([^"]*)"/g)) add(m[1])
  for (const m of src.matchAll(/\btoast(?:Ok|Fail)?\(\s*'((?:[^'\\]|\\.)*)'/g)) add(unq(m[1]))
  for (const m of src.matchAll(/\blabel: '((?:[^'\\]|\\.)*)'/g)) add(unq(m[1]))
  for (const m of src.matchAll(/\['(\+[^']*)', \d+/g)) add(m[1])
  for (const m of src.matchAll(/(?:WEEKDAYS = |\[)\[?('[A-Z][a-z]+'(?:, '[A-Z][a-z]+')+)\]/g)) for (const w of m[1].matchAll(/'([^']+)'/g)) add(w[1])
  // the label maps of src/lib/ui.tsx (translated(...): every value is shown through tr)
  for (const m of src.matchAll(/translated\(\{([^}]*)\}\)/g)) for (const v of m[1].matchAll(/:\s*'((?:[^'\\]|\\.)*)'/g)) add(unq(v[1]))
}
// the messages of the schemas (shown through tr by the forms and AuthField)
{
  const sch = fs.readFileSync(path.join(root, 'shared/schemas.ts'), 'utf8')
  for (const m of sch.matchAll(/(?:\.(?:min|max|email|regex)\([^'()]*|message:\s*)'((?:[^'\\]|\\.)*)'/g)) keys.set(unq(m[1]), (keys.get(unq(m[1])) ?? new Set()).add('shared/schemas.ts'))
}
const missing = [...keys].filter(([k]) => /[A-Za-z]/.test(k) && !(k in ru))
console.log(JSON.stringify(Object.fromEntries(missing.map(([k, fs]) => [k, [...fs].join(',')])), null, 1))
console.error(`${keys.size} keys, ${missing.length} without Russian`)
