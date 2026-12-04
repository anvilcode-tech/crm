//! The CRM JSON API under `/api/crm`. Every route needs a session (401 `{"error":"unauthorized"}`). The data routes work inside one workspace: the `Scope` extractor takes it
//! from the header `X-Workspace` (else the first workspace of the person), 404 `Workspace not found` for a workspace that is not theirs, 409 `Create a workspace first`. The handlers only read the request, call
//! a service and answer. The shapes are `frontend/shared/schemas.ts`.
use axum::{http::StatusCode, response::IntoResponse, Json};
use loco_rs::prelude::*;
use serde::{Deserialize, Serialize};

use crate::{
    api::{ApiJson, ApiResult},
    services::{
        account, analytics, automation, contacts, customers, documents, leads, price_books, products, projects,
        people,
        workspaces::{self, Scope},
        sales, support, tasks, team_hub,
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
async fn overview(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(analytics::overview(&ctx.db, s.pid).await?)
}
async fn stats(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(analytics::stats(&ctx.db, s.pid).await?)
}
async fn pipeline(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(analytics::pipeline(&ctx.db, s.pid).await?)
}
async fn task_analytics(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(analytics::tasks(&ctx.db, s.pid).await?)
}

// --- leads -----------------------------------------------------------------------------------------------------------------------------------

async fn leads_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(leads::list(&ctx.db, s.pid).await?)
}
async fn leads_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<leads::CreateInput>) -> ApiResult<Response> {
    created(leads::create(&ctx.db, s.pid, b).await?)
}
async fn leads_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(leads::get(&ctx.db, s.pid, &id).await?)
}
async fn leads_replace(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<leads::ReplaceInput>) -> ApiResult<Response> {
    ok(leads::replace(&ctx.db, s.pid, &id, b).await?)
}
async fn leads_patch(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<leads::PatchInput>) -> ApiResult<Response> {
    ok(leads::patch(&ctx.db, s.pid, &id, b).await?)
}
async fn leads_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    leads::delete(&ctx.db, s.pid, &id).await?;
    gone()
}

// --- contacts --------------------------------------------------------------------------------------------------------------------------------

async fn contacts_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(contacts::all(&ctx.db, s.pid).await?)
}
async fn contacts_search(State(ctx): Ctx, s: Scope, axum::extract::Query(q): axum::extract::Query<contacts::Query>) -> ApiResult<Response> {
    ok(contacts::search(&ctx.db, s.pid, &q).await?)
}
async fn contacts_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<contacts::Input>) -> ApiResult<Response> {
    created(contacts::create(&ctx.db, s.pid, b).await?)
}
async fn contacts_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(contacts::get(&ctx.db, s.pid, &id).await?)
}
async fn contacts_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<contacts::Input>) -> ApiResult<Response> {
    ok(contacts::update(&ctx.db, s.pid, &id, b).await?)
}
async fn contacts_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    contacts::delete(&ctx.db, s.pid, &id).await?;
    gone()
}

// --- customers --------------------------------------------------------------------------------------------------------------------------------

async fn customers_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(customers::list(&ctx.db, s.pid).await?)
}
async fn customers_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<customers::Input>) -> ApiResult<Response> {
    created(customers::create(&ctx.db, s.pid, b).await?)
}
async fn customers_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(customers::get(&ctx.db, s.pid, &id).await?)
}
async fn customers_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<customers::Input>) -> ApiResult<Response> {
    ok(customers::update(&ctx.db, s.pid, &id, b).await?)
}
async fn customers_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    customers::delete(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn customer_people(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(customers::list_contacts(&ctx.db, s.pid, &id).await?)
}
async fn customer_people_create(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<customers::ContactInput>) -> ApiResult<Response> {
    created(customers::create_contact(&ctx.db, s.pid, &id, b).await?)
}
async fn customer_people_delete(State(ctx): Ctx, s: Scope, Path((id, cid)): Path<(String, String)>) -> ApiResult<Response> {
    customers::delete_contact(&ctx.db, s.pid, &id, &cid).await?;
    gone()
}

// --- tasks -----------------------------------------------------------------------------------------------------------------------------------

async fn tasks_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(tasks::list(&ctx.db, s.pid).await?)
}
async fn tasks_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<tasks::CreateInput>) -> ApiResult<Response> {
    created(tasks::create(&ctx.db, s.pid, b).await?)
}
async fn tasks_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::get(&ctx.db, s.pid, &id).await?)
}
async fn tasks_replace(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<tasks::ReplaceInput>) -> ApiResult<Response> {
    ok(tasks::replace(&ctx.db, s.pid, &id, b).await?)
}
async fn tasks_patch(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<tasks::PatchInput>) -> ApiResult<Response> {
    ok(tasks::patch(&ctx.db, s.pid, &id, b).await?)
}
async fn tasks_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    tasks::delete(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn time_list(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::time_entries(&ctx.db, s.pid, &id).await?)
}
async fn time_start(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::start_timer(&ctx.db, s.pid, &id).await?)
}
async fn time_stop(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::stop_timer(&ctx.db, s.pid, &id).await?)
}
async fn reminders_list(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(tasks::reminders(&ctx.db, s.pid, &id).await?)
}
async fn reminders_create(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<tasks::ReminderInput>) -> ApiResult<Response> {
    created(tasks::add_reminder(&ctx.db, s.pid, &id, b).await?)
}
async fn reminders_dismiss(State(ctx): Ctx, s: Scope, Path((id, rid)): Path<(String, String)>) -> ApiResult<Response> {
    ok(tasks::dismiss_reminder(&ctx.db, s.pid, &id, &rid).await?)
}

// --- products and price books ----------------------------------------------------------------------------------------------------------------

async fn products_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(products::list(&ctx.db, s.pid).await?)
}
async fn products_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<products::Input>) -> ApiResult<Response> {
    created(products::create(&ctx.db, s.pid, b).await?)
}
async fn products_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(products::get(&ctx.db, s.pid, &id).await?)
}
async fn products_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<products::Input>) -> ApiResult<Response> {
    ok(products::update(&ctx.db, s.pid, &id, b).await?)
}
async fn products_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    products::delete(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn books_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(price_books::list(&ctx.db, s.pid).await?)
}
async fn books_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<price_books::Input>) -> ApiResult<Response> {
    created(price_books::create(&ctx.db, s.pid, b).await?)
}
async fn books_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(price_books::get(&ctx.db, s.pid, &id).await?)
}
async fn books_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<price_books::Input>) -> ApiResult<Response> {
    ok(price_books::update(&ctx.db, s.pid, &id, b).await?)
}
async fn books_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    price_books::delete(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn books_quote(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<price_books::QuoteRequest>) -> ApiResult<Response> {
    ok(price_books::quote(&ctx.db, s.pid, &id, b).await?)
}

// --- quotes and documents --------------------------------------------------------------------------------------------------------------------

async fn quotes_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(documents::list_quotes(&ctx.db, s.pid).await?)
}
async fn quotes_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<documents::QuoteInput>) -> ApiResult<Response> {
    created(documents::create_quote(&ctx.db, s.pid, b).await?)
}
async fn quotes_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(documents::get_quote(&ctx.db, s.pid, &id).await?)
}
async fn quotes_replace(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<documents::QuoteReplace>) -> ApiResult<Response> {
    ok(documents::replace_quote(&ctx.db, s.pid, &id, b).await?)
}
async fn quotes_patch(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<documents::QuotePatch>) -> ApiResult<Response> {
    ok(documents::patch_quote(&ctx.db, s.pid, &id, b).await?)
}
async fn quotes_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    documents::delete_quote(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn documents_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(documents::list_documents(&ctx.db, s.pid).await?)
}
async fn documents_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<documents::DocumentCreate>) -> ApiResult<Response> {
    created(documents::create_document(&ctx.db, s.pid, b).await?)
}
async fn documents_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(documents::get_document(&ctx.db, s.pid, &id).await?)
}
async fn documents_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<documents::DocumentUpdate>) -> ApiResult<Response> {
    ok(documents::update_document(&ctx.db, s.pid, &id, b).await?)
}
async fn documents_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    documents::delete_document(&ctx.db, s.pid, &id).await?;
    gone()
}

// --- support ---------------------------------------------------------------------------------------------------------------------------------

async fn support_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(support::list(&ctx.db, s.pid).await?)
}
async fn support_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<support::CreateInput>) -> ApiResult<Response> {
    created(support::create(&ctx.db, s.pid, b).await?)
}
async fn support_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(support::get(&ctx.db, s.pid, &id).await?)
}
async fn support_replace(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<support::ReplaceInput>) -> ApiResult<Response> {
    ok(support::replace(&ctx.db, s.pid, &id, b).await?)
}
async fn support_patch(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<support::PatchInput>) -> ApiResult<Response> {
    ok(support::patch(&ctx.db, s.pid, &id, b).await?)
}
async fn support_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    support::delete(&ctx.db, s.pid, &id).await?;
    gone()
}

// --- automation ------------------------------------------------------------------------------------------------------------------------------

async fn rules_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(automation::list(&ctx.db, s.pid).await?)
}
async fn rules_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<automation::Input>) -> ApiResult<Response> {
    created(automation::create(&ctx.db, s.pid, b).await?)
}
async fn rules_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(automation::get(&ctx.db, s.pid, &id).await?)
}
async fn rules_replace(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<automation::Input>) -> ApiResult<Response> {
    ok(automation::replace(&ctx.db, s.pid, &id, b).await?)
}
async fn rules_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    automation::delete(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn rules_enable(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(automation::set_enabled(&ctx.db, s.pid, &id, true).await?)
}
async fn rules_disable(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(automation::set_enabled(&ctx.db, s.pid, &id, false).await?)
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

async fn comments_list(State(ctx): Ctx, s: Scope, axum::extract::Query(q): axum::extract::Query<CommentQuery>) -> ApiResult<Response> {
    ok(team_hub::list_comments(&ctx.db, s.pid, q.entity_type.as_deref(), q.entity_id.as_deref()).await?)
}
async fn comments_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<team_hub::CommentInput>) -> ApiResult<Response> {
    created(team_hub::create_comment(&ctx.db, s.pid, &s.user, b).await?)
}
async fn notifications_list(State(ctx): Ctx, s: Scope, axum::extract::Query(q): axum::extract::Query<NotificationQuery>) -> ApiResult<Response> {
    ok(team_hub::list_notifications(&ctx.db, s.pid, &s.user, q.user_id.as_deref()).await?)
}
async fn notifications_read(State(ctx): Ctx, s: Scope, Path(id): Path<String>, body: Option<Json<team_hub::MarkRead>>) -> ApiResult<Response> {
    ok(team_hub::mark_read(&ctx.db, s.pid, &s.user, &id, body.map_or(team_hub::MarkRead { user_id: None }, |b| b.0)).await?)
}
async fn wiki_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(team_hub::list_articles(&ctx.db, s.pid).await?)
}
async fn wiki_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<team_hub::ArticleInput>) -> ApiResult<Response> {
    created(team_hub::create_article(&ctx.db, s.pid, &s.user, b).await?)
}
async fn wiki_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(team_hub::get_article(&ctx.db, s.pid, &id).await?)
}
async fn wiki_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<team_hub::ArticleInput>) -> ApiResult<Response> {
    ok(team_hub::update_article(&ctx.db, s.pid, &s.user, &id, b).await?)
}
async fn wiki_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    team_hub::delete_article(&ctx.db, s.pid, &id).await?;
    gone()
}

// --- workspaces and the team --------------------------------------------------------------------------------------------------------------------

async fn workspaces_list(State(ctx): Ctx, Viewer(user): Viewer) -> ApiResult<Response> {
    ok(workspaces::list(&ctx.db, &user).await?)
}
async fn workspaces_create(State(ctx): Ctx, Viewer(user): Viewer, ApiJson(b): ApiJson<workspaces::WorkspaceInput>) -> ApiResult<Response> {
    created(workspaces::create(&ctx.db, &user, b).await?)
}
async fn workspace_get(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(workspaces::current(&ctx.db, &s).await?)
}
async fn workspace_update(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<workspaces::WorkspaceInput>) -> ApiResult<Response> {
    ok(workspaces::update(&ctx.db, &s, b).await?)
}
async fn workspace_delete(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    workspaces::delete(&ctx.db, &s).await?;
    gone()
}
async fn team_get(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(workspaces::team(&ctx.db, &s).await?)
}
async fn team_invite(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<workspaces::InviteInput>) -> ApiResult<Response> {
    created(workspaces::invite(&ctx.db, &s, b).await?)
}
async fn team_invite_cancel(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    workspaces::cancel_invite(&ctx.db, &s, &id).await?;
    gone()
}
async fn team_member_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<people::MemberInput>) -> ApiResult<Response> {
    people::update_member(&ctx.db, &s, &id, b).await?;
    team_get(State(ctx), s).await
}
async fn team_member_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(people::get_member(&ctx.db, &s, &id).await?)
}
async fn departments_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(people::list(&ctx.db, &s).await?)
}
async fn departments_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<people::DepartmentInput>) -> ApiResult<Response> {
    created(people::create_department(&ctx.db, &s, b).await?)
}
async fn departments_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<people::DepartmentInput>) -> ApiResult<Response> {
    people::rename_department(&ctx.db, &s, &id, b).await?;
    departments_list(State(ctx), s).await
}
async fn departments_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    people::delete_department(&ctx.db, &s, &id).await?;
    gone()
}
async fn positions_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<people::PositionInput>) -> ApiResult<Response> {
    created(people::create_position(&ctx.db, &s, b).await?)
}
async fn positions_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<people::PositionInput>) -> ApiResult<Response> {
    people::update_position(&ctx.db, &s, &id, b).await?;
    departments_list(State(ctx), s).await
}
async fn positions_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    people::delete_position(&ctx.db, &s, &id).await?;
    gone()
}
async fn team_member_remove(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    workspaces::remove(&ctx.db, &s, &id).await?;
    gone()
}

// --- the support view of the internal admin ---------------------------------------------------------------------------------------------------

fn support_only(user: &crate::models::users::Model) -> ApiResult<()> {
    if account::can_manage(user) { Ok(()) } else { Err(crate::api::ApiError::new(StatusCode::FORBIDDEN, "forbidden")) }
}
async fn admin_orgs(State(ctx): Ctx, Viewer(user): Viewer) -> ApiResult<Response> {
    support_only(&user)?;
    ok(workspaces::admin_organizations(&ctx.db).await?)
}
async fn admin_org(State(ctx): Ctx, Viewer(user): Viewer, Path(id): Path<String>) -> ApiResult<Response> {
    support_only(&user)?;
    ok(workspaces::admin_organization(&ctx.db, &id).await?)
}

// --- sellers, orders, finance -----------------------------------------------------------------------------------------------------------------

async fn sellers_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(sales::list_sellers(&ctx.db, s.pid).await?)
}
async fn sellers_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<sales::SellerInput>) -> ApiResult<Response> {
    created(sales::create_seller(&ctx.db, s.pid, b).await?)
}
async fn sellers_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(sales::get_seller(&ctx.db, s.pid, &id).await?)
}
async fn sellers_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<sales::SellerInput>) -> ApiResult<Response> {
    ok(sales::update_seller(&ctx.db, s.pid, &id, b).await?)
}
async fn sellers_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    sales::delete_seller(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn orders_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(sales::list_orders(&ctx.db, s.pid).await?)
}
async fn orders_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<sales::OrderInput>) -> ApiResult<Response> {
    created(sales::create_order(&ctx.db, &s, b).await?)
}
async fn orders_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(sales::get_order(&ctx.db, s.pid, &id).await?)
}
async fn orders_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<sales::OrderInput>) -> ApiResult<Response> {
    ok(sales::update_order(&ctx.db, &s, &id, b).await?)
}
async fn orders_status(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<sales::StatusInput>) -> ApiResult<Response> {
    ok(sales::set_order_status(&ctx.db, &s, &id, b).await?)
}
async fn orders_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    sales::delete_order(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn customer_orders(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(sales::customer_orders(&ctx.db, s.pid, &id).await?)
}
async fn finance_get(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(sales::finance(&ctx.db, &s).await?)
}
async fn finance_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<sales::EntryInput>) -> ApiResult<Response> {
    created(sales::create_entry(&ctx.db, &s, b).await?)
}
async fn finance_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<sales::EntryInput>) -> ApiResult<Response> {
    ok(sales::update_entry(&ctx.db, s.pid, &id, b).await?)
}
async fn finance_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    sales::delete_entry(&ctx.db, s.pid, &id).await?;
    gone()
}

// --- projects and their roadmaps --------------------------------------------------------------------------------------------------------------

async fn projects_list(State(ctx): Ctx, s: Scope) -> ApiResult<Response> {
    ok(projects::list(&ctx.db, s.pid).await?)
}
async fn projects_create(State(ctx): Ctx, s: Scope, ApiJson(b): ApiJson<projects::Input>) -> ApiResult<Response> {
    created(projects::create(&ctx.db, s.pid, b).await?)
}
async fn projects_get(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    ok(projects::get(&ctx.db, s.pid, &id).await?)
}
async fn projects_update(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<projects::Input>) -> ApiResult<Response> {
    ok(projects::update(&ctx.db, s.pid, &id, b).await?)
}
async fn projects_delete(State(ctx): Ctx, s: Scope, Path(id): Path<String>) -> ApiResult<Response> {
    projects::delete(&ctx.db, s.pid, &id).await?;
    gone()
}
async fn roadmap_replace(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<projects::RoadmapInput>) -> ApiResult<Response> {
    ok(projects::replace_roadmap(&ctx.db, s.pid, &id, b).await?)
}
async fn features_create(State(ctx): Ctx, s: Scope, Path(id): Path<String>, ApiJson(b): ApiJson<projects::FeatureInput>) -> ApiResult<Response> {
    created(projects::create_feature(&ctx.db, s.pid, &id, b).await?)
}
async fn features_update(State(ctx): Ctx, s: Scope, Path((id, feature)): Path<(String, String)>, ApiJson(b): ApiJson<projects::FeatureInput>) -> ApiResult<Response> {
    ok(projects::update_feature(&ctx.db, s.pid, &id, &feature, b).await?)
}
async fn features_delete(State(ctx): Ctx, s: Scope, Path((id, feature)): Path<(String, String)>) -> ApiResult<Response> {
    projects::delete_feature(&ctx.db, s.pid, &id, &feature).await?;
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
        .add("/workspaces", get(workspaces_list).post(workspaces_create))
        .add("/workspace", get(workspace_get).put(workspace_update).delete(workspace_delete))
        .add("/team", get(team_get))
        .add("/team/invites", post(team_invite))
        .add("/team/invites/{id}", delete(team_invite_cancel))
        .add("/team/members/{id}", get(team_member_get).patch(team_member_update).delete(team_member_remove))
        .add("/team/departments", get(departments_list).post(departments_create))
        .add("/team/departments/{id}", put(departments_update).delete(departments_delete))
        .add("/team/positions", post(positions_create))
        .add("/team/positions/{id}", put(positions_update).delete(positions_delete))
        .add("/admin/organizations", get(admin_orgs))
        .add("/admin/organizations/{id}", get(admin_org))
        .add("/customers", get(customers_list).post(customers_create))
        .add("/customers/{id}", get(customers_get).put(customers_update).delete(customers_delete))
        .add("/customers/{id}/contacts", get(customer_people).post(customer_people_create))
        .add("/customers/{id}/contacts/{contact_id}", delete(customer_people_delete))
        .add("/customers/{id}/orders", get(customer_orders))
        .add("/sellers", get(sellers_list).post(sellers_create))
        .add("/sellers/{id}", get(sellers_get).put(sellers_update).delete(sellers_delete))
        .add("/orders", get(orders_list).post(orders_create))
        .add("/orders/{id}", get(orders_get).put(orders_update).patch(orders_status).delete(orders_delete))
        .add("/finance", get(finance_get))
        .add("/finance/entries", post(finance_create))
        .add("/finance/entries/{id}", put(finance_update).delete(finance_delete))
        .add("/projects", get(projects_list).post(projects_create))
        .add("/projects/{id}", get(projects_get).put(projects_update).delete(projects_delete))
        .add("/projects/{id}/roadmap", put(roadmap_replace))
        .add("/projects/{id}/features", post(features_create))
        .add("/projects/{id}/features/{feature_id}", put(features_update).delete(features_delete))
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
