import { createFileRoute } from '@tanstack/react-router'
import { DataPage } from '../../../modules/data/Data'

export const Route = createFileRoute('/app/_cabinet/data')({ component: DataPage })
