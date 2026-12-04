// Finance of the workspace: income and expenses (paid orders book their income by themselves), the balance, the months and the categories.
import { Link } from '@tanstack/react-router'
import { ArrowDownRight, ArrowUpRight, Scale, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { FINANCE_KINDS, type Finance as FinanceData, type FinanceEntry } from '../../../shared/schemas'
import { Badge, Button, Card, CardHeader, EmptyState, Field, FormError, Input, Loading, LoadError, PageHeader, Select, StatCard, StatGrid, orDash } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { fmtDate, fmtMoney, tr } from '../../core/i18n'

const kindLabel = (k: string) => (k === 'income' ? tr('Income') : tr('Expense'))
const ymd = (d: string) => fmtDate(d)
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' })

/** Income against expense per month: two bars a month, the last twelve months that have entries. */
function MonthChart({ months, currency }: { months: FinanceData['summary']['by_month']; currency: string }) {
  const last = months.slice(-12)
  const max = Math.max(1, ...last.flatMap((m) => [m.income_minor, m.expense_minor]))
  return (
    <div className="crm-month-chart" role="img" aria-label={tr('Income and expenses by month')} data-testid="finance-months">
      {last.map((m) => (
        <div key={m.month} className="crm-month" title={`${monthLabel(m.month)}: +${fmtMoney(m.income_minor, currency)} / −${fmtMoney(m.expense_minor, currency)}`}>
          <div className="crm-month-bars">
            <span className="crm-month-bar crm-month-income" style={{ height: `${(m.income_minor / max) * 100}%` }} />
            <span className="crm-month-bar crm-month-expense" style={{ height: `${(m.expense_minor / max) * 100}%` }} />
          </div>
          <span className="crm-month-label">{monthLabel(m.month)}</span>
        </div>
      ))}
    </div>
  )
}

function AddEntry() {
  const [kind, setKind] = useState<string>('expense')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const add = useAct((b: object) => crm<FinanceEntry>('POST', '/finance/entries', b), { ok: 'Entry added', quiet: true, done: () => (setAmount(''), setNote('')) })
  return (
    <Card>
      <CardHeader title={tr('Add an entry')} description={tr('Rent, salaries, a payment that is not an order…')} />
      <form className="crm-entry-form" data-testid="finance-form" onSubmit={(e) => (e.preventDefault(), add.run({ kind, amount: Number(amount), category, note, occurred_on: date }))}>
        <Field label={tr('Kind')} id="fe-kind"><Select id="fe-kind" data-testid="fe-kind" value={kind} onChange={(e) => setKind(e.target.value)} options={FINANCE_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))} /></Field>
        <Field label={tr('Amount')} id="fe-amount"><Input id="fe-amount" data-testid="fe-amount" type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label={tr('Category')} id="fe-category"><Input id="fe-category" data-testid="fe-category" placeholder={tr('Rent')} value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
        <Field label={tr('Note')} id="fe-note"><Input id="fe-note" data-testid="fe-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label={tr('Date')} id="fe-date"><Input id="fe-date" data-testid="fe-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Button type="submit" data-testid="fe-submit" loading={add.pending}>{tr('Add')}</Button>
      </form>
      <div style={{ padding: '0 24px 16px' }}><FormError error={add.error} /></div>
    </Card>
  )
}

export function FinancePage() {
  const fin = useCrm<FinanceData>('/finance')
  const remove = useAct((id: string) => crm('DELETE', `/finance/entries/${id}`), { ok: 'Entry deleted' })
  if (fin.isPending) return <Loading what="finance" />
  if (fin.error) return <LoadError error={fin.error} />
  const { summary: s, entries, currency } = fin.data
  const categories = [...s.by_category].sort((a, b) => b.amount_minor - a.amount_minor)
  return (
    <>
      <PageHeader title={tr('Finance')} description={tr('Money in and out of this workspace. Paid orders book their income by themselves.')} />
      <div className="stack">
        <StatGrid>
          <StatCard testid="stat-income" label={tr('Income')} value={fmtMoney(s.income_minor, currency)} icon={<ArrowUpRight size={18} />} tone="success" />
          <StatCard testid="stat-expense" label={tr('Expenses')} value={fmtMoney(s.expense_minor, currency)} icon={<ArrowDownRight size={18} />} tone="destructive" />
          <StatCard testid="stat-balance" label={tr('Balance')} value={fmtMoney(s.balance_minor, currency)} icon={<Scale size={18} />} tone={s.balance_minor >= 0 ? 'orange' : 'destructive'} />
        </StatGrid>
        <div className="analytics-grid">
          <Card>
            <CardHeader title={tr('By month')} description={tr('Income against expenses')} />
            <div style={{ padding: '0 24px 24px' }}>{s.by_month.length ? <MonthChart months={s.by_month} currency={currency} /> : <EmptyState title={tr('No entries yet')} />}</div>
          </Card>
          <Card>
            <CardHeader title={tr('By category')} />
            <ul className="analytics-breakdown" style={{ padding: '0 24px 24px' }} data-testid="finance-categories">
              {categories.map((c) => (
                <li key={`${c.kind}-${c.category}`} className="analytics-breakdown-row">
                  <span><Badge tone={c.kind === 'income' ? 'success' : 'destructive'}>{kindLabel(c.kind)}</Badge> {tr(c.category)}</span>
                  <strong className="ui-cell-number">{fmtMoney(c.amount_minor, currency)}</strong>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <AddEntry />
        <Card>
          <CardHeader title={tr('Entries')} />
          {entries.length === 0 ? (
            <EmptyState title={tr('No entries yet')} />
          ) : (
            <table className="ui-table" aria-label={tr('Entries')} data-testid="finance-entries">
              <thead className="ui-table-header">
                <tr><th className="ui-table-head">{tr('Date')}</th><th className="ui-table-head">{tr('Kind')}</th><th className="ui-table-head">{tr('Category')}</th><th className="ui-table-head">{tr('Note')}</th><th className="ui-table-head ui-cell-number">{tr('Amount')}</th><th className="ui-table-head" /></tr>
              </thead>
              <tbody className="ui-table-body">
                {entries.map((e) => (
                  <tr key={e.id} className="ui-table-row" data-testid="finance-entry" data-kind={e.kind}>
                    <td className="ui-table-cell">{ymd(e.occurred_on)}</td>
                    <td className="ui-table-cell"><Badge tone={e.kind === 'income' ? 'success' : 'destructive'}>{kindLabel(e.kind)}</Badge></td>
                    <td className="ui-table-cell">{orDash(e.category && tr(e.category))}</td>
                    <td className="ui-table-cell">{e.order_id ? <Link to="/app/orders/$id" params={{ id: e.order_id }}>{e.note}</Link> : orDash(e.note)}</td>
                    <td className="ui-table-cell ui-cell-number">{e.kind === 'income' ? '+' : '−'}{fmtMoney(e.amount_minor, e.currency)}</td>
                    <td className="ui-table-cell"><Button variant="ghost" size="icon" aria-label={tr('Delete')} data-testid="fe-delete" disabled={remove.pending} onClick={() => remove.run(e.id)}><Trash2 size={16} /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  )
}
