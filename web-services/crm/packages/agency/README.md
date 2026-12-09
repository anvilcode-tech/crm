# Agency: AnvilCRM for a web development studio

The package `agency` (`server/` = the crate `anvilcrm-agency`, `web/` = `@anvilcrm/agency`) runs the development projects of a studio in one workspace: the
projects of the clients, done by a team through the studio's own stages, and the director's view of all of them. The example agency and its needs are in
[`docs/crm-example.md`](../../docs/crm-example.md).

Since step 7 of [docs/modules.md](../../docs/modules.md) the agency keeps only what makes an agency an agency. The rest comes from the core and other modules:

| Thing | Where it lives |
| --- | --- |
| clients | companies of the core (`contacts_companies`; a project has `company_id`, a foreign key the star rule allows) |
| teams, positions | the core (Members > Teams, Positions); a project has `team_id` |
| leads, the pipeline, won / lost | the `deals` module; a won deal starts a project (`deal_id`, a loose link) |
| tasks, invoices | the `tasks` and `invoices` modules, through events and the tabs of a record |
| projects, their stages, the stage template | **here** |

## What is built

| Part | Where |
| --- | --- |
| tables | `agency_projects` (company, team, manager, kind, budget, dates, deal), `agency_stage_template` (per workspace: name, order, the position that owns it, a weight of time, optional), `agency_stages` (the copy of the template in every project, with owner and dates); migrations `0001_agency.sql`, `0002_core_companies_stages.sql` |
| permissions | `agency.read` (every role), `agency.manage` (owner, admin: projects, stages, the template) |
| record kinds | `agency.project` (`/app/agency/projects/{id}`), `agency.stage` (`/app/agency/stages/{id}`: opens the project at the stage) |
| the director's view | `GET /api/agency/overview`: tiles (projects in work, late, budget in work, clients), the projects by stage in the template's order, the projects in work and the late ones per team |
| projects | `GET /projects` (late first, then by due date; filters `company`, `team`, `manager`, `stage` (a name or `done`), `late`, `deal`), `GET /projects/{id}` with its stages and the members of its team, `POST /projects` (a company, a team, a manager, a won deal), `PUT /projects/{id}` (name, kind, budget, manager, team) |
| stages | `GET /stages/{id}`, `PUT /stages/{id}` (`done` true marks it and every earlier one done, false reopens it and every later one; `due_on`; `set_owner` with `owner_id` picks a person, `null` goes back to the team) |
| the template | `GET /template` (a workspace without one gets the default), `PUT /template` (the whole list in order: 1 to 12 stages, unique names, weight 1 to 12, at least one not optional). Projects keep the stages they were made with |
| people for the pickers | `GET /people`: the members of the workspace with their positions |
| events out | `agency.project.created` {id, name, company_id, manager_id, team_id, budget_minor, deal_id}: tasks makes a kick-off task for the manager, invoices a draft for the 30 % advance to the company; `agency.stage.started` {id, name, project_id, stage, owner_id, due_on} (the first stage of a new project, then the next one when a stage is done): tasks makes a task for the stage's owner, due on the stage's date; `agency.stage.done` {id, project_id, stage} |
| counters | `agency_projects` (reports) |
| demo data | the example studio: 10 client companies (made in the core when missing) with 5 projects each at every stage (a quarter late), mobile apps to the "Mobile team", the rest to the other team; a demo workspace (`POST /api/demo`) and, on the local stack and staging, Iron Man's "Web agency" (lab-cast: after its teams, with tasks on the current stages and the invoices of the clients) |
| cabinet | section "Agency": Overview (`/app/agency`), Projects (`/app/agency/projects`, `/new`, `/$id`: the team, the stages with their owners and their tasks, Edit); Settings > Project stages; a Projects tab on a company; "Start a project" (or the project) on a won deal; the dashboard widget "Late projects" |
| texts | English keys, Russian in `web/src/ru.ts` (the default stage names and the lab's positions have Russian entries; a workspace's own names are shown as they are) |

A stage's **owner** is the person chosen on the stage, else the member of the project's team whose position is the stage's owner position. A project is
**late** when its current stage (the first not done) is past its due date or the project is past its own, unless that stage is optional (Support). The
time of a project is split between its stages by their weights.

## The plan for the rest

Each step is its own slice of this package (or a package of its own where it says so), with Penpot boards before the code as the repository rule asks.

1. **Done: the director's view** (slice 1, 2026-12-08), reworked in step 7 of docs/modules.md (2026-12-09): stages from a template, teams, core companies, deals.
2. **People of the agency**: a monthly salary and hours a month per member (in the core, as fields of a member), so an hour has a cost (owner and admin see
   money; members see nothing).
3. **Done as its own package: tasks** (`packages/tasks`). Still open here: "late tasks" on the overview, a "review" status, filters by client and team.
4. **Time logs**: a timer and manual entries on a task; a weekly timesheet per person; totals per project and per client; hours times the cost of an hour = the
   cost of a project.
5. **Finance of the agency**: income is the **invoices package**. Still to build: expenses (payroll, recurring expenses, an equipment register), profit per
   client, project and month; the director's finance tiles.
6. **New clients from outside**: a public request form that makes a deal (now a job of the deals module).
7. **Client dashboard**: a guest role of a workspace, given to the people of a client company; they see only their projects (stages, what is done, what is
   next) and approve what waits for them. Needs a core change: a role limited to a scope (`company_id`).
