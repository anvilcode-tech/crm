use async_trait::async_trait;
use loco_rs::{
    app::{AppContext, Hooks, Initializer},
    bgworker::Queue,
    boot::{create_app, BootResult, StartMode},
    config::Config,
    controller::AppRoutes,
    environment::Environment,
    task::Tasks,
    Result,
};
use migration::Migrator;
use std::path::Path;

#[allow(unused_imports)]
use crate::{controllers, initializers};

/// The shortest secret that signs tokens in production.
pub const MIN_JWT_SECRET: usize = 32;

/// Production does not start with a short `JWT_SECRET`: a secret that is too short cannot sign a token, so every login would be refused without a word. A clear message at the
/// start is better.
///
/// # Errors
/// When the environment is production and the secret has fewer than [`MIN_JWT_SECRET`] characters.
pub fn check_jwt_secret(environment: &Environment, config: &Config) -> Result<()> {
    if *environment != Environment::Production {
        return Ok(());
    }
    let len = config.get_jwt_config()?.secret.chars().count();
    if len < MIN_JWT_SECRET {
        return Err(loco_rs::Error::string(&format!(
            "JWT_SECRET is too short for production ({len} characters, at least {MIN_JWT_SECRET} are needed): set a long random value, for example `openssl rand -hex 32`"
        )));
    }
    Ok(())
}

pub struct App;
#[async_trait]
impl Hooks for App {
    fn app_name() -> &'static str {
        env!("CARGO_CRATE_NAME")
    }

    // JSON logs with the trace id of the request, panics as one event, OTLP traces and metrics when OTEL_EXPORTER_OTLP_* are set
    fn init_logger(_ctx: &AppContext) -> Result<bool> {
        observability::loco::init_logger::<Self>()
    }

    fn app_version() -> String {
        format!(
            "{} ({})",
            env!("CARGO_PKG_VERSION"),
            option_env!("BUILD_SHA")
                .or(option_env!("GITHUB_SHA"))
                .unwrap_or("dev")
        )
    }

    async fn boot(
        mode: StartMode,
        environment: &Environment,
        config: Config,
    ) -> Result<BootResult> {
        check_jwt_secret(environment, &config)?;
        create_app::<Self, Migrator>(mode, environment, config).await
    }

    async fn initializers(ctx: &AppContext) -> Result<Vec<Box<dyn Initializer>>> {
        // the `start` command builds the app with `create_app` and does not call `boot`, so the check of the secret is also made here, before anything is served
        check_jwt_secret(&ctx.environment, &ctx.config)?;
        Ok(vec![Box::new(initializers::view_engine::ViewEngineInitializer), Box::new(initializers::owner::OwnerInitializer), Box::new(initializers::demo_data::DemoDataInitializer), Box::new(initializers::automation::AutomationInitializer), Box::new(loco_admin::AdminInitializer), Box::new(observability::loco::ObservabilityInitializer)])
    }

    fn routes(_ctx: &AppContext) -> AppRoutes {
        // the two seed tasks of every service on the Tasks page of the admin (web-services/CLAUDE.md, the RULE)
        loco_admin::demo::register_seed_tasks("AnvilCode CRM", crate::seed::WIPE, crate::seed::load);
        AppRoutes::with_default_routes() // controller routes below
            .add_route(controllers::auth::routes())
            .add_route(controllers::health::routes())
            .add_route(loco_admin::routes())
            .add_route(controllers::crm::routes())
            .add_route(controllers::integrations::routes())
            .add_route(controllers::pages::routes())
    }
    async fn connect_workers(_ctx: &AppContext, _queue: &Queue) -> Result<()> {
        Ok(())
    }

    fn register_tasks(_tasks: &mut Tasks) {}
    async fn truncate(ctx: &AppContext) -> Result<()> {
        use sea_orm::ConnectionTrait;
        ctx.db.execute_unprepared(crate::seed::WIPE).await?;
        ctx.db.execute_unprepared("TRUNCATE users RESTART IDENTITY CASCADE").await?;
        Ok(())
    }
    /// `cargo loco db seed`: what the seed tasks of the admin do (local and staging only, it refuses elsewhere; `SEED_LANG=ru` for the Russian names).
    async fn seed(ctx: &AppContext, _base: &Path) -> Result<()> {
        loco_admin::demo::reload(ctx, loco_admin::demo::seed_russian(), crate::seed::WIPE, crate::seed::load).await.map_err(|e| loco_rs::Error::string(&e))
    }
}
