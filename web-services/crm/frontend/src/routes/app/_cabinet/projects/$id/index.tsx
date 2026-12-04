import { createFileRoute } from '@tanstack/react-router'
import { isRoadmapView, ProjectRoadmap, type RoadmapView } from '../../../../../modules/projects/Roadmap'

// ?view=<filter> picks a filter of the roadmap
export const Route = createFileRoute('/app/_cabinet/projects/$id/')({
  validateSearch: (s: Record<string, unknown>): { view?: RoadmapView } => (isRoadmapView(s.view) ? { view: s.view } : {}),
  component: function Page() {
    return <ProjectRoadmap id={Route.useParams().id} view={Route.useSearch().view ?? 'all'} />
  },
})
