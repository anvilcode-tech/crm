// The sales pipeline (legacy: pages/pipeline.rs): six columns, a card per lead with a select to move it to another open stage; a deal is closed (Won, Lost) from its edit page, with a reason.
import { Link } from '@tanstack/react-router'
import { Building2, TrendingUp } from 'lucide-react'
import { LEAD_MOVE_TARGETS, LEAD_STAGES, type Lead } from '../../../shared/schemas'
import { toastOk } from '../../components/ui/toast'
import { Badge, LinkButton, Loading, LoadError, PageHeader } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'

export function Pipeline() {
  const leads = useCrm<Lead[]>('/leads')
  const move = useAct(({ lead, stage }: { lead: Lead; stage: string }) => crm<Lead>('PATCH', `/leads/${lead.id}`, { status: stage, qualification_score: lead.qualification_score, outcome_reason: null }), {
    fail: 'Could not move the lead',
    done: (_r, { lead, stage }) => toastOk(tr('Moved {name} to {stage}', { name: lead.name, stage: tr(stage) })),
  })
  return (
    <>
      <PageHeader title={tr('Pipeline')} description={tr('Move leads between stages. Close a deal from its edit page.')}>
        <LinkButton to="/app/leads">{tr('All leads')}</LinkButton>
        <LinkButton to="/app/leads/new" variant="default">{tr('New lead')}</LinkButton>
      </PageHeader>
      {leads.isPending ? (
        <Loading what="leads" />
      ) : leads.error ? (
        <LoadError error={leads.error} />
      ) : (
        <div className="pipeline-board" aria-label={tr('Lead sales pipeline')} data-testid="pipeline-board">
          {LEAD_STAGES.map((stage) => {
            const cards = leads.data.filter((l) => l.status === stage)
            return (
              <section key={stage} className="pipeline-column" aria-label={tr('{stage} leads', { stage: tr(stage) })} data-testid={`column-${stage}`}>
                <header className="pipeline-column-head">
                  <h2>{tr(stage)}</h2>
                  <Badge data-testid="column-count">{cards.length}</Badge>
                </header>
                <div className="pipeline-cards">
                  {cards.length === 0 ? (
                    <p className="pipeline-empty">{tr('No leads')}</p>
                  ) : (
                    cards.map((l) => {
                      const closed = l.status === 'Won' || l.status === 'Lost'
                      return (
                        <article key={l.id} className="pipeline-card" data-testid="pipeline-card" data-id={l.id}>
                          <div className="pipeline-card-top">
                            <Link to="/app/leads/$id" params={{ id: l.id }} className="pipeline-card-name ui-resource-link">{l.name}</Link>
                            <span className="pipeline-score" title={tr('Qualification score')}><TrendingUp size={12} />{l.qualification_score}</span>
                          </div>
                          <p className="pipeline-card-company"><Building2 size={14} />{l.company}</p>
                          <a className="pipeline-card-email" href={`mailto:${l.email}`}>{l.email}</a>
                          {l.outcome_reason && <p className="pipeline-card-reason">{l.outcome_reason}</p>}
                          <div className="pipeline-card-actions">
                            {!closed && (
                              <select className="ui-select-control pipeline-move" data-testid="move-select" aria-label={tr('Move {name} to another stage', { name: l.name })} value={l.status} onChange={(e) => e.target.value !== l.status && move.run({ lead: l, stage: e.target.value })}>
                                {LEAD_MOVE_TARGETS.map((t) => <option key={t} value={t}>{tr(t)}</option>)}
                              </select>
                            )}
                            <Link to="/app/leads/$id/edit" params={{ id: l.id }} className="ui-button ui-button-ghost ui-button-xs" data-testid="close-deal">{closed ? tr('Edit') : tr('Close deal')}</Link>
                          </div>
                        </article>
                      )
                    })
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}
