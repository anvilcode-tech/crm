//! Invoices: numbered invoices of a workspace, for any kind of business. A draft has a customer, lines (description, quantity, price) and a due date; it is
//! sent (then its lines are fixed), paid in one payment or in parts, or voided. A sent invoice past its due date with money still owed is overdue.
//! The customer may point at a record of another module by a loose link (`contacts.company`, `agency.project`, ...: a kind of the record registry, checked when
//! stored; the name is resolved by the UI). Depends on `anvilcrm-sdk` only.
//!
//! | part of the contract | here |
//! | --- | --- |
//! | migrations | `invoices`, `invoice_lines`, `invoice_payments` (`migrations/0001_invoices.sql`; `0002_no_link_label.sql`) |
//! | record kinds | `invoices.invoice` |
//! | workspace permissions | `invoices.read`, `invoices.write` (owner, admin: money is not for every member by default), `invoices.void` (owner) |
//! | routes (`/api/invoices`) | `GET /` (filters), `GET /summary`, `POST /`, `GET /{id}`, `PUT /{id}`, `DELETE /{id}`, `POST /{id}/send`, `POST /{id}/payments`, `DELETE /{id}/payments/{payment}`, `POST /{id}/void` |
//! | events out | `invoices.created`, `invoices.sent`, `invoices.payment`, `invoices.paid`, `invoices.voided` |
//! | events in | `agency.project.created`: a draft invoice for the advance (30 % of the budget) to the project's company, linked to the project (a loose link: without the agency module nothing arrives) |
//! | a counter | `invoices` |
//! | demo data | six invoices in a new demo workspace; [`insert_invoice`] for a seed that links invoices to its own records |
use anvilcrm_sdk::chrono::{Datelike, Days, NaiveDate};
use anvilcrm_sdk::prelude::*;
use anvilcrm_sdk::records::check_link;
use serde::{Deserialize, Serialize};

pub struct Invoices;

/// The share of the budget the advance invoice of a new project asks for, in percent.
const ADVANCE_PERCENT: i64 = 30;
const DEFAULT_CURRENCY: &str = "USD";
const DUE_DAYS: u64 = 14;

#[async_trait]
impl Module for Invoices {
    fn id(&self) -> &'static str {
        "invoices"
    }
    fn label(&self) -> &'static str {
        "Invoices"
    }
    fn version(&self) -> &'static str {
        env!("CARGO_PKG_VERSION")
    }
    fn migrations(&self) -> Vec<Migration> {
        migrations![1 => "0001_invoices.sql", 2 => "0002_no_link_label.sql"]
    }
    fn permissions(&self) -> Vec<Permission> {
        vec![
            Permission { code: "invoices.read", label: "See invoices and payments", default_roles: &[Role::Owner, Role::Admin] },
            Permission { code: "invoices.write", label: "Write and send invoices, record payments", default_roles: &[Role::Owner, Role::Admin] },
            Permission { code: "invoices.void", label: "Void a sent invoice", default_roles: &[Role::Owner] },
        ]
    }
    fn router(&self) -> Option<Router<AppState>> {
        Some(
            Router::new()
                .route("/", get(list).post(create))
                .route("/summary", get(summary))
                .route("/{id}", get(get_one).put(update).delete(remove))
                .route("/{id}/send", post(send))
                .route("/{id}/payments", post(add_payment))
                .route("/{id}/payments/{payment}", delete(remove_payment))
                .route("/{id}/void", post(void)),
        )
    }
    fn record_kinds(&self) -> Vec<RecordKind> {
        vec![RecordKind {
            kind: "invoices.invoice",
            label: "Invoice",
            plural: "Invoices",
            route: "/app/invoices/{id}",
            permission: "invoices.read",
            titles_sql: "SELECT id, 'INV-' || lpad(number::text, 4, '0') AS title, customer AS subtitle FROM invoices WHERE workspace_id = $1 AND id = ANY($2)",
            search_sql: "SELECT id, 'INV-' || lpad(number::text, 4, '0') AS title, customer AS subtitle FROM invoices
                          WHERE workspace_id = $1 AND (customer ILIKE $2 OR 'INV-' || lpad(number::text, 4, '0') ILIKE $2) ORDER BY number DESC LIMIT $3",
        }]
    }
    fn stats(&self) -> Vec<Arc<dyn StatSource>> {
        vec![Arc::new(TableCount { key: "invoices", label: "Invoices", table: "invoices" })]
    }
    async fn demo_data(&self, tx: &mut sqlx::PgConnection, demo: &DemoWorkspace) -> ApiResult<()> {
        let rows: [(&str, &str, i64, &str, &[(&str, f64, i64)], i64); 6] = [
            ("Corner Cafe", "orders@cornercafe.example", -40, "paid", &[("Bread, 30 loaves a day, March", 30.0, 9_000)], 270_000),
            ("Corner Cafe", "orders@cornercafe.example", -10, "sent", &[("Bread, 30 loaves a day, April", 30.0, 9_000), ("Croissants", 60.0, 2_500)], 0),
            ("Green Office", "admin@greenoffice.example", -25, "sent", &[("Milk for the office, 4 weeks", 4.0, 12_000)], 20_000),
            ("Green Office", "admin@greenoffice.example", -3, "sent", &[("Catering for the team day", 1.0, 85_000)], 0),
            ("Sunrise School", "canteen@sunrise.example", 0, "draft", &[("Milk, 200 bottles", 200.0, 1_100), ("Delivery", 1.0, 5_000)], 0),
            ("Hotel Riviera", "kitchen@riviera.example", -60, "void", &[("Pastry for the breakfast buffet", 1.0, 40_000)], 0),
        ];
        for (customer, email, issued, status, lines, paid) in rows {
            let issued_on = add_days(today(), issued);
            insert_invoice(
                &mut *tx,
                &SeedInvoice {
                    workspace_id: demo.workspace_id,
                    customer,
                    customer_email: email,
                    link: None,
                    currency: DEFAULT_CURRENCY,
                    issued_on,
                    due_on: add_days(issued_on, 14),
                    status,
                    lines,
                    paid_minor: paid,
                    created_by: Some(demo.owner_id),
                },
            )
            .await?;
        }
        Ok(())
    }
    fn subscribes(&self) -> &'static [&'static str] {
        &["agency.project.created"]
    }
    async fn on_event(&self, state: &AppState, e: &Event) -> ApiResult<()> {
        let p = &e.payload;
        let (Some(ws), Some(project), Some(project_id), Some(company_id), Some(budget)) = (
            e.workspace_id,
            p.get("name").and_then(Value::as_str),
            p.get("id").and_then(Value::as_str).and_then(|v| v.parse::<Uuid>().ok()),
            p.get("company_id").and_then(Value::as_str).and_then(|v| v.parse::<Uuid>().ok()),
            p.get("budget_minor").and_then(Value::as_i64),
        ) else {
            return Ok(());
        };
        // the customer is the project's company (a record of the core), its e-mail the company's
        let mut conn = state.db.acquire().await?;
        let company: Option<(String, String)> = sqlx::query_as("SELECT name, email FROM contacts_companies WHERE id = $1 AND workspace_id = $2")
            .bind(company_id)
            .bind(ws)
            .fetch_optional(&mut *conn)
            .await?;
        drop(conn);
        let Some((customer, email)) = company else { return Ok(()) };
        let advance = budget * ADVANCE_PERCENT / 100;
        if advance <= 0 {
            return Ok(());
        }
        let line = format!("Advance payment, {ADVANCE_PERCENT}%: {project}");
        let mut tx = state.db.begin().await?;
        let currency = last_currency(&mut tx, ws).await?;
        let issued_on = today();
        let id = insert_invoice(
            &mut tx,
            &SeedInvoice {
                workspace_id: ws,
                customer: &customer,
                customer_email: &email,
                link: Some(("agency.project", project_id)),
                currency: &currency,
                issued_on,
                due_on: add_days(issued_on, i64::try_from(DUE_DAYS).unwrap_or(14)),
                status: "draft",
                lines: &[(&line, 1.0, advance)],
                paid_minor: 0,
                created_by: e.actor_id,
            },
        )
        .await?;
        sqlx::query("UPDATE invoices SET source = 'event' WHERE id = $1").bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
        Ok(())
    }
}

fn today() -> NaiveDate {
    Utc::now().date_naive()
}

fn add_days(d: NaiveDate, n: i64) -> NaiveDate {
    if n >= 0 { d.checked_add_days(Days::new(n.unsigned_abs())) } else { d.checked_sub_days(Days::new(n.unsigned_abs())) }.unwrap_or(d)
}

/// The currency of the workspace's latest invoice, so a new one (and the advance of a new project) keeps it; USD for the first.
async fn last_currency(tx: &mut sqlx::PgConnection, workspace_id: Uuid) -> ApiResult<String> {
    let c: Option<String> = sqlx::query_scalar("SELECT currency FROM invoices WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 1").bind(workspace_id).fetch_optional(&mut *tx).await?;
    Ok(c.unwrap_or_else(|| DEFAULT_CURRENCY.to_owned()))
}

/// The next number of the workspace. The advisory lock (released at the end of the transaction) keeps two invoices made at once from taking the same one.
async fn next_number(tx: &mut sqlx::PgConnection, workspace_id: Uuid) -> ApiResult<i32> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('invoices:' || $1::text))").bind(workspace_id).execute(&mut *tx).await?;
    Ok(sqlx::query_scalar("SELECT COALESCE(max(number), 0) + 1 FROM invoices WHERE workspace_id = $1").bind(workspace_id).fetch_one(&mut *tx).await?)
}

/// The amount of a line in minor units: quantity times price, rounded to the nearest unit.
#[allow(clippy::cast_possible_truncation, clippy::cast_precision_loss)]
fn line_amount(quantity: f64, unit_price_minor: i64) -> i64 {
    (quantity * unit_price_minor as f64).round() as i64
}

/// An invoice for a seed (the demo workspace, or the lab's example workspaces that link invoices to records of other modules) or for an event.
pub struct SeedInvoice<'a> {
    pub workspace_id: Uuid,
    pub customer: &'a str,
    pub customer_email: &'a str,
    /// `(kind, id, label)`: `("contacts.company", id, "Northwind Bakery")`
    pub link: Option<(&'a str, Uuid)>,
    pub currency: &'a str,
    pub issued_on: NaiveDate,
    pub due_on: NaiveDate,
    /// `draft`, `sent`, `paid` or `void`
    pub status: &'a str,
    /// `(description, quantity, unit price in minor units)`
    pub lines: &'a [(&'a str, f64, i64)],
    /// one payment of this amount on the due date (or today, if that is later); `paid` invoices are paid in full whatever this says
    pub paid_minor: i64,
    pub created_by: Option<Uuid>,
}

/// Inserts an invoice with its lines and payment directly (no events), with the next number of the workspace.
pub async fn insert_invoice(tx: &mut sqlx::PgConnection, i: &SeedInvoice<'_>) -> ApiResult<Uuid> {
    let number = next_number(&mut *tx, i.workspace_id).await?;
    let total: i64 = i.lines.iter().map(|(_, q, p)| line_amount(*q, *p)).sum();
    let paid = if i.status == "paid" { total } else { i.paid_minor.clamp(0, total) };
    let (kind, link_id) = i.link.map_or(("", None), |(k, id)| (k, Some(id)));
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO invoices (workspace_id, number, customer, customer_email, link_kind, link_id, currency, status, issued_on, due_on, total_minor, paid_minor, created_by,
                               sent_at, paid_at, voided_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                 CASE WHEN $8 <> 'draft' THEN $9::timestamptz END, CASE WHEN $8 = 'paid' THEN now() END, CASE WHEN $8 = 'void' THEN now() END)
         RETURNING id",
    )
    .bind(i.workspace_id)
    .bind(number)
    .bind(i.customer)
    .bind(i.customer_email)
    .bind(kind)
    .bind(link_id)
    .bind(i.currency)
    .bind(i.status)
    .bind(i.issued_on)
    .bind(i.due_on)
    .bind(total)
    .bind(paid)
    .bind(i.created_by)
    .fetch_one(&mut *tx)
    .await?;
    insert_lines(&mut *tx, id, i.lines.iter().map(|(d, q, p)| ((*d).to_owned(), *q, *p))).await?;
    if paid > 0 {
        sqlx::query("INSERT INTO invoice_payments (invoice_id, amount_minor, paid_on, created_by) VALUES ($1, $2, $3, $4)")
            .bind(id)
            .bind(paid)
            .bind(i.due_on.min(today()))
            .bind(i.created_by)
            .execute(&mut *tx)
            .await?;
    }
    Ok(id)
}

async fn insert_lines(tx: &mut sqlx::PgConnection, invoice_id: Uuid, lines: impl Iterator<Item = (String, f64, i64)>) -> ApiResult<i64> {
    let mut total = 0;
    for (n, (description, quantity, price)) in lines.enumerate() {
        let amount = line_amount(quantity, price);
        total += amount;
        sqlx::query("INSERT INTO invoice_lines (invoice_id, position, description, quantity, unit_price_minor, amount_minor) VALUES ($1, $2, $3, $4, $5, $6)")
            .bind(invoice_id)
            .bind(i16::try_from(n + 1).unwrap_or(i16::MAX))
            .bind(description)
            .bind(quantity)
            .bind(price)
            .bind(amount)
            .execute(&mut *tx)
            .await?;
    }
    Ok(total)
}

#[derive(Serialize, sqlx::FromRow)]
struct Invoice {
    id: Uuid,
    number: i32,
    customer: String,
    customer_email: String,
    link_kind: String,
    link_id: Option<Uuid>,
    currency: String,
    status: String,
    issued_on: NaiveDate,
    due_on: NaiveDate,
    note: String,
    total_minor: i64,
    paid_minor: i64,
    balance_minor: i64,
    overdue: bool,
    days_overdue: i32,
    source: String,
    author: Option<String>,
    created_at: DateTime<Utc>,
    sent_at: Option<DateTime<Utc>>,
    paid_at: Option<DateTime<Utc>>,
    voided_at: Option<DateTime<Utc>>,
}

const SELECT: &str = "SELECT i.id, i.number, i.customer, i.customer_email, i.link_kind, i.link_id, i.currency, i.status, i.issued_on, i.due_on, i.note,
       i.total_minor, i.paid_minor, (i.total_minor - i.paid_minor) AS balance_minor,
       (i.status = 'sent' AND i.due_on < CURRENT_DATE) AS overdue, GREATEST(CURRENT_DATE - i.due_on, 0)::int AS days_overdue,
       i.source, u.name AS author, i.created_at, i.sent_at, i.paid_at, i.voided_at
  FROM invoices i LEFT JOIN users u ON u.id = i.created_by";

#[derive(Deserialize, Default)]
struct Filter {
    /// `draft`, `sent`, `paid`, `void`, `open` (sent, not paid in full) or `overdue`
    status: Option<String>,
    link_kind: Option<String>,
    link_id: Option<Uuid>,
    q: Option<String>,
}

/// The invoices that match the filter: overdue first (the longest overdue first), then drafts, sent, paid and void, the newest first; at most 500.
async fn list(State(state): State<AppState>, s: Scope, Query(f): Query<Filter>) -> ApiResult<Json<Vec<Invoice>>> {
    s.require("invoices.read")?;
    let status = f.status.filter(|v| !v.is_empty());
    if let Some(v) = status.as_deref()
        && !["draft", "sent", "paid", "void", "open", "overdue"].contains(&v)
    {
        return Err(ApiError::bad_request("Unknown status"));
    }
    let q = f.q.map(|v| v.trim().to_owned()).filter(|v| !v.is_empty()).map(|v| format!("%{}%", v.replace('%', "\\%").replace('_', "\\_")));
    let sql = format!(
        "{SELECT} WHERE i.workspace_id = $1
           AND ($2::text IS NULL OR i.status = $2 OR ($2 = 'open' AND i.status = 'sent') OR ($2 = 'overdue' AND i.status = 'sent' AND i.due_on < CURRENT_DATE))
           AND ($3::text IS NULL OR i.link_kind = $3) AND ($4::uuid IS NULL OR i.link_id = $4)
           AND ($5::text IS NULL OR i.customer ILIKE $5 OR i.number::text = trim(both '%' from $5))
         ORDER BY (i.status = 'sent' AND i.due_on < CURRENT_DATE) DESC, CASE WHEN i.status = 'sent' AND i.due_on < CURRENT_DATE THEN i.due_on END,
                  CASE i.status WHEN 'draft' THEN 0 WHEN 'sent' THEN 1 WHEN 'paid' THEN 2 ELSE 3 END, i.number DESC
         LIMIT 500"
    );
    Ok(Json(
        sqlx::query_as(&sql).bind(s.workspace_id).bind(status).bind(f.link_kind.filter(|v| !v.is_empty())).bind(f.link_id).bind(q).fetch_all(&state.db).await?,
    ))
}

#[derive(Serialize, sqlx::FromRow)]
struct CurrencySummary {
    currency: String,
    /// owed on sent invoices
    outstanding_minor: i64,
    overdue_minor: i64,
    overdue_count: i64,
    /// received this calendar month
    paid_month_minor: i64,
    invoices: i64,
}

/// The money of the workspace per currency (sums of different currencies are never added), the most used currency first, and the number of drafts.
async fn summary(State(state): State<AppState>, s: Scope) -> ApiResult<Json<Value>> {
    s.require("invoices.read")?;
    let month_start = today().with_day(1).unwrap_or_else(today);
    let by_currency: Vec<CurrencySummary> = sqlx::query_as(
        "SELECT i.currency,
                COALESCE(sum(i.total_minor - i.paid_minor) FILTER (WHERE i.status = 'sent'), 0)::bigint AS outstanding_minor,
                COALESCE(sum(i.total_minor - i.paid_minor) FILTER (WHERE i.status = 'sent' AND i.due_on < CURRENT_DATE), 0)::bigint AS overdue_minor,
                count(*) FILTER (WHERE i.status = 'sent' AND i.due_on < CURRENT_DATE) AS overdue_count,
                COALESCE((SELECT sum(p.amount_minor) FROM invoice_payments p JOIN invoices j ON j.id = p.invoice_id
                           WHERE j.workspace_id = $1 AND j.currency = i.currency AND p.paid_on >= $2), 0)::bigint AS paid_month_minor,
                count(*) AS invoices
           FROM invoices i WHERE i.workspace_id = $1 AND i.status <> 'void' GROUP BY i.currency ORDER BY count(*) DESC, i.currency",
    )
    .bind(s.workspace_id)
    .bind(month_start)
    .fetch_all(&state.db)
    .await?;
    let drafts: i64 = sqlx::query_scalar("SELECT count(*) FROM invoices WHERE workspace_id = $1 AND status = 'draft'").bind(s.workspace_id).fetch_one(&state.db).await?;
    let mut tx = state.db.begin().await?;
    let currency = last_currency(&mut tx, s.workspace_id).await?;
    tx.commit().await?;
    Ok(Json(json!({ "currencies": by_currency, "drafts": drafts, "default_currency": currency })))
}

async fn fetch(db: &sqlx::PgPool, workspace_id: Uuid, id: Uuid) -> ApiResult<Invoice> {
    sqlx::query_as(&format!("{SELECT} WHERE i.id = $1 AND i.workspace_id = $2")).bind(id).bind(workspace_id).fetch_optional(db).await?.ok_or_else(|| ApiError::not_found("Invoice"))
}

#[derive(Serialize, Deserialize, sqlx::FromRow)]
struct Line {
    description: String,
    quantity: f64,
    unit_price_minor: i64,
    #[serde(default)]
    amount_minor: i64,
}

#[derive(Serialize, sqlx::FromRow)]
struct Payment {
    id: Uuid,
    amount_minor: i64,
    paid_on: NaiveDate,
    note: String,
    author: Option<String>,
    created_at: DateTime<Utc>,
}

/// One invoice with its lines, its payments and the name of the workspace (the issuer on the printed invoice).
async fn get_one(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Value>> {
    s.require("invoices.read")?;
    let invoice = fetch(&state.db, s.workspace_id, id).await?;
    let lines: Vec<Line> = sqlx::query_as("SELECT description, quantity, unit_price_minor, amount_minor FROM invoice_lines WHERE invoice_id = $1 ORDER BY position")
        .bind(id)
        .fetch_all(&state.db)
        .await?;
    let payments: Vec<Payment> = sqlx::query_as(
        "SELECT p.id, p.amount_minor, p.paid_on, p.note, u.name AS author, p.created_at FROM invoice_payments p LEFT JOIN users u ON u.id = p.created_by
          WHERE p.invoice_id = $1 ORDER BY p.paid_on, p.created_at",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let issuer: String = sqlx::query_scalar("SELECT name FROM workspaces WHERE id = $1").bind(s.workspace_id).fetch_one(&state.db).await?;
    Ok(Json(json!({ "invoice": invoice, "lines": lines, "payments": payments, "issuer": issuer })))
}

#[derive(Deserialize)]
struct InvoiceInput {
    customer: String,
    #[serde(default)]
    customer_email: String,
    #[serde(default)]
    currency: Option<String>,
    #[serde(default)]
    issued_on: Option<NaiveDate>,
    #[serde(default)]
    due_on: Option<NaiveDate>,
    #[serde(default)]
    note: String,
    #[serde(default)]
    link_kind: String,
    #[serde(default)]
    link_id: Option<Uuid>,
    lines: Vec<Line>,
}

/// The checked fields of a draft: customer, email, currency, dates, note, lines.
struct Checked {
    customer: String,
    email: String,
    currency: Option<String>,
    issued_on: NaiveDate,
    due_on: NaiveDate,
    note: String,
    lines: Vec<(String, f64, i64)>,
}

fn check(b: InvoiceInput) -> ApiResult<Checked> {
    let customer = b.customer.trim().to_owned();
    if customer.is_empty() || customer.chars().count() > 200 {
        return Err(ApiError::bad_request("A customer is 1 to 200 characters"));
    }
    let email = b.customer_email.trim().to_owned();
    if email.chars().count() > 200 || (!email.is_empty() && !email.contains('@')) {
        return Err(ApiError::bad_request("The e-mail is not valid"));
    }
    let currency = b.currency.map(|c| c.trim().to_uppercase()).filter(|c| !c.is_empty());
    if let Some(c) = currency.as_deref()
        && (c.len() != 3 || !c.chars().all(|ch| ch.is_ascii_uppercase()))
    {
        return Err(ApiError::bad_request("A currency is a three-letter code like USD"));
    }
    let issued_on = b.issued_on.unwrap_or_else(today);
    let due_on = b.due_on.unwrap_or_else(|| issued_on.checked_add_days(Days::new(DUE_DAYS)).unwrap_or(issued_on));
    if due_on < issued_on {
        return Err(ApiError::bad_request("The due date is before the date of the invoice"));
    }
    if b.note.chars().count() > 2000 {
        return Err(ApiError::bad_request("A note is at most 2000 characters"));
    }
    if b.lines.is_empty() || b.lines.len() > 100 {
        return Err(ApiError::bad_request("An invoice has 1 to 100 lines"));
    }
    let mut lines = Vec::with_capacity(b.lines.len());
    for l in b.lines {
        let d = l.description.trim();
        if d.is_empty() || d.chars().count() > 300 {
            return Err(ApiError::bad_request("A line needs a description of 1 to 300 characters"));
        }
        if !(l.quantity.is_finite() && l.quantity > 0.0 && l.quantity <= 1_000_000.0) || !(0..=1_000_000_000_000).contains(&l.unit_price_minor) {
            return Err(ApiError::bad_request("A line needs a quantity above zero and a price of zero or more"));
        }
        lines.push((d.to_owned(), l.quantity, l.unit_price_minor));
    }
    Ok(Checked { customer, email, currency, issued_on, due_on, note: b.note.trim().to_owned(), lines })
}

/// A new draft with the next number. Without a currency it takes the one of the latest invoice.
async fn create(State(state): State<AppState>, s: Scope, ApiJson(b): ApiJson<InvoiceInput>) -> ApiResult<Response> {
    s.require("invoices.write")?;
    let (link_kind, link_id) = (b.link_kind.trim().to_owned(), b.link_id);
    let c = check(b)?;
    let mut tx = state.db.begin().await?;
    check_link(&mut tx, &state.registry, s.workspace_id, &link_kind, link_id).await?;
    let currency = match c.currency {
        Some(v) => v,
        None => last_currency(&mut tx, s.workspace_id).await?,
    };
    let number = next_number(&mut tx, s.workspace_id).await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO invoices (workspace_id, number, customer, customer_email, link_kind, link_id, currency, issued_on, due_on, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id",
    )
    .bind(s.workspace_id)
    .bind(number)
    .bind(&c.customer)
    .bind(&c.email)
    .bind(&link_kind)
    .bind(link_id)
    .bind(&currency)
    .bind(c.issued_on)
    .bind(c.due_on)
    .bind(&c.note)
    .bind(s.viewer.id)
    .fetch_one(&mut *tx)
    .await?;
    let total = insert_lines(&mut tx, id, c.lines.into_iter()).await?;
    sqlx::query("UPDATE invoices SET total_minor = $2 WHERE id = $1").bind(id).bind(total).execute(&mut *tx).await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "invoices.created", json!({ "id": id, "number": number, "customer": c.customer, "total_minor": total, "currency": currency })).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(fetch(&state.db, s.workspace_id, id).await?)).into_response())
}

/// Locks the invoice for a change and returns its status.
async fn lock(tx: &mut sqlx::PgConnection, workspace_id: Uuid, id: Uuid) -> ApiResult<String> {
    sqlx::query_scalar("SELECT status FROM invoices WHERE id = $1 AND workspace_id = $2 FOR UPDATE").bind(id).bind(workspace_id).fetch_optional(&mut *tx).await?.ok_or_else(|| ApiError::not_found("Invoice"))
}

/// Replaces a draft (its customer, dates, note and lines; the link stays). A sent invoice is fixed.
async fn update(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<InvoiceInput>) -> ApiResult<Json<Invoice>> {
    s.require("invoices.write")?;
    let c = check(b)?;
    let mut tx = state.db.begin().await?;
    if lock(&mut tx, s.workspace_id, id).await? != "draft" {
        return Err(ApiError::conflict("Only a draft can be changed"));
    }
    sqlx::query("DELETE FROM invoice_lines WHERE invoice_id = $1").bind(id).execute(&mut *tx).await?;
    let total = insert_lines(&mut tx, id, c.lines.into_iter()).await?;
    sqlx::query(
        "UPDATE invoices SET customer = $2, customer_email = $3, currency = COALESCE($4, currency), issued_on = $5, due_on = $6, note = $7, total_minor = $8 WHERE id = $1",
    )
    .bind(id)
    .bind(&c.customer)
    .bind(&c.email)
    .bind(c.currency)
    .bind(c.issued_on)
    .bind(c.due_on)
    .bind(&c.note)
    .bind(total)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

/// Deletes a draft; a sent invoice is voided instead, so its number stays accounted for.
async fn remove(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    s.require("invoices.write")?;
    let mut tx = state.db.begin().await?;
    if lock(&mut tx, s.workspace_id, id).await? != "draft" {
        return Err(ApiError::conflict("Only a draft can be deleted; void a sent invoice"));
    }
    sqlx::query("DELETE FROM invoices WHERE id = $1").bind(id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Marks a draft as sent (the person sends it themselves: printed, or as a PDF from the browser); from now on its lines are fixed.
async fn send(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Invoice>> {
    s.require("invoices.write")?;
    let mut tx = state.db.begin().await?;
    if lock(&mut tx, s.workspace_id, id).await? != "draft" {
        return Err(ApiError::conflict("The invoice is already sent"));
    }
    let total: i64 = sqlx::query_scalar("UPDATE invoices SET status = 'sent', sent_at = now() WHERE id = $1 RETURNING total_minor").bind(id).fetch_one(&mut *tx).await?;
    if total <= 0 {
        return Err(ApiError::bad_request("An invoice of zero cannot be sent"));
    }
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "invoices.sent", json!({ "id": id, "total_minor": total })).await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

#[derive(Deserialize)]
struct PaymentInput {
    amount_minor: i64,
    #[serde(default)]
    paid_on: Option<NaiveDate>,
    #[serde(default)]
    note: String,
}

/// Records money received for a sent invoice, at most what is still owed; the payment that covers the rest makes it paid.
async fn add_payment(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>, ApiJson(b): ApiJson<PaymentInput>) -> ApiResult<Json<Invoice>> {
    s.require("invoices.write")?;
    if b.note.chars().count() > 300 {
        return Err(ApiError::bad_request("A note is at most 300 characters"));
    }
    let paid_on = b.paid_on.unwrap_or_else(today);
    if paid_on > today() {
        return Err(ApiError::bad_request("A payment cannot be in the future"));
    }
    let mut tx = state.db.begin().await?;
    if lock(&mut tx, s.workspace_id, id).await? != "sent" {
        return Err(ApiError::conflict("Payments are recorded for a sent invoice"));
    }
    let (total, paid): (i64, i64) = sqlx::query_as("SELECT total_minor, paid_minor FROM invoices WHERE id = $1").bind(id).fetch_one(&mut *tx).await?;
    if b.amount_minor <= 0 || b.amount_minor > total - paid {
        return Err(ApiError::bad_request("A payment is above zero and at most what is still owed"));
    }
    sqlx::query("INSERT INTO invoice_payments (invoice_id, amount_minor, paid_on, note, created_by) VALUES ($1, $2, $3, $4, $5)")
        .bind(id)
        .bind(b.amount_minor)
        .bind(paid_on)
        .bind(b.note.trim())
        .bind(s.viewer.id)
        .execute(&mut *tx)
        .await?;
    let now_paid = paid + b.amount_minor;
    let full = now_paid >= total;
    sqlx::query("UPDATE invoices SET paid_minor = $2, status = CASE WHEN $3 THEN 'paid' ELSE status END, paid_at = CASE WHEN $3 THEN now() END WHERE id = $1")
        .bind(id)
        .bind(now_paid)
        .bind(full)
        .execute(&mut *tx)
        .await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "invoices.payment", json!({ "id": id, "amount_minor": b.amount_minor })).await?;
    if full {
        emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "invoices.paid", json!({ "id": id, "total_minor": total })).await?;
    }
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

/// Takes back a payment recorded by mistake; a paid invoice becomes sent again.
async fn remove_payment(State(state): State<AppState>, s: Scope, Path((id, payment)): Path<(Uuid, Uuid)>) -> ApiResult<Json<Invoice>> {
    s.require("invoices.write")?;
    let mut tx = state.db.begin().await?;
    let status = lock(&mut tx, s.workspace_id, id).await?;
    if status != "sent" && status != "paid" {
        return Err(ApiError::conflict("The invoice has no payments to change"));
    }
    let amount: i64 = sqlx::query_scalar("DELETE FROM invoice_payments WHERE id = $1 AND invoice_id = $2 RETURNING amount_minor")
        .bind(payment)
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| ApiError::not_found("Payment"))?;
    sqlx::query("UPDATE invoices SET paid_minor = paid_minor - $2, status = 'sent', paid_at = NULL WHERE id = $1").bind(id).bind(amount).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}

/// Voids a sent invoice without payments (its number stays, nobody owes it any more). A draft is deleted instead; a paid one is kept.
async fn void(State(state): State<AppState>, s: Scope, Path(id): Path<Uuid>) -> ApiResult<Json<Invoice>> {
    s.require("invoices.void")?;
    let mut tx = state.db.begin().await?;
    if lock(&mut tx, s.workspace_id, id).await? != "sent" {
        return Err(ApiError::conflict("Only a sent invoice can be voided"));
    }
    let paid: i64 = sqlx::query_scalar("SELECT paid_minor FROM invoices WHERE id = $1").bind(id).fetch_one(&mut *tx).await?;
    if paid > 0 {
        return Err(ApiError::conflict("The invoice has payments: take them back first"));
    }
    sqlx::query("UPDATE invoices SET status = 'void', voided_at = now() WHERE id = $1").bind(id).execute(&mut *tx).await?;
    emit(&mut *tx, s.workspace_id, Some(s.viewer.id), "invoices.voided", json!({ "id": id })).await?;
    tx.commit().await?;
    Ok(Json(fetch(&state.db, s.workspace_id, id).await?))
}
