//! `SeaORM` Entity (hand-written to match migration m20261202_000001_workspaces)

use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "orders")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i64,
    pub workspace_id: i64,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
    pub number: String,
    pub customer_id: Option<i64>,
    pub seller_id: Option<i64>,
    pub status: String,
    pub currency: String,
    #[sea_orm(column_type = "JsonBinary")]
    pub items: Json,
    pub total_minor: i64,
    pub ordered_on: Date,
    #[sea_orm(column_type = "Text")]
    pub notes: String,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
