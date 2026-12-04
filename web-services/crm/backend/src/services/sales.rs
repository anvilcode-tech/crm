//! Sellers, orders and finance of a workspace. Money is kept in minor units (kopecks, cents) in the currency of the workspace; the API shows the totals as `*_minor` integers.
//! An order that becomes `paid` books its income once (a finance entry linked to the order); a seller's revenue counts the orders that were paid (paid, shipped, completed)
//! and the commission is its percent of that revenue, rounded down.
use std::collections::{BTreeMap, HashMap};

use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter, QueryOrder, Set};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{
    workspaces::Scope,
    util::{id_of, opt, text, valid_email, ymd},
};
use crate::{
    api::{ApiError, ApiResult},
    models::_entities::{customers, finance_entries, orders, products, sellers},
};

pub const ORDER_STATUSES: [&str; 6] = ["new", "confirmed", "paid", "shipped", "completed", "cancelled"];
/// The statuses after the payment: they count as revenue.
pub const PAID: [&str; 3] = ["paid", "shipped", "completed"];
pub const KINDS: [&str; 2] = ["income", "expense"];

fn now() -> sea_orm::prelude::DateTimeWithTimeZone {
    chrono::Utc::now().fixed_offset()
}

fn today() -> chrono::NaiveDate {
    chrono::Utc::now().date_naive()
}

// --- sellers -----------------------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct SellerInput {
    pub name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub commission_percent: Option<f64>,
    pub active: Option<bool>,
}

fn seller_view(m: &sellers::Model, orders: u64, revenue: i64) -> Value {
    json!({
        "id": m.id.to_string(), "name": m.name, "email": m.email, "phone": m.phone, "commission_percent": m.commission_percent, "active": m.active,
        "orders": orders, "revenue_minor": revenue, "commission_minor": commission(revenue, m.commission_percent),
    })
}

/// The commission of a revenue, rounded down to the minor unit.
#[must_use]
pub fn commission(revenue_minor: i64, percent: f64) -> i64 {
    ((revenue_minor as f64) * percent / 100.0).floor() as i64
}

fn check_seller(input: SellerInput) -> ApiResult<(String, String, String, f64, bool)> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Name is required"));
    }
    let email = text(input.email);
    if !email.is_empty() && !valid_email(&email) {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    let pct = input.commission_percent.unwrap_or(0.0);
    if !pct.is_finite() || !(0.0..=100.0).contains(&pct) {
        return Err(ApiError::bad_request("Commission must be between 0 and 100"));
    }
    Ok((name, email, text(input.phone), pct, input.active.unwrap_or(true)))
}

async fn seller_stats(db: &DatabaseConnection, pid: i64) -> ApiResult<HashMap<i64, (u64, i64)>> {
    let mut map: HashMap<i64, (u64, i64)> = HashMap::new();
    for o in orders::Entity::find().filter(orders::Column::WorkspaceId.eq(pid)).all(db).await? {
        if let Some(sid) = o.seller_id {
            let e = map.entry(sid).or_default();
            e.0 += 1;
            if PAID.contains(&o.status.as_str()) {
                e.1 += o.total_minor;
            }
        }
    }
    Ok(map)
}

async fn find_seller(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<sellers::Model> {
    sellers::Entity::find_by_id(id_of(id, "Seller")?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing("Seller"))
}

pub async fn list_sellers(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    let stats = seller_stats(db, pid).await?;
    Ok(sellers::Entity::find()
        .filter(sellers::Column::WorkspaceId.eq(pid))
        .order_by_asc(sellers::Column::Id)
        .all(db)
        .await?
        .iter()
        .map(|s| {
            let (n, r) = stats.get(&s.id).copied().unwrap_or_default();
            seller_view(s, n, r)
        })
        .collect())
}

pub async fn get_seller(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    let s = find_seller(db, pid, id).await?;
    let (n, r) = seller_stats(db, pid).await?.get(&s.id).copied().unwrap_or_default();
    Ok(seller_view(&s, n, r))
}

pub async fn create_seller(db: &DatabaseConnection, pid: i64, input: SellerInput) -> ApiResult<Value> {
    let (name, email, phone, pct, active) = check_seller(input)?;
    let row = sellers::ActiveModel { workspace_id: Set(pid), name: Set(name), email: Set(email), phone: Set(phone), commission_percent: Set(pct), active: Set(active), ..Default::default() }.insert(db).await?;
    Ok(seller_view(&row, 0, 0))
}

pub async fn update_seller(db: &DatabaseConnection, pid: i64, id: &str, input: SellerInput) -> ApiResult<Value> {
    let (name, email, phone, pct, active) = check_seller(input)?;
    let mut am = find_seller(db, pid, id).await?.into_active_model();
    am.name = Set(name);
    am.email = Set(email);
    am.phone = Set(phone);
    am.commission_percent = Set(pct);
    am.active = Set(active);
    am.updated_at = Set(now());
    let row = am.update(db).await?;
    let (n, r) = seller_stats(db, pid).await?.get(&row.id).copied().unwrap_or_default();
    Ok(seller_view(&row, n, r))
}

/// Deletes the seller; its orders stay without a seller.
pub async fn delete_seller(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find_seller(db, pid, id).await?;
    sellers::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

// --- orders ------------------------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Item {
    #[serde(default)]
    pub product_id: Option<String>,
    pub name: String,
    pub quantity: i64,
    /// the price of one unit, in major units (12.50)
    pub unit_price: f64,
}

#[derive(Debug, Deserialize)]
pub struct OrderInput {
    pub customer_id: Option<String>,
    pub seller_id: Option<String>,
    pub status: Option<String>,
    pub items: Vec<Item>,
    pub ordered_on: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct StatusInput {
    pub status: String,
}

/// The minor units of a price (12.345 -> 1235).
#[must_use]
pub fn minor(price: f64) -> i64 {
    (price * 100.0).round() as i64
}

/// Checks the lines and returns them (trimmed) with the total in minor units.
pub fn check_items(items: Vec<Item>) -> ApiResult<(Vec<Item>, i64)> {
    if items.is_empty() {
        return Err(ApiError::bad_request("An order needs at least one item"));
    }
    let mut total = 0i64;
    let mut out = Vec::with_capacity(items.len());
    for mut it in items {
        it.name = it.name.trim().to_string();
        if it.name.is_empty() {
            return Err(ApiError::bad_request("Every item needs a name"));
        }
        if it.quantity < 1 {
            return Err(ApiError::bad_request("Quantity must be at least 1"));
        }
        if !it.unit_price.is_finite() || it.unit_price < 0.0 {
            return Err(ApiError::bad_request("Price must be a nonnegative number"));
        }
        it.product_id = opt(it.product_id);
        total += minor(it.unit_price) * it.quantity;
        out.push(it);
    }
    Ok((out, total))
}

fn order_status(s: Option<String>) -> ApiResult<String> {
    let s = s.map(|v| v.trim().to_ascii_lowercase()).filter(|v| !v.is_empty()).unwrap_or_else(|| "new".into());
    if !ORDER_STATUSES.contains(&s.as_str()) {
        return Err(ApiError::bad_request(format!("Status must be one of: {}", ORDER_STATUSES.join(", "))));
    }
    Ok(s)
}

async fn ref_customer(db: &DatabaseConnection, pid: i64, id: Option<String>) -> ApiResult<Option<i64>> {
    match opt(id) {
        None => Ok(None),
        Some(id) => Ok(Some(customers::Entity::find_by_id(id_of(&id, "Customer")?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing("Customer"))?.id)),
    }
}

async fn ref_seller(db: &DatabaseConnection, pid: i64, id: Option<String>) -> ApiResult<Option<i64>> {
    match opt(id) {
        None => Ok(None),
        Some(id) => Ok(Some(find_seller(db, pid, &id).await?.id)),
    }
}

/// Product ids of the lines must be products of the workspace.
async fn check_products(db: &DatabaseConnection, pid: i64, items: &[Item]) -> ApiResult<()> {
    for it in items {
        if let Some(id) = &it.product_id {
            products::Entity::find_by_id(id_of(id, "Product")?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing("Product"))?;
        }
    }
    Ok(())
}

struct Names {
    customers: HashMap<i64, String>,
    sellers: HashMap<i64, String>,
}

async fn names(db: &DatabaseConnection, pid: i64) -> ApiResult<Names> {
    let customers = customers::Entity::find().filter(customers::Column::WorkspaceId.eq(pid)).all(db).await?.into_iter().map(|c| (c.id, c.name)).collect();
    let sellers = sellers::Entity::find().filter(sellers::Column::WorkspaceId.eq(pid)).all(db).await?.into_iter().map(|s| (s.id, s.name)).collect();
    Ok(Names { customers, sellers })
}

fn order_view(m: &orders::Model, n: &Names) -> Value {
    json!({
        "id": m.id.to_string(), "number": m.number, "status": m.status, "currency": m.currency, "items": m.items, "total_minor": m.total_minor,
        "customer_id": m.customer_id.map(|i| i.to_string()), "customer_name": m.customer_id.and_then(|i| n.customers.get(&i).cloned()),
        "seller_id": m.seller_id.map(|i| i.to_string()), "seller_name": m.seller_id.and_then(|i| n.sellers.get(&i).cloned()),
        "ordered_on": m.ordered_on.format("%Y-%m-%d").to_string(), "notes": m.notes, "created_at": super::util::iso(m.created_at),
    })
}

async fn find_order(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<orders::Model> {
    orders::Entity::find_by_id(id_of(id, "Order")?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing("Order"))
}

fn date_of(v: Option<String>) -> ApiResult<chrono::NaiveDate> {
    match opt(v) {
        None => Ok(today()),
        Some(d) => ymd(&d).ok_or_else(|| ApiError::bad_request("Date must be YYYY-MM-DD")),
    }
}

/// The next number of the workspace: `ORD-0001`, `ORD-0002`, ...
async fn next_number(db: &DatabaseConnection, pid: i64) -> ApiResult<String> {
    let n = orders::Entity::find().filter(orders::Column::WorkspaceId.eq(pid)).count(db).await? + 1;
    let mut candidate = n;
    loop {
        let number = format!("ORD-{candidate:04}");
        if orders::Entity::find().filter(orders::Column::WorkspaceId.eq(pid)).filter(orders::Column::Number.eq(number.clone())).count(db).await? == 0 {
            return Ok(number);
        }
        candidate += 1;
    }
}

/// Books the income of a paid order once.
async fn book_income(db: &DatabaseConnection, s: &Scope, o: &orders::Model) -> ApiResult<()> {
    if !PAID.contains(&o.status.as_str()) || o.total_minor <= 0 {
        return Ok(());
    }
    if finance_entries::Entity::find().filter(finance_entries::Column::WorkspaceId.eq(s.pid)).filter(finance_entries::Column::OrderId.eq(o.id)).count(db).await? > 0 {
        return Ok(());
    }
    finance_entries::ActiveModel {
        workspace_id: Set(s.pid),
        kind: Set("income".into()),
        amount_minor: Set(o.total_minor),
        currency: Set(o.currency.clone()),
        category: Set("Sales".into()),
        note: Set(format!("Order {}", o.number)),
        occurred_on: Set(today()),
        order_id: Set(Some(o.id)),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(())
}

pub async fn list_orders(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    let n = names(db, pid).await?;
    Ok(orders::Entity::find().filter(orders::Column::WorkspaceId.eq(pid)).order_by_desc(orders::Column::Id).all(db).await?.iter().map(|o| order_view(o, &n)).collect())
}

pub async fn get_order(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    let o = find_order(db, pid, id).await?;
    Ok(order_view(&o, &names(db, pid).await?))
}

pub async fn create_order(db: &DatabaseConnection, s: &Scope, input: OrderInput) -> ApiResult<Value> {
    let pid = s.pid;
    let (items, total) = check_items(input.items)?;
    check_products(db, pid, &items).await?;
    let status = order_status(input.status)?;
    let row = orders::ActiveModel {
        workspace_id: Set(pid),
        number: Set(next_number(db, pid).await?),
        customer_id: Set(ref_customer(db, pid, input.customer_id).await?),
        seller_id: Set(ref_seller(db, pid, input.seller_id).await?),
        status: Set(status),
        currency: Set(s.workspace.currency.clone()),
        items: Set(json!(items)),
        total_minor: Set(total),
        ordered_on: Set(date_of(input.ordered_on)?),
        notes: Set(text(input.notes)),
        ..Default::default()
    }
    .insert(db)
    .await?;
    book_income(db, s, &row).await?;
    Ok(order_view(&row, &names(db, pid).await?))
}

pub async fn update_order(db: &DatabaseConnection, s: &Scope, id: &str, input: OrderInput) -> ApiResult<Value> {
    let pid = s.pid;
    let (items, total) = check_items(input.items)?;
    check_products(db, pid, &items).await?;
    let status = order_status(input.status)?;
    let mut am = find_order(db, pid, id).await?.into_active_model();
    am.customer_id = Set(ref_customer(db, pid, input.customer_id).await?);
    am.seller_id = Set(ref_seller(db, pid, input.seller_id).await?);
    am.status = Set(status);
    am.items = Set(json!(items));
    am.total_minor = Set(total);
    am.ordered_on = Set(date_of(input.ordered_on)?);
    am.notes = Set(text(input.notes));
    am.updated_at = Set(now());
    let row = am.update(db).await?;
    book_income(db, s, &row).await?;
    Ok(order_view(&row, &names(db, pid).await?))
}

pub async fn set_order_status(db: &DatabaseConnection, s: &Scope, id: &str, input: StatusInput) -> ApiResult<Value> {
    let status = order_status(Some(input.status))?;
    let mut am = find_order(db, s.pid, id).await?.into_active_model();
    am.status = Set(status);
    am.updated_at = Set(now());
    let row = am.update(db).await?;
    book_income(db, s, &row).await?;
    Ok(order_view(&row, &names(db, s.pid).await?))
}

/// Deletes the order; its finance entries stay (without the link).
pub async fn delete_order(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find_order(db, pid, id).await?;
    orders::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

/// The orders of one customer (the customer page).
pub async fn customer_orders(db: &DatabaseConnection, pid: i64, customer_id: &str) -> ApiResult<Vec<Value>> {
    let cid = customers::Entity::find_by_id(id_of(customer_id, "Customer")?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing("Customer"))?.id;
    let n = names(db, pid).await?;
    Ok(orders::Entity::find().filter(orders::Column::WorkspaceId.eq(pid)).filter(orders::Column::CustomerId.eq(cid)).order_by_desc(orders::Column::Id).all(db).await?.iter().map(|o| order_view(o, &n)).collect())
}

// --- finance -----------------------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct EntryInput {
    pub kind: String,
    pub amount: f64,
    pub category: Option<String>,
    pub note: Option<String>,
    pub occurred_on: Option<String>,
}

fn entry_view(m: &finance_entries::Model) -> Value {
    json!({
        "id": m.id.to_string(), "kind": m.kind, "amount_minor": m.amount_minor, "currency": m.currency, "category": m.category, "note": m.note,
        "occurred_on": m.occurred_on.format("%Y-%m-%d").to_string(), "order_id": m.order_id.map(|i| i.to_string()),
    })
}

fn check_entry(input: EntryInput) -> ApiResult<(String, i64, String, String, chrono::NaiveDate)> {
    let kind = input.kind.trim().to_ascii_lowercase();
    if !KINDS.contains(&kind.as_str()) {
        return Err(ApiError::bad_request("Kind must be one of: income, expense"));
    }
    if !input.amount.is_finite() || minor(input.amount) <= 0 {
        return Err(ApiError::bad_request("Amount must be a positive number"));
    }
    Ok((kind, minor(input.amount), text(input.category), text(input.note), date_of(input.occurred_on)?))
}

/// The totals of entries: income, expense, balance, by category and by month (`YYYY-MM`, oldest first).
#[must_use]
pub fn summary(entries: &[finance_entries::Model]) -> Value {
    let (mut income, mut expense) = (0i64, 0i64);
    let mut cats: BTreeMap<(String, String), i64> = BTreeMap::new();
    let mut months: BTreeMap<String, (i64, i64)> = BTreeMap::new();
    for e in entries {
        let m = months.entry(e.occurred_on.format("%Y-%m").to_string()).or_default();
        if e.kind == "income" {
            income += e.amount_minor;
            m.0 += e.amount_minor;
        } else {
            expense += e.amount_minor;
            m.1 += e.amount_minor;
        }
        let cat = if e.category.trim().is_empty() { "Other".to_string() } else { e.category.clone() };
        *cats.entry((e.kind.clone(), cat)).or_default() += e.amount_minor;
    }
    json!({
        "income_minor": income, "expense_minor": expense, "balance_minor": income - expense,
        "by_category": cats.into_iter().map(|((kind, category), amount)| json!({ "kind": kind, "category": category, "amount_minor": amount })).collect::<Vec<_>>(),
        "by_month": months.into_iter().map(|(month, (i, e))| json!({ "month": month, "income_minor": i, "expense_minor": e })).collect::<Vec<_>>(),
    })
}

/// `GET /api/crm/finance`: the entries (newest first) and the summary.
pub async fn finance(db: &DatabaseConnection, s: &Scope) -> ApiResult<Value> {
    let rows = finance_entries::Entity::find()
        .filter(finance_entries::Column::WorkspaceId.eq(s.pid))
        .order_by_desc(finance_entries::Column::OccurredOn)
        .order_by_desc(finance_entries::Column::Id)
        .all(db)
        .await?;
    Ok(json!({ "currency": s.workspace.currency, "summary": summary(&rows), "entries": rows.iter().map(entry_view).collect::<Vec<_>>() }))
}

pub async fn create_entry(db: &DatabaseConnection, s: &Scope, input: EntryInput) -> ApiResult<Value> {
    let (kind, amount, category, note, on) = check_entry(input)?;
    let row = finance_entries::ActiveModel {
        workspace_id: Set(s.pid),
        kind: Set(kind),
        amount_minor: Set(amount),
        currency: Set(s.workspace.currency.clone()),
        category: Set(category),
        note: Set(note),
        occurred_on: Set(on),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(entry_view(&row))
}

async fn find_entry(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<finance_entries::Model> {
    finance_entries::Entity::find_by_id(id_of(id, "Finance entry")?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing("Finance entry"))
}

pub async fn update_entry(db: &DatabaseConnection, pid: i64, id: &str, input: EntryInput) -> ApiResult<Value> {
    let (kind, amount, category, note, on) = check_entry(input)?;
    let mut am = find_entry(db, pid, id).await?.into_active_model();
    am.kind = Set(kind);
    am.amount_minor = Set(amount);
    am.category = Set(category);
    am.note = Set(note);
    am.occurred_on = Set(on);
    Ok(entry_view(&am.update(db).await?))
}

pub async fn delete_entry(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find_entry(db, pid, id).await?;
    finance_entries::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(q: i64, p: f64) -> Item {
        Item { product_id: None, name: "x".into(), quantity: q, unit_price: p }
    }

    #[test]
    fn the_total_is_the_sum_of_the_lines_in_minor_units() {
        assert_eq!(check_items(vec![item(2, 10.5), item(3, 0.335)]).unwrap().1, 2100 + 3 * 34);
        assert_eq!(check_items(vec![]).unwrap_err().error, "An order needs at least one item");
        assert_eq!(check_items(vec![item(0, 1.0)]).unwrap_err().error, "Quantity must be at least 1");
        assert_eq!(check_items(vec![item(1, -1.0)]).unwrap_err().error, "Price must be a nonnegative number");
    }

    #[test]
    fn the_commission_is_rounded_down() {
        assert_eq!(commission(10_001, 10.0), 1000);
        assert_eq!(commission(0, 50.0), 0);
    }

    #[test]
    fn statuses_are_checked() {
        assert_eq!(order_status(None).unwrap(), "new");
        assert_eq!(order_status(Some(" PAID ".into())).unwrap(), "paid");
        assert!(order_status(Some("lost".into())).is_err());
    }
}
