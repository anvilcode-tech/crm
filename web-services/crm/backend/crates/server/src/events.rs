//! The dispatcher of the event outbox: takes new events in batches (`FOR UPDATE SKIP LOCKED`, so several instances share them) and hands each to the modules
//! that subscribe to its kind. `EVENTS=off` switches it off in this process.
use std::time::Duration;

use anvilcrm_sdk::{events::matches, AppState, Config, Event};

const IDLE: Duration = Duration::from_secs(2);

pub fn spawn(state: AppState) {
    if Config::var("EVENTS").is_some_and(|v| v.eq_ignore_ascii_case("off")) {
        tracing::info!("the event dispatcher is off (EVENTS=off)");
        return;
    }
    tokio::spawn(async move {
        loop {
            match tick(&state).await {
                Ok(0) => tokio::time::sleep(IDLE).await,
                Ok(_) => {}
                Err(e) => {
                    tracing::error!(error = %e, "events: the batch failed");
                    tokio::time::sleep(IDLE).await;
                }
            }
        }
    });
}

async fn tick(state: &AppState) -> anyhow::Result<usize> {
    let mut events: Vec<Event> = sqlx::query_as(
        "UPDATE anvil_events SET processed_at = now()
         WHERE id IN (SELECT id FROM anvil_events WHERE processed_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED)
         RETURNING id, workspace_id, actor_id, kind, payload, created_at",
    )
    .fetch_all(&state.db)
    .await?;
    events.sort_by_key(|e| e.id); // RETURNING has no order
    for e in &events {
        for m in state.registry.modules() {
            if m.subscribes().iter().any(|p| matches(p, &e.kind))
                && let Err(err) = m.on_event(state, e).await
            {
                tracing::error!(module = m.id(), event = e.id, kind = %e.kind, error = %err, "events: a handler failed");
            }
        }
    }
    Ok(events.len())
}
