//! `SeaORM` Entity (hand-written to match migrations m20261202_000001_projects, 000002_workspaces and 000003_people)

use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "workspace_members")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i64,
    pub created_at: DateTimeWithTimeZone,
    pub workspace_id: i64,
    pub user_id: i64,
    pub role: String,
    pub position_id: Option<i64>,
    pub salary_minor: i64,
    pub hours_per_month: i32,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
