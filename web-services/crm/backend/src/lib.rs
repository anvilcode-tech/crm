pub mod api;
pub mod app;
pub mod controllers;
pub mod i18n;
pub mod initializers;
pub mod mailers;
pub mod models;
pub mod seed;
pub mod services;
pub mod views;

/// The address of the public pages of a language: its own domain when `LANG_HOSTS` gives it one (crm.anvilcode.tech for English), else [`app_origin`].
#[must_use]
pub fn site_origin(ctx: &loco_rs::app::AppContext, lang: &i18n::Lang) -> String {
    i18n::site_of(lang.code()).unwrap_or_else(|| app_origin(ctx))
}

/// The public address of the web app (https://crm.service-lab.test in dev): the links of the e-mails point to it.
/// `APP_HOST` when it is set; else the `server.host` of the config. Behind the reverse proxy (staging, production: `HOST` is https://<domain>)
/// the site has no port of its own, so the port of the container (5150) must not be added (`full_url()` would give https://<domain>:5150).
/// Only a plain local host (http://localhost) gets its port.
#[must_use]
pub fn app_origin(ctx: &loco_rs::app::AppContext) -> String {
    if let Ok(host) = std::env::var("APP_HOST") {
        if !host.trim().is_empty() {
            return host.trim_end_matches('/').to_string();
        }
    }
    let host = ctx.config.server.host.trim_end_matches('/');
    if host.starts_with("https://") {
        host.to_string()
    } else {
        ctx.config.server.full_url()
    }
}
