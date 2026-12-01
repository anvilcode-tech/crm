// DatePicker: a date field (a button with the date and a calendar icon) that opens a popup Calendar. `DatePopup` is the popup itself:
// it is placed from the box of the anchor (the field), `position: fixed` in a portal on <body>, so a dialog or a scrolling card never clips it;
// it opens under the anchor, flips above when there is no room, and is a bottom sheet at 600 px and below. Outside click and Escape close it
// (`onClose(true)`: Escape and a choice; the owner gives the focus back to the anchor).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { tr } from './host'
import { fieldDateLabel } from './date'
import { Calendar, type CalendarMode } from './Calendar'

const SHEET = '(max-width: 600px)'
const GAP = 4
const EDGE = 8

function useSheet() {
  const [sheet, setSheet] = useState(() => typeof matchMedia === 'function' && matchMedia(SHEET).matches)
  useEffect(() => {
    const mq = matchMedia(SHEET)
    const on = () => setSheet(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return sheet
}

export function DatePopup({ anchor, onClose, label, children }: { anchor: RefObject<HTMLElement | null>; onClose: (restoreFocus: boolean) => void; label: string; children: ReactNode }) {
  const sheet = useSheet()
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null)

  const place = useCallback(() => {
    const a = anchor.current
    const p = box.current
    if (!a || !p) return
    const r = a.getBoundingClientRect()
    const w = p.offsetWidth
    const h = p.offsetHeight
    const below = window.innerHeight - r.bottom - GAP - EDGE
    const above = r.top - GAP - EDGE
    const flip = h > below && above > below
    // under the field; above it when that has more room; when neither fits the popup is kept inside the window (it may cover the field)
    const top = Math.max(EDGE, Math.min(flip ? r.top - GAP - h : r.bottom + GAP, window.innerHeight - h - EDGE))
    const left = Math.min(Math.max(EDGE, r.left), Math.max(EDGE, window.innerWidth - w - EDGE))
    setPos((o) => (o && o.top === top && o.left === left && o.above === flip ? o : { top, left, above: flip }))
  }, [anchor])

  useLayoutEffect(() => {
    if (sheet) return
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [place, sheet])

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (box.current?.contains(t) || anchor.current?.contains(t)) return
      onClose(false)
    }
    document.addEventListener('pointerdown', down)
    return () => document.removeEventListener('pointerdown', down)
  }, [anchor, onClose])

  // Tab stays inside the popup
  const trap = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose(true)
      return
    }
    if (e.key !== 'Tab' || !box.current) return
    const items = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]')]
    if (!items.length) return
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : at === items.length - 1 ? 0 : at + 1
    e.preventDefault()
    items[next]!.focus()
  }

  return createPortal(
    <>
      {sheet && <div className="dp-scrim" aria-hidden="true" />}
      <div
        ref={box}
        className={'dp-popup' + (sheet ? ' is-sheet' : '') + (pos?.above ? ' is-above' : '')}
        data-testid="date-popup"
        role="dialog"
        aria-label={label}
        style={sheet ? undefined : { top: pos?.top ?? 0, left: pos?.left ?? 0, opacity: pos ? 1 : 0 }}
        onKeyDown={trap}
      >
        {sheet && <span className="dp-popup__grab" aria-hidden="true" />}
        {children}
      </div>
    </>,
    document.body,
  )
}

export interface DatePickerProps {
  value: string
  onChange: (day: string) => void
  min?: string
  max?: string
  /** an optional date: a "Clear" button in the popup, the field may be empty */
  clearable?: boolean
  placeholder?: string
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  invalid?: boolean
  /** the test id of the field (default `date-field`) */
  testid?: string
  id?: string
  className?: string
  'aria-label'?: string
  mode?: CalendarMode
}

export function DatePicker({ value, onChange, min, max, clearable, placeholder, size = 'md', disabled, invalid, testid = 'date-field', id, className = '', mode, ...rest }: DatePickerProps) {
  const [open, setOpen] = useState(false)
  const field = useRef<HTMLButtonElement>(null)
  const close = useCallback((restore: boolean) => {
    setOpen(false)
    if (restore) requestAnimationFrame(() => field.current?.focus())
  }, [])
  return (
    <>
      <button
        ref={field}
        type="button"
        id={id}
        className={`dp-field dp-field--${size} ${className}`.trim()}
        data-testid={testid}
        data-value={value}
        data-open={open}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        aria-label={rest['aria-label']}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span className={'dp-field__value' + (value ? '' : ' is-placeholder')}>{value ? fieldDateLabel(value) : (placeholder ?? tr('Select a date'))}</span>
        <CalendarIcon />
      </button>
      {open && (
        <DatePopup anchor={field} onClose={close} label={tr('Calendar')}>
          <Calendar
            autoFocus
            value={value}
            min={min}
            max={max}
            mode={mode}
            onEscape={() => close(true)}
            onSelect={(d) => {
              onChange(d)
              close(true)
            }}
            onClear={clearable ? () => (onChange(''), close(true)) : undefined}
          />
        </DatePopup>
      )}
    </>
  )
}

// Lucide: calendar
const CalendarIcon = () => (
  <svg className="dp-field__icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 2v4" />
    <path d="M16 2v4" />
    <rect width="18" height="18" x="3" y="4" rx="2" />
    <path d="M3 10h18" />
  </svg>
)
