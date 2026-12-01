//! The permission scheme: a permission is `module.model.action` (`auth.users.list`, `system.tasks.run`, `teamfind.moderation.edit`).
//!
//! * `module` who owns the model (`auth`, `system`, or a service)
//! * `model` the thing that is managed (`users`, `roles`, `tasks`)
//! * `action` what is done to it (`list`, `create`, `edit`, `remove`, `activate`, and the model's own: `run`, `cancel`)
//!
//! A service registers its permissions once at start ([`register_permissions`]): they are the **built-in** ones (cannot be renamed or deleted);
//! the administrator can add custom ones on top. The `admin` role is a superuser: it passes every check, including permissions registered later.
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{OnceLock, RwLock},
};

pub const CRUD: [&str; 4] = ["list", "create", "edit", "remove"];

/// The role that passes every check.
pub const ADMIN_ROLE: &str = "admin";

fn valid_part(p: &str) -> bool {
    let mut chars = p.chars();
    matches!(chars.next(), Some('a'..='z')) && p.len() <= 32 && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// `module.model.action`: three parts of lowercase letters, digits and dashes (starting with a letter, at most 32 chars), joined by dots.
pub fn is_valid_permission(name: &str) -> bool {
    let parts: Vec<&str> = name.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| valid_part(p))
}

/// The parts of a permission name, or `None` when it is not `module.model.action`.
pub fn parse_permission(name: &str) -> Option<(String, String, String)> {
    if !is_valid_permission(name) {
        return None;
    }
    let mut it = name.split('.');
    Some((it.next()?.to_string(), it.next()?.to_string(), it.next()?.to_string()))
}

pub fn permission_name(module: &str, model: &str, action: &str) -> String {
    format!("{module}.{model}.{action}")
}

#[derive(Default)]
struct Registry {
    builtin: BTreeSet<String>,
    /// role name -> permission names the role carries from the start (applied when a permission is first created)
    grants: BTreeMap<String, BTreeSet<String>>,
}

fn registry() -> &'static RwLock<Registry> {
    static REG: OnceLock<RwLock<Registry>> = OnceLock::new();
    REG.get_or_init(|| {
        let mut r = Registry::default();
        let mut add = |module: &str, spec: &[(&str, &[&str])]| {
            for (model, actions) in spec {
                for action in *actions {
                    r.builtin.insert(permission_name(module, model, action));
                }
            }
        };
        add(
            "auth",
            &[("users", &["list", "create", "edit", "remove", "activate"]), ("roles", &CRUD), ("permissions", &CRUD), ("sessions", &["list", "remove"])],
        );
        add("system", &[("tasks", &["list", "create", "edit", "remove", "run", "cancel"])]);
        r.grants.entry("moderator".into()).or_default().extend(["auth.users.list".to_string(), "auth.users.activate".to_string()]);
        RwLock::new(r)
    })
}

/// Registers the permissions of a module (call at the start of the app, before the first request): `spec` is `[(model, [actions])]`, `grants` names default roles
/// that carry some of them from the start (`[("moderator", ["teamfind.moderation.list"])]`; the `admin` role always gets every one).
/// Panics on a bad name (a programming error). The initializer writes them to the database at boot.
pub fn register_permissions(module: &str, spec: &[(&str, &[&str])], grants: &[(&str, &[&str])]) -> Vec<String> {
    let mut names = Vec::new();
    let mut reg = registry().write().expect("permission registry");
    for (model, actions) in spec {
        for action in *actions {
            let name = permission_name(module, model, action);
            assert!(is_valid_permission(&name), "bad permission name: {name}");
            reg.builtin.insert(name.clone());
            names.push(name);
        }
    }
    for (role, list) in grants {
        for name in *list {
            assert!(reg.builtin.contains(*name), "grant of an unregistered permission: {name}");
            reg.grants.entry((*role).to_string()).or_default().insert((*name).to_string());
        }
    }
    names
}

/// Every built-in permission name (sorted).
pub fn builtin_permissions() -> Vec<String> {
    registry().read().expect("permission registry").builtin.iter().cloned().collect()
}

pub fn is_builtin(name: &str) -> bool {
    registry().read().expect("permission registry").builtin.contains(name)
}

/// The default grants: role name -> permission names.
pub fn default_grants() -> BTreeMap<String, Vec<String>> {
    registry().read().expect("permission registry").grants.iter().map(|(r, s)| (r.clone(), s.iter().cloned().collect())).collect()
}

/// The names the admin routes check (`P.users('list')` of the prototype).
pub mod names {
    pub const USERS_LIST: &str = "auth.users.list";
    pub const USERS_CREATE: &str = "auth.users.create";
    pub const USERS_EDIT: &str = "auth.users.edit";
    pub const USERS_REMOVE: &str = "auth.users.remove";
    pub const USERS_ACTIVATE: &str = "auth.users.activate";
    pub const ROLES_LIST: &str = "auth.roles.list";
    pub const ROLES_CREATE: &str = "auth.roles.create";
    pub const ROLES_EDIT: &str = "auth.roles.edit";
    pub const ROLES_REMOVE: &str = "auth.roles.remove";
    pub const PERMISSIONS_LIST: &str = "auth.permissions.list";
    pub const PERMISSIONS_CREATE: &str = "auth.permissions.create";
    pub const PERMISSIONS_EDIT: &str = "auth.permissions.edit";
    pub const PERMISSIONS_REMOVE: &str = "auth.permissions.remove";
    pub const SESSIONS_LIST: &str = "auth.sessions.list";
    pub const SESSIONS_REMOVE: &str = "auth.sessions.remove";
    pub const TASKS_LIST: &str = "system.tasks.list";
    pub const TASKS_CREATE: &str = "system.tasks.create";
    pub const TASKS_EDIT: &str = "system.tasks.edit";
    pub const TASKS_REMOVE: &str = "system.tasks.remove";
    pub const TASKS_RUN: &str = "system.tasks.run";
    pub const TASKS_CANCEL: &str = "system.tasks.cancel";
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_validated() {
        assert!(is_valid_permission("auth.users.list"));
        assert!(is_valid_permission("teamfind.moderation.edit"));
        assert!(!is_valid_permission("auth.users"));
        assert!(!is_valid_permission("Auth.users.list"));
        assert!(!is_valid_permission("auth.users.1list"));
        assert_eq!(parse_permission("system.tasks.run"), Some(("system".into(), "tasks".into(), "run".into())));
    }

    #[test]
    fn the_catalog_has_the_admin_permissions() {
        let all = builtin_permissions();
        assert!(all.contains(&"auth.users.activate".to_string()));
        assert!(all.contains(&"system.tasks.cancel".to_string()));
        assert!(is_builtin("auth.roles.edit"));
        assert!(default_grants()["moderator"].contains(&"auth.users.list".to_string()));
    }
}
