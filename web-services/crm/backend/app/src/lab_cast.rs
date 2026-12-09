//! The people of the lab (web-services/CLAUDE.md, "the users of a service"): on the local stack and on staging the twelve people of the cast
//! (`<slug>@gmail.com` / `pass`) appear at the start when they are missing, with one demo workspace that belongs to Iron Man. Production gets nothing.
//! A module like any other, so it also shows that seeding is an extension, not a part of the core.
//! With the agency package in the build Iron Man also owns "Web agency", the example agency of `packages/agency` (he is its director, the whole cast works there);
//! with the tasks and invoices packages it also gets tasks for its open projects and the invoices of its clients (advance, interim and final payments).
//! With the deals package both workspaces get a pipeline (the agency's prospects are companies of the core made for it).
//! Both workspaces get positions and teams of their kind of business ([`TEAMS`]) when they have none yet.
use anvilcrm_sdk::{prelude::*, sqlx::PgPool};

pub struct LabCast;

/// The demo workspace and who is in it (slug, role).
const WORKSPACE: &str = "Demo shop";
const MEMBERS: [(&str, Role); 4] = [("iron-man", Role::Owner), ("black-widow", Role::Admin), ("spider-man", Role::Member), ("hulk", Role::Member)];

#[async_trait]
impl Module for LabCast {
    fn id(&self) -> &'static str {
        "lab-cast"
    }
    fn label(&self) -> &'static str {
        "Lab demo people"
    }

    async fn on_startup(&self, state: &AppState) -> ApiResult<()> {
        if !state.config.allows_demo_data() {
            return Ok(());
        }
        let created = ensure_cast(&state.db).await?;
        ensure_workspace(&state.db).await?;
        #[cfg(feature = "agency")]
        ensure_agency(&state.db).await?;
        ensure_teams(&state.db).await?;
        #[cfg(feature = "agency")]
        ensure_agency_projects(&state.db).await?;
        ensure_shop_contacts(&state.db).await?;
        #[cfg(feature = "deals")]
        ensure_deals(&state.db).await?;
        if created > 0 {
            tracing::info!(created, "lab-cast: the people of the cast were added");
        }
        Ok(())
    }
}

/// The missing people of the cast; the existing ones are left as they are.
async fn ensure_cast(db: &PgPool) -> ApiResult<usize> {
    let mut hash = None;
    let mut created = 0;
    for p in seed::CAST {
        let email = seed::email_of(p.slug);
        let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)").bind(&email).fetch_one(db).await?;
        if exists {
            continue;
        }
        if hash.is_none() {
            hash = Some(anvilcrm_core::hash_password(seed::PASSWORD)?);
        }
        anvilcrm_core::upsert_user(db, &email, p.name[0], hash.as_deref().unwrap_or_default(), false).await?;
        created += 1;
    }
    Ok(created)
}

async fn ensure_workspace(db: &PgPool) -> ApiResult<()> {
    let owner: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(seed::email_of(MEMBERS[0].0)).fetch_one(db).await?;
    let has: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM workspace_members WHERE user_id = $1)").bind(owner).fetch_one(db).await?;
    if has {
        return Ok(());
    }
    let mut tx = db.begin().await?;
    let ws: Uuid = sqlx::query_scalar("INSERT INTO workspaces (name, created_by) VALUES ($1, $2) RETURNING id").bind(WORKSPACE).bind(owner).fetch_one(&mut *tx).await?;
    for (slug, role) in MEMBERS {
        sqlx::query("INSERT INTO workspace_members (workspace_id, user_id, role) SELECT $1, id, $3 FROM users WHERE email = $2 ON CONFLICT DO NOTHING")
            .bind(ws)
            .bind(seed::email_of(slug))
            .bind(role.as_str())
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// The workspace "Web agency": Iron Man owns it (the director), Black Widow is an admin, the rest of the cast are members. Its projects come after its
/// teams ([`ensure_agency_projects`]), so they get one.
#[cfg(feature = "agency")]
async fn ensure_agency(db: &PgPool) -> ApiResult<()> {
    const AGENCY: &str = "Web agency";
    let owner: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(seed::email_of("iron-man")).fetch_one(db).await?;
    let has: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM workspaces WHERE name = $1 AND created_by = $2)").bind(AGENCY).bind(owner).fetch_one(db).await?;
    if has {
        return Ok(());
    }
    let mut tx = db.begin().await?;
    let ws: Uuid = sqlx::query_scalar("INSERT INTO workspaces (name, created_by) VALUES ($1, $2) RETURNING id").bind(AGENCY).bind(owner).fetch_one(&mut *tx).await?;
    for p in seed::CAST {
        let role = match p.slug {
            "iron-man" => Role::Owner,
            "black-widow" => Role::Admin,
            _ => Role::Member,
        };
        sqlx::query("INSERT INTO workspace_members (workspace_id, user_id, role) SELECT $1, id, $3 FROM users WHERE email = $2 ON CONFLICT DO NOTHING")
            .bind(ws)
            .bind(seed::email_of(p.slug))
            .bind(role.as_str())
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    tracing::info!("lab-cast: the workspace Web agency was added");
    Ok(())
}

/// The example studio in "Web agency", once (a workspace with projects is left alone): its projects, a task for every open stage and the invoices.
#[cfg(feature = "agency")]
async fn ensure_agency_projects(db: &PgPool) -> ApiResult<()> {
    let owner: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(seed::email_of("iron-man")).fetch_one(db).await?;
    let ws: Option<Uuid> = sqlx::query_scalar(
        "SELECT w.id FROM workspaces w WHERE w.name = 'Web agency' AND w.created_by = $1 AND NOT EXISTS (SELECT 1 FROM agency_projects p WHERE p.workspace_id = w.id)
          ORDER BY w.created_at LIMIT 1",
    )
    .bind(owner)
    .fetch_optional(db)
    .await?;
    let Some(ws) = ws else { return Ok(()) };
    let mut tx = db.begin().await?;
    anvilcrm_agency::seed_agency(&mut tx, ws, owner).await?;
    #[cfg(feature = "tasks")]
    seed_agency_tasks(&mut tx, ws, owner).await?;
    #[cfg(feature = "invoices")]
    seed_agency_invoices(&mut tx, ws, owner).await?;
    tx.commit().await?;
    tracing::info!("lab-cast: the projects of Web agency were added");
    Ok(())
}

/// The projects of the example agency: `(id, name (it starts with the client), manager, current stage, its id, its owner, budget, start, company id,
/// company)`, the soonest due first.
#[cfg(all(feature = "agency", any(feature = "tasks", feature = "invoices")))]
type AgencyProject = (Uuid, String, Option<Uuid>, Option<String>, Option<Uuid>, Option<Uuid>, i64, anvilcrm_sdk::chrono::NaiveDate, Option<Uuid>, Option<String>);

#[cfg(all(feature = "agency", any(feature = "tasks", feature = "invoices")))]
async fn agency_projects(tx: &mut sqlx::PgConnection, ws: Uuid) -> ApiResult<Vec<AgencyProject>> {
    Ok(sqlx::query_as(
        "SELECT p.id, p.name, p.manager_id, cur.name, cur.id,
                (SELECT tm.user_id FROM workspace_team_members tm JOIN workspace_members m ON m.user_id = tm.user_id AND m.workspace_id = p.workspace_id
                  WHERE tm.team_id = p.team_id AND m.position_id = cur.owner_position_id ORDER BY tm.user_id LIMIT 1),
                p.budget_minor, p.starts_on, c.id, c.name
           FROM agency_projects p
           LEFT JOIN contacts_companies c ON c.id = p.company_id
           LEFT JOIN LATERAL (SELECT s.id, s.name, s.owner_position_id FROM agency_stages s WHERE s.project_id = p.id AND s.done_at IS NULL ORDER BY s.position LIMIT 1) cur ON true
          WHERE p.workspace_id = $1 ORDER BY p.due_on, p.name",
    )
    .bind(ws)
    .fetch_all(&mut *tx)
    .await?)
}

/// Tasks for the first 20 open projects: two on the current stage for its owner (the person of the team with the stage's position) and one on the
/// project for another member, a few of them overdue or done.
#[cfg(all(feature = "agency", feature = "tasks"))]
async fn seed_agency_tasks(tx: &mut sqlx::PgConnection, ws: Uuid, owner: Uuid) -> ApiResult<()> {
    let members: Vec<Uuid> = sqlx::query_scalar("SELECT user_id FROM workspace_members WHERE workspace_id = $1 ORDER BY joined_at, user_id").bind(ws).fetch_all(&mut *tx).await?;
    let projects = agency_projects(&mut *tx, ws).await?;
    let open = projects.iter().filter(|p| p.3.as_deref().is_some_and(|s| s != "Support")).take(20);
    for (k, (id, _, manager, stage, stage_id, stage_owner, ..)) in open.enumerate() {
        let k = i64::try_from(k).unwrap_or(0);
        let (first, second) = match stage.as_deref() {
            Some("Tech docs") => ("Collect the requirements with the client", "Write the API outline"),
            Some("Design") => ("Present the design to the client", "Prepare the UI kit"),
            Some("MVP") => ("Finish the sprint backlog", "Review the pull requests"),
            Some("E2E") => ("Fix the bugs found in testing", "Write the journey test"),
            _ => ("Prepare the launch checklist", "Set up the monitoring"),
        };
        let other = ["Send the weekly status report", "Update the project estimate", "Book a call with the client", "Check the hosting and domains"][usize::try_from(k % 4).unwrap_or(0)];
        let someone = members.get(usize::try_from(k).unwrap_or(0) % members.len().max(1)).copied();
        let doer = stage_owner.or(*manager).or(Some(owner));
        let on_stage = stage_id.map(|s| ("agency.stage", s));
        let rows = [
            (first, if k % 3 == 0 { "doing" } else { "todo" }, if k % 4 == 0 { "high" } else { "normal" }, doer, Some(k % 6 - 2), on_stage),
            (second, "todo", "normal", doer, Some(k % 7 + 2), on_stage),
            (other, if k % 5 == 0 { "done" } else { "todo" }, "low", someone, Some(k % 9 + 1), Some(("agency.project", *id))),
        ];
        for (title, status, priority, assignee_id, due_in_days, link) in rows {
            anvilcrm_tasks::insert_task(&mut *tx, &anvilcrm_tasks::SeedTask { workspace_id: ws, title, status, priority, assignee_id, due_in_days, link, created_by: Some(owner) }).await?;
        }
    }
    Ok(())
}

/// The invoices of the example agency's clients: an advance of 30 % when a project starts (paid), 40 % after design (paid, sent or overdue) and the last 30 % after launch.
#[cfg(all(feature = "agency", feature = "invoices"))]
async fn seed_agency_invoices(tx: &mut sqlx::PgConnection, ws: Uuid, owner: Uuid) -> ApiResult<()> {
    use anvilcrm_sdk::chrono::{Days, Utc};
    let today = Utc::now().date_naive();
    let projects = agency_projects(&mut *tx, ws).await?;
    let mut rows = Vec::new();
    for (k, (_, label, _, stage, _, _, budget, starts_on, company_id, company)) in projects.iter().enumerate() {
        let (Some(client_id), Some(client)) = (company_id, company) else { continue };
        let after_design = !matches!(stage.as_deref(), Some("Tech docs" | "Design"));
        let launched = matches!(stage.as_deref(), Some("Support") | None);
        rows.push((*starts_on, "Advance payment, 30%", budget * 30 / 100, "paid", label, *client_id, client));
        if after_design {
            let status = ["paid", "paid", "sent", "paid", "sent"][k % 5];
            let issued = if status == "sent" && k % 2 == 0 { today.checked_sub_days(Days::new(30)) } else { today.checked_sub_days(Days::new(7)) }.unwrap_or(today);
            rows.push((issued.max(*starts_on), "Interim payment after the design, 40%", budget * 40 / 100, status, label, *client_id, client));
        }
        if launched {
            rows.push((today.checked_sub_days(Days::new(3)).unwrap_or(today).max(*starts_on), "Final payment after the launch, 30%", budget * 30 / 100, if k % 2 == 0 { "sent" } else { "paid" }, label, *client_id, client));
        }
    }
    rows.sort_by_key(|r| r.0);
    for (issued_on, what, amount, status, label, client_id, client) in rows {
        let line = format!("{what}: {label}");
        anvilcrm_invoices::insert_invoice(
            &mut *tx,
            &anvilcrm_invoices::SeedInvoice {
                workspace_id: ws,
                customer: client,
                customer_email: "",
                link: Some(("contacts.company", client_id)),
                currency: "USD",
                issued_on,
                due_on: issued_on.checked_add_days(Days::new(14)).unwrap_or(issued_on),
                status,
                lines: &[(&line, 1.0, amount)],
                paid_minor: 0,
                created_by: Some(owner),
            },
        )
        .await?;
    }
    Ok(())
}

/// The positions and teams of the lab's workspaces: (workspace, positions, `(slug, position)` of the members, `(team, lead, members)`).
type TeamsSeed = (&'static str, &'static [&'static str], &'static [(&'static str, &'static str)], &'static [(&'static str, &'static str, &'static [&'static str])]);
const TEAMS: [TeamsSeed; 2] = [
    (
        "Web agency",
        &["Director", "Project manager", "Analyst", "Designer", "Frontend", "Backend", "Mobile", "DevOps", "QA engineer"],
        &[
            ("iron-man", "Director"),
            ("black-widow", "Project manager"),
            ("hermione-granger", "Analyst"),
            ("marty-mcfly", "Designer"),
            ("spider-man", "Frontend"),
            ("lisa-simpson", "Frontend"),
            ("hulk", "Backend"),
            ("luke-skywalker", "Backend"),
            ("doc-brown", "Mobile"),
            ("nikola-tesla", "DevOps"),
            ("marge-simpson", "QA engineer"),
            ("homer-simpson", "QA engineer"),
        ],
        &[
            ("Web team", "black-widow", &["hermione-granger", "marty-mcfly", "spider-man", "hulk", "nikola-tesla", "marge-simpson"]),
            ("Mobile team", "doc-brown", &["marty-mcfly", "lisa-simpson", "luke-skywalker", "nikola-tesla", "homer-simpson"]),
        ],
    ),
    (
        "Demo shop",
        &["Manager", "Cashier", "Baker", "Driver"],
        &[("iron-man", "Manager"), ("black-widow", "Manager"), ("spider-man", "Cashier"), ("hulk", "Baker")],
        &[("Morning shift", "black-widow", &["spider-man", "hulk"])],
    ),
];

/// Positions and teams for the lab's workspaces of Iron Man that have no positions yet.
/// The companies and people of the demo contacts in the lab's "Demo shop" (a workspace with companies is left alone).
async fn ensure_shop_contacts(db: &PgPool) -> ApiResult<()> {
    let owner: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(seed::email_of("iron-man")).fetch_one(db).await?;
    let ws: Option<Uuid> = sqlx::query_scalar("SELECT id FROM workspaces WHERE name = $1 AND created_by = $2 ORDER BY created_at LIMIT 1").bind(WORKSPACE).bind(owner).fetch_optional(db).await?;
    let Some(ws) = ws else { return Ok(()) };
    let mut tx = db.begin().await?;
    anvilcrm_core::contacts::seed_demo(&mut tx, ws, owner).await?;
    tx.commit().await?;
    Ok(())
}

async fn ensure_teams(db: &PgPool) -> ApiResult<()> {
    let owner: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(seed::email_of("iron-man")).fetch_one(db).await?;
    for (workspace, positions, members, teams) in TEAMS {
        let ws: Option<Uuid> = sqlx::query_scalar(
            "SELECT w.id FROM workspaces w WHERE w.name = $1 AND w.created_by = $2 AND NOT EXISTS (SELECT 1 FROM workspace_positions p WHERE p.workspace_id = w.id)
              ORDER BY w.created_at LIMIT 1",
        )
        .bind(workspace)
        .bind(owner)
        .fetch_optional(db)
        .await?;
        let Some(ws) = ws else { continue };
        let mut tx = db.begin().await?;
        let ids = anvilcrm_core::teams::ensure_positions(&mut tx, ws, positions).await?;
        let user = |slug: &str| seed::email_of(slug);
        // only the people who are members of this workspace
        let mut member_ids = std::collections::HashMap::new();
        for p in seed::CAST {
            let id: Option<Uuid> = sqlx::query_scalar("SELECT u.id FROM users u JOIN workspace_members m ON m.user_id = u.id AND m.workspace_id = $1 WHERE u.email = $2")
                .bind(ws)
                .bind(user(p.slug))
                .fetch_optional(&mut *tx)
                .await?;
            if let Some(id) = id {
                member_ids.insert(p.slug, id);
            }
        }
        for (slug, position) in members {
            let (Some(u), Some(i)) = (member_ids.get(slug), positions.iter().position(|p| p == position)) else { continue };
            anvilcrm_core::teams::set_position(&mut tx, ws, *u, Some(ids[i])).await?;
        }
        for (team, lead, people) in teams {
            let people: Vec<Uuid> = people.iter().filter_map(|s| member_ids.get(s).copied()).collect();
            anvilcrm_core::teams::insert_team(&mut tx, ws, team, "", member_ids.get(lead).copied(), &people).await?;
        }
        tx.commit().await?;
        tracing::info!(workspace, "lab-cast: positions and teams were added");
    }
    Ok(())
}

/// The deals of Iron Man's two workspaces, once (a workspace with deals is left alone): the demo shop's over its companies, the agency's over five
/// prospects added as companies of the core.
#[cfg(feature = "deals")]
async fn ensure_deals(db: &PgPool) -> ApiResult<()> {
    const PROSPECTS: [(&str, &str); 5] = [
        ("Bakery Bloom", "bakerybloom.example"),
        ("City Clinic", "cityclinic.example"),
        ("Harbor Bank", "harborbank.example"),
        ("Northwind Group", "northwind.example"),
        ("Rocket Foods", "rocketfoods.example"),
    ];
    let owner: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(seed::email_of("iron-man")).fetch_one(db).await?;
    let spaces: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT w.id, w.name FROM workspaces w WHERE w.created_by = $1 AND w.name IN ($2, 'Web agency')
           AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.workspace_id = w.id)",
    )
    .bind(owner)
    .bind(WORKSPACE)
    .fetch_all(db)
    .await?;
    for (ws, name) in spaces {
        let mut tx = db.begin().await?;
        if name == WORKSPACE {
            anvilcrm_deals::seed_demo(&mut tx, ws, owner, &anvilcrm_deals::SHOP_DEALS).await?;
        } else {
            for (company, website) in PROSPECTS {
                let c = anvilcrm_core::contacts::companies::SeedCompany { name: company, kind: "prospect", website, email: "", phone: "", created_by: Some(owner) };
                anvilcrm_core::contacts::companies::insert(&mut tx, ws, &c).await?;
            }
            anvilcrm_deals::seed_demo(&mut tx, ws, owner, &anvilcrm_deals::AGENCY_DEALS).await?;
        }
        tx.commit().await?;
        tracing::info!(workspace = %name, "lab-cast: deals were added");
    }
    Ok(())
}
