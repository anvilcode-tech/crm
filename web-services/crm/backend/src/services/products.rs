//! The product catalog.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::util::id_of;
use crate::{api::{ApiError, ApiResult}, models::_entities::products};

pub const STOCK_STATUSES: [&str; 3] = ["in_stock", "low_stock", "out_of_stock"];
const WHAT: &str = "Product";

#[derive(Debug, Deserialize)]
pub struct Input {
    pub name: String,
    pub sku: String,
    pub description: String,
    pub price: f64,
    pub stock_status: String,
}

fn view(m: &products::Model) -> Value {
    json!({ "id": m.id.to_string(), "name": m.name, "sku": m.sku, "description": m.description, "price": m.price, "stock_status": m.stock_status })
}

fn check(input: &Input) -> ApiResult<(String, String, String, String)> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(ApiError::bad_request("Name is required"));
    }
    let sku = input.sku.trim();
    if sku.is_empty() {
        return Err(ApiError::bad_request("SKU is required"));
    }
    if !input.price.is_finite() || input.price < 0.0 {
        return Err(ApiError::bad_request("Price must be a nonnegative number"));
    }
    let stock = input.stock_status.trim().to_ascii_lowercase();
    if !STOCK_STATUSES.contains(&stock.as_str()) {
        return Err(ApiError::bad_request(format!("Stock status must be one of: {}", STOCK_STATUSES.join(", "))));
    }
    Ok((name.to_string(), sku.to_string(), input.description.trim().to_string(), stock))
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<products::Model> {
    products::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

pub async fn list(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    Ok(products::Entity::find().filter(products::Column::WorkspaceId.eq(pid)).order_by_asc(products::Column::Id).all(db).await?.iter().map(view).collect())
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, pid, id).await?))
}

pub async fn create(db: &DatabaseConnection, pid: i64, input: Input) -> ApiResult<Value> {
    let (name, sku, description, stock) = check(&input)?;
    Ok(view(&products::ActiveModel { workspace_id: Set(pid), name: Set(name), sku: Set(sku), description: Set(description), price: Set(input.price), stock_status: Set(stock), ..Default::default() }.insert(db).await?))
}

pub async fn update(db: &DatabaseConnection, pid: i64, id: &str, input: Input) -> ApiResult<Value> {
    let (name, sku, description, stock) = check(&input)?;
    let mut am = find(db, pid, id).await?.into_active_model();
    am.name = Set(name);
    am.sku = Set(sku);
    am.description = Set(description);
    am.price = Set(input.price);
    am.stock_status = Set(stock);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn delete(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find(db, pid, id).await?;
    products::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}
