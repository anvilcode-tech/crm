// What crm adds to the shared admin (`packages/jsr/admin`): one menu group, "AnvilCode CRM" > "Workspace data" (how many records every collection holds).
// The page is a route file (src/routes/app/admin/workspace.tsx). Imported once for its side effect (by __root.tsx).
import { defineAdminExtension } from '@lab/admin'

defineAdminExtension({
  name: 'crm',
  nav: [{ label: 'AnvilCode CRM', icon: 'activity', items: [{ label: 'Workspace data', href: '/app/admin/workspace' }] }],
})
