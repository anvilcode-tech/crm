# Deals

The sales pipeline of a workspace, for any kind of business. Server: `server/` (`anvilcrm-deals`), UI: `web/` (`@anvilcrm/deals`). It needs only the
core (the star rule of [docs/modules.md](../../docs/modules.md)): its foreign keys go to `workspaces`, `users`, `contacts_companies` and `contacts`.

| Part | Here |
| --- | --- |
| tables | `deal_stages` (the open stages of a workspace: name, order, probability), `deals` (title, company, person, stage, status open / won / lost, value, owner, expected date, source, note, lost reason) |
| permissions | `deals.read`, `deals.write` (every role); `deals.delete`, `deals.settings` (owner, admin) |
| API (`/api/deals`) | `GET /` (`status` open / won / lost / all, `q`, `company_id`, `person_id`, `owner_id`), `GET /summary`, `POST /`, `GET|PUT|DELETE /{id}`, `POST /{id}/won`, `POST /{id}/lost` (`reason`), `POST /{id}/reopen`, `GET|PUT /stages` (the whole list in order; a stage with open deals cannot be removed) |
| record kind | `deals.deal` (`/app/deals/{id}`, subtitle: the company) |
| events out | `deals.created`, `deals.stage.changed`, `deals.won`, `deals.lost`, `deals.deleted` (`id`, `name`, `company_id`, `person_id`, `value_minor`, `owner_id`) |
| UI | section Deals: Pipeline (`/app/deals`: the numbers and a board by stage), All deals (`/app/deals/list`), one deal (`/app/deals/$id`, with the record tabs of other modules); a Deals tab on companies and people; the widget "Pipeline"; Settings > Deal stages (`/app/settings/deal-stages`) |
| demo data | the default stages (New 10 %, Qualified 25 %, Proposal 50 %, Negotiation 75 %) and eight deals; `seed_demo` with `SHOP_DEALS` or `AGENCY_DEALS` |

Works with: tasks (a call-back task for every new deal). Planned: the agency's leads become deals and `deals.won` offers a project (step 7 of the plan).
