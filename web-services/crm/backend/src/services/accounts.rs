//! Accounts (companies) and the people that belong to them.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::util::{id_of, text, valid_email};
use crate::{api::{ApiError, ApiResult}, models::_entities::{account_contacts, accounts}};

const WHAT: &str = "Account";

#[derive(Debug, Deserialize)]
pub struct Input {
    pub name: String,
    pub industry: Option<String>,
    pub website: Option<String>,
    pub phone: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ContactInput {
    pub name: String,
    pub email: String,
    pub title: Option<String>,
    pub phone: Option<String>,
}

fn view(m: &accounts::Model) -> Value {
    json!({ "id": m.id.to_string(), "name": m.name, "industry": m.industry, "website": m.website, "phone": m.phone })
}

fn contact_view(m: &account_contacts::Model) -> Value {
    json!({ "id": m.id.to_string(), "account_id": m.account_id.to_string(), "name": m.name, "email": m.email, "title": m.title, "phone": m.phone })
}

async fn find(db: &DatabaseConnection, id: &str) -> ApiResult<accounts::Model> {
    accounts::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.ok_or_else(|| ApiError::missing(WHAT))
}

fn check(input: Input) -> ApiResult<(String, String, String, String)> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Account name is required"));
    }
    Ok((name, text(input.industry), text(input.website), text(input.phone)))
}

pub async fn list(db: &DatabaseConnection) -> ApiResult<Vec<Value>> {
    Ok(accounts::Entity::find().order_by_asc(accounts::Column::Id).all(db).await?.iter().map(view).collect())
}

pub async fn get(db: &DatabaseConnection, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, id).await?))
}

pub async fn create(db: &DatabaseConnection, input: Input) -> ApiResult<Value> {
    let (name, industry, website, phone) = check(input)?;
    Ok(view(&accounts::ActiveModel { name: Set(name), industry: Set(industry), website: Set(website), phone: Set(phone), ..Default::default() }.insert(db).await?))
}

pub async fn update(db: &DatabaseConnection, id: &str, input: Input) -> ApiResult<Value> {
    let (name, industry, website, phone) = check(input)?;
    let mut am = find(db, id).await?.into_active_model();
    am.name = Set(name);
    am.industry = Set(industry);
    am.website = Set(website);
    am.phone = Set(phone);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

/// Deletes the account; its people go with it (the foreign key cascades).
pub async fn delete(db: &DatabaseConnection, id: &str) -> ApiResult<()> {
    let row = find(db, id).await?;
    accounts::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

pub async fn list_contacts(db: &DatabaseConnection, id: &str) -> ApiResult<Vec<Value>> {
    let account = find(db, id).await?;
    Ok(account_contacts::Entity::find().filter(account_contacts::Column::AccountId.eq(account.id)).order_by_asc(account_contacts::Column::Id).all(db).await?.iter().map(contact_view).collect())
}

pub async fn create_contact(db: &DatabaseConnection, id: &str, input: ContactInput) -> ApiResult<Value> {
    let account = find(db, id).await?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Contact name is required"));
    }
    let email = input.email.trim().to_string();
    if !valid_email(&email) {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    let row = account_contacts::ActiveModel { account_id: Set(account.id), name: Set(name), email: Set(email), title: Set(text(input.title)), phone: Set(text(input.phone)), ..Default::default() }.insert(db).await?;
    Ok(contact_view(&row))
}

pub async fn delete_contact(db: &DatabaseConnection, id: &str, contact_id: &str) -> ApiResult<()> {
    let account = find(db, id).await?;
    let missing = || ApiError::missing("Account contact");
    let row = account_contacts::Entity::find_by_id(id_of(contact_id, "Account contact")?).one(db).await?.filter(|c| c.account_id == account.id).ok_or_else(missing)?;
    account_contacts::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}
