// Import and export of the workspace (/app/data). The file is read in the page (shared/csv.ts): the person matches its columns to ours, the server checks the rows and names the skipped
// ones. Only an owner or an admin of the workspace.
import { useState } from 'react'
import { decode, parseCsv, toYmd } from '../../../shared/csv'
import { EXPORT_KINDS, IMPORT_KINDS, IMPORT_MAX_ROWS, LEAD_STAGES, type ExportKind, type ImportKind, type ImportResult, type ImportRow } from '../../../shared/schemas'
import { Alert, Button, Card, CardContent, CardHeader, Field, FieldGroup, FormActions, FormError, Input, PageHeader, Select } from '../../components/ui/kit'
import { toastFail } from '../../components/ui/toast'
import { apiFile } from '../../core/api'
import { crm, useAct } from '../../core/crm'
import { inRussian, tr, trPlural } from '../../core/i18n'
import { ManagerOnly } from '../integrations/Integrations'

type Key = keyof ImportRow
const COLUMNS: Record<ImportKind, Key[]> = { leads: ['name', 'phone', 'email', 'company', 'status', 'owner', 'note', 'created'], contacts: ['name', 'email', 'company', 'title', 'created'], customers: ['name', 'email', 'phone', 'note', 'created'] }
const LABELS: Record<Key, string> = { name: 'Name', phone: 'Phone', email: 'Email', company: 'Company', status: 'Stage', owner: 'Owner', note: 'Note', title: 'Job title', created: 'Created on' }
/** The usual headings of each column; the Russian ones are the translation of the same list. */
const HEADINGS: Record<Key, string> = {
  name: 'name, full name, contact, client, lead, deal name',
  phone: 'phone, work phone, mobile, mobile phone, telephone',
  email: 'email, e-mail, mail, work email',
  company: 'company, organization, account',
  status: 'stage, status, deal stage, pipeline stage',
  owner: 'owner, responsible, manager, assignee',
  note: 'note, notes, comment, comments, description',
  title: 'job title, title, position',
  created: 'created on, created, created at, date, date created',
}
const KIND_LABELS: Record<ExportKind, string> = { leads: 'Leads', contacts: 'Contacts', customers: 'Customers', tasks: 'Tasks', 'lead-history': 'History of the leads' }
const plain = (s: string) => s.trim().toLowerCase()

/** Which column of the file is which of ours (-1 = none): an exact heading first, each column once. */
export function guess(head: string[], keys: Key[]): Record<string, number> {
  const taken = new Set<number>()
  return Object.fromEntries(
    keys.map((k) => {
      const names = `${HEADINGS[k]},${inRussian(HEADINGS[k])}`.split(',').map(plain).filter(Boolean)
      const at = names.map((n) => head.findIndex((h, i) => !taken.has(i) && plain(h) === n)).find((i) => i >= 0) ?? -1
      if (at >= 0) taken.add(at)
      return [k, at]
    }),
  )
}
const stageOf = (v: string) => LEAD_STAGES.find((s) => plain(s) === plain(v) || plain(inRussian(s)) === plain(v))

export function toRows(lines: string[][], map: Record<string, number>): Partial<ImportRow>[] {
  return lines.map((line) => {
    const row: Partial<ImportRow> = {}
    for (const [k, i] of Object.entries(map)) if (i >= 0) row[k as Key] = (line[i] ?? '').trim()
    if (row.created) row.created = toYmd(row.created)
    if (row.status) {
      // a stage of the old system that is not ours: the lead starts as new, the name of the stage is kept in the note
      const stage = stageOf(row.status)
      if (!stage) row.note = [row.note, `${tr('Stage')}: ${row.status}`].filter(Boolean).join('\n')
      row.status = stage ?? ''
    }
    return row
  })
}

export function DataPage() {
  return (
    <ManagerOnly title={tr('Import and export')}>
      <PageHeader title={tr('Import and export')} description={tr('Bring your records from another CRM or a spreadsheet, and take everything with you at any time.')} />
      <div className="stack crm-settings">
        <Import />
        <Export />
      </div>
    </ManagerOnly>
  )
}

function Import() {
  const [kind, setKind] = useState<ImportKind>('leads')
  const [file, setFile] = useState<{ name: string; head: string[]; lines: string[][] } | null>(null)
  const [map, setMap] = useState<Record<string, number>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const send = useAct((rows: Partial<ImportRow>[]) => crm<ImportResult>('POST', `/import/${kind}`, { rows }), { quiet: true, done: (r) => (setResult(r), setFile(null)) })

  const pick = async (f: File | undefined) => {
    setResult(null)
    setFile(null)
    setProblem(null)
    send.reset()
    if (!f) return
    if (f.size > 10_000_000) return setProblem(tr('The file is larger than 10 MB'))
    const [head, ...lines] = parseCsv(decode(await f.arrayBuffer()))
    if (!head || lines.length === 0) return setProblem(tr('The file has no rows'))
    if (lines.length > IMPORT_MAX_ROWS) return setProblem(tr('A file can have 5000 rows at most'))
    setFile({ name: f.name, head, lines })
    setMap(guess(head, COLUMNS[kind]))
  }
  const changeKind = (k: ImportKind) => {
    setKind(k)
    setResult(null)
    if (file) setMap(guess(file.head, COLUMNS[k]))
  }
  const rows = file ? toRows(file.lines, map) : []
  return (
    <Card data-testid="import">
      <CardHeader title={tr('Import')} description={tr('A CSV file with the headings in the first line. From Excel or Google Sheets: File, Save as, CSV. Records that are already there are skipped, and the rules do not react.')} />
      <CardContent>
        <FieldGroup>
          <Field label={tr('What is in the file')} id="import-kind"><Select id="import-kind" data-testid="import-kind" value={kind} onChange={(e) => changeKind(e.target.value as ImportKind)} options={IMPORT_KINDS.map((k) => ({ value: k, label: tr(KIND_LABELS[k]) }))} /></Field>
          <Field label={tr('File')} id="import-file" error={problem}><Input id="import-file" data-testid="import-file" type="file" accept=".csv,text/csv,text/plain" onChange={(e) => void pick(e.target.files?.[0])} /></Field>
        </FieldGroup>
        {file && (
          <>
            <h3>{tr('Columns')}</h3>
            <FieldGroup>
              {COLUMNS[kind].map((k) => (
                <Field key={k} label={tr(LABELS[k])} id={`map-${k}`} description={map[k]! >= 0 ? file.lines.find((l) => l[map[k]!]?.trim())?.[map[k]!]?.slice(0, 60) : undefined}>
                  <Select id={`map-${k}`} data-testid={`map-${k}`} value={String(map[k] ?? -1)} onChange={(e) => setMap({ ...map, [k]: Number(e.target.value) })} options={[{ value: '-1', label: tr('Not in the file') }, ...file.head.map((h, i) => ({ value: String(i), label: h.trim() || tr('Column {n}', { n: i + 1 }) }))]} />
                </Field>
              ))}
            </FieldGroup>
            <FormError error={send.error} />
            <FormActions><Button type="button" data-testid="import-run" loading={send.pending} disabled={(map.name ?? -1) < 0} onClick={() => send.run(rows)}>{trPlural('Import {n} row', 'Import {n} rows', rows.length)}</Button></FormActions>
          </>
        )}
        {result && (
          <div data-testid="import-result" data-created={result.created} data-skipped={result.skipped.length}>
            <Alert tone={result.created ? 'success' : 'warning'}>{trPlural('{n} record was added', '{n} records were added', result.created)}{result.skipped.length > 0 && `, ${trPlural('{n} row was skipped', '{n} rows were skipped', result.skipped.length)}`}</Alert>
            {result.skipped.length > 0 && (
              <ul className="crm-log">
                {result.skipped.slice(0, 50).map((r) => <li key={r.row}><span className="muted">{tr('Row {n}', { n: r.row + 1 })}</span><span className="crm-log-text">{r.name ? `${r.name}: ` : ''}{tr(r.reason)}</span></li>)}
                {result.skipped.length > 50 && <li className="muted">{trPlural('and {n} more', 'and {n} more', result.skipped.length - 50)}</li>}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Export() {
  const [busy, setBusy] = useState('')
  const save = async (path: string, name: string) => {
    setBusy(name)
    try {
      const url = URL.createObjectURL(await apiFile(`/crm/${path}`, 'screen'))
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      toastFail('The file could not be made', e)
    } finally {
      setBusy('')
    }
  }
  return (
    <Card data-testid="export">
      <CardHeader title={tr('Export')} description={tr('Everything in the workspace with the history of the leads as one JSON file, or one list as CSV for a spreadsheet.')} />
      <CardContent>
        <FormActions>
          <Button type="button" data-testid="export-all" loading={busy === 'crm.json'} onClick={() => void save('export', 'crm.json')}>{tr('Everything (JSON)')}</Button>
          {EXPORT_KINDS.map((k) => <Button key={k} type="button" variant="outline" data-testid={`export-${k}`} loading={busy === `${k}.csv`} onClick={() => void save(`export/${k}`, `${k}.csv`)}>{tr(KIND_LABELS[k])} (CSV)</Button>)}
        </FormActions>
      </CardContent>
    </Card>
  )
}
