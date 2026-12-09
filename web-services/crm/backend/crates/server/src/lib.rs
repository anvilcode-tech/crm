//! `anvilcrm_server::run(modules)`: the whole server from a list of modules (the parts of the core, `core` and `contacts`, are added first by themselves).
//!
//! ```ignore
//! #[tokio::main]
//! async fn main() -> anyhow::Result<()> {
//!     anvilcrm_server::run(vec![Box::new(anvilcrm_tasks::Tasks), Box::new(my_module::Deals)]).await
//! }
//! ```
//!
//! Commands of the binary: `serve` (the default), `migrate`, `modules`. Settings: `DATABASE_URL` (required), `PORT` (5160), `APP_URL`, `DEPLOYMENT_ENV`,
//! `STATIC_DIR` (a built frontend to serve next to the API), `APP_ADMIN_LOGIN` / `APP_ADMIN_PASSWORD`, `RUST_LOG`.
mod events;
mod migrate;
mod order;
mod permissions;

use std::{net::SocketAddr, sync::Arc};

use anvilcrm_core::CoreDirectory;
use anvilcrm_sdk::{ApiError, AppState, Config, Module, Registry};
use anyhow::Context;
use axum::{routing::get, Json, Router};
use clap::{Parser, Subcommand};
use sqlx::postgres::PgPoolOptions;
use tower_http::{services::{ServeDir, ServeFile}, trace::TraceLayer};

pub use order::RESERVED;

#[derive(Parser)]
#[command(name = "anvilcrm", about = "AnvilCRM server")]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Subcommand)]
enum Command {
    /// Migrate and serve (the default)
    Serve,
    /// Run the migrations of every module and exit
    Migrate,
    /// List the modules of this build in their order
    Modules,
}

/// Runs the command line of the binary with these modules.
///
/// # Errors
/// A bad set of modules (duplicate or reserved id, a foreign key to another module's table, a permission or record kind without the module prefix), a database that cannot be reached,
/// a failed or changed migration, a failed start hook.
pub async fn run(modules: Vec<Box<dyn Module>>) -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,sqlx=warn,tower_http=info".into()))
        .init();
    let cli = Cli::parse();

    let modules = order::check(anvilcrm_core::parts(), modules.into_iter().map(Arc::from).collect())?;
    permissions::check(&modules)?;

    if matches!(cli.command, Some(Command::Modules)) {
        for m in &modules {
            let part = if anvilcrm_core::PARTS.contains(&m.id()) { "  (core)" } else { "" };
            println!("{:<12} {:<8} {}{part}", m.id(), m.version(), m.label());
        }
        return Ok(());
    }

    let url = Config::var("DATABASE_URL").context("DATABASE_URL is not set")?;
    let db = PgPoolOptions::new().max_connections(10).connect(&url).await.context("cannot connect to the database")?;
    migrate::run(&db, &modules).await?;
    if matches!(cli.command, Some(Command::Migrate)) {
        return Ok(());
    }
    permissions::sync(&db, &modules).await?;

    let state = AppState {
        db: db.clone(),
        config: Arc::new(Config::from_env()),
        registry: Arc::new(Registry::new(modules)),
        directory: Arc::new(CoreDirectory { db }),
    };
    for m in state.registry.modules() {
        m.on_startup(&state).await.map_err(|e| anyhow::anyhow!("the start of module {} failed: {e}", m.id()))?;
    }
    events::spawn(state.clone());

    let app = router(state);
    let port: u16 = Config::var("PORT").and_then(|p| p.parse().ok()).unwrap_or(5160);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!(%addr, "AnvilCRM is listening");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

/// The API of every module (the core merged at `/api`, the others at `/api/<id>`), and the built frontend when `STATIC_DIR` is set.
pub fn router(state: AppState) -> Router {
    let mut api: Router<AppState> = Router::new().route("/health", get(|| async { Json(serde_json::json!({ "ok": true })) }));
    for m in state.registry.modules() {
        if let Some(r) = m.router() {
            api = if m.id() == "core" { api.merge(r) } else { api.nest(&format!("/{}", m.id()), r) };
        }
    }
    let api = api.fallback(|| async { ApiError::not_found("Route") });
    let mut app = Router::new().nest("/api", api);
    if let Some(dir) = Config::var("STATIC_DIR") {
        let index = format!("{}/index.html", dir.trim_end_matches('/'));
        app = app.fallback_service(ServeDir::new(&dir).not_found_service(ServeFile::new(index)));
    }
    app.layer(TraceLayer::new_for_http()).with_state(state)
}

async fn shutdown() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! { () = ctrl_c => {}, () = term => {} }
}
