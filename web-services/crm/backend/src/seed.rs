//! The demo data of a development environment: a thousand deterministic contacts (so the list can be tried with real paging, sorting and filtering), leads in every stage, tasks with
//! timers and reminders, products, price books, quotes and documents, support tickets, accounts with their people, automation rules, wiki articles, and comments with @mentions
//! and the notifications they made. Every table is filled only while it is empty, so a restart adds nothing twice; `SEED=always` wipes the CRM tables first, `SEED=off` seeds nothing,
//! `SEED_CONTACTS` changes the number of contacts (0 = none).
use std::collections::HashSet;

use chrono::{Duration, Utc};
use loco_rs::prelude::*;
use sea_orm::{ConnectionTrait, EntityTrait, PaginatorTrait};
use serde_json::json;

use crate::models::_entities::{
    account_contacts, accounts, automation_rules, comments, contacts, documents, leads, notifications, price_books, products, quotes, support_tickets, task_reminders,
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

async fn empty<E: EntityTrait>(db: &DatabaseConnection) -> Result<bool>
where
    E::Model: Send + Sync,
{
    Ok(E::find().count(db).await? == 0)
}

/// Fills the empty tables of the CRM with the demo data (see the module docs).
///
/// # Errors
/// When the database refuses.
pub async fn run(ctx: &AppContext) -> Result<()> {
    let db = &ctx.db;
    match std::env::var("SEED").unwrap_or_default().trim() {
        "off" => {
            tracing::info!("seeding disabled (SEED=off)");
            return Ok(());
        }
        "always" => {
            db.execute_unprepared("TRUNCATE leads, contacts, accounts, tasks, products, price_books, quotes, support_tickets, automation_rules, comments, wiki_articles RESTART IDENTITY CASCADE").await?;
        }
        _ => {}
    }
    if empty::<contacts::Entity>(db).await? {
        let list = demo_contacts(contact_count());
        let n = list.len();
        for chunk in list.chunks(250) {
            contacts::Entity::insert_many(chunk.iter().map(|c| contacts::ActiveModel { name: Set(c.name.clone()), email: Set(c.email.clone()), company: Set(c.company.clone()), title: Set(c.title.clone()), ..Default::default() })).exec(db).await?;
        }
        tracing::info!(contacts = n, "seeded demo contacts");
    }
    if empty::<leads::Entity>(db).await? {
        leads_and_tasks(db).await?;
    }
    if empty::<products::Entity>(db).await? {
        catalog(db).await?;
    }
    if empty::<support_tickets::Entity>(db).await? {
        support(db).await?;
    }
    if empty::<accounts::Entity>(db).await? {
        directory(db).await?;
    }
    if empty::<automation_rules::Entity>(db).await? {
        rules(db).await?;
    }
    if empty::<wiki_articles::Entity>(db).await? {
        team_hub(db).await?;
    }
    Ok(())
}

async fn leads_and_tasks(db: &DatabaseConnection) -> Result<()> {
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
        leads::ActiveModel { name: Set(name.into()), company: Set(company.into()), email: Set(format!("{}@{}.example", slug(name), slug(company))), status: Set(status.into()), qualification_score: Set(score), outcome_reason: Set(reason.map(str::to_string)), ..Default::default() }.insert(db).await?;
    }
    let today = Utc::now().date_naive();
    let rows = [
        ("Call Dana about the pilot", "Agree on the start date and the success criteria.", "high", "todo", "Alex", -2),
        ("Prepare the Globex proposal", "Two options: the Team plan and the Business plan.", "high", "in_progress", "Sam", 0),
        ("Send the onboarding checklist", "", "medium", "todo", "Alex", 1),
        ("Review Q4 pipeline", "", "medium", "in_progress", "Priya", 2),
        ("Update the pricing sheet", "", "low", "todo", "Sam", 3),
        ("Follow up with Stark Industries", "", "high", "todo", "Priya", 4),
        ("Clean duplicate contacts", "", "low", "done", "Alex", -5),
        ("Draft the renewal quote", "", "medium", "done", "Sam", -3),
        ("Schedule the product demo", "", "medium", "todo", "Alex", 6),
        ("Collect testimonials", "", "low", "in_progress", "Priya", 8),
    ];
    let mut ids = Vec::new();
    for (title, description, priority, status, assignee, days) in rows {
        let t = tasks::ActiveModel {
            title: Set(title.into()),
            description: Set((!description.is_empty()).then(|| description.to_string())),
            due_date: Set(Some(today + Duration::days(days))),
            priority: Set(priority.into()),
            assignee: Set(Some(assignee.into())),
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

async fn catalog(db: &DatabaseConnection) -> Result<()> {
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
        made.push(products::ActiveModel { name: Set(name.into()), sku: Set(sku.into()), description: Set(format!("{name} from the AnvilCode CRM catalog.")), price: Set(price), stock_status: Set(stock.into()), ..Default::default() }.insert(db).await?);
    }
    let entry = |i: usize, tiers: serde_json::Value| json!({ "product_id": made[i].id.to_string(), "sku": made[i].sku, "name": made[i].name, "tiers": tiers });
    let plans = json!([
        entry(0, json!([{ "min_quantity": 1, "unit_price_minor": 2900 }, { "min_quantity": 10, "unit_price_minor": 2500 }])),
        entry(1, json!([{ "min_quantity": 1, "unit_price_minor": 9900 }, { "min_quantity": 5, "unit_price_minor": 8900 }, { "min_quantity": 20, "unit_price_minor": 7900 }])),
        entry(2, json!([{ "min_quantity": 1, "unit_price_minor": 24900 }])),
        entry(5, json!([{ "min_quantity": 1, "unit_price_minor": 49000 }])),
    ]);
    let (a, b, c) = (made[0].id.to_string(), made[1].id.to_string(), made[5].id.to_string());
    price_books::ActiveModel {
        name: Set("Standard plans (USD)".into()),
        currency: Set("USD".into()),
        entries: Set(plans),
        bundles: Set(json!([{ "id": "plan-support", "name": "Team plan with priority support", "product_ids": [b, c], "discount_basis_points": 1000 }, { "id": "starter-team", "name": "Starter and Team", "product_ids": [a, made[1].id.to_string()], "discount_basis_points": 500 }])),
        ..Default::default()
    }
    .insert(db)
    .await?;
    price_books::ActiveModel {
        name: Set("Services (EUR)".into()),
        currency: Set("EUR".into()),
        entries: Set(json!([entry(3, json!([{ "min_quantity": 1, "unit_price_minor": 115_000 }, { "min_quantity": 3, "unit_price_minor": 99_000 }])), entry(4, json!([{ "min_quantity": 1, "unit_price_minor": 320_000 }]))])),
        bundles: Set(json!([])),
        ..Default::default()
    }
    .insert(db)
    .await?;

    let quote = |n: &str, who: &str, mail: &str, status: &str, lines: serde_json::Value, total: i64, valid: Option<&str>, notes: Option<&str>| quotes::ActiveModel {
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
    documents::ActiveModel { quote_id: Set(Some(q1.id)), title: Set("Globex order form".into()), content: Set("Order form for the Business plan.\n\nTerm: 12 months. Billing: annual in advance. Support: business hours.".into()), status: Set("Draft".into()), ..Default::default() }.insert(db).await?;
    documents::ActiveModel { quote_id: Set(None), title: Set("Onboarding checklist".into()), content: Set("1. Create the workspace.\n2. Invite the team.\n3. Import the contacts.\n4. Schedule the kickoff call.".into()), status: Set("Final".into()), ..Default::default() }.insert(db).await?;
    Ok(())
}

async fn support(db: &DatabaseConnection) -> Result<()> {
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
        support_tickets::ActiveModel { title: Set(title.into()), description: Set(description.into()), priority: Set(priority.into()), status: Set(status.into()), ..Default::default() }.insert(db).await?;
    }
    Ok(())
}

async fn directory(db: &DatabaseConnection) -> Result<()> {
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
        made.push(accounts::ActiveModel { name: Set(name.into()), industry: Set(industry.into()), website: Set(website.into()), phone: Set(phone.into()), ..Default::default() }.insert(db).await?);
    }
    let people = [(0, "Dana Whitfield", "Head of Operations", "+1 415 555 0111"), (0, "Gavin Belson", "Chief Executive", "+1 415 555 0112"), (1, "Marco Rossi", "Procurement Lead", "+1 212 555 0121"), (2, "Peter Gibbons", "Engineering Manager", "+1 512 555 0131"), (3, "Pepper Potts", "Chief Operating Officer", "+1 310 555 0141")];
    for (i, name, title, phone) in people {
        let email = format!("{}@{}.example", slug(name), slug(&made[i].name));
        account_contacts::ActiveModel { account_id: Set(made[i].id), name: Set(name.into()), email: Set(email), title: Set(title.into()), phone: Set(phone.into()), ..Default::default() }.insert(db).await?;
    }
    Ok(())
}

async fn rules(db: &DatabaseConnection) -> Result<()> {
    let rows = [
        ("Assign hot leads to Alex", "qualification_score", "greater_than", "80", "assign_owner", "alex", true),
        ("Qualify well scored new leads", "qualification_score", "greater_than", "60", "set_lead_status", "Qualified", true),
        ("Follow up on lost leads", "lead_status", "equals", "Lost", "create_task", "Call to learn why the deal was lost", false),
        ("Review stalled proposals", "lead_status", "equals", "Proposal", "create_task", "Check the proposal status", false),
    ];
    for (name, field, op, value, kind, action, enabled) in rows {
        automation_rules::ActiveModel { name: Set(name.into()), cond_field: Set(field.into()), cond_operator: Set(op.into()), cond_value: Set(value.into()), action_kind: Set(kind.into()), action_value: Set(action.into()), enabled: Set(enabled), ..Default::default() }.insert(db).await?;
    }
    Ok(())
}

async fn team_hub(db: &DatabaseConnection) -> Result<()> {
    let now = Utc::now();
    let articles = [
        ("How we qualify a lead", "The score, the stages and when a lead is closed.", "A lead starts as New with a score of 0.\n\nRaise the score as we learn more about the budget, the need and the timing. Above 60 the lead is Qualified; a proposal is sent once the need is clear.\n\nWon and Lost leads always carry a reason: it is the best material for the next review of the pipeline.", "alex", "Alex Morgan", 5),
        ("Support response times", "What \"first reply\" means for every priority.", "High priority tickets get a first reply within 2 hours, medium within one working day, low within three.\n\nA ticket is resolved when the customer confirms it, and closed after a week without an answer.", "sam", "Sam Lee", 3),
        ("Writing a quote", "Lines, totals, validity and notes.", "Use the price book for the currency of the customer. The total is the sum of quantity times unit price over the lines.\n\nMention the validity of the offer and the payment terms in the notes.", "alex", "Alex Morgan", 1),
    ];
    for (title, summary, body, id, name, days) in articles {
        wiki_articles::ActiveModel { title: Set(title.into()), summary: Set(summary.into()), body: Set(body.into()), author_id: Set(id.into()), author_name: Set(name.into()), updated_at: Set((now - Duration::days(days)).fixed_offset()), ..Default::default() }.insert(db).await?;
    }
    let first_task = tasks::Entity::find().one(db).await?.map(|t| t.id.to_string()).unwrap_or_else(|| "1".into());
    let first_contact = contacts::Entity::find().one(db).await?.map(|c| c.id.to_string()).unwrap_or_else(|| "1".into());
    let rows = [
        ("task", first_task.clone(), "sam", "Sam Lee", "@user can you take the call with Dana? I will prepare the pilot plan.", 120),
        ("task", first_task, "alex", "Alex Morgan", "Done with the questionnaire, @sam and @admin please review.", 60),
        ("contact", first_contact, "sam", "Sam Lee", "Met them at the conference, interested in the Team plan. @user", 30),
        ("deal", "Globex".into(), "alex", "Alex Morgan", "The Globex deal waits for legal; nothing to do for now.", 10),
    ];
    for (entity_type, entity_id, author_id, author_name, body, minutes) in rows {
        let at = (now - Duration::minutes(minutes)).fixed_offset();
        let mentions = crate::services::team_hub::mentions_in(body);
        let c = comments::ActiveModel { entity_type: Set(entity_type.into()), entity_id: Set(entity_id), author_id: Set(author_id.into()), author_name: Set(author_name.into()), body: Set(body.into()), mentions: Set(json!(mentions)), created_at: Set(at), ..Default::default() }.insert(db).await?;
        for target in mentions.into_iter().filter(|m| m != author_id) {
            notifications::ActiveModel {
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
