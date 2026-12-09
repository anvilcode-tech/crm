/**
 * A small syntax highlighter for the code of the docs (Rust, TypeScript/TSX, SQL, TOML, JSON, shell): a regex tokenizer, no dependency. It colours comments,
 * strings, keywords, types, functions, numbers, attributes and lifetimes; anything it does not know stays plain text. `CodeBlock` adds the file name and Copy.
 */
import { tr } from '@anvilcrm/web-sdk'
import { type ReactNode, useState } from 'react'

export type Lang = 'rust' | 'tsx' | 'sql' | 'toml' | 'json' | 'bash'

const KEYWORDS: Record<Lang, string[]> = {
  rust: ['as', 'async', 'await', 'const', 'crate', 'else', 'enum', 'fn', 'for', 'if', 'impl', 'in', 'let', 'match', 'mod', 'move', 'mut', 'pub', 'return', 'self', 'Self', 'static', 'struct', 'trait', 'use', 'where', 'while', 'Some', 'None', 'Ok', 'Err', 'true', 'false'],
  tsx: ['as', 'async', 'await', 'const', 'default', 'else', 'export', 'from', 'function', 'if', 'import', 'interface', 'let', 'new', 'return', 'type', 'true', 'false', 'null', 'undefined'],
  sql: ['CREATE', 'TABLE', 'INDEX', 'ON', 'PRIMARY', 'KEY', 'NOT', 'NULL', 'DEFAULT', 'REFERENCES', 'CASCADE', 'DELETE', 'SET', 'CHECK', 'IN', 'AND', 'INSERT', 'INTO', 'VALUES', 'SELECT', 'FROM', 'WHERE', 'uuid', 'text', 'boolean', 'bigint', 'BETWEEN', 'char_length', 'timestamptz', 'now', 'gen_random_uuid'],
  toml: ['true', 'false'],
  json: ['true', 'false', 'null'],
  bash: ['cd', 'cargo', 'pnpm', 'docker', 'compose', 'npx', 'git'],
}

type Kind = 'cm' | 'str' | 'kw' | 'ty' | 'fn' | 'num' | 'at' | 'lt' | 'key' | 'tag' | 'plain'

/** One rule: a pattern at the current position and the kind it makes. Order matters: the first match wins. */
function rules(lang: Lang): [RegExp, Kind][] {
  const kw = new RegExp(`^\\b(?:${KEYWORDS[lang].join('|')})\\b`)
  const common: [RegExp, Kind][] = [
    [/^"(?:\\.|[^"\\])*"/, 'str'],
    [/^\b\d[\d_.]*\b/, 'num'],
  ]
  switch (lang) {
    case 'rust':
      return [[/^\/\/[^\n]*/, 'cm'], [/^#!?\[[^\]\n]*\]/, 'at'], [/^'[a-z_]+\b(?!')/, 'lt'], ...common, [/^\b[a-z_][a-z0-9_]*!/, 'fn'], [kw, 'kw'], [/^\b[A-Z][A-Za-z0-9_]*\b/, 'ty'], [/^\b[a-z_][a-z0-9_]*(?=\s*[(<]::|\s*\()/, 'fn']]
    case 'tsx':
      return [[/^\/\/[^\n]*/, 'cm'], [/^\/\*[\s\S]*?\*\//, 'cm'], [/^'(?:\\.|[^'\\])*'/, 'str'], [/^`(?:\\.|[^`\\])*`/, 'str'], ...common, [/^<\/?[A-Za-z][A-Za-z0-9.]*/, 'tag'], [kw, 'kw'], [/^\b[A-Z][A-Za-z0-9_]*\b/, 'ty'], [/^\b[a-zA-Z_$][\w$]*(?=\s*\()/, 'fn'], [/^\b[a-zA-Z_$][\w$]*(?=\??:\s)/, 'key']]
    case 'sql':
      return [[/^--[^\n]*/, 'cm'], [/^'(?:''|[^'])*'/, 'str'], [/^\b\d+\b/, 'num'], [new RegExp(`^\\b(?:${KEYWORDS.sql.join('|')})\\b`, 'i'), 'kw']]
    case 'toml':
      return [[/^#[^\n]*/, 'cm'], [/^\[[^\]\n]+\]/, 'at'], ...common, [/^[A-Za-z0-9_-]+(?=\s*=)/, 'key'], [kw, 'kw']]
    case 'json':
      return [[/^"(?:\\.|[^"\\])*"(?=\s*:)/, 'key'], ...common, [kw, 'kw']]
    case 'bash':
      return [[/^#[^\n]*/, 'cm'], [/^'[^']*'/, 'str'], ...common, [/^--?[a-z][a-z-]*/, 'at'], [kw, 'kw']]
  }
}

export function highlight(code: string, lang: Lang): ReactNode[] {
  const rs = rules(lang)
  const out: ReactNode[] = []
  let plain = ''
  let i = 0
  const flush = () => {
    if (plain) out.push(plain)
    plain = ''
  }
  while (i < code.length) {
    const rest = code.slice(i)
    let hit: [string, Kind] | null = null
    // a rule may only start at a word boundary, so `self_id` is never `self` + `_id`
    const prev = code[i - 1] ?? ' '
    if (!/[A-Za-z0-9_$]/.test(prev) || !/^[A-Za-z0-9_]/.test(rest)) {
      for (const [re, kind] of rs) {
        const m = re.exec(rest)
        if (m && m[0].length > 0) {
          hit = [m[0], kind]
          break
        }
      }
    }
    if (hit) {
      flush()
      out.push(
        <span key={i} className={`tok-${hit[1]}`}>
          {hit[0]}
        </span>,
      )
      i += hit[0].length
    } else {
      plain += code[i]
      i += 1
    }
  }
  flush()
  return out
}

/** A code block of the docs: the file it belongs to, the highlighted code and a Copy button. */
export function CodeBlock({ code, lang, file }: { code: string; lang: Lang; file?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <figure className="code" data-lang={lang}>
      <figcaption>
        <span>{file ?? lang}</span>
        <button type="button" onClick={copy} data-testid="code-copy">
          {copied ? tr('Copied') : tr('Copy')}
        </button>
      </figcaption>
      <pre>
        <code>{highlight(code, lang)}</code>
      </pre>
    </figure>
  )
}
