import { redirect } from '@tanstack/react-router'
import { getToken } from '../api'

/** `beforeLoad` of every page of the cabinet: a visitor without a session goes to the sign-in page. */
export const needLogin = () => {
  if (!getToken()) throw redirect({ to: '/app/login' })
}
