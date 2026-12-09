# invoices: invoices and payments

A module for any kind of business that bills its customers (an agency, a bakery that supplies cafes, a consultant). Two halves: `server` (crate
`anvilcrm-invoices`, routes at `/api/invoices`) and `web` (`@anvilcrm/invoices`, the section "Invoices"). It depends on `anvilcrm-sdk` / `@anvilcrm/web-sdk` only.

## The life of an invoice

1. **Draft**: a customer (name and e-mail), a currency, a date and a due date (14 days by default), lines (description, quantity, price) and a note. It
   gets the next number of the workspace at once (`INV-0001`, numbers are never reused). A draft can be changed or deleted.
2. **Sent**: "Mark as sent" fixes the lines. The person sends it: the invoice page prints only the invoice, so "Print or save as PDF" gives a clean PDF.
3. **Paid**: payments are recorded as they come (part payments are fine, never more than is owed); the one that covers the rest makes the invoice paid.
   A payment recorded by mistake can be taken back (a paid invoice becomes sent again).
4. **Void**: the owner voids a sent invoice that has no payments; its number stays.

A sent invoice is **overdue** when its due date has passed. Money is kept in minor units (`*_minor`, cents) with the currency on every invoice; sums of
different currencies are never added (the summary is per currency, the main one in the tiles).

## Pages

- **Invoices** (`/app/invoices`): owed to you, overdue, paid this month, drafts; filters (overdue, awaiting payment, drafts, paid, void) and a search by
  customer or number. Overdue first, the longest overdue first.
- **New invoice** (`/app/invoices/new`, also `?customer=...&email=...&link_kind=...&link_id=...` from another module; "Linked to" picks any record of the
  registry and fills the customer with its name) and **Edit** (drafts; the link stays).
- **An invoice** (`/app/invoices/$id`): the printable invoice (from the workspace, to the customer), the actions, the payment form, the payments.
- **Dashboard widget** "Overdue invoices".
- **On a customer's page** (a company, a person, an agency client or project): an Invoices tab, a card with what it owes, is overdue with and has paid,
  and a "New invoice" button (the form opens linked to it, the customer filled).

## Contract

| part | here |
| --- | --- |
| permissions | `invoices.read`, `invoices.write` (owner and admin by default: money is not for every member), `invoices.void` (owner) |
| routes | `GET /` (filters `status=draft|sent|paid|void|open|overdue`, `link_kind`, `link_id`, `q`), `GET /summary`, `POST /`, `GET /{id}`, `PUT /{id}` (draft), `DELETE /{id}` (draft), `POST /{id}/send`, `POST /{id}/payments`, `DELETE /{id}/payments/{payment}`, `POST /{id}/void` |
| events out | `invoices.created`, `invoices.sent`, `invoices.payment`, `invoices.paid`, `invoices.voided` |
| events in | `agency.project.created`: a draft for the 30 % advance of the project's budget to its company, linked to the project |
| demo data | 6 invoices of a bakery in a demo workspace; `insert_invoice` for a seed (the lab's "Web agency": advance, interim and final invoices of every project) |

## Next

Sending by e-mail from the CRM (a PDF made on the server, like the reports module), the workspace's requisites on the invoice (address, tax number, bank
details) and taxes per line, recurring invoices (a monthly retainer), reminders before and after the due date, a public link for the customer to see
(and pay) the invoice, payments from a bank statement import, credit notes.
