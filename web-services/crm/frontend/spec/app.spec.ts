// The app spec of the crm prototype: the screens, routes, tables and mails, and how they talk. The debug panel draws it and compares it with what really happens
// (a `data-spec` of the page, the `from` of an api call, the `node` of a route or a query). Kept short: the routes are listed once, the tables once.
import type { Spec, SpecEdge, SpecNode } from './types'

const screen = (id: string, label: string, path: string, doc: string): SpecNode => ({ id: `screen.${id}`, kind: 'screen', layer: 'frontend', label, path, doc })
const route = (method: string, path: string, doc: string): SpecNode => ({ id: `route.${method} /api${path}`, kind: 'route', layer: 'api', label: `${method} ${path}`, doc })
const table = (name: string, doc: string): SpecNode => ({ id: `db.${name}`, kind: 'table', layer: 'data', label: name, doc })

const screens: SpecNode[] = [
  screen('login', 'Sign in', '/app/login', 'Email and password; a wrong pair is one neutral message.'),
  screen('signup', 'Sign up', '/app/signup', 'Name, email, password (8+) and its repeat; then "Check your email" (the link is in the fake mailer).'),
  screen('verify', 'Confirm email', '/app/verify', 'Opened from the mail link: sends the token, shows confirmed or failed.'),
  screen('forgot', 'Forgot password', '/app/forgot', 'The email; the answer is the same for every address.'),
  screen('reset', 'New password', '/app/reset', 'From the mail link: the new password and its repeat; every session of the account ends.'),
  screen('overview', 'Overview', '/app', 'Open leads, open tasks, contacts, open tickets, the leads by stage and the latest tasks.'),
  screen('leads', 'Leads', '/app/leads', 'The leads table; a lead has a stage, a score and, once closed, a reason.'),
  screen('pipeline', 'Pipeline', '/app/pipeline', 'The board of the stages; a card moves to another open stage, a deal is closed from its edit page.'),
  screen('contacts', 'Contacts', '/app/contacts', 'A thousand contacts: search, company facet, sort and pages, all on the server.'),
  screen('accounts', 'Accounts', '/app/accounts', 'Companies with the people that work there.'),
  screen('tasks', 'Tasks', '/app/tasks', 'Tasks by priority and status; a task has a timer and private reminders.'),
  screen('time-tracking', 'Time tracking', '/app/time-tracking', 'Pick a task: start and stop its timer, keep its reminders.'),
  screen('inventory', 'Products', '/app/inventory', 'The catalog: price, SKU and stock status.'),
  screen('price-books', 'Price books', '/app/price-books', 'Tiered prices and bundle discounts, with a quote calculator.'),
  screen('quotes', 'Quotes', '/app/quotes', 'Quotes with line items, a computed total and a status.'),
  screen('documents', 'Documents', '/app/documents', 'Plain text documents, optionally linked to a quote.'),
  screen('support', 'Support', '/app/support', 'Tickets with a priority and a status.'),
  screen('analytics', 'Analytics', '/app/analytics', 'Counts of the leads and the tasks.'),
  screen('automation', 'Automation', '/app/automation', 'Rules that are stored and switched on or off.'),
  screen('wiki', 'Wiki', '/app/wiki', 'Articles of the team.'),
  screen('notifications', 'Notifications', '/app/notifications', 'The mentions of one person.'),
  screen('comments', 'Comments', '/app/comments', 'The comments of one record; an @name notifies that person.'),
]

const CRUD = (path: string, what: string): SpecNode[] => [
  route('GET', path, `The ${what} list.`),
  route('POST', path, `Makes a ${what}.`),
  route('GET', `${path}/:id`, `One ${what}.`),
  route('PUT', `${path}/:id`, `Replaces the editable fields of a ${what}.`),
  route('DELETE', `${path}/:id`, `Deletes a ${what}.`),
]

const routes: SpecNode[] = [
  route('POST', '/auth/register', 'Makes an account and mails the confirmation link; the answer is the same for a taken address.'),
  route('GET', '/auth/verify/:token', 'Confirms the address of the link.'),
  route('POST', '/auth/login', 'A token for a confirmed account.'),
  route('POST', '/auth/logout', 'Ends the session.'),
  route('POST', '/auth/forgot', 'Mails a reset link (limited to 3 an hour per address).'),
  route('POST', '/auth/reset', 'Sets a new password; every session of the account ends.'),
  route('GET', '/auth/current', 'The signed-in person (loco shape).'),
  route('PUT', '/auth/preferences', 'The interface language of the account.'),
  route('GET', '/crm/me', 'The signed-in person for the cabinet: handle, roles, language.'),
  route('GET', '/crm/overview', 'The numbers of the first screen.'),
  route('GET', '/crm/stats', 'The record counts of the admin page "Workspace data".'),
  ...CRUD('/crm/leads', 'lead'),
  route('PATCH', '/crm/leads/:id', 'Moves a lead along the pipeline.'),
  route('GET', '/crm/contacts/search', 'A page of contacts: filter, facets, sort, paging.'),
  ...CRUD('/crm/contacts', 'contact'),
  ...CRUD('/crm/accounts', 'account'),
  route('POST', '/crm/accounts/:id/contacts', 'Adds a person to an account.'),
  ...CRUD('/crm/tasks', 'task'),
  route('POST', '/crm/tasks/:id/time-tracking/start', 'Starts the timer of a task (one already running is returned).'),
  route('POST', '/crm/tasks/:id/time-tracking/stop', 'Stops the running timer of a task.'),
  route('POST', '/crm/tasks/:id/reminders', 'Adds a private reminder to a task.'),
  ...CRUD('/crm/products', 'product'),
  ...CRUD('/crm/price-books', 'price book'),
  route('POST', '/crm/price-books/:id/quote', 'Prices a basket by the tiers and the bundles of the book.'),
  ...CRUD('/crm/documents/quotes', 'quote'),
  route('GET', '/crm/documents', 'The documents.'),
  ...CRUD('/crm/support', 'ticket'),
  ...CRUD('/crm/automation', 'automation rule'),
  route('POST', '/crm/automation/:id/enable', 'Switches a rule on.'),
  route('POST', '/crm/automation/:id/disable', 'Switches a rule off.'),
  route('GET', '/crm/team-hub/comments', 'The comments of one record.'),
  route('POST', '/crm/team-hub/comments', 'Writes a comment; each @name makes a notification.'),
  route('GET', '/crm/team-hub/notifications', 'The notifications of a person.'),
  route('PATCH', '/crm/team-hub/notifications/:id', 'Marks a notification read.'),
  route('GET', '/crm/team-hub/wiki', 'The wiki articles, newest first.'),
  route('GET', '/crm/analytics/pipeline', 'The leads by status.'),
  route('GET', '/crm/analytics/tasks', 'The tasks by status and by priority.'),
]

const tables: SpecNode[] = [
  'users', 'sessions', 'tokens', 'leads', 'contacts', 'accounts', 'account_contacts', 'tasks', 'time_entries', 'reminders', 'products', 'price_books', 'quotes', 'documents', 'tickets', 'rules', 'comments', 'notifications', 'articles',
].map((n) => table(n, `The ${n.replace('_', ' ')} of the prototype store.`))

const nodes: SpecNode[] = [...screens, ...routes, ...tables, { id: 'mail.confirm', kind: 'mail', layer: 'external', label: 'Confirmation mail', doc: 'The link of the sign-up.' }, { id: 'mail.reset', kind: 'mail', layer: 'external', label: 'Reset mail', doc: 'The link of the password reset.' }]

const edges: SpecEdge[] = [
  { from: 'screen.login', to: 'route.POST /api/auth/login' },
  { from: 'screen.signup', to: 'route.POST /api/auth/register' },
  { from: 'route.POST /api/auth/register', to: 'mail.confirm' },
  { from: 'screen.verify', to: 'route.GET /api/auth/verify/:token' },
  { from: 'screen.forgot', to: 'route.POST /api/auth/forgot' },
  { from: 'route.POST /api/auth/forgot', to: 'mail.reset' },
  { from: 'screen.reset', to: 'route.POST /api/auth/reset' },
  { from: 'screen.overview', to: 'route.GET /api/crm/overview' },
  { from: 'screen.leads', to: 'route.GET /api/crm/leads', label: 'list' },
  { from: 'screen.pipeline', to: 'route.PATCH /api/crm/leads/:id', label: 'move' },
  { from: 'screen.contacts', to: 'route.GET /api/crm/contacts/search' },
  { from: 'screen.tasks', to: 'route.GET /api/crm/tasks' },
  { from: 'screen.time-tracking', to: 'route.POST /api/crm/tasks/:id/time-tracking/start' },
  { from: 'screen.price-books', to: 'route.POST /api/crm/price-books/:id/quote' },
  { from: 'screen.comments', to: 'route.POST /api/crm/team-hub/comments' },
  { from: 'route.GET /api/crm/leads', to: 'db.leads' },
  { from: 'route.GET /api/crm/contacts/search', to: 'db.contacts' },
  { from: 'route.GET /api/crm/tasks', to: 'db.tasks' },
  { from: 'route.POST /api/crm/team-hub/comments', to: 'db.comments' },
  { from: 'route.POST /api/crm/team-hub/comments', to: 'db.notifications' },
]

export const spec: Spec = {
  name: 'AnvilCode CRM',
  version: '1',
  nodes,
  edges,
  scenarios: [
    {
      id: 'sign-in',
      name: 'Sign in as the demo user',
      doc: 'The demo account opens the overview.',
      steps: [
        { label: 'submit the sign in form', match: { node: 'route.POST /api/auth/login', status: 200 } },
        { label: 'the person is loaded', match: { node: 'route.GET /api/crm/me', status: 200 } },
        { label: 'the overview', match: { node: 'route.GET /api/crm/overview', status: 200 } },
      ],
    },
    {
      id: 'mention',
      name: 'A comment notifies the person it mentions',
      doc: 'Write a comment with an @name: the person finds a notification.',
      steps: [
        { label: 'write the comment', match: { node: 'route.POST /api/crm/team-hub/comments', status: 201 } },
        { label: 'the notifications of the person', match: { node: 'route.GET /api/crm/team-hub/notifications', status: 200 } },
      ],
    },
  ],
}
