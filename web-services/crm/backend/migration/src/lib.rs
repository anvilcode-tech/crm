#![allow(elided_lifetimes_in_paths)]
#![allow(clippy::wildcard_imports)]
pub use sea_orm_migration::prelude::*;
mod m20220101_000001_users;
mod m20261120_000002_users_columns;
mod m20261120_000003_crm;
mod m20261121_010001_rate_events;

pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![
            Box::new(m20220101_000001_users::Migration),
            Box::new(m20261120_000002_users_columns::Migration),
            Box::new(m20261120_000003_crm::Migration),
            Box::new(loco_admin::AdminMigration),
            Box::new(m20261121_010001_rate_events::Migration),
            // inject-above (do not remove this comment)
        ]
    }
}
