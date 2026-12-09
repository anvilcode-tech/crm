/**
 * The building blocks every module uses, so a package looks like the rest of the cabinet. They draw the classes of the lab's ui-kit (`ui-*`, the shadcn new-york
 * markup); the shell's stylesheets give them the look (the ui-kit, then the AnvilCode brand of the cabinet).
 */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

import { tr } from './i18n.ts'

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')

export function Page({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className="ac-page">
      <div className="ui-page-header">
        <div>
          <h1 className="ui-page-title" data-testid="page-title">{title}</h1>
          {description && <p className="ui-page-description">{description}</p>}
        </div>
        {actions && <div className="ui-page-actions">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

export function Card({ title, description, children, actions }: { title?: string; description?: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="ui-card">
      {(title || actions) && (
        <div className="ui-card-header">
          {title && <h2 className="ui-card-title">{title}</h2>}
          {description && <p className="ui-card-description">{description}</p>}
          {actions && <div className="ui-card-action">{actions}</div>}
        </div>
      )}
      <div className="ui-card-content">{children}</div>
    </div>
  )
}

export type ButtonVariant = 'primary' | 'outline' | 'ghost' | 'danger'
const VARIANT: Record<ButtonVariant, string> = { primary: 'default', outline: 'outline', ghost: 'ghost', danger: 'destructive' }

/** The classes of a button, for a link that looks like one: `<Link className={buttonClass('outline')}>`. */
export const buttonClass = (variant: ButtonVariant = 'primary', className?: string) => cx('ui-button', `ui-button-${VARIANT[variant]}`, 'ui-button-md', className)

export function Button({ variant = 'primary', className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type="button" {...rest} className={buttonClass(variant, className)} />
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx('ui-input', props.className)} />
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx('ui-select-control', props.className)} />
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="ui-field">
      <span className="ui-label">{label}</span>
      {children}
    </label>
  )
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="ui-stat-card">
      <div className="ui-stat-card-top">
        <span className="ui-stat-card-label">{label}</span>
      </div>
      <div className="ui-stat-card-value">{value}</div>
      {hint && <span className="ui-stat-card-hint">{hint}</span>}
    </div>
  )
}

/** A row of stat tiles. */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="ui-stat-grid">{children}</div>
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="ui-empty-state" data-testid="empty-state">
      {children}
    </div>
  )
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null
  const message = error instanceof Error ? error.message : String(error)
  return (
    <p className="ui-field-error" role="alert" data-testid="form-error">
      {tr(message)}
    </p>
  )
}

export interface Column<T> {
  header: string
  cell: (row: T) => ReactNode
  align?: 'left' | 'right'
}

export function Table<T>({ rows, columns, rowKey, onRowClick }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; onRowClick?: (row: T) => void }) {
  return (
    <div className="ui-card ac-table-card">
      <div className="ui-table-container">
        <table className="ui-table">
          <thead className="ui-table-header">
            <tr className="ui-table-row">
              {columns.map((c) => (
                <th key={c.header} className="ui-table-head" style={{ textAlign: c.align ?? 'left' }}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="ui-table-body">
            {rows.map((r) => (
              <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={cx('ui-table-row', onRowClick && 'ac-row-link')}>
                {columns.map((c) => (
                  <td key={c.header} className="ui-table-cell" style={{ textAlign: c.align ?? 'left' }}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
