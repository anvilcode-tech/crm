import { createFileRoute } from '@tanstack/react-router'
import { ArticleNew } from '../../../../modules/wiki/Wiki'

export const Route = createFileRoute('/app/_cabinet/wiki/new')({ component: ArticleNew })
