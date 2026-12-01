import { createFileRoute } from '@tanstack/react-router'
import { CabinetShell } from '../../components/common/Shell'
import { needLogin } from '../../core/auth/guard'

// the frame of every page of the cabinet; a visitor without a session goes to the sign-in page
export const Route = createFileRoute('/app/_cabinet')({
  beforeLoad: needLogin,
  component: CabinetShell,
})
