//! The routes of the integrations, the import and the export (`/api/crm`, inside a workspace like `crm.rs`) and the public address of the site forms (`/api/hooks/leads/{key}`).
use axum::{
    body::Bytes,
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use loco_rs::prelude::*;
use serde_json::Value;

use crate::{
    api::{ApiError, ApiJson, ApiResult},
    i18n::Lang,
    services::{automation, exchange, integrations, workspaces::Scope},
};

type Ctx = State<AppContext>;

fn ok(v: Value) -> ApiResult<Response> {
    Ok(Json(v).into_response())
}

async fn index(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(integrations::get(&ctx, &s).await?)
}
async fn form_reset(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(integrations::reset_form(&ctx, &s).await?)
}
async fn bot_set(State(ctx): Ctx, s: Scope, lang: Lang, ApiJson(b): ApiJson<integrations::BotInput>) -> ApiResult<Response> {
    ok(integrations::set_bot(&ctx, &s, &lang, b).await?)
}
async fn bot_forget(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(integrations::forget_bot(&ctx, &s).await?)
}
async fn chats(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(Value::Array(integrations::chats(&ctx, &s).await?))
}
async fn chat_set(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<integrations::ChatInput>) -> ApiResult<Response> {
    ok(integrations::set_chat(&ctx, &s, b).await?)
}
async fn webhook_add(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<integrations::WebhookInput>) -> ApiResult<Response> {
    Ok((StatusCode::CREATED, Json(integrations::add_webhook(&ctx.db, &s, b).await?)).into_response())
}
async fn webhook_set(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<integrations::WebhookInput>) -> ApiResult<Response> {
    ok(integrations::set_webhook(&ctx.db, &s, &id, b).await?)
}
async fn webhook_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    integrations::delete_webhook(&ctx.db, &s, &id).await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}
async fn runs(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(Value::Array(automation::runs(&ctx.db, s.pid).await?))
}
async fn import(State(ctx): Ctx, s: Scope, Path(kind): Path<String>, ApiJson(b): ApiJson<exchange::Input>) -> ApiResult<Response> {
    ok(exchange::import(&ctx.db, &s, &kind, b).await?)
}
async fn export(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(exchange::export(&ctx.db, &s).await?)
}
async fn export_csv(State(ctx): Ctx, s: Scope, Path(kind): Path<String>) -> ApiResult<Response> {
    Ok(([(header::CONTENT_TYPE, "text/csv; charset=utf-8")], exchange::csv(&ctx.db, &s, &kind).await?).into_response())
}

/// The fields of a form: JSON (an object of plain values) or `application/x-www-form-urlencoded`.
fn fields(headers: &HeaderMap, body: &[u8]) -> ApiResult<Vec<(String, String)>> {
    let kind = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or_default();
    if kind.starts_with("application/json") {
        let Ok(Value::Object(map)) = serde_json::from_slice(body) else { return Err(ApiError::invalid("invalid body")) };
        return Ok(map.into_iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| (k, v.as_str().map_or_else(|| v.to_string(), str::to_string))).collect());
    }
    Ok(form_urlencoded::parse(body).into_owned().collect())
}

/// `POST /api/hooks/leads/{key}`: no session, the key of the address is the right to add a lead and nothing else.
async fn form_lead(State(ctx): Ctx, Path(key): Path<String>, headers: HeaderMap, body: Bytes) -> ApiResult<Response> {
    if body.len() > 64 * 1024 {
        return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "The form is too large"));
    }
    let fields = fields(&headers, &body)?;
    // Tilda checks a new address with `test=test` and wants a 200
    if fields.len() == 1 && fields[0] == ("test".to_string(), "test".to_string()) {
        return Ok("ok".into_response());
    }
    let origin = ["origin", "referer"].iter().find_map(|h| headers.get(*h)?.to_str().ok()).map(|v| v.trim_start_matches("https://").trim_start_matches("http://").split(['/', '?']).next().unwrap_or_default()).unwrap_or_default();
    ok(integrations::form_lead(&ctx.db, &key, integrations::read_form(&fields, if origin.is_empty() { "form" } else { origin })).await?)
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/api/crm/integrations", get(index))
        .add("/api/crm/integrations/form/reset", post(form_reset))
        .add("/api/crm/integrations/telegram", put(bot_set).delete(bot_forget))
        .add("/api/crm/integrations/telegram/chats", get(chats))
        .add("/api/crm/integrations/telegram/chat", put(chat_set))
        .add("/api/crm/integrations/webhooks", post(webhook_add))
        .add("/api/crm/integrations/webhooks/{id}", put(webhook_set).delete(webhook_delete))
        .add("/api/crm/automation-runs", get(runs))
        .add("/api/crm/import/{kind}", post(import))
        .add("/api/crm/export", get(export))
        .add("/api/crm/export/{kind}", get(export_csv))
        .add("/api/hooks/leads/{key}", post(form_lead))
}
