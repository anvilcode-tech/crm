# tasks: the tasks of a workspace

A module for any kind of business (a shop, an agency, a marketing team). Two halves, like every package: `server` (crate `anvilcrm-tasks`, routes at
`/api/tasks`) and `web` (`@anvilcrm/tasks`, the section "Tasks"). It depends on `anvilcrm-sdk` / `@anvilcrm/web-sdk` only.

## What a task is

A title, a description, a status (`todo`, `doing`, `done`), a priority (`low`, `normal`, `high`), an assignee (a member of the workspace), a due date and an
optional **loose link** to a record of another module: `link_kind` (a kind of the record registry: `agency.project`, `contacts.company`, ...) and `link_id`,
checked when stored. No foreign key: the tasks module needs no other module. The name is not stored: `RecordLink` of the web SDK shows the current one and
opens the record; a deleted record shows as "Deleted record". The task page picks the record with `RecordPicker` (any kind but another task).

A task is **overdue** when it is not done and its due date has passed. Every list is sorted the same way: open before done, overdue first, then by due
date, high priority first.

## Pages

- **My tasks** (`/app/tasks`): my open, overdue and due-today counters, a quick-add form, the list or a board of three columns.
- **All tasks** (`/app/tasks/all`): the same for everybody, with a filter by assignee (or nobody).
- **A task** (`/app/tasks/$id`): edit every field, delete (the owner and admins any task, everybody else their own).
- **Dashboard widget** "My tasks": my open tasks, overdue first, with a checkbox to close them.
- **A Tasks tab on every record page** of another module (a company, a person, an agency client or project: `record.tabs`, kinds `*`): the tasks about
  that record, open first, and a quick-add form that links new tasks to it.
- `/app/tasks/all?link_kind=...&link_id=...` shows the tasks of one record too; new tasks added there get the link.

## Contract

| part | here |
| --- | --- |
| permissions | `tasks.read`, `tasks.write` (every role), `tasks.delete` (owner, admin) |
| routes | `GET /` (filters `assignee=me|none|<id>`, `status=open|todo|doing|done`, `link_kind`, `link_id`, `overdue`, `q`), `GET /summary`, `POST /`, `GET /{id}`, `PUT /{id}` (any subset of the fields; `null` clears assignee or due date), `DELETE /{id}` |
| events out | `tasks.created`, `tasks.assigned` (to somebody else), `tasks.done` |
| events in | `agency.project.created`: "Kick-off meeting: <project>" for its manager, due in 3 days; `agency.stage.started`: "<stage>: <project>" for the owner of the stage (the person chosen, else the member of the project's team with the owner position), linked to the stage, due on the stage's date; `deals.created`: "Call back: <deal>" for the deal's owner, linked to the deal, due tomorrow |
| demo data | 8 tasks of a shop in a demo workspace; `insert_task` for a seed that links tasks to its records (the lab's "Web agency": two tasks per open project) |

## Next

Recurring tasks (every Monday), checklists inside a task, comments, a reminder by e-mail or Telegram on the due date, drag and drop on the board, a
"review" status per workspace, time logs on a task (the agency's step 4).
