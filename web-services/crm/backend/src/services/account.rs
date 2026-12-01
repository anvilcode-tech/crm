//! The account of the signed-in person for the cabinet: the language kept on it, the roles, the `handle` teammates @mention, "log out everywhere".
use chrono::Utc;
use sea_orm::{ActiveModelTrait, DatabaseConnection, IntoActiveModel, JsonValue, Set};
use serde_json::{json, Map};

use crate::{api::{ApiError, ApiResult}, models::_entities::users};

pub const MIN_PASSWORD: usize = 8;

/// May this person open the admin: the `admin` role.
#[must_use]
pub fn can_manage(u: &users::Model) -> bool {
    u.role_names.as_array().is_some_and(|r| r.iter().any(|n| n == "admin"))
}

#[must_use]
pub fn roles(u: &users::Model) -> Vec<String> {
    u.role_names.as_array().map(|r| r.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default()
}

/// The name teammates @mention: the part of the e-mail before the `@`, lower case, only `[a-z0-9._-]`.
#[must_use]
pub fn handle_of(email: &str) -> String {
    email.split('@').next().unwrap_or("").to_lowercase().chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')).collect()
}

/// The language saved on the account, when there is one.
#[must_use]
pub fn account_language(user: &users::Model) -> Option<String> {
    user.settings.get("language").and_then(JsonValue::as_str).map(str::to_string)
}

/// `GET /api/crm/me`.
#[must_use]
pub fn me(u: &users::Model) -> JsonValue {
    json!({
        "id": u.pid.to_string(), "name": u.name, "email": u.email, "handle": handle_of(&u.email),
        "roles": roles(u), "can_manage": can_manage(u), "locale": account_language(u),
    })
}

/// `PUT /api/auth/preferences`: the interface language of the account. `system` (detect automatically) clears it; anything but `en`, `ru` and `system` is a 422.
pub async fn set_language(db: &DatabaseConnection, user: &users::Model, locale: &str) -> ApiResult<()> {
    let value = match locale {
        "en" | "ru" => json!(locale),
        "system" => JsonValue::Null,
        _ => return Err(ApiError::invalid("Invalid option: expected one of \"en\"|\"ru\"|\"system\"")),
    };
    let mut saved: Map<String, JsonValue> = user.settings.as_object().cloned().unwrap_or_default();
    saved.insert("language".into(), value);
    let mut am = user.clone().into_active_model();
    am.settings = Set(JsonValue::Object(saved));
    am.update(db).await?;
    Ok(())
}

/// "Log out everywhere": every token issued up to now stops working.
pub async fn logout_all(db: &DatabaseConnection, user: &users::Model) -> ApiResult<()> {
    let mut am = user.clone().into_active_model();
    am.tokens_valid_after = Set(Some(Utc::now().fixed_offset()));
    am.update(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::handle_of;

    #[test]
    fn the_handle_is_the_clean_local_part_of_the_address() {
        assert_eq!(handle_of("User@Mail.com"), "user");
        assert_eq!(handle_of("sam.lee+crm@example.com"), "sam.leecrm");
        assert_eq!(handle_of("a_b-c@x.y"), "a_b-c");
    }
}
