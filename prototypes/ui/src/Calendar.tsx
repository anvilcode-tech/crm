// Calendar: the month grid of the ui-kit standard (Monday first). Three views: the days of a month, the 12 months of a year, 12 years.
// The roles are the grid pattern: the month is a `grid` with `row`s of `gridcell`s (`aria-selected`, `aria-current="date"` for today).
// Keyboard (in the grid): arrows move by a day / a week, PageUp / PageDown by a month (Shift: a year), Home / End to the Monday / Sunday of the
// week, Enter or Space selects, Escape is handed to `onEscape`. Only the day of the cursor is a tab stop (roving tabindex).
import { useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from 'react'
import { tr } from './host'
import { addDays, monthShortName, monthYearTitle, fullDateLabel, parseYmd, today, weekdayName, weekStart, ymd } from './date'

export type CalendarMode = 'day' | 'week' | 'month'
type View = 'days' | 'months' | 'years'

export interface CalendarProps {
  /** the selected day, YYYY-MM-DD, or '' */
  value: string
  onSelect: (day: string) => void
  min?: string
  max?: string
  /** more days that cannot be chosen */
  isDisabled?: (day: string) => boolean
  /** day: one day is selected; week: its whole week is marked (the date navigator); month: the months of a year are chosen, not days */
  mode?: CalendarMode
  /** move the focus into the grid when it appears (a popup) */
  autoFocus?: boolean
  onEscape?: () => void
  /** a "Clear" button in the footer (an optional date) */
  onClear?: () => void
}

const daysIn = (y: number, m0: number) => new Date(y, m0 + 1, 0).getDate()
/** The same day of another month, cut to the length of that month (Jan 31 + 1 month = Feb 28). */
const shiftMonths = (s: string, n: number) => {
  const d = parseYmd(s)
  const total = d.getFullYear() * 12 + d.getMonth() + n
  const y = Math.floor(total / 12)
  const m = ((total % 12) + 12) % 12
  return ymd(new Date(y, m, Math.min(d.getDate(), daysIn(y, m))))
}
const clamp = (s: string, min?: string, max?: string) => (min && s < min ? min : max && s > max ? max : s)

const Icon = ({ d, children }: { d?: string; children?: React.ReactNode }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d ? <path d={d} /> : children}
  </svg>
)
// Lucide: chevron-left, chevron-right, chevron-down
export const ChevronLeft = () => <Icon d="m15 18-6-6 6-6" />
export const ChevronRight = () => <Icon d="m9 18 6-6-6-6" />
export const ChevronDown = () => <Icon d="m6 9 6 6 6-6" />

export function Calendar({ value, onSelect, min, max, isDisabled, mode = 'day', autoFocus, onEscape, onClear }: CalendarProps) {
  const now = today()
  const [cursor, setCursor] = useState(() => clamp(value || now, min, max))
  const [view, setView] = useState<View>(mode === 'month' ? 'months' : 'days')
  const focusGrid = useRef(!!autoFocus)
  const root = useRef<HTMLDivElement>(null)
  const cur = parseYmd(cursor)
  const off = (s: string) => (min !== undefined && s < min) || (max !== undefined && s > max) || !!isDisabled?.(s)

  // after a keyboard move or a switch of the view the focus follows the cursor
  useEffect(() => {
    if (!focusGrid.current) return
    focusGrid.current = false
    root.current?.querySelector<HTMLElement>('.dp-cell[tabindex="0"]')?.focus()
  })

  const move = (next: string) => {
    focusGrid.current = true
    setCursor(clamp(next, min, max))
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      onEscape?.()
      return
    }
    if (view !== 'days') return
    const step: Record<string, string | undefined> = {
      ArrowLeft: addDays(cursor, -1),
      ArrowRight: addDays(cursor, 1),
      ArrowUp: addDays(cursor, -7),
      ArrowDown: addDays(cursor, 7),
      PageUp: shiftMonths(cursor, e.shiftKey ? -12 : -1),
      PageDown: shiftMonths(cursor, e.shiftKey ? 12 : 1),
      Home: weekStart(cursor),
      End: addDays(weekStart(cursor), 6),
    }
    const to = step[e.key]
    if (to) {
      e.preventDefault()
      e.stopPropagation()
      move(to)
    } else if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).getAttribute('role') === 'gridcell') {
      e.preventDefault()
      e.stopPropagation()
      if (!off(cursor)) onSelect(cursor)
    }
  }

  // ---- the header: previous, the title (opens the chooser), next
  const y = cur.getFullYear()
  const yearBlock = y - 5 // the years view shows year-5 .. year+6
  const title = view === 'days' ? monthYearTitle(y, cur.getMonth()) : view === 'months' ? String(y) : `${yearBlock} – ${yearBlock + 11}`
  const prevLabel = view === 'days' ? tr('Previous month') : view === 'months' ? tr('Previous year') : tr('Previous years')
  const nextLabel = view === 'days' ? tr('Next month') : view === 'months' ? tr('Next year') : tr('Next years')
  const stepBy = (dir: number) => setCursor(clamp(shiftMonths(cursor, view === 'days' ? dir : view === 'months' ? dir * 12 : dir * 144), min, max))
  const prevOff = !!min && (view === 'days' ? ymd(new Date(y, cur.getMonth(), 1)) <= min : view === 'months' ? `${y}-01-01` <= min : `${yearBlock}-01-01` <= min)
  const nextOff = !!max && (view === 'days' ? ymd(new Date(y, cur.getMonth() + 1, 1)) > max : view === 'months' ? `${y + 1}-01-01` > max : `${yearBlock + 12}-01-01` > max)

  // a horizontal swipe over the calendar flips to the next (swipe left) or previous (swipe right) month, year or block of years, like the arrows (the buttons stay; a vertical
  // move is a scroll and does nothing); a finger that moves 40 px or more, mostly sideways
  const finger = useRef<{ x: number; y: number } | null>(null)
  const swipeDown = (e: TouchEvent) => {
    const t = e.touches[0]
    finger.current = t && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null
  }
  const swipeUp = (e: TouchEvent) => {
    const from = finger.current
    const t = e.changedTouches[0]
    finger.current = null
    if (!from || !t) return
    const dx = t.clientX - from.x
    const dy = t.clientY - from.y
    if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy) * 1.5) return
    const dir = dx < 0 ? 1 : -1
    if (dir < 0 ? !prevOff : !nextOff) stepBy(dir)
  }

  const monthsOff = (m0: number, yr: number) => (!!min && ymd(new Date(yr, m0 + 1, 0)) < min) || (!!max && ymd(new Date(yr, m0, 1)) > max)
  const pickMonth = (yr: number, m0: number) => {
    const next = ymd(new Date(yr, m0, Math.min(cur.getDate(), daysIn(yr, m0))))
    if (mode === 'month') return onSelect(next)
    setCursor(clamp(next, min, max))
    setView('days')
    focusGrid.current = true
  }
  const pickYear = (yr: number) => {
    setCursor(ymd(new Date(yr, cur.getMonth(), Math.min(cur.getDate(), daysIn(yr, cur.getMonth())))))
    setView('months')
    focusGrid.current = true
  }

  const selMonth = value ? value.slice(0, 7) : ''
  const first = new Date(y, cur.getMonth(), 1)
  const gridStart = weekStart(ymd(first))
  const inWeek = (s: string) => mode === 'week' && !!value && weekStart(value) === weekStart(s)

  return (
    <div className="dp-cal" ref={root} onKeyDown={key} onTouchStart={swipeDown} onTouchEnd={swipeUp} onTouchCancel={() => (finger.current = null)} data-testid="date-calendar" data-view={view}>
      <div className="dp-cal__head">
        <button type="button" className="dp-icon-btn" aria-label={prevLabel} data-testid="date-prev-month" disabled={prevOff} onClick={() => stepBy(-1)}>
          <ChevronLeft />
        </button>
        <button
          type="button"
          className="dp-cal__title"
          data-testid="date-title"
          aria-label={`${title}. ${tr('Choose month and year')}`}
          aria-expanded={view !== 'days'}
          onClick={() => setView(view === 'days' ? 'months' : view === 'months' ? 'years' : 'days')}
        >
          <span>{title}</span>
          <ChevronDown />
        </button>
        <button type="button" className="dp-icon-btn" aria-label={nextLabel} data-testid="date-next-month" disabled={nextOff} onClick={() => stepBy(1)}>
          <ChevronRight />
        </button>
      </div>

      {view === 'days' && (
        <div className="dp-grid" role="grid" aria-label={monthYearTitle(y, cur.getMonth())}>
          <div className="dp-grid__row" role="row">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} className="dp-grid__weekday" role="columnheader" aria-label={fullDateLabel(addDays(gridStart, i)).split(',')[0]}>
                {weekdayName(i)}
              </span>
            ))}
          </div>
          {Array.from({ length: 6 }, (_, r) => (
            <div key={r} className="dp-grid__row" role="row">
              {Array.from({ length: 7 }, (_, c) => {
                const day = addDays(gridStart, r * 7 + c)
                const d = parseYmd(day)
                const sel = mode === 'day' && day === value
                const wk = inWeek(day)
                const cls = ['dp-cell', 'dp-day', sel && 'is-selected', wk && 'is-in-week', wk && c === 0 && 'is-week-start', wk && c === 6 && 'is-week-end', day === now && 'is-today', d.getMonth() !== cur.getMonth() && 'is-muted', off(day) && 'is-disabled', day === value && mode === 'week' && 'is-selected']
                return (
                  <div
                    key={day}
                    role="gridcell"
                    className={cls.filter(Boolean).join(' ')}
                    data-testid={`date-day-${day}`}
                    aria-label={fullDateLabel(day)}
                    aria-selected={sel || (mode === 'week' && day === value)}
                    aria-current={day === now ? 'date' : undefined}
                    aria-disabled={off(day) || undefined}
                    tabIndex={day === cursor ? 0 : -1}
                    onClick={() => {
                      setCursor(day)
                      if (!off(day)) onSelect(day)
                    }}
                  >
                    {d.getDate()}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}

      {view === 'months' && (
        <div className="dp-pick" role="grid" aria-label={String(y)}>
          {Array.from({ length: 4 }, (_, r) => (
            <div key={r} className="dp-pick__row" role="row">
              {Array.from({ length: 3 }, (_, c) => {
                const m0 = r * 3 + c
                const isSel = selMonth === `${y}-${String(m0 + 1).padStart(2, '0')}`
                const isNow = now.slice(0, 7) === `${y}-${String(m0 + 1).padStart(2, '0')}`
                const dis = monthsOff(m0, y)
                return (
                  <button key={m0} type="button" role="gridcell" className={['dp-cell', 'dp-pick__item', isSel && 'is-selected', isNow && 'is-today', dis && 'is-disabled'].filter(Boolean).join(' ')} data-testid={`date-month-${y}-${String(m0 + 1).padStart(2, '0')}`} aria-selected={isSel} aria-current={isNow ? 'date' : undefined} disabled={dis} tabIndex={m0 === cur.getMonth() ? 0 : -1} onClick={() => pickMonth(y, m0)}>
                    {monthShortName(m0)}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}

      {view === 'years' && (
        <div className="dp-pick" role="grid" aria-label={tr('Choose a year')}>
          {Array.from({ length: 4 }, (_, r) => (
            <div key={r} className="dp-pick__row" role="row">
              {Array.from({ length: 3 }, (_, c) => {
                const yr = yearBlock + r * 3 + c
                const isSel = value.slice(0, 4) === String(yr)
                const isNow = now.slice(0, 4) === String(yr)
                const dis = (!!min && `${yr}-12-31` < min) || (!!max && `${yr}-01-01` > max)
                return (
                  <button key={yr} type="button" role="gridcell" className={['dp-cell', 'dp-pick__item', isSel && 'is-selected', isNow && 'is-today', dis && 'is-disabled'].filter(Boolean).join(' ')} data-testid={`date-year-${yr}`} aria-selected={isSel} aria-current={isNow ? 'date' : undefined} disabled={dis} tabIndex={yr === y ? 0 : -1} onClick={() => pickYear(yr)}>
                    {yr}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}

      <div className="dp-cal__foot">
        <button type="button" className="dp-text-btn" data-testid="date-today" disabled={off(now)} onClick={() => onSelect(now)}>
          {tr('Today')}
        </button>
        {onClear && value && (
          <button type="button" className="dp-text-btn dp-text-btn--muted" data-testid="date-clear" onClick={onClear}>
            {tr('Clear')}
          </button>
        )}
      </div>
    </div>
  )
}
