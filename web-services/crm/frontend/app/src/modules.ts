/**
 * The module UIs of this build: the one place to add or remove one (except `contacts`, a part of the core). A third-party module is a package (`pnpm add jsr:@vendor/deals`) and one line here;
 * its backend half goes into the binary (`backend/app`). A UI whose backend module is not in the running build is hidden by itself.
 */
import notes from '@anvilcrm/notes'
import reports from '@anvilcrm/reports'
import agency from '@anvilcrm/agency'
import deals from '@anvilcrm/deals'
import invoices from '@anvilcrm/invoices'
import tasks from '@anvilcrm/tasks'
import type { AnvilModule } from '@anvilcrm/web-sdk'
import contacts from './contacts/index.tsx' // the people and companies of the core: always here, like the backend part

export const modules: AnvilModule[] = [agency, deals, tasks, invoices, contacts, notes, reports]
