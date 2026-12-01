import { createFileRoute } from '@tanstack/react-router'
import { Demo } from '../../modules/demo/Demo'

export const Route = createFileRoute('/app/demo')({
  component: Demo,
})
