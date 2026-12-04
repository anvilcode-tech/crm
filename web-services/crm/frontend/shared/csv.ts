// Reads a CSV file in the page: the encoding (UTF-8, else Windows-1251: what Excel saves in Russian), the separator (`,`, `;` or a tab) and the quoting.

export function decode(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes) // drops the byte order mark
  } catch {
    return new TextDecoder('windows-1251').decode(bytes)
  }
}

/** The separator that is found most often in the first line, outside of quotes. */
function separator(text: string): string {
  const count: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let quoted = false
  for (const ch of text) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && ch === '\n') break
    else if (!quoted && ch in count) count[ch]!++
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]![0]
}

/** The rows of the file, the headings first; empty lines are left out. */
export function parseCsv(text: string): string[][] {
  const sep = separator(text)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const endRow = () => {
    row.push(field)
    if (row.some((f) => f.trim())) rows.push(row)
    row = []
    field = ''
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch !== '"') field += ch
      else if (text[i + 1] === '"') (field += '"'), i++
      else quoted = false
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === sep) row.push(field), (field = '')
    else if (ch === '\n') endRow()
    else if (ch !== '\r') field += ch
  }
  if (field || row.length) endRow()
  return rows
}

/** `2025-01-31`, `31.01.2025`, `31.01.2025 10:20` or `2025-01-31T10:20:00Z` as `2025-01-31`; a date that cannot be read stays as it is (the server names the row). */
export function toYmd(v: string): string {
  const t = v.trim()
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\D|$)/.exec(t)
  if (dotted) return `${dotted[3]}-${dotted[2]!.padStart(2, '0')}-${dotted[1]!.padStart(2, '0')}`
  return /^\d{4}-\d{2}-\d{2}(?:[T ]|$)/.test(t) ? t.slice(0, 10) : t
}
