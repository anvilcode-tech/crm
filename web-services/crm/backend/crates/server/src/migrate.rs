//! Migrations per module. Every module has its own version line, recorded in `anvil_migrations (module, version)`, so modules never clash and a module can
//! be switched off and on again: its tables stay, its applied migrations are remembered. Each migration runs in its own transaction; one instance at a time
//! (an advisory lock). A migration whose SQL changed after it ran stops the start.
use std::sync::Arc;

use anvilcrm_sdk::Module;
use anyhow::{bail, Context};
use sha2::{Digest, Sha256};
use sqlx::PgPool;

const LOCK: i64 = 0x616e_7669_6c63; // "anvilc"

pub async fn run(db: &PgPool, modules: &[Arc<dyn Module>]) -> anyhow::Result<()> {
    let mut lock = db.acquire().await?;
    sqlx::query("SELECT pg_advisory_lock($1)").bind(LOCK).execute(&mut *lock).await?;
    let result = run_locked(db, modules).await;
    sqlx::query("SELECT pg_advisory_unlock($1)").bind(LOCK).execute(&mut *lock).await?;
    result
}

async fn run_locked(db: &PgPool, modules: &[Arc<dyn Module>]) -> anyhow::Result<()> {
    sqlx::raw_sql(
        "CREATE TABLE IF NOT EXISTS anvil_migrations (
           module     text NOT NULL,
           version    bigint NOT NULL,
           name       text NOT NULL,
           checksum   text NOT NULL,
           applied_at timestamptz NOT NULL DEFAULT now(),
           PRIMARY KEY (module, version)
         )",
    )
    .execute(db)
    .await?;

    for m in modules {
        let mut migrations = m.migrations();
        migrations.sort_by_key(|x| x.version);
        if let Some(w) = migrations.windows(2).find(|w| w[0].version == w[1].version) {
            bail!("module {}: two migrations with version {}", m.id(), w[0].version);
        }
        let applied: Vec<(i64, String)> = sqlx::query_as("SELECT version, checksum FROM anvil_migrations WHERE module = $1").bind(m.id()).fetch_all(db).await?;
        for mig in &migrations {
            let checksum = hex::encode(Sha256::digest(mig.sql.as_bytes()));
            if let Some((_, done)) = applied.iter().find(|(v, _)| *v == mig.version) {
                if *done != checksum {
                    bail!("migration {}/{} ({}) changed after it ran: add a new migration instead", m.id(), mig.version, mig.name);
                }
                continue;
            }
            let mut tx = db.begin().await?;
            sqlx::raw_sql(mig.sql).execute(&mut *tx).await.with_context(|| format!("migration {}/{} ({}) failed", m.id(), mig.version, mig.name))?;
            sqlx::query("INSERT INTO anvil_migrations (module, version, name, checksum) VALUES ($1, $2, $3, $4)")
                .bind(m.id())
                .bind(mig.version)
                .bind(mig.name)
                .bind(&checksum)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            tracing::info!(module = m.id(), version = mig.version, name = mig.name, "migrated");
        }
        for (v, _) in applied.iter().filter(|(v, _)| !migrations.iter().any(|x| x.version == *v)) {
            tracing::warn!(module = m.id(), version = v, "a migration ran earlier but this build does not have it");
        }
    }
    Ok(())
}
