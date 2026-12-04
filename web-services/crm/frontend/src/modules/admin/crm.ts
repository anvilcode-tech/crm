// What crm adds to the shared admin (`packages/jsr/admin`): one menu group, "AnvilCode CRM" > "Organizations": the support view of every client (organizations, their workspaces,
// members, invitations and how many records each workspace holds). The pages are route files (src/routes/app/admin/organizations/). Imported once for its side effect (by __root.tsx).
import { defineAdminExtension } from '@lab/admin'

defineAdminExtension({
  name: 'crm',
  nav: [{ label: 'AnvilCode CRM', icon: 'activity', items: [{ label: 'Organizations', href: '/app/admin/organizations' }] }],
})
