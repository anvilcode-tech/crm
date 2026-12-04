import { createFileRoute } from '@tanstack/react-router'
import { FeaturePage } from '../../../../../modules/projects/Roadmap'

// ?feature=<id> edits a feature of the roadmap, without it the page adds one. The id is a number in the address of the real backend: the router reads it as one.
export const Route = createFileRoute('/app/_cabinet/projects/$id/feature')({
  validateSearch: (s: Record<string, unknown>): { feature?: string } => (s.feature ? { feature: String(s.feature) } : {}),
  component: function Page() {
    const { feature } = Route.useSearch()
    return <FeaturePage key={feature ?? 'new'} id={Route.useParams().id} featureId={feature} />
  },
})
