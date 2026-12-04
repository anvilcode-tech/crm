//! `SeaORM` Entity (hand-written to match migration m20261204_000001_project_roadmaps)

use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "project_features")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i64,
    pub created_at: DateTimeWithTimeZone,
    pub workspace_id: i64,
    pub project_id: i64,
    pub position: i32,
    pub group_name: String,
    pub name: String,
    #[sea_orm(column_type = "Text")]
    pub description: String,
    pub web: String,
    pub phone: String,
    pub web_release: String,
    pub phone_release: String,
    pub tests: String,
    pub rerun: bool,
    #[sea_orm(column_type = "JsonBinary")]
    pub missing: Json,
    #[sea_orm(column_type = "JsonBinary")]
    pub tasks: Json,
    #[sea_orm(column_type = "JsonBinary")]
    pub test_files: Json,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
