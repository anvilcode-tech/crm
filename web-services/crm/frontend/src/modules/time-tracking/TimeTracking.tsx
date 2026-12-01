// Time tracking (legacy: pages/time_tracking.rs): pick a task, run its timer, review the entries, keep private reminders. The running entry ticks every second.
import { useEffect, useState } from 'react'
import { Timer } from 'lucide-react'
import type { Reminder, Task, TimeEntry } from '../../../shared/schemas'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { Button, Card, CardContent, CardHeader, EmptyState, Field, Input, LinkButton, LoadError, Loading, PageHeader, Select } from '../../components/ui/kit'

/** `1h 5m`, `3m 20s`, `45s`. */
export function durationLabel(total: number): string {
  const s = Math.max(0, Math.floor(total))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${r}s` : `${r}s`
}

export function TimeTracking() {
  const tasks = useCrm<Task[]>('/tasks')
  const [picked, setPicked] = useState('')
  const taskId = picked || tasks.data?.[0]?.id || ''
  const entries = useCrm<TimeEntry[]>(`/tasks/${taskId}/time-tracking`, undefined, { enabled: !!taskId })
  const reminders = useCrm<Reminder[]>(`/tasks/${taskId}/reminders`, undefined, { enabled: !!taskId })
  const [message, setMessage] = useState('')

  const start = useAct(() => crm<TimeEntry>('POST', `/tasks/${taskId}/time-tracking/start`), { ok: 'Timer started', fail: 'Could not start the timer' })
  const stop = useAct(() => crm<TimeEntry>('POST', `/tasks/${taskId}/time-tracking/stop`), { ok: 'Timer stopped', fail: 'Could not stop the timer' })
  const add = useAct((m: string) => crm<Reminder>('POST', `/tasks/${taskId}/reminders`, { message: m }), { ok: 'Reminder added', fail: 'Could not add the reminder', done: () => setMessage('') })
  const dismiss = useAct((rid: string) => crm<Reminder>('POST', `/tasks/${taskId}/reminders/${rid}/dismiss`), { ok: 'Reminder dismissed', fail: 'Could not dismiss the reminder' })
  const busy = start.pending || stop.pending || add.pending || dismiss.pending

  // the running entry counts up on this clock: the server's duration is as of the moment it answered
  const running = entries.data?.some((e) => e.stopped_at == null)
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(t)
  }, [running])
  const shown = (e: TimeEntry) => (e.stopped_at == null ? Math.max(e.duration_seconds, now - e.started_at) : e.duration_seconds)

  return (
    <>
      <PageHeader title={tr('Time tracking')} description={tr('Track focused work and keep internal task reminders in one place.')}>
        <LinkButton to="/app/tasks">{tr('Tasks')}</LinkButton>
      </PageHeader>
      <div className="stack">
        <Card>
          <CardHeader title={tr('Choose a task')} description={tr('Timers and reminders are saved against the selected task.')} />
          <div className="ui-card-content">
            {tasks.isPending && <Loading what="tasks" />}
            {tasks.error && <LoadError error={tasks.error} />}
            {tasks.data && tasks.data.length === 0 && <EmptyState title={tr('No tasks yet')} description={tr('Create a task before tracking time.')} />}
            {tasks.data && tasks.data.length > 0 && (
              <Field label={tr('Task')} id="tracked-task">
                <Select id="tracked-task" data-testid="tracked-task" value={taskId} onChange={(e) => setPicked(e.target.value)} options={tasks.data.map((t) => ({ value: t.id, label: t.title }))} />
              </Field>
            )}
          </div>
        </Card>
        {taskId && (
          <div className="time-grid">
            <Card data-testid="time-entries">
              <CardHeader
                title={tr('Time entries')}
                description={tr('Start a timer or review recorded work.')}
                action={
                  <div className="ui-page-actions">
                    <Button variant="outline" size="sm" aria-label={tr('Refresh time entries')} data-testid="entries-refresh" onClick={() => void entries.refetch()}><Timer size={14} />{tr('Refresh')}</Button>
                    <Button size="sm" disabled={busy} data-testid="timer-start" onClick={() => start.run(undefined)}>{tr('Start timer')}</Button>
                    <Button variant="outline" size="sm" disabled={busy} data-testid="timer-stop" onClick={() => stop.run(undefined)}>{tr('Stop timer')}</Button>
                  </div>
                }
              />
              <CardContent>
                <div aria-live="polite">
                  {entries.isPending && <Loading what="time entries" />}
                  {entries.error && <LoadError error={entries.error} />}
                  {entries.data && entries.data.length === 0 && <p className="muted" data-testid="no-entries">{tr('No time recorded for this task yet.')}</p>}
                  {entries.data && entries.data.length > 0 && (
                    <ul className="time-list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                      {[...entries.data].reverse().map((e) => {
                        const live = e.stopped_at == null
                        return (
                          <li key={e.id} className="time-entry" data-testid="entry" data-running={live}>
                            <div>
                              <strong data-testid="entry-duration">{durationLabel(shown(e))}</strong>
                              <small>{live ? tr('Active work session') : tr('Recorded work session')}</small>
                            </div>
                            {live ? <span className="ui-badge ui-badge-success" data-testid="entry-state"><Timer size={12} />{tr('Running')}</span> : <span className="ui-badge ui-badge-secondary" data-testid="entry-state">{tr('Completed')}</span>}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
            <Card data-testid="reminders">
              <CardHeader title={tr('Internal reminders')} description={tr('Private to this workspace; dismiss them when handled.')} />
              <CardContent>
                <form className="inline-form" style={{ marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); if (message.trim()) add.run(message.trim()) }}>
                  <label className="ui-sr-only" htmlFor="internal-reminder-message">{tr('Reminder')}</label>
                  <Input id="internal-reminder-message" data-testid="reminder-message" placeholder={tr('e.g. Follow up after the review')} value={message} onChange={(e) => setMessage(e.target.value)} />
                  <Button type="submit" disabled={busy || !message.trim()} data-testid="reminder-add">{tr('Add')}</Button>
                </form>
                <div aria-live="polite">
                  {reminders.isPending && <Loading what="reminders" />}
                  {reminders.error && <LoadError error={reminders.error} />}
                  {reminders.data && reminders.data.length === 0 && <p className="muted" data-testid="no-reminders">{tr('No active reminders for this task.')}</p>}
                  {reminders.data && reminders.data.length > 0 && (
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                      {reminders.data.map((r) => (
                        <li key={r.id} className="reminder-row" data-testid="reminder">
                          <div>
                            <strong>{r.message}</strong>
                            <small>{tr('Internal reminder')}</small>
                          </div>
                          <Button variant="ghost" size="sm" disabled={busy} data-testid="reminder-dismiss" onClick={() => dismiss.run(r.id)}>{tr('Dismiss')}</Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </>
  )
}
