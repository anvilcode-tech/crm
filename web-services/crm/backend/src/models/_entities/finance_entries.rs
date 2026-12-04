//! `SeaORM` Entity (hand-written to match migration m20261202_000001_workspaces)

use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "finance_entries")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i64,
    pub workspace_id: i64,
    pub created_at: DateTimeWithTimeZone,
    pub kind: String,
    pub amount_minor: i64,
    pub currency: String,
    pub category: String,
    #[sea_orm(column_type = "Text")]
    pub note: String,
    pub occurred_on: Date,
    pub order_id: Option<i64>,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
