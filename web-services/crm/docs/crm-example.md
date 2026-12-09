# CRM example: a web development studio

A reference client for AnvilCode CRM: the whole studio is run in one CRM project. This page describes the studio, what it needs, what the CRM already
has (checked against the code on 2026-12-02) and what is missing.

## The studio

- **Director**: owns the studio, sees everything.
- **10 customers**, each with **5 products** in development (sites, web apps, mobile apps): 50 products at a time.
- **Management team (16)**: 5 project managers, 2 HR, 1 financier, 8 sales people.
- **Development team (30)**: 5 designers, 4 analysts, 8 backend developers, 10 frontend developers, 3 mobile developers.
- 47 people in all, plus the people of the customers who watch their products.
- The studio wants **new customers**: sales is a daily flow, not a one-off.

## What the studio needs

1. **Flow for new clients**: a request comes in (site form, mail, call), a sales person qualifies it, sends a proposal, negotiates, wins or loses it;
   a won deal becomes a customer and its first product, handed to a project manager.
2. **Product progress**: every product has stages (discovery, design, development, testing, launch, support) with dates, an owner (the project manager)
   and a team; the director sees all 50 products on one screen, late ones first.
3. **One task table for everyone**: management and development tasks in one place, filtered by team, person, customer and product; a board and a list.
4. **Finance for the whole studio**: income from customers; expenses for salaries (47 people), rent of the office, and equipment (notebooks, chairs, monitors);
   profit per customer and per product; month by month.
5. **A dashboard for customers**: a customer signs in and sees only their own products: the stage of each, what is done, what is next, the dates,
   what is waiting for their approval.
6. **Time logs**: developers log time on tasks (a timer or a manual entry); the logs add up per person, per product and per customer, and feed the cost
   of a product in finance.

## What the CRM already has

| Need | In the CRM now | Gap |
|---|---|---|
| New clients | Leads with the stages New, Qualified, Proposal, Negotiation, Won, Lost and a score; the pipeline board; quotes; documents; sellers with commission | No capture from a site form; a won lead does not turn into a customer and a product; leads are not assigned to a sales person |
| Customers | Customers with contacts and their orders | A customer has no products (deliverables) |
| Product progress | Nothing: "Projects" in the CRM are isolated workspaces of a client of the SaaS, and "Products" are a sales catalog | A new entity: the customer's product with stages, dates, a manager and a team |
| Task table | Tasks: title, description, due date, priority, status (to do, in progress, done), assignee as free text; task analytics | Assignee is not a member; no link to a customer or a product; no teams; no board by status |
| Team | Members of a project with the roles owner, admin, member; invitations | No departments (management, development) or positions (PM, HR, backend, ...); no salary or hourly cost per person |
| Finance | Income and expense entries by category, paid orders book their income, by month and by category | No payroll from the people; no recurring expenses (rent); no equipment register; no profit per customer or product |
| Customer dashboard | Nothing | Guest access for a customer's contacts, read-only, limited to their products |
| Time logs | A timer per task (start, stop, entries) | No manual entries; no timesheet per person or week; not summed per product or customer; not linked to cost |

## Can the CRM move this way

Yes. The base is there (leads, customers, tasks, time, finance, teams, isolated projects), and what is missing grows out of it. It turns the CRM
from "orders and sellers" (a shop) into a tool for a service company (a studio, an agency, an integrator). Such tools are called PSA
(professional services automation). This is the market of the people who build and maintain CRMs, the AnvilCode audience itself.

Things to decide first:

- **One product with two kinds of business, or a mode per project?** Orders and sellers suit a shop, products and stages suit a studio. A setting per
  project ("shop" or "studio") would keep both and hide what a project does not use.
- **Names (decided 2026-12-02).** The isolated space of a client of the SaaS is renamed from "Project" to **Workspace** (the switcher, the
  settings, "All workspaces", the API and the tables), and **Project** becomes the customer's deliverable (a site, an app) with its stages,
  which is what a studio expects. "Product" stays the sales catalog.
- **Who the customer's people are.** A guest role in the project, which sees only the products of its own customer and nothing else.

## Suggested order

1. **People**: departments and positions in the team, a cost per hour and a monthly salary per member (owner and finance only).
2. **Rename and customer projects**: the workspace rename, then projects (deliverables) of a customer with stages, dates, manager, team; a list of all of them for the director, a page per project.
3. **Tasks for everyone**: assignee is a member; a link to a project; filters by team, person, customer, project; a board by status.
4. **Time logs**: manual entries next to the timer, a weekly timesheet per person, totals per project and customer.
5. **Finance**: payroll from the people, recurring expenses (rent), an equipment register, profit per customer and project (income minus hours times cost).
6. **New clients**: a site form that creates a lead, the lead assigned to a sales person, Won turns into a customer and a first project.
7. **Customer dashboard**: guest sign-in for the customer's contacts, their projects with stages and dates, approvals.

Every step gets Penpot boards in the `crm` file (page `Cabinet`) before the code, as the repository rule asks, and a demo seed: this studio, with its
10 customers, 50 projects and 46 people, becomes the second demo workspace next to Demo shop.
