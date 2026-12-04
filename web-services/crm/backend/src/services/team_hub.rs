//! The team hub: comments on records with @mentions, the notifications a mention makes, and the wiki.
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use serde_json::{json, Value};

use super::util::{id_of, iso};
use crate::{
    api::{ApiError, ApiResult},
    models::_entities::{comments, notifications, users, wiki_articles},
};

pub const ENTITY_TYPES: [&str; 5] = ["workspace", "project", "task", "contact", "deal"];
const NOT_FOUND: &str = "Resource not found";

#[derive(Debug, Deserialize)]
pub struct CommentInput {
    pub entity_type: String,
    pub entity_id: String,
    pub body: String,
    pub author_id: Option<String>,
    pub author_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct MarkRead {
    pub user_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ArticleInput {
    pub title: String,
    pub summary: String,
    pub body: String,
    pub author_id: Option<String>,
    pub author_name: Option<String>,
}

fn validate_text(value: &str, label: &str, max: usize) -> ApiResult<String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(ApiError::bad_request(format!("{label} is required")));
    }
    if value.chars().count() > max {
        return Err(ApiError::bad_request(format!("{label} must be at most {max} characters")));
    }
    Ok(value.to_string())
}

/// The names after an `@` in a text: letters, digits, `_`, `-` and `.`, unique, in order of appearance.
#[must_use]
pub fn mentions_in(body: &str) -> Vec<String> {
    fn push(mentions: &mut Vec<String>, token: &str) {
        let token = token.trim_end_matches('.');
        if !token.is_empty() && !mentions.iter().any(|m| m == token) {
            mentions.push(token.to_string());
        }
    }
    let mut mentions = Vec::new();
    let mut token = String::new();
    let mut in_mention = false;
    for c in body.chars().chain(std::iter::once(' ')) {
        if c == '@' {
            if in_mention {
                push(&mut mentions, &token);
            }
            token.clear();
            in_mention = true;
        } else if in_mention && (c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.')) {
            token.push(c);
        } else if in_mention {
            push(&mut mentions, &token);
            token.clear();
            in_mention = false;
        }
    }
    mentions
}

/// The author of a comment or an article: what the body gives, else the signed-in person.
fn author(user: &users::Model, id: Option<String>, name: Option<String>) -> ApiResult<(String, String)> {
    let id = id.filter(|v| !v.trim().is_empty()).unwrap_or_else(|| super::account::handle_of(&user.email));
    let name = name.filter(|v| !v.trim().is_empty()).unwrap_or_else(|| user.name.clone());
    Ok((validate_text(&id, "Author id", 80)?, validate_text(&name, "Author name", 120)?))
}

fn comment_view(m: &comments::Model) -> Value {
    json!({
        "id": m.id.to_string(), "entity_type": m.entity_type, "entity_id": m.entity_id, "author_id": m.author_id, "author_name": m.author_name,
        "body": m.body, "mentions": m.mentions, "created_at": iso(m.created_at),
    })
}

fn notification_view(m: &notifications::Model) -> Value {
    json!({
        "id": m.id.to_string(), "user_id": m.user_id, "actor_id": m.actor_id, "actor_name": m.actor_name, "kind": m.kind, "message": m.message,
        "entity_type": m.entity_type, "entity_id": m.entity_id, "comment_id": m.comment_id.to_string(), "read": m.read, "created_at": iso(m.created_at),
    })
}

fn article_view(m: &wiki_articles::Model) -> Value {
    json!({
        "id": m.id.to_string(), "title": m.title, "summary": m.summary, "body": m.body, "author_id": m.author_id, "author_name": m.author_name,
        "updated_at": iso(m.updated_at),
    })
}

pub async fn list_comments(db: &DatabaseConnection, pid: i64, entity_type: Option<&str>, entity_id: Option<&str>) -> ApiResult<Vec<Value>> {
    let entity_type = validate_text(entity_type.unwrap_or(""), "Entity type", 32)?;
    let entity_id = validate_text(entity_id.unwrap_or(""), "Entity id", 128)?;
    let rows = comments::Entity::find().filter(comments::Column::WorkspaceId.eq(pid))
        .filter(comments::Column::EntityType.eq(entity_type))
        .filter(comments::Column::EntityId.eq(entity_id))
        .order_by_asc(comments::Column::CreatedAt)
        .order_by_asc(comments::Column::Id)
        .all(db)
        .await?;
    Ok(rows.iter().map(comment_view).collect())
}

pub async fn create_comment(db: &DatabaseConnection, pid: i64, user: &users::Model, input: CommentInput) -> ApiResult<Value> {
    let entity_type = validate_text(&input.entity_type, "Entity type", 32)?;
    if !ENTITY_TYPES.contains(&entity_type.as_str()) {
        return Err(ApiError::bad_request("Entity type must be workspace, project, task, contact, or deal"));
    }
    let entity_id = validate_text(&input.entity_id, "Entity id", 128)?;
    let (author_id, author_name) = author(user, input.author_id, input.author_name)?;
    let body = validate_text(&input.body, "Comment", 4000)?;
    let mentions = mentions_in(&body);
    let row = comments::ActiveModel { workspace_id: Set(pid),
        entity_type: Set(entity_type),
        entity_id: Set(entity_id),
        author_id: Set(author_id.clone()),
        author_name: Set(author_name.clone()),
        body: Set(body),
        mentions: Set(json!(mentions)),
        created_at: Set(chrono::Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(db)
    .await?;
    for target in mentions.into_iter().filter(|m| *m != author_id) {
        notifications::ActiveModel { workspace_id: Set(pid),
            user_id: Set(target),
            actor_id: Set(author_id.clone()),
            actor_name: Set(author_name.clone()),
            kind: Set("mention".into()),
            message: Set(format!("{author_name} mentioned you in a comment")),
            entity_type: Set(row.entity_type.clone()),
            entity_id: Set(row.entity_id.clone()),
            comment_id: Set(row.id),
            read: Set(false),
            created_at: Set(chrono::Utc::now().fixed_offset()),
            ..Default::default()
        }
        .insert(db)
        .await?;
    }
    Ok(comment_view(&row))
}

/// The notifications of a handle (the signed-in person's own unless one is asked for), newest first.
pub async fn list_notifications(db: &DatabaseConnection, pid: i64, user: &users::Model, user_id: Option<&str>) -> ApiResult<Vec<Value>> {
    let handle = user_id.filter(|v| !v.trim().is_empty()).map_or_else(|| super::account::handle_of(&user.email), str::to_string);
    let handle = validate_text(&handle, "User id", 80)?;
    let rows = notifications::Entity::find().filter(notifications::Column::WorkspaceId.eq(pid)).filter(notifications::Column::UserId.eq(handle)).order_by_desc(notifications::Column::CreatedAt).order_by_desc(notifications::Column::Id).all(db).await?;
    Ok(rows.iter().map(notification_view).collect())
}

pub async fn mark_read(db: &DatabaseConnection, pid: i64, user: &users::Model, id: &str, input: MarkRead) -> ApiResult<Value> {
    let handle = input.user_id.filter(|v| !v.trim().is_empty()).unwrap_or_else(|| super::account::handle_of(&user.email));
    let handle = validate_text(&handle, "User id", 80)?;
    let row = notifications::Entity::find_by_id(id_of(id, "Resource")?).one(db).await?.filter(|r| r.workspace_id == pid).filter(|n| n.user_id == handle).ok_or_else(|| ApiError::new(axum::http::StatusCode::NOT_FOUND, NOT_FOUND))?;
    let mut am = row.into_active_model();
    am.read = Set(true);
    Ok(notification_view(&am.update(db).await?))
}

// --- wiki ------------------------------------------------------------------------------------------------------------------------------------

fn article_fields(user: &users::Model, input: ArticleInput) -> ApiResult<(String, String, String, String, String)> {
    let (author_id, author_name) = author(user, input.author_id, input.author_name)?;
    Ok((validate_text(&input.title, "Title", 160)?, validate_text(&input.summary, "Summary", 500)?, validate_text(&input.body, "Article body", 20000)?, author_id, author_name))
}

pub async fn list_articles(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    let rows = wiki_articles::Entity::find().filter(wiki_articles::Column::WorkspaceId.eq(pid)).order_by_desc(wiki_articles::Column::UpdatedAt).order_by_desc(wiki_articles::Column::Id).all(db).await?;
    Ok(rows.iter().map(article_view).collect())
}

async fn find_article(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<wiki_articles::Model> {
    let missing = || ApiError::new(axum::http::StatusCode::NOT_FOUND, NOT_FOUND);
    wiki_articles::Entity::find_by_id(id.trim().parse::<i64>().map_err(|_| missing())?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(missing)
}

pub async fn get_article(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(article_view(&find_article(db, pid, id).await?))
}

pub async fn create_article(db: &DatabaseConnection, pid: i64, user: &users::Model, input: ArticleInput) -> ApiResult<Value> {
    let (title, summary, body, author_id, author_name) = article_fields(user, input)?;
    let row = wiki_articles::ActiveModel { workspace_id: Set(pid), title: Set(title), summary: Set(summary), body: Set(body), author_id: Set(author_id), author_name: Set(author_name), updated_at: Set(chrono::Utc::now().fixed_offset()), ..Default::default() }.insert(db).await?;
    Ok(article_view(&row))
}

pub async fn update_article(db: &DatabaseConnection, pid: i64, user: &users::Model, id: &str, input: ArticleInput) -> ApiResult<Value> {
    let (title, summary, body, author_id, author_name) = article_fields(user, input)?;
    let mut am = find_article(db, pid, id).await?.into_active_model();
    am.title = Set(title);
    am.summary = Set(summary);
    am.body = Set(body);
    am.author_id = Set(author_id);
    am.author_name = Set(author_name);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(article_view(&am.update(db).await?))
}

pub async fn delete_article(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find_article(db, pid, id).await?;
    wiki_articles::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::mentions_in;

    #[test]
    fn mentions_are_the_names_after_an_at_sign() {
        assert_eq!(mentions_in("hi @alex and @sam.lee, thanks"), ["alex", "sam.lee"]);
        assert_eq!(mentions_in("@a @a @b"), ["a", "b"]);
        assert_eq!(mentions_in("trailing dot @alex."), ["alex"]);
        assert_eq!(mentions_in("a@@b @ nothing"), ["b"]);
        assert_eq!(mentions_in("mail me at ada@example.com"), ["example.com"]);
        assert!(mentions_in("no mention here").is_empty());
    }
}
