//! The CRM JSON API under `/api/crm`. Every route needs a session (the `Viewer` extractor answers 401 `{"error":"unauthorized"}`); the handlers only read the request, call
//! a service and answer. The shapes are `frontend/shared/schemas.ts`.
use axum::{http::StatusCode, response::IntoResponse, Json};
use loco_rs::prelude::*;
use serde::{Deserialize, Serialize};

use crate::{
    api::{ApiJson, ApiResult},
    services::{
        account, accounts, analytics, automation, contacts, documents, leads, price_books, products, support, tasks, team_hub,
        viewer::Viewer,
    },
};

fn ok<T: Serialize>(v: T) -> ApiResult<Response> {
    Ok(Json(v).into_response())
}

fn created<T: Serialize>(v: T) -> ApiResult<Response> {
    Ok((StatusCode::CREATED, Json(v)).into_response())
}

fn gone() -> ApiResult<Response> {
    Ok(StatusCode::NO_CONTENT.into_response())
}

type Ctx = State<AppContext>;

// --- me, overview, stats ---------------------------------------------------------------------------------------------------------------------

async fn me(Viewer(user): Viewer) -> ApiResult<Response> {
    ok(account::me(&user))
}
async fn overview(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(analytics::overview(&ctx.db).await?)
}
async fn stats(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(analytics::stats(&ctx.db).await?)
}
async fn pipeline(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(analytics::pipeline(&ctx.db).await?)
}
async fn task_analytics(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(analytics::tasks(&ctx.db).await?)
}

// --- leads -----------------------------------------------------------------------------------------------------------------------------------

async fn leads_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(leads::list(&ctx.db).await?)
}
async fn leads_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<leads::CreateInput>) -> ApiResult<Response> {
    created(leads::create(&ctx.db, b).await?)
}
async fn leads_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(leads::get(&ctx.db, &id).await?)
}
async fn leads_replace(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<leads::ReplaceInput>) -> ApiResult<Response> {
    ok(leads::replace(&ctx.db, &id, b).await?)
}
async fn leads_patch(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<leads::PatchInput>) -> ApiResult<Response> {
    ok(leads::patch(&ctx.db, &id, b).await?)
}
async fn leads_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    leads::delete(&ctx.db, &id).await?;
    gone()
}

// --- contacts --------------------------------------------------------------------------------------------------------------------------------

async fn contacts_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(contacts::all(&ctx.db).await?)
}
async fn contacts_search(State(ctx): Ctx, _: Viewer, axum::extract::Query(q): axum::extract::Query<contacts::Query>) -> ApiResult<Response> {
    ok(contacts::search(&ctx.db, &q).await?)
}
async fn contacts_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<contacts::Input>) -> ApiResult<Response> {
    created(contacts::create(&ctx.db, b).await?)
}
async fn contacts_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(contacts::get(&ctx.db, &id).await?)
}
async fn contacts_update(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<contacts::Input>) -> ApiResult<Response> {
    ok(contacts::update(&ctx.db, &id, b).await?)
}
async fn contacts_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    contacts::delete(&ctx.db, &id).await?;
    gone()
}

// --- accounts --------------------------------------------------------------------------------------------------------------------------------

async fn accounts_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(accounts::list(&ctx.db).await?)
}
async fn accounts_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<accounts::Input>) -> ApiResult<Response> {
    created(accounts::create(&ctx.db, b).await?)
}
async fn accounts_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(accounts::get(&ctx.db, &id).await?)
}
async fn accounts_update(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<accounts::Input>) -> ApiResult<Response> {
    ok(accounts::update(&ctx.db, &id, b).await?)
}
async fn accounts_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    accounts::delete(&ctx.db, &id).await?;
    gone()
}
async fn account_people(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(accounts::list_contacts(&ctx.db, &id).await?)
}
async fn account_people_create(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<accounts::ContactInput>) -> ApiResult<Response> {
    created(accounts::create_contact(&ctx.db, &id, b).await?)
}
async fn account_people_delete(State(ctx): Ctx, _: Viewer, Path((id, cid)): Path<(String, String)>) -> ApiResult<Response> {
    accounts::delete_contact(&ctx.db, &id, &cid).await?;
    gone()
}

// --- tasks -----------------------------------------------------------------------------------------------------------------------------------

async fn tasks_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(tasks::list(&ctx.db).await?)
}
async fn tasks_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<tasks::CreateInput>) -> ApiResult<Response> {
    created(tasks::create(&ctx.db, b).await?)
}
async fn tasks_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::get(&ctx.db, &id).await?)
}
async fn tasks_replace(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<tasks::ReplaceInput>) -> ApiResult<Response> {
    ok(tasks::replace(&ctx.db, &id, b).await?)
}
async fn tasks_patch(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<tasks::PatchInput>) -> ApiResult<Response> {
    ok(tasks::patch(&ctx.db, &id, b).await?)
}
async fn tasks_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    tasks::delete(&ctx.db, &id).await?;
    gone()
}
async fn time_list(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::time_entries(&ctx.db, &id).await?)
}
async fn time_start(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::start_timer(&ctx.db, &id).await?)
}
async fn time_stop(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::stop_timer(&ctx.db, &id).await?)
}
async fn reminders_list(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::reminders(&ctx.db, &id).await?)
}
async fn reminders_create(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<tasks::ReminderInput>) -> ApiResult<Response> {
    created(tasks::add_reminder(&ctx.db, &id, b).await?)
}
async fn reminders_dismiss(State(ctx): Ctx, _: Viewer, Path((id, rid)): Path<(String, String)>) -> ApiResult<Response> {
    ok(tasks::dismiss_reminder(&ctx.db, &id, &rid).await?)
}

// --- products and price books ----------------------------------------------------------------------------------------------------------------

async fn products_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(products::list(&ctx.db).await?)
}
async fn products_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<products::Input>) -> ApiResult<Response> {
    created(products::create(&ctx.db, b).await?)
}
async fn products_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(products::get(&ctx.db, &id).await?)
}
async fn products_update(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<products::Input>) -> ApiResult<Response> {
    ok(products::update(&ctx.db, &id, b).await?)
}
async fn products_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    products::delete(&ctx.db, &id).await?;
    gone()
}
async fn books_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(price_books::list(&ctx.db).await?)
}
async fn books_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<price_books::Input>) -> ApiResult<Response> {
    created(price_books::create(&ctx.db, b).await?)
}
async fn books_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(price_books::get(&ctx.db, &id).await?)
}
async fn books_update(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<price_books::Input>) -> ApiResult<Response> {
    ok(price_books::update(&ctx.db, &id, b).await?)
}
async fn books_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    price_books::delete(&ctx.db, &id).await?;
    gone()
}
async fn books_quote(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<price_books::QuoteRequest>) -> ApiResult<Response> {
    ok(price_books::quote(&ctx.db, &id, b).await?)
}

// --- quotes and documents --------------------------------------------------------------------------------------------------------------------

async fn quotes_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(documents::list_quotes(&ctx.db).await?)
}
async fn quotes_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<documents::QuoteInput>) -> ApiResult<Response> {
    created(documents::create_quote(&ctx.db, b).await?)
}
async fn quotes_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(documents::get_quote(&ctx.db, &id).await?)
}
async fn quotes_replace(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<documents::QuoteReplace>) -> ApiResult<Response> {
    ok(documents::replace_quote(&ctx.db, &id, b).await?)
}
async fn quotes_patch(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<documents::QuotePatch>) -> ApiResult<Response> {
    ok(documents::patch_quote(&ctx.db, &id, b).await?)
}
async fn quotes_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    documents::delete_quote(&ctx.db, &id).await?;
    gone()
}
async fn documents_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(documents::list_documents(&ctx.db).await?)
}
async fn documents_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<documents::DocumentCreate>) -> ApiResult<Response> {
    created(documents::create_document(&ctx.db, b).await?)
}
async fn documents_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(documents::get_document(&ctx.db, &id).await?)
}
async fn documents_update(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<documents::DocumentUpdate>) -> ApiResult<Response> {
    ok(documents::update_document(&ctx.db, &id, b).await?)
}
async fn documents_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    documents::delete_document(&ctx.db, &id).await?;
    gone()
}

// --- support ---------------------------------------------------------------------------------------------------------------------------------

async fn support_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(support::list(&ctx.db).await?)
}
async fn support_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<support::CreateInput>) -> ApiResult<Response> {
    created(support::create(&ctx.db, b).await?)
}
async fn support_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(support::get(&ctx.db, &id).await?)
}
async fn support_replace(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<support::ReplaceInput>) -> ApiResult<Response> {
    ok(support::replace(&ctx.db, &id, b).await?)
}
async fn support_patch(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<support::PatchInput>) -> ApiResult<Response> {
    ok(support::patch(&ctx.db, &id, b).await?)
}
async fn support_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    support::delete(&ctx.db, &id).await?;
    gone()
}

// --- automation ------------------------------------------------------------------------------------------------------------------------------

async fn rules_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(automation::list(&ctx.db).await?)
}
async fn rules_create(State(ctx): Ctx, _: Viewer, ApiJson(b): ApiJson<automation::Input>) -> ApiResult<Response> {
    created(automation::create(&ctx.db, b).await?)
}
async fn rules_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(automation::get(&ctx.db, &id).await?)
}
async fn rules_replace(State(ctx): Ctx, _: Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<automation::Input>) -> ApiResult<Response> {
    ok(automation::replace(&ctx.db, &id, b).await?)
}
async fn rules_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    automation::delete(&ctx.db, &id).await?;
    gone()
}
async fn rules_enable(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(automation::set_enabled(&ctx.db, &id, true).await?)
}
async fn rules_disable(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(automation::set_enabled(&ctx.db, &id, false).await?)
}

// --- team hub --------------------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct CommentQuery {
    entity_type: Option<String>,
    entity_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct NotificationQuery {
    user_id: Option<String>,
}

async fn comments_list(State(ctx): Ctx, _: Viewer, axum::extract::Query(q): axum::extract::Query<CommentQuery>) -> ApiResult<Response> {
    ok(team_hub::list_comments(&ctx.db, q.entity_type.as_deref(), q.entity_id.as_deref()).await?)
}
async fn comments_create(State(ctx): Ctx, Viewer(user): Viewer, ApiJson(b): ApiJson<team_hub::CommentInput>) -> ApiResult<Response> {
    created(team_hub::create_comment(&ctx.db, &user, b).await?)
}
async fn notifications_list(State(ctx): Ctx, Viewer(user): Viewer, axum::extract::Query(q): axum::extract::Query<NotificationQuery>) -> ApiResult<Response> {
    ok(team_hub::list_notifications(&ctx.db, &user, q.user_id.as_deref()).await?)
}
async fn notifications_read(State(ctx): Ctx, Viewer(user): Viewer, Path(id): Path<String>, body: Option<Json<team_hub::MarkRead>>) -> ApiResult<Response> {
    ok(team_hub::mark_read(&ctx.db, &user, &id, body.map_or(team_hub::MarkRead { user_id: None }, |b| b.0)).await?)
}
async fn wiki_list(State(ctx): Ctx, _: Viewer) -> ApiResult<Response> {
    ok(team_hub::list_articles(&ctx.db).await?)
}
async fn wiki_create(State(ctx): Ctx, Viewer(user): Viewer, ApiJson(b): ApiJson<team_hub::ArticleInput>) -> ApiResult<Response> {
    created(team_hub::create_article(&ctx.db, &user, b).await?)
}
async fn wiki_get(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    ok(team_hub::get_article(&ctx.db, &id).await?)
}
async fn wiki_update(State(ctx): Ctx, Viewer(user): Viewer, Path(id): Path<String>, ApiJson(b): ApiJson<team_hub::ArticleInput>) -> ApiResult<Response> {
    ok(team_hub::update_article(&ctx.db, &user, &id, b).await?)
}
async fn wiki_delete(State(ctx): Ctx, _: Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    team_hub::delete_article(&ctx.db, &id).await?;
    gone()
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("/api/crm")
        .add("/me", get(me))
        .add("/overview", get(overview))
        .add("/stats", get(stats))
        .add("/analytics/pipeline", get(pipeline))
        .add("/analytics/tasks", get(task_analytics))
        .add("/leads", get(leads_list).post(leads_create))
        .add("/leads/{id}", get(leads_get).put(leads_replace).patch(leads_patch).delete(leads_delete))
        .add("/contacts", get(contacts_list).post(contacts_create))
        .add("/contacts/search", get(contacts_search))
        .add("/contacts/{id}", get(contacts_get).put(contacts_update).delete(contacts_delete))
        .add("/accounts", get(accounts_list).post(accounts_create))
        .add("/accounts/{id}", get(accounts_get).put(accounts_update).delete(accounts_delete))
        .add("/accounts/{id}/contacts", get(account_people).post(account_people_create))
        .add("/accounts/{id}/contacts/{contact_id}", delete(account_people_delete))
        .add("/tasks", get(tasks_list).post(tasks_create))
        .add("/tasks/{id}", get(tasks_get).put(tasks_replace).patch(tasks_patch).delete(tasks_delete))
        .add("/tasks/{id}/time-tracking", get(time_list))
        .add("/tasks/{id}/time-tracking/start", post(time_start))
        .add("/tasks/{id}/time-tracking/stop", post(time_stop))
        .add("/tasks/{id}/reminders", get(reminders_list).post(reminders_create))
        .add("/tasks/{id}/reminders/{reminder_id}/dismiss", post(reminders_dismiss))
        .add("/products", get(products_list).post(products_create))
        .add("/products/{id}", get(products_get).put(products_update).delete(products_delete))
        .add("/price-books", get(books_list).post(books_create))
        .add("/price-books/{id}", get(books_get).put(books_update).delete(books_delete))
        .add("/price-books/{id}/quote", post(books_quote))
        .add("/documents", get(documents_list).post(documents_create))
        .add("/documents/quotes", get(quotes_list).post(quotes_create))
        .add("/documents/quotes/{id}", get(quotes_get).put(quotes_replace).patch(quotes_patch).delete(quotes_delete))
        .add("/documents/{id}", get(documents_get).patch(documents_update).delete(documents_delete))
        .add("/support", get(support_list).post(support_create))
        .add("/support/{id}", get(support_get).put(support_replace).patch(support_patch).delete(support_delete))
        .add("/automation", get(rules_list).post(rules_create))
        .add("/automation/{id}", get(rules_get).put(rules_replace).delete(rules_delete))
        .add("/automation/{id}/enable", post(rules_enable))
        .add("/automation/{id}/disable", post(rules_disable))
        .add("/team-hub/comments", get(comments_list).post(comments_create))
        .add("/team-hub/notifications", get(notifications_list))
        .add("/team-hub/notifications/{id}", patch(notifications_read))
        .add("/team-hub/wiki", get(wiki_list).post(wiki_create))
        .add("/team-hub/wiki/{id}", get(wiki_get).patch(wiki_update).delete(wiki_delete))
}
