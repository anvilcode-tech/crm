// Form pieces in the shadcn way: Form, Field (label, control, description, error message), Input, Textarea, Select, Checkbox, Switch.
import { useId, type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cx } from './primitives.tsx'

export function Form({ onSubmit, className, children, ...rest }: { onSubmit: () => void; className?: string; children: ReactNode; 'data-testid'?: string }) {
  return (
    <form className={cx('ui-form', className)} onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit() }} noValidate {...rest}>
      {children}
    </form>
  )
}

/** Label, control, helper text and a validation message stacked in one block; the control is the child. */
export function Field({ label, description, error, children, ...rest }: { label: string; description?: string; error?: string; children: ReactNode; 'data-testid'?: string }) {
  return (
    <label className="ui-field" data-invalid={!!error} {...rest}>
      <span className="ui-field-label">{label}</span>
      {children}
      {description && <span className="ui-field-description">{description}</span>}
      {error && <span className="ui-field-error" role="alert">{error}</span>}
    </label>
  )
}

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input className={cx('ui-input', className)} {...rest} />
export const Textarea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cx('ui-textarea-control', className)} {...rest} />
export const SelectControl = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cx('ui-select-control', className)} {...rest} />

/** The search box of a table card: a magnifier, then the input. */
export function SearchInput({ value, onChange, placeholder, ...rest }: { value: string; onChange: (v: string) => void; placeholder: string; 'aria-label'?: string; 'data-testid'?: string }) {
  return (
    <div className="ui-data-search">
      <svg className="ui-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21 21-4.34-4.34" /><circle cx="11" cy="11" r="8" /></svg>
      <input className="ui-input" type="search" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
    </div>
  )
}

/** A checkbox with its label; `indeterminate` (some of what is under it is chosen) draws a dash when it is not checked. */
export function Checkbox({ label, checked, indeterminate, onChange, disabled, labelTestId, ...rest }: { label: string; checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; disabled?: boolean; labelTestId?: string; 'data-testid'?: string }) {
  const id = useId()
  return (
    <div className="ui-checkbox adm-check">
      <input className="ui-checkbox-input" type="checkbox" id={id} checked={checked} ref={(el) => { if (el) el.indeterminate = !!indeterminate && !checked }} disabled={disabled} onChange={(e) => onChange(e.target.checked)} {...rest} />
      <label className="ui-checkbox-label" htmlFor={id} data-testid={labelTestId}>{label}</label>
    </div>
  )
}

/** An on/off switch with its label. */
export function Switch({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="ui-switch" data-disabled={!!disabled}>
      <input className="ui-switch-input" type="checkbox" role="switch" id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <div className="ui-switch-text"><label className="ui-switch-label" htmlFor={id}>{label}</label></div>
    </div>
  )
}
