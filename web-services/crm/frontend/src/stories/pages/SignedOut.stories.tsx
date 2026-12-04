// The pages of a person who is not signed in: sign in, sign up, the forgotten password and its reset, and the check of an e-mail address (the public demo entry, /app/demo, only switches a tab to the demo, so it has no story).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage } from './demo'

const meta: Meta = { title: 'Pages / Signed out', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Login: S = { name: 'Sign in', render: () => <AppPage path="/app/login" as={null} /> }
export const Signup: S = { name: 'Sign up', render: () => <AppPage path="/app/signup" as={null} /> }
export const Forgot: S = { name: 'Forgot the password', render: () => <AppPage path="/app/forgot" as={null} /> }
export const Reset: S = { name: 'Reset the password', render: () => <AppPage path="/app/reset?token=demo" as={null} /> }
export const Verify: S = { name: 'Verify the e-mail', render: () => <AppPage path="/app/verify?token=demo" as={null} /> }
