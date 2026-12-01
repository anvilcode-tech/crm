// The building blocks of the admin, named like shadcn/ui's (Button, Badge, Card*, Alert, Progress, StatCard ...) and drawn with the markup and the classes of
// `packages/ui_kit` (the stylesheet src/admin/admin.css is a port of it). No dependencies: plain React.
import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { ADMIN_ICONS } from './icons.ts'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

/** A Lucide icon of the admin: 24x24 stroke 2, drawn at `size`. */
export function AdminIcon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg className={cx('ui-icon', className)} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ADMIN_ICONS[name] ?? '' }} />
  )
}

export type ButtonVariant = 'default' | 'secondary' | 'outline' | 'ghost' | 'link' | 'destructive' | 'warning' | 'info' | 'success'
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm'
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  iconLeft?: string
  loading?: boolean
}
/** shadcn's Button: variants default / secondary / outline / ghost / link / destructive; `loading` shows a spinner and disables it. */
export function Button({ variant = 'default', size = 'md', iconLeft, loading, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx('ui-button', `ui-button-${variant}`, `ui-button-${size}`, loading && 'ui-button-loading', className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <AdminIcon name="loader-circle" className="ui-button-spinner" /> : iconLeft ? <AdminIcon name={iconLeft} /> : null}
      {children}
    </button>
  )
}

export type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline' | 'ghost' | 'success' | 'warning' | 'info'
export function Badge({ variant = 'default', className, children, ...rest }: { variant?: BadgeVariant } & HTMLAttributes<HTMLSpanElement>) {
  return <span className={cx('ui-badge', `ui-badge-${variant}`, className)} {...rest}>{children}</span>
}

export const Card = ({ className, children, ...rest }: HTMLAttributes<HTMLElement>) => <section className={cx('ui-card', className)} {...rest}>{children}</section>
export const CardHeader = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cx('ui-card-header', className)}>{children}</div>
export const CardTitle = ({ className, children }: { className?: string; children: ReactNode }) => <h3 className={cx('ui-card-title', className)}>{children}</h3>
export const CardDescription = ({ className, children }: { className?: string; children: ReactNode }) => <p className={cx('ui-card-description', className)}>{children}</p>
/** The top-right slot of a card header (a button, a search box). */
export const CardAction = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cx('ui-card-action', className)}>{children}</div>
export const CardContent = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cx('ui-card-content', className)}>{children}</div>
export const CardFooter = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cx('ui-card-footer', className)}>{children}</div>

export type AlertVariant = 'default' | 'info' | 'success' | 'warning' | 'danger'
const ALERT: Record<AlertVariant, { icon: string; role: string }> = {
  default: { icon: 'bell', role: 'status' },
  info: { icon: 'info', role: 'status' },
  success: { icon: 'circle-check', role: 'status' },
  warning: { icon: 'triangle-alert', role: 'alert' },
  danger: { icon: 'circle-alert', role: 'alert' },
}
/** A callout with a leading icon, an optional title and a description. */
export function Alert({ variant = 'default', title, children, ...rest }: { variant?: AlertVariant; title?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  const spec = ALERT[variant]
  return (
    <section className={`ui-alert ui-alert-${variant}`} role={spec.role} {...rest}>
      <AdminIcon name={spec.icon} size={18} className="ui-alert-icon" />
      <div className="ui-alert-body">
        {title && <div className="ui-alert-title">{title}</div>}
        <div className="ui-alert-description">{children}</div>
      </div>
    </section>
  )
}

/** A progress bar; `value` is 0..100. `showValue` adds the label and the percentage above the bar. */
export function Progress({ value, label, size = 'md', variant = 'default', showValue }: { value: number; label?: string; size?: 'sm' | 'md' | 'lg'; variant?: 'default' | 'success' | 'warning' | 'danger' | 'info'; showValue?: boolean }) {
  const percent = Math.max(0, Math.min(100, Math.round(value)))
  const bar = (
    <div className={`ui-progress ui-progress-${variant} ui-progress-${size}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="ui-progress-indicator" style={{ width: `${percent}%` }} />
    </div>
  )
  if (!showValue) return bar
  return (
    <div className="ui-progress-field">
      <div className="ui-progress-header">
        <span className="ui-progress-label">{label}</span>
        <span className="ui-progress-value" data-testid="progress-value">{percent}%</span>
      </div>
      {bar}
    </div>
  )
}

export const StatGrid = ({ children }: { children: ReactNode }) => <div className="ui-stat-grid">{children}</div>
/** One headline number; `tone` tints the icon tile (default, success, warning, destructive, info). */
export function StatCard({ label, value, icon, tone = 'default', ...rest }: { label: string; value: string | number; icon?: string; tone?: string } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className="ui-stat-card" {...rest}>
      {icon && (
        <div className="ui-stat-card-top">
          <span className={`ui-stat-card-icon ui-tone-${tone}`}><AdminIcon name={icon} size={20} /></span>
        </div>
      )}
      <p className="ui-stat-card-value" data-testid="stat-value">{value}</p>
      <p className="ui-stat-card-label">{label}</p>
    </div>
  )
}

/** The title row of a page: heading and description on the left, actions on the right. */
export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <header className="ui-page-header">
      <div>
        <h1 className="ui-page-title">{title}</h1>
        {description && <p className="ui-page-description">{description}</p>}
      </div>
      <div className="ui-page-actions">{children}</div>
    </header>
  )
}

/** The hue (0..359) of a name, for the tint of its avatar. */
export const hueFor = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
export const personInitials = (name: string) => name.split(/[\s@._-]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
/** The photo of a person when there is one (`src`, a URL or a data URL), the initials on a tint of the name otherwise. */
export function PersonAvatar({ name, size, src }: { name: string; size?: number; src?: string | null }) {
  const style = { '--hue': hueFor(name), ...(size ? { width: size, height: size, fontSize: Math.round(size * 0.31) } : {}) } as CSSProperties
  if (src) return <img className="ui-person-avatar" data-testid="adm-avatar-img" style={{ ...style, objectFit: 'cover' }} src={src} alt="" />
  return <span className="ui-person-avatar" style={style} aria-hidden="true">{personInitials(name)}</span>
}
