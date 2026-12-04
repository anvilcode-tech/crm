//! Customers (companies or people a workspace sells to) and the contacts that belong to them.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::util::{id_of, text, valid_email};
use crate::{api::{ApiError, ApiResult}, models::_entities::{customer_contacts, customers}};

const WHAT: &str = "Customer";

#[derive(Debug, Deserialize)]
pub struct Input {
    pub name: String,
    pub industry: Option<String>,
    pub website: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ContactInput {
    pub name: String,
    pub email: String,
    pub title: Option<String>,
    pub phone: Option<String>,
}

fn view(m: &customers::Model) -> Value {
    json!({ "id": m.id.to_string(), "name": m.name, "industry": m.industry, "website": m.website, "phone": m.phone, "email": m.email, "notes": m.notes })
}

fn contact_view(m: &customer_contacts::Model) -> Value {
    json!({ "id": m.id.to_string(), "customer_id": m.customer_id.to_string(), "name": m.name, "email": m.email, "title": m.title, "phone": m.phone })
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<customers::Model> {
    customers::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

type Fields = (String, String, String, String, String, String);

fn check(input: Input) -> ApiResult<Fields> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Customer name is required"));
    }
    let email = text(input.email);
    if !email.is_empty() && !valid_email(&email) {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    Ok((name, text(input.industry), text(input.website), text(input.phone), email, text(input.notes)))
}

pub async fn list(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    Ok(customers::Entity::find().filter(customers::Column::WorkspaceId.eq(pid)).order_by_asc(customers::Column::Id).all(db).await?.iter().map(view).collect())
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, pid, id).await?))
}

pub async fn create(db: &DatabaseConnection, pid: i64, input: Input) -> ApiResult<Value> {
    let (name, industry, website, phone, email, notes) = check(input)?;
    Ok(view(&customers::ActiveModel { workspace_id: Set(pid), name: Set(name), industry: Set(industry), website: Set(website), phone: Set(phone), email: Set(email), notes: Set(notes), ..Default::default() }.insert(db).await?))
}

pub async fn update(db: &DatabaseConnection, pid: i64, id: &str, input: Input) -> ApiResult<Value> {
    let (name, industry, website, phone, email, notes) = check(input)?;
    let mut am = find(db, pid, id).await?.into_active_model();
    am.name = Set(name);
    am.industry = Set(industry);
    am.website = Set(website);
    am.phone = Set(phone);
    am.email = Set(email);
    am.notes = Set(notes);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

/// Deletes the customer; its people go with it (the foreign key cascades).
pub async fn delete(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find(db, pid, id).await?;
    customers::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

pub async fn list_contacts(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Vec<Value>> {
    let customer = find(db, pid, id).await?;
    Ok(customer_contacts::Entity::find().filter(customer_contacts::Column::CustomerId.eq(customer.id)).order_by_asc(customer_contacts::Column::Id).all(db).await?.iter().map(contact_view).collect())
}

pub async fn create_contact(db: &DatabaseConnection, pid: i64, id: &str, input: ContactInput) -> ApiResult<Value> {
    let customer = find(db, pid, id).await?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Contact name is required"));
    }
    let email = input.email.trim().to_string();
    if !valid_email(&email) {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    let row = customer_contacts::ActiveModel { customer_id: Set(customer.id), name: Set(name), email: Set(email), title: Set(text(input.title)), phone: Set(text(input.phone)), ..Default::default() }.insert(db).await?;
    Ok(contact_view(&row))
}

pub async fn delete_contact(db: &DatabaseConnection, pid: i64, id: &str, contact_id: &str) -> ApiResult<()> {
    let customer = find(db, pid, id).await?;
    let missing = || ApiError::missing("Customer contact");
    let row = customer_contacts::Entity::find_by_id(id_of(contact_id, "Customer contact")?).one(db).await?.filter(|c| c.customer_id == customer.id).ok_or_else(missing)?;
    customer_contacts::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}
