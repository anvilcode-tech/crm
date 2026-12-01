//! The public pages (everything outside /app, /api): the landing, the demo-request form (htmx), `/lang/{code}`, `robots.txt` and `sitemap.xml`. Tera templates from assets/views, texts from
//! Fluent (assets/i18n/*/pages.ftl). The same page for every visitor of a language, so Cache-Control lets traefik / a CDN serve it (Vary: the language comes from the cookie / header).
use axum::{
    extract::{FromRequestParts, Path},
    http::{header, request::Parts, HeaderValue, StatusCode},
    Form,
};
use chrono::{Datelike, Utc};
use loco_rs::prelude::*;
use serde::Deserialize;
use serde_json::json;

use crate::{
    i18n::{self, Lang},
    services::{account, viewer::Viewer},
};

const PUBLIC_CACHE: &str = "public, max-age=60, stale-while-revalidate=600";

#[must_use]
pub fn this_year() -> i32 {
    Utc::now().year()
}

fn cached(mut res: Response, lang: &Lang) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(PUBLIC_CACHE));
    res.headers_mut().insert(header::VARY, HeaderValue::from_static("HX-Request, Cookie, Accept-Language"));
    i18n::remember(&mut res, lang);
    res
}

async fn home(State(ctx): State<AppContext>, ViewEngine(v): ViewEngine<TeraView>, lang: Lang) -> Result<Response> {
    let site = crate::app_origin(&ctx);
    let json_ld = json!({
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "name": "AnvilCode CRM",
        "url": site,
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Any",
        "description": lang.tr("site-description", &[]),
    });
    let mut data = json!({ "site_url": site, "year": this_year(), "json_ld": json_ld.to_string().replace('<', "\\u003c"), "demo_url": demo_url() });
    i18n::merge(&mut data, &lang);
    Ok(cached(format::render().view(&v, "pages/home.html", data)?, &lang))
}

fn text(body: String, content_type: &'static str) -> Response {
    let mut res = body.into_response();
    res.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(PUBLIC_CACHE));
    res
}

async fn robots(State(ctx): State<AppContext>) -> Response {
    let site = crate::app_origin(&ctx);
    text(format!("User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api\n\nSitemap: {site}/sitemap.xml\n"), "text/plain; charset=utf-8")
}

async fn sitemap(State(ctx): State<AppContext>) -> Response {
    let site = crate::app_origin(&ctx);
    text(
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n  <url><loc>{site}/</loc></url>\n</urlset>\n"),
        "application/xml; charset=utf-8",
    )
}

/// `/lang/ru`: remembers the language in a cookie (a year) and goes back to the page the visitor came from.
/// A signed-in person keeps it on the account too (`settings.language`), so the cabinet and the next browser speak it as well.
async fn switch(State(ctx): State<AppContext>, Path(code): Path<String>, mut parts: Parts) -> Result<Response> {
    let code = code.to_lowercase();
    if !i18n::locales().contains(&code) {
        return Ok(StatusCode::NOT_FOUND.into_response());
    }
    if let Ok(Viewer(user)) = Viewer::from_request_parts(&mut parts, &ctx).await {
        if let Err(e) = account::set_language(&ctx.db, &user, &code).await {
            tracing::warn!(error = ?e.error, "could not save the language of the account");
        }
    }
    let headers = &parts.headers;
    // only a path of this site: nobody can use the switch as an open redirect
    let back = headers
        .get(header::REFERER)
        .and_then(|v| v.to_str().ok())
        .and_then(|r| r.split_once("://").map(|(_, rest)| rest))
        .and_then(|rest| rest.find('/').map(|i| &rest[i..]))
        .filter(|p| p.starts_with('/') && !p.starts_with("//") && !p.starts_with("/lang/"))
        .unwrap_or("/");
    let mut res = axum::response::Redirect::to(back).into_response();
    i18n::set_cookie(&mut res, Some(&code));
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(res)
}

/// `GET /api/locales`: the languages the operator offers (`LOCALES`), so the React app shows its language switch only when there is a choice.
async fn locales() -> Result<Response> {
    let mut res = format::json(json!({ "locales": i18n::locales() }))?;
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=300"));
    Ok(res)
}

#[derive(Deserialize)]
struct DemoForm {
    email: String,
}

/// True for something that looks like `name@domain.tld`.
#[must_use]
pub fn looks_like_email(value: &str) -> bool {
    value.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty() && !domain.contains('@') && domain.contains('.') && !domain.starts_with('.') && !domain.ends_with('.') && !value.contains(char::is_whitespace)
    })
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// Sends the message to the team's Telegram chat (`TG_BOT_API_KEY`, `TG_BOT_ID`, `TG_API_BASE` like the other services; without a key nothing is sent and the request is only logged).
async fn notify_team(message: &str) -> Result<(), String> {
    let get = |k: &str| std::env::var(k).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let Some(token) = get("TG_BOT_API_KEY") else {
        tracing::warn!(message, "TG_BOT_API_KEY is not set: the demo request is only logged");
        return Ok(());
    };
    let chat = get("TG_BOT_ID").ok_or("TG_BOT_ID is not set")?;
    let base = get("TG_API_BASE").unwrap_or_else(|| "https://api.telegram.org".into());
    let res = reqwest::Client::new()
        .post(format!("{base}/bot{token}/sendMessage"))
        .json(&json!({ "chat_id": chat, "text": message, "parse_mode": "HTML" }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if res.status().is_success() { Ok(()) } else { Err(format!("telegram answered {}", res.status())) }
}

/// `POST /demo-request` (htmx; `/demo` is the public demo build of the frontend image): the request goes to the team's chat; the answer is a small status fragment.
async fn demo(ViewEngine(v): ViewEngine<TeraView>, lang: Lang, Form(form): Form<DemoForm>) -> Result<Response> {
    let email = form.email.trim().to_string();
    let (key, ok) = if !looks_like_email(&email) {
        ("demo-invalid-email", false)
    } else {
        match notify_team(&format!("<b>New AnvilCode CRM demo request</b>\nEmail: {}", escape_html(&email))).await {
            Ok(()) => {
                tracing::info!("demo request: {email}");
                ("demo-thanks", true)
            }
            Err(error) => {
                tracing::error!("telegram notification failed: {error}");
                ("demo-failed", false)
            }
        }
    };
    let mut res = format::render().view(&v, "partials/demo_status.html", json!({ "text": lang.tr(key, &[]), "ok": ok }))?;
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(res)
}

/// Where the "Try the demo" button of the landing goes: `DEMO_URL` when it is set; on the local stack the dev server's demo tab (`/app/demo?demo=1`: the vite dev
/// server has the in-page backend); elsewhere the demo build of the frontend image (`/demo/app/demo`, the same pattern as stockone STOCK-6).
#[must_use]
pub fn demo_url() -> String {
    if let Some(url) = std::env::var("DEMO_URL").ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
        return url;
    }
    if std::env::var("DEPLOYMENT_ENV").as_deref() == Ok("local") { "/app/demo?demo=1".to_string() } else { "/demo/app/demo".to_string() }
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/", get(home))
        .add("/demo-request", post(demo))
        .add("/robots.txt", get(robots))
        .add("/sitemap.xml", get(sitemap))
        .add("/lang/{code}", get(switch))
        .add("/api/locales", get(locales))
}
