use loco_rs::prelude::*;
use serde::Serialize;

#[derive(Serialize)]
struct Health {
    service: &'static str,
    status: &'static str,
}

async fn health() -> Result<Response> {
    format::json(Health { service: "crm", status: "ok" })
}

pub fn routes() -> Routes {
    Routes::new().prefix("/api").add("/health", get(health))
}
