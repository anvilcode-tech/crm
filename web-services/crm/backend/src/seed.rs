//! The demo data of the local stack and staging, for the people of the cast (`packages/cargo/seed`; the rule is in `web-services/CLAUDE.md`, who is who in `../fixtures.md`): the workspace
//! "Demo shop" of the organization "Demo company" with its team, a thousand deterministic contacts (so the list can be tried with real paging, sorting and filtering), leads in every
//! stage, tasks with timers and reminders, products, price books, quotes and documents, support tickets, customers with their people, sellers, orders, finance, automation rules,
//! wiki articles, and comments with @mentions and the notifications they made; and a second client, "Northwind Traders" / "Wholesale", with its own team.
//! The texts are English in both languages, only the names of the people follow the language of the task. `SEED_CONTACTS` changes the number of contacts (0 = none).
use std::collections::{HashMap, HashSet};

use chrono::{Duration, Utc};
use loco_rs::prelude::*;
use sea_orm::{ColumnTrait, ConnectionTrait, DatabaseTransaction, EntityTrait, PaginatorTrait, QueryFilter, TransactionTrait};
use serde_json::json;

use crate::models::_entities::{
    customer_contacts, customers, departments, finance_entries, positions, orders, organizations, project_features, projects, workspace_members, workspaces, sellers, users, automation_rules, comments, contacts, documents, leads, notifications, price_books, products, quotes, support_tickets, task_reminders,
    task_time_entries, tasks, wiki_articles,
};

/// Contacts seeded by default.
const DEFAULT_CONTACT_COUNT: usize = 1_000;

#[derive(Clone, Debug)]
pub struct DemoContact {
    pub name: String,
    pub email: String,
    pub company: String,
    pub title: String,
}

const FIRST_NAMES: [&str; 60] = [
    "Ada",
    "Alan",
    "Grace",
    "Linus",
    "Margaret",
    "Katherine",
    "Dennis",
    "Barbara",
    "Tim",
    "Radia",
    "Ken",
    "Hedy",
    "Donald",
    "Edsger",
    "John",
    "Frances",
    "Claude",
    "Vint",
    "Guido",
    "Bjarne",
    "Anita",
    "Sophie",
    "Marie",
    "Rosalind",
    "Emmy",
    "Maryam",
    "Lise",
    "Chien",
    "Annie",
    "Jean",
    "Niklaus",
    "Leslie",
    "Shafi",
    "Judea",
    "Whitfield",
    "Ivan",
    "Butler",
    "Fernando",
    "Manuel",
    "Adele",
    "Evelyn",
    "Dorothy",
    "Mary",
    "Joan",
    "Karen",
    "Susan",
    "Lynn",
    "Jennifer",
    "Maria",
    "Priya",
    "Ravi",
    "Mei",
    "Hiro",
    "Yuki",
    "Omar",
    "Fatima",
    "Chidi",
    "Amara",
    "Lars",
    "Ingrid",
];

const LAST_NAMES: [&str; 64] = [
    "Lovelace",
    "Turing",
    "Hopper",
    "Torvalds",
    "Hamilton",
    "Johnson",
    "Ritchie",
    "Liskov",
    "Berners-Lee",
    "Perlman",
    "Thompson",
    "Lamarr",
    "Knuth",
    "Dijkstra",
    "McCarthy",
    "Allen",
    "Shannon",
    "Cerf",
    "van Rossum",
    "Stroustrup",
    "Borg",
    "Wilson",
    "Curie",
    "Franklin",
    "Noether",
    "Mirzakhani",
    "Meitner",
    "Wu",
    "Easley",
    "Bartik",
    "Wirth",
    "Lamport",
    "Goldwasser",
    "Pearl",
    "Diffie",
    "Sutherland",
    "Lampson",
    "Corbato",
    "Blum",
    "Goldberg",
    "Boyd",
    "Vaughan",
    "Jackson",
    "Clarke",
    "Sparck Jones",
    "Estrin",
    "Conway",
    "Doudna",
    "Nakamura",
    "Tanaka",
    "Suzuki",
    "Kowalski",
    "Novak",
    "Silva",
    "Santos",
    "Moreau",
    "Rossi",
    "Ferrari",
    "Schmidt",
    "Mueller",
    "Andersson",
    "Hansen",
    "Okafor",
    "Nguyen",
];

const COMPANIES: [&str; 48] = [
    "Analytical Engines",
    "US Navy",
    "Linux Foundation",
    "Hamilton Technologies",
    "Bletchley Labs",
    "NASA",
    "Bell Labs",
    "MIT",
    "W3C",
    "Network Systems",
    "Acme Corp",
    "Globex",
    "Initech",
    "Umbrella Health",
    "Stark Industries",
    "Wayne Enterprises",
    "Wonka Foods",
    "Hooli",
    "Pied Piper",
    "Aperture Science",
    "Cyberdyne",
    "Soylent",
    "Tyrell",
    "Vandelay Industries",
    "Dunder Mifflin",
    "Massive Dynamic",
    "Oscorp",
    "Gringotts",
    "Monsters Inc",
    "Nakatomi Trading",
    "Duff Brewing",
    "Planet Express",
    "Rekall",
    "Weyland",
    "Blue Sun",
    "Kwik-E-Mart",
    "Los Pollos",
    "Sterling Cooper",
    "Prestige Worldwide",
    "Bluth Company",
    "Spacely Sprockets",
    "Cogswell Cogs",
    "Virtucon",
    "Zorg Industries",
    "Omni Consumer",
    "Buy n Large",
    "Lacuna Inc",
    "Ollivanders",
];

const TITLES: [&str; 26] = [
    "Chief Executive",
    "Chief Technology Officer",
    "Head of Research",
    "Director",
    "Principal Engineer",
    "Staff Engineer",
    "Software Engineer",
    "Product Manager",
    "Designer",
    "Account Executive",
    "Sales Manager",
    "Support Lead",
    "Operations Manager",
    "Data Analyst",
    "Architect",
    "Professor",
    "Mathematician",
    "Engineer",
    "Consultant",
    "Founder",
    "Marketing Lead",
    "Finance Controller",
    "Customer Success",
    "Recruiter",
    "Security Engineer",
    "Intern",
];

/// A cheap deterministic mixer, so the demo data is the same on every run.
fn mix(index: usize, salt: usize) -> usize {
    let mut value = (index as u64 + 1)
        .wrapping_mul(0x9E37_79B9_7F4A_7C15)
        .wrapping_add(salt as u64 * 0x1234_5678_9ABC_DEF1);
    value ^= value >> 29;
    value = value.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    value ^= value >> 32;
    value as usize
}

fn slug(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

/// `count` distinct demo contacts; about one in
/// twenty has no company and one in ten no job title, like real data.
pub fn demo_contacts(count: usize) -> Vec<DemoContact> {
    let mut used_emails = HashSet::new();
    (0..count)
        .map(|index| {
            let first = FIRST_NAMES[mix(index, 1) % FIRST_NAMES.len()];
            let last = LAST_NAMES[mix(index, 2) % LAST_NAMES.len()];
            let company = if mix(index, 3) % 20 == 0 {
                ""
            } else {
                COMPANIES[mix(index, 4) % COMPANIES.len()]
            };
            let title = if mix(index, 5) % 10 == 0 {
                ""
            } else {
                TITLES[mix(index, 6) % TITLES.len()]
            };
            let domain = if company.is_empty() {
                "mail.example".to_owned()
            } else {
                format!("{}.example", slug(company))
            };
            let mut email = format!("{}.{}@{domain}", slug(first), slug(last));
            if !used_emails.insert(email.clone()) {
                email = format!("{}.{}{}@{domain}", slug(first), slug(last), index + 1);
                used_emails.insert(email.clone());
            }
            DemoContact {
                name: format!("{first} {last}"),
                email,
                company: company.to_owned(),
                title: title.to_owned(),
            }
        })
        .collect()
}


/// How many demo contacts to seed: `SEED_CONTACTS` (0 disables), default 1000.
fn contact_count() -> usize {
    std::env::var("SEED_CONTACTS").ok().and_then(|v| v.trim().parse().ok()).unwrap_or(DEFAULT_CONTACT_COUNT)
}


/// What a seed reload empties besides the users (the rest follows the foreign keys).
pub const WIPE: &str = "TRUNCATE organizations, workspaces, leads, contacts, customers, tasks, products, price_books, quotes, support_tickets, automation_rules, comments, wiki_articles, sellers, orders, finance_entries, rate_events RESTART IDENTITY CASCADE";

/// The team of "Demo shop": (slug, role in the workspace, position). The first one owns the organization.
const DEMO_SHOP: [(&str, &str, Option<&str>); 8] = [
    ("iron-man", "owner", Some("Director")),
    ("black-widow", "admin", Some("Sales manager")),
    ("hermione-granger", "admin", Some("Accountant")),
    ("spider-man", "member", Some("Sales manager")),
    ("hulk", "member", Some("Support specialist")),
    ("luke-skywalker", "member", Some("Support specialist")),
    ("lisa-simpson", "member", None),
    ("nikola-tesla", "member", None), // in both workspaces, to try the switcher
];
/// The team of "Wholesale", the second client. Marge Simpson and Homer Simpson have no workspace: the first screen of a new account.
const WHOLESALE: [(&str, &str, Option<&str>); 3] = [("doc-brown", "owner", None), ("nikola-tesla", "admin", None), ("marty-mcfly", "member", None)];

/// The people of the cast by slug, as they are in the table `users`.
struct Team(HashMap<&'static str, users::Model>);

impl Team {
    fn get(&self, slug: &str) -> &users::Model {
        &self.0[slug]
    }
    fn name(&self, slug: &str) -> &str {
        &self.get(slug).name
    }
}

/// Whether the demo data is there: Iron Man has an organization.
///
/// # Errors
/// When the database refuses.
pub async fn is_loaded(db: &DatabaseConnection) -> Result<bool> {
    let Some(owner) = users::Entity::find().filter(users::Column::Email.eq(::seed::email_of(DEMO_SHOP[0].0))).one(db).await? else { return Ok(false) };
    Ok(organizations::Entity::find().filter(organizations::Column::OwnerId.eq(owner.id)).count(db).await? > 0)
}

/// Makes the demo data for the people of the cast, who must be in the table `users` (`loco_admin::demo`): all of it or, on an error, nothing. The texts are the same in both languages.
///
/// # Errors
/// When a person of the cast is missing or the database refuses.
pub async fn load(ctx: AppContext, _russian: bool) -> std::result::Result<(), String> {
    load_all(&ctx.db).await.map_err(|e| e.to_string())
}

async fn load_all(db: &DatabaseConnection) -> Result<()> {
    let tx = db.begin().await?;
    let db = &tx;
    db.execute_unprepared("SELECT set_config('crm.quiet', '1', true)").await?; // the demo leads start no rules
    let mut team = Team(HashMap::new());
    for p in ::seed::CAST {
        let user = users::Entity::find().filter(users::Column::Email.eq(::seed::email_of(p.slug))).one(db).await?;
        team.0.insert(p.slug, user.ok_or_else(|| Error::string(&format!("{} of the cast is not in the users", p.slug)))?);
    }
    let pid = workspace(db, &team, "Demo company", "Demo shop", "The demo data of AnvilCode CRM", &DEMO_SHOP).await?;
    let list = demo_contacts(contact_count());
    for chunk in list.chunks(250) {
        contacts::Entity::insert_many(chunk.iter().map(|c| contacts::ActiveModel { workspace_id: Set(pid), name: Set(c.name.clone()), email: Set(c.email.clone()), company: Set(c.company.clone()), title: Set(c.title.clone()), ..Default::default() })).exec(db).await?;
    }
    leads_and_tasks(db, pid, &team).await?;
    catalog(db, pid).await?;
    support(db, pid).await?;
    directory(db, pid).await?;
    sales(db, pid).await?;
    people(db, pid, &team).await?;
    rules(db, pid, &team).await?;
    team_hub(db, pid, &team).await?;
    roadmap(db, pid).await?;

    let wholesale = workspace(db, &team, "Northwind Traders", "Wholesale", "A second client with a team of its own", &WHOLESALE).await?;
    for (name, industry) in [("Blue Harbor Foods", "Food"), ("Kestrel Tools", "Hardware")] {
        customers::ActiveModel { workspace_id: Set(wholesale), name: Set(name.into()), industry: Set(industry.into()), website: Set(String::new()), phone: Set(String::new()), email: Set(String::new()), notes: Set(String::new()), ..Default::default() }.insert(db).await?;
    }
    tx.commit().await?;
    Ok(())
}

/// A workspace of a new organization, owned by the first person of its team.
async fn workspace(db: &DatabaseTransaction, team: &Team, org_name: &str, name: &str, description: &str, members: &[(&str, &str, Option<&str>)]) -> Result<i64> {
    let org = organizations::ActiveModel { name: Set(org_name.into()), owner_id: Set(Some(team.get(members[0].0).id)), ..Default::default() }.insert(db).await?;
    let workspace = workspaces::ActiveModel { organization_id: Set(org.id), name: Set(name.into()), description: Set(description.into()), currency: Set("RUB".into()), ..Default::default() }.insert(db).await?;
    for (slug, role, _) in members {
        workspace_members::ActiveModel { workspace_id: Set(workspace.id), user_id: Set(team.get(slug).id), role: Set((*role).into()), ..Default::default() }.insert(db).await?;
    }
    Ok(workspace.id)
}

/// The people of "Demo shop" (CRM-10): two departments with their positions, and who has which (`DEMO_SHOP`).
async fn people(db: &DatabaseTransaction, pid: i64, team: &Team) -> Result<()> {
    let mut by_name = HashMap::new();
    for (dep, list) in [("Management", vec![("Director", 30_000_000_i64), ("Accountant", 16_000_000)]), ("Sales", vec![("Sales manager", 12_000_000), ("Support specialist", 9_000_000)])] {
        let d = departments::ActiveModel { workspace_id: Set(pid), name: Set(dep.into()), ..Default::default() }.insert(db).await?;
        for (name, salary) in list {
            let p = positions::ActiveModel { workspace_id: Set(pid), department_id: Set(d.id), name: Set(name.into()), default_salary_minor: Set(salary), ..Default::default() }.insert(db).await?;
            by_name.insert(name, p);
        }
    }
    for (slug, _, position) in DEMO_SHOP {
        let Some(p) = position.and_then(|name| by_name.get(name)) else { continue };
        if let Some(m) = workspace_members::Entity::find().filter(workspace_members::Column::WorkspaceId.eq(pid)).filter(workspace_members::Column::UserId.eq(team.get(slug).id)).one(db).await? {
            let mut am = m.into_active_model();
            am.position_id = Set(Some(p.id));
            am.salary_minor = Set(p.default_salary_minor);
            am.update(db).await?;
        }
    }
    Ok(())
}

/// Sellers, orders in every status (the paid ones book their income) and a few expenses.
async fn sales(db: &DatabaseTransaction, pid: i64) -> Result<()> {
    let mut sellers_made = Vec::new();
    for (name, email, pct) in [("Olivia Hart", "olivia.hart@demo-shop.example", 5.0), ("Marcus Lee", "marcus.lee@demo-shop.example", 7.5), ("Nina Park", "nina.park@demo-shop.example", 10.0)] {
        sellers_made.push(sellers::ActiveModel { workspace_id: Set(pid), name: Set(name.into()), email: Set(email.into()), phone: Set(String::new()), commission_percent: Set(pct), active: Set(true), ..Default::default() }.insert(db).await?);
    }
    let customer_ids: Vec<i64> = customers::Entity::find().filter(customers::Column::WorkspaceId.eq(pid)).all(db).await?.iter().map(|c| c.id).collect();
    let catalog: Vec<(String, f64)> = crate::models::_entities::products::Entity::find().filter(crate::models::_entities::products::Column::WorkspaceId.eq(pid)).all(db).await?.into_iter().map(|p| (p.name, p.price)).collect();
    let statuses = ["completed", "paid", "shipped", "new", "confirmed", "cancelled", "completed", "paid", "new", "completed", "shipped", "paid"];
    let today = Utc::now().date_naive();
    for (i, status) in statuses.iter().enumerate() {
        let lines: Vec<serde_json::Value> = (0..=(i % 3))
            .filter_map(|k| catalog.get((i + k) % catalog.len().max(1)))
            .map(|(name, price)| json!({ "product_id": null, "name": name, "quantity": (i % 4 + 1), "unit_price": price }))
            .collect();
        let total: i64 = lines.iter().map(|l| (l["unit_price"].as_f64().unwrap_or(0.0) * 100.0).round() as i64 * l["quantity"].as_i64().unwrap_or(1)).sum();
        let on = today - Duration::days((statuses.len() - i) as i64 * 9);
        let number = format!("ORD-{:04}", i + 1);
        let o = orders::ActiveModel {
            workspace_id: Set(pid),
            number: Set(number.clone()),
            customer_id: Set(customer_ids.get(i % customer_ids.len().max(1)).copied()),
            seller_id: Set(sellers_made.get(i % sellers_made.len()).map(|s| s.id)),
            status: Set((*status).into()),
            currency: Set("RUB".into()),
            items: Set(json!(lines)),
            total_minor: Set(total),
            ordered_on: Set(on),
            notes: Set(String::new()),
            ..Default::default()
        }
        .insert(db)
        .await?;
        if matches!(*status, "paid" | "shipped" | "completed") && total > 0 {
            finance_entries::ActiveModel { workspace_id: Set(pid), kind: Set("income".into()), amount_minor: Set(total), currency: Set("RUB".into()), category: Set("Sales".into()), note: Set(format!("Order {number}")), occurred_on: Set(on), order_id: Set(Some(o.id)), ..Default::default() }.insert(db).await?;
        }
    }
    for (i, (category, note, amount)) in [("Rent", "Office rent", 90_000), ("Salaries", "Team salaries", 240_000), ("Marketing", "Ads", 30_000), ("Delivery", "Courier service", 7_600), ("Rent", "Office rent", 90_000)].iter().enumerate() {
        finance_entries::ActiveModel { workspace_id: Set(pid), kind: Set("expense".into()), amount_minor: Set(*amount), currency: Set("RUB".into()), category: Set((*category).into()), note: Set((*note).into()), occurred_on: Set(today - Duration::days(i as i64 * 25)), ..Default::default() }.insert(db).await?;
    }
    Ok(())
}

async fn leads_and_tasks(db: &DatabaseTransaction, pid: i64, team: &Team) -> Result<()> {
    let rows = [
        ("Dana Whitfield", "Hooli", "New", 35, None),
        ("Marco Rossi", "Globex", "New", 42, None),
        ("Priya Nair", "Initech", "Qualified", 68, None),
        ("Tomas Silva", "Stark Industries", "Qualified", 74, None),
        ("Hana Suzuki", "Wonka Foods", "Proposal", 81, None),
        ("Lena Hansen", "Acme Corp", "Proposal", 77, None),
        ("Omar Okafor", "Cyberdyne", "Negotiation", 88, None),
        ("Sofia Moreau", "Pied Piper", "Negotiation", 91, None),
        ("Jonas Mueller", "Wayne Enterprises", "Won", 100, Some("Signed the annual plan")),
        ("Irene Novak", "Soylent", "Won", 100, Some("Referred by a partner")),
        ("Victor Kowalski", "Umbrella Health", "Lost", 20, Some("Chose a competitor")),
        ("Nina Ferrari", "Oscorp", "Lost", 15, Some("No budget this year")),
    ];
    for (name, company, status, score, reason) in rows {
        leads::ActiveModel { workspace_id: Set(pid), name: Set(name.into()), company: Set(company.into()), email: Set(format!("{}@{}.example", slug(name), slug(company))), status: Set(status.into()), qualification_score: Set(score), outcome_reason: Set(reason.map(str::to_string)), ..Default::default() }.insert(db).await?;
    }
    let today = Utc::now().date_naive();
    let rows = [
        ("Call Dana about the pilot", "Agree on the start date and the success criteria.", "high", "todo", "black-widow", -2),
        ("Prepare the Globex proposal", "Two options: the Team plan and the Business plan.", "high", "in_progress", "spider-man", 0),
        ("Send the onboarding checklist", "", "medium", "todo", "black-widow", 1),
        ("Review Q4 pipeline", "", "medium", "in_progress", "hulk", 2),
        ("Update the pricing sheet", "", "low", "todo", "spider-man", 3),
        ("Follow up with Stark Industries", "", "high", "todo", "hulk", 4),
        ("Clean duplicate contacts", "", "low", "done", "black-widow", -5),
        ("Draft the renewal quote", "", "medium", "done", "spider-man", -3),
        ("Schedule the product demo", "", "medium", "todo", "black-widow", 6),
        ("Collect testimonials", "", "low", "in_progress", "hulk", 8),
    ];
    let mut ids = Vec::new();
    for (title, description, priority, status, assignee, days) in rows {
        let t = tasks::ActiveModel { workspace_id: Set(pid),
            title: Set(title.into()),
            description: Set((!description.is_empty()).then(|| description.to_string())),
            due_date: Set(Some(today + Duration::days(days))),
            priority: Set(priority.into()),
            assignee: Set(Some(team.name(assignee).into())),
            status: Set(status.into()),
            ..Default::default()
        }
        .insert(db)
        .await?;
        ids.push(t.id);
    }
    let now = Utc::now().timestamp();
    // a finished work session, one still running, and a private reminder
    task_time_entries::ActiveModel { task_id: Set(ids[1]), started_at: Set(now - 7_200), stopped_at: Set(Some(now - 5_400)), ..Default::default() }.insert(db).await?;
    task_time_entries::ActiveModel { task_id: Set(ids[3]), started_at: Set(now - 900), ..Default::default() }.insert(db).await?;
    task_reminders::ActiveModel { task_id: Set(ids[0]), message: Set("Ask for the security questionnaire".into()), created_at: Set(now - 3_600), ..Default::default() }.insert(db).await?;
    task_reminders::ActiveModel { task_id: Set(ids[1]), message: Set("Check the discount limit with finance".into()), created_at: Set(now - 1_800), ..Default::default() }.insert(db).await?;
    Ok(())
}

async fn catalog(db: &DatabaseTransaction, pid: i64) -> Result<()> {
    let rows = [
        ("Starter plan", "PLAN-START", 29.0, "in_stock"),
        ("Team plan", "PLAN-TEAM", 99.0, "in_stock"),
        ("Business plan", "PLAN-BIZ", 249.0, "in_stock"),
        ("Onboarding workshop", "SRV-ONBOARD", 1250.0, "in_stock"),
        ("Data migration", "SRV-MIGRATE", 3400.0, "low_stock"),
        ("Priority support", "SRV-SUPPORT", 490.0, "in_stock"),
        ("Branded mug", "GOODS-MUG", 12.0, "in_stock"),
        ("Hoodie", "GOODS-HOODIE", 45.0, "low_stock"),
        ("Sticker pack", "GOODS-STICKERS", 6.0, "out_of_stock"),
        ("Conference pass", "EVENT-PASS", 320.0, "in_stock"),
    ];
    let mut made = Vec::new();
    for (name, sku, price, stock) in rows {
        made.push(products::ActiveModel { workspace_id: Set(pid), name: Set(name.into()), sku: Set(sku.into()), description: Set(format!("{name} from the AnvilCode CRM catalog.")), price: Set(price), stock_status: Set(stock.into()), ..Default::default() }.insert(db).await?);
    }
    let entry = |i: usize, tiers: serde_json::Value| json!({ "product_id": made[i].id.to_string(), "sku": made[i].sku, "name": made[i].name, "tiers": tiers });
    let plans = json!([
        entry(0, json!([{ "min_quantity": 1, "unit_price_minor": 2900 }, { "min_quantity": 10, "unit_price_minor": 2500 }])),
        entry(1, json!([{ "min_quantity": 1, "unit_price_minor": 9900 }, { "min_quantity": 5, "unit_price_minor": 8900 }, { "min_quantity": 20, "unit_price_minor": 7900 }])),
        entry(2, json!([{ "min_quantity": 1, "unit_price_minor": 24900 }])),
        entry(5, json!([{ "min_quantity": 1, "unit_price_minor": 49000 }])),
    ]);
    let (a, b, c) = (made[0].id.to_string(), made[1].id.to_string(), made[5].id.to_string());
    price_books::ActiveModel { workspace_id: Set(pid),
        name: Set("Standard plans (USD)".into()),
        currency: Set("USD".into()),
        entries: Set(plans),
        bundles: Set(json!([{ "id": "plan-support", "name": "Team plan with priority support", "product_ids": [b, c], "discount_basis_points": 1000 }, { "id": "starter-team", "name": "Starter and Team", "product_ids": [a, made[1].id.to_string()], "discount_basis_points": 500 }])),
        ..Default::default()
    }
    .insert(db)
    .await?;
    price_books::ActiveModel { workspace_id: Set(pid),
        name: Set("Services (EUR)".into()),
        currency: Set("EUR".into()),
        entries: Set(json!([entry(3, json!([{ "min_quantity": 1, "unit_price_minor": 115_000 }, { "min_quantity": 3, "unit_price_minor": 99_000 }])), entry(4, json!([{ "min_quantity": 1, "unit_price_minor": 320_000 }]))])),
        bundles: Set(json!([])),
        ..Default::default()
    }
    .insert(db)
    .await?;

    let quote = |n: &str, who: &str, mail: &str, status: &str, lines: serde_json::Value, total: i64, valid: Option<&str>, notes: Option<&str>| quotes::ActiveModel { workspace_id: Set(pid),
        quote_number: Set(n.into()),
        customer_name: Set(who.into()),
        customer_email: Set(mail.into()),
        currency: Set("USD".into()),
        line_items: Set(lines),
        total_minor: Set(total),
        status: Set(status.into()),
        valid_until: Set(valid.map(str::to_string)),
        notes: Set(notes.map(str::to_string)),
        ..Default::default()
    };
    let q1 = quote("Q-DEMO0001", "Globex", "procurement@globex.example", "Sent", json!([{ "description": "Business plan, 12 months", "quantity": 12, "unit_price_minor": 24900 }, { "description": "Onboarding workshop", "quantity": 1, "unit_price_minor": 125_000 }]), 423_800, Some("30 days"), Some("Payment within 14 days of the invoice.")).insert(db).await?;
    quote("Q-DEMO0002", "Hooli", "legal@hooli.example", "Draft", json!([{ "description": "Team plan, 10 seats", "quantity": 10, "unit_price_minor": 9900 }]), 99_000, None, None).insert(db).await?;
    quote("Q-DEMO0003", "Initech", "peter@initech.example", "Accepted", json!([{ "description": "Data migration", "quantity": 1, "unit_price_minor": 340_000 }, { "description": "Priority support", "quantity": 2, "unit_price_minor": 49_000 }]), 438_000, Some("Accepted on signing"), None).insert(db).await?;
    documents::ActiveModel { workspace_id: Set(pid), quote_id: Set(Some(q1.id)), title: Set("Globex order form".into()), content: Set("Order form for the Business plan.\n\nTerm: 12 months. Billing: annual in advance. Support: business hours.".into()), status: Set("Draft".into()), ..Default::default() }.insert(db).await?;
    documents::ActiveModel { workspace_id: Set(pid), quote_id: Set(None), title: Set("Onboarding checklist".into()), content: Set("1. Create the workspace.\n2. Invite the team.\n3. Import the contacts.\n4. Schedule the kickoff call.".into()), status: Set("Final".into()), ..Default::default() }.insert(db).await?;
    Ok(())
}

async fn support(db: &DatabaseTransaction, pid: i64) -> Result<()> {
    let rows = [
        ("Cannot reset my password", "The reset email never arrives.", "high", "open"),
        ("Invoice shows the wrong VAT", "Please reissue invoice 1042.", "medium", "in_progress"),
        ("Export to CSV is slow", "Exporting 10k rows takes a minute.", "low", "open"),
        ("Add a teammate", "How do I invite a new colleague?", "low", "resolved"),
        ("Webhook returns 500", "Our webhook endpoint fails on quote.created.", "high", "in_progress"),
        ("Change the billing email", "We moved to billing@globex.example.", "low", "closed"),
        ("Dark mode glitch", "Some badges are unreadable in dark mode.", "medium", "open"),
        ("Need an API key", "Requesting a key for the sandbox.", "medium", "resolved"),
    ];
    for (title, description, priority, status) in rows {
        support_tickets::ActiveModel { workspace_id: Set(pid), title: Set(title.into()), description: Set(description.into()), priority: Set(priority.into()), status: Set(status.into()), ..Default::default() }.insert(db).await?;
    }
    Ok(())
}

async fn directory(db: &DatabaseTransaction, pid: i64) -> Result<()> {
    let rows = [
        ("Hooli", "Technology", "https://hooli.example", "+1 415 555 0101"),
        ("Globex", "Manufacturing", "https://globex.example", "+1 212 555 0102"),
        ("Initech", "Software", "https://initech.example", "+1 512 555 0103"),
        ("Stark Industries", "Defense", "https://stark.example", "+1 310 555 0104"),
        ("Wonka Foods", "Food & Beverage", "https://wonka.example", "+44 20 5550 0105"),
        ("Pied Piper", "Technology", "https://piedpiper.example", "+1 650 555 0106"),
        ("Wayne Enterprises", "Conglomerate", "https://wayne.example", "+1 718 555 0107"),
        ("Umbrella Health", "Healthcare", "https://umbrella.example", "+49 30 5550 0108"),
    ];
    let mut made = Vec::new();
    for (name, industry, website, phone) in rows {
        made.push(customers::ActiveModel { workspace_id: Set(pid), name: Set(name.into()), industry: Set(industry.into()), website: Set(website.into()), phone: Set(phone.into()), ..Default::default() }.insert(db).await?);
    }
    let people = [(0, "Dana Whitfield", "Head of Operations", "+1 415 555 0111"), (0, "Gavin Belson", "Chief Executive", "+1 415 555 0112"), (1, "Marco Rossi", "Procurement Lead", "+1 212 555 0121"), (2, "Peter Gibbons", "Engineering Manager", "+1 512 555 0131"), (3, "Pepper Potts", "Chief Operating Officer", "+1 310 555 0141")];
    for (i, name, title, phone) in people {
        let email = format!("{}@{}.example", slug(name), slug(&made[i].name));
        customer_contacts::ActiveModel { customer_id: Set(made[i].id), name: Set(name.into()), email: Set(email), title: Set(title.into()), phone: Set(phone.into()), ..Default::default() }.insert(db).await?;
    }
    Ok(())
}

async fn rules(db: &DatabaseTransaction, pid: i64, team: &Team) -> Result<()> {
    let hot = format!("Assign hot leads to {}", team.name("black-widow"));
    let rows = [
        (hot.as_str(), "qualification_score", "greater_than", "80", "assign_owner", "black-widow", true),
        ("Qualify well scored new leads", "qualification_score", "greater_than", "60", "set_lead_status", "Qualified", true),
        ("Follow up on lost leads", "lead_status", "equals", "Lost", "create_task", "Call to learn why the deal was lost", false),
        ("Review stalled proposals", "lead_status", "equals", "Proposal", "create_task", "Check the proposal status", false),
    ];
    for (name, field, op, value, kind, action, enabled) in rows {
        automation_rules::ActiveModel { workspace_id: Set(pid), name: Set(name.into()), cond_field: Set(field.into()), cond_operator: Set(op.into()), cond_value: Set(value.into()), action_kind: Set(kind.into()), action_value: Set(action.into()), enabled: Set(enabled), ..Default::default() }.insert(db).await?;
    }
    Ok(())
}

/// A project with its roadmap: the site and the phone app of a shop, features in every state. The same in frontend/server/db/seed.ts.
async fn roadmap(db: &DatabaseTransaction, pid: i64) -> Result<()> {
    let project = projects::ActiveModel {
        workspace_id: Set(pid),
        name: Set("Online store".into()),
        website: Set("https://store.example".into()),
        description: Set("The site and the phone app of the shop.".into()),
        next_steps: Set(json!(["Release the saved addresses", "Build the wish list in the phone app", "Write a browser test for the search"])),
        ..Default::default()
    }
    .insert(db)
    .await?;
    // (group, name, description, web, phone, web release, phone release, tests, missing, test files)
    let rows = [
        ("Catalog", "Product pages", "Photos, the price, the stock and similar products.", "done", "done", "production", "production", "both", "", "e2e/product.spec.ts;api/product.test.ts"),
        ("Catalog", "Search", "Search by name with filters by price and category.", "done", "partial", "production", "production", "api", "The phone app has no filters", "api/search.test.ts"),
        ("Catalog", "Wish list", "A customer keeps products for later.", "done", "missing", "staging", "none", "both", "Not in the phone app yet", "e2e/wish-list.spec.ts;api/wish-list.test.ts"),
        ("Orders", "Cart and checkout", "The cart, the delivery and the payment.", "done", "done", "production", "production", "e2e", "", "e2e/checkout.spec.ts"),
        ("Orders", "Saved addresses", "A customer picks an address of an earlier order.", "done", "missing", "local", "none", "none", "Not in the phone app yet", ""),
        ("Orders", "Returns", "A customer asks to return an order and follows the answer.", "missing", "missing", "none", "none", "none", "The rules of a return are not decided", ""),
        ("Administration", "Stock import", "The stock comes from a file once a day.", "partial", "na", "staging", "none", "api", "Errors of the file are not shown", "api/import.test.ts"),
    ];
    let list = |s: &str| json!(s.split(';').filter(|x| !x.is_empty()).collect::<Vec<_>>());
    for (i, (group, name, description, web, phone, web_release, phone_release, tests, missing, file)) in rows.into_iter().enumerate() {
        project_features::ActiveModel {
            workspace_id: Set(pid),
            project_id: Set(project.id),
            position: Set(i32::try_from(i).unwrap_or_default()),
            group_name: Set(group.into()),
            name: Set(name.into()),
            description: Set(description.into()),
            web: Set(web.into()),
            phone: Set(phone.into()),
            web_release: Set(web_release.into()),
            phone_release: Set(phone_release.into()),
            tests: Set(tests.into()),
            rerun: Set(name == "Wish list"),
            missing: Set(list(missing)),
            tasks: Set(json!([])),
            test_files: Set(list(file)),
            ..Default::default()
        }
        .insert(db)
        .await?;
    }
    Ok(())
}

async fn team_hub(db: &DatabaseTransaction, pid: i64, team: &Team) -> Result<()> {
    let now = Utc::now();
    let articles = [
        ("How we qualify a lead", "The score, the stages and when a lead is closed.", "A lead starts as New with a score of 0.\n\nRaise the score as we learn more about the budget, the need and the timing. Above 60 the lead is Qualified; a proposal is sent once the need is clear.\n\nWon and Lost leads always carry a reason: it is the best material for the next review of the pipeline.", "black-widow", 5),
        ("Support response times", "What \"first reply\" means for every priority.", "High priority tickets get a first reply within 2 hours, medium within one working day, low within three.\n\nA ticket is resolved when the customer confirms it, and closed after a week without an answer.", "spider-man", 3),
        ("Writing a quote", "Lines, totals, validity and notes.", "Use the price book for the currency of the customer. The total is the sum of quantity times unit price over the lines.\n\nMention the validity of the offer and the payment terms in the notes.", "black-widow", 1),
    ];
    // the author ids and the @mentions are the handles of the people (the part of the e-mail before the @), which are their slugs
    for (title, summary, body, author, days) in articles {
        wiki_articles::ActiveModel { workspace_id: Set(pid), title: Set(title.into()), summary: Set(summary.into()), body: Set(body.into()), author_id: Set(author.into()), author_name: Set(team.name(author).into()), updated_at: Set((now - Duration::days(days)).fixed_offset()), ..Default::default() }.insert(db).await?;
    }
    let first_task = tasks::Entity::find().filter(tasks::Column::WorkspaceId.eq(pid)).one(db).await?.map(|t| t.id.to_string()).unwrap_or_else(|| "1".into());
    let first_contact = contacts::Entity::find().filter(contacts::Column::WorkspaceId.eq(pid)).one(db).await?.map(|c| c.id.to_string()).unwrap_or_else(|| "1".into());
    let rows = [
        ("task", first_task.clone(), "spider-man", "@iron-man can you take the call with Dana? I will prepare the pilot plan.", 120),
        ("task", first_task, "black-widow", "Done with the questionnaire, @spider-man and @hermione-granger please review.", 60),
        ("contact", first_contact, "spider-man", "Met them at the conference, interested in the Team plan. @iron-man", 30),
        ("deal", "Globex".into(), "black-widow", "The Globex deal waits for legal; nothing to do for now.", 10),
    ];
    for (entity_type, entity_id, author_id, body, minutes) in rows {
        let author_name = team.name(author_id);
        let at = (now - Duration::minutes(minutes)).fixed_offset();
        let mentions = crate::services::team_hub::mentions_in(body);
        let c = comments::ActiveModel { workspace_id: Set(pid), entity_type: Set(entity_type.into()), entity_id: Set(entity_id), author_id: Set(author_id.into()), author_name: Set(author_name.into()), body: Set(body.into()), mentions: Set(json!(mentions)), created_at: Set(at), ..Default::default() }.insert(db).await?;
        for target in mentions.into_iter().filter(|m| m != author_id) {
            notifications::ActiveModel { workspace_id: Set(pid),
                user_id: Set(target),
                actor_id: Set(author_id.into()),
                actor_name: Set(author_name.into()),
                kind: Set("mention".into()),
                message: Set(format!("{author_name} mentioned you in a comment")),
                entity_type: Set(c.entity_type.clone()),
                entity_id: Set(c.entity_id.clone()),
                comment_id: Set(c.id),
                read: Set(false),
                created_at: Set(at),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_makes_the_requested_number_of_distinct_contacts() {
        let contacts = demo_contacts(1_000);
        assert_eq!(contacts.len(), 1_000);
        let emails: HashSet<_> = contacts.iter().map(|c| &c.email).collect();
        assert_eq!(emails.len(), 1_000);
    }

    #[test]
    fn the_data_is_the_same_on_every_run() {
        let (a, b) = (demo_contacts(50), demo_contacts(50));
        assert!(a.iter().zip(&b).all(|(x, y)| x.name == y.name && x.email == y.email));
    }

    #[test]
    fn every_contact_has_a_name_and_a_valid_looking_email() {
        for c in demo_contacts(300) {
            assert!(!c.name.trim().is_empty());
            assert!(crate::services::util::valid_email(&c.email), "{}", c.email);
        }
    }

    #[test]
    fn some_contacts_lack_a_company_or_a_title_and_companies_repeat() {
        let contacts = demo_contacts(1_000);
        let no_company = contacts.iter().filter(|c| c.company.is_empty()).count();
        let no_title = contacts.iter().filter(|c| c.title.is_empty()).count();
        let companies: HashSet<_> = contacts.iter().map(|c| c.company.as_str()).collect();
        assert!((10..150).contains(&no_company), "{no_company}");
        assert!((40..250).contains(&no_title), "{no_title}");
        assert!(companies.len() > 30 && companies.len() < 60);
    }

    #[test]
    fn slugs_are_lowercase_and_dash_separated() {
        assert_eq!(slug("Berners-Lee"), "berners-lee");
        assert_eq!(slug("Sparck Jones"), "sparck-jones");
    }
}
