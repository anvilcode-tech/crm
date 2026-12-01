//! The hooks a service may set: what the service does itself when the admin makes an account (a workspace, a profile row, a welcome...).
use crate::store::UserRow;
use loco_rs::app::AppContext;
use std::{
    future::Future,
    pin::Pin,
    sync::{Arc, OnceLock, RwLock},
};

type UserCreated = Arc<dyn Fn(AppContext, UserRow) -> Pin<Box<dyn Future<Output = ()> + Send>> + Send + Sync>;

fn slot() -> &'static RwLock<Option<UserCreated>> {
    static S: OnceLock<RwLock<Option<UserCreated>>> = OnceLock::new();
    S.get_or_init(|| RwLock::new(None))
}

/// Called after the admin created an account (`POST /api/admin/users`): the service fills its own tables for the new person.
pub fn on_user_created<F, Fut>(f: F)
where
    F: Fn(AppContext, UserRow) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = ()> + Send + 'static,
{
    *slot().write().expect("hooks") = Some(Arc::new(move |c, u| Box::pin(f(c, u))));
}

pub(crate) async fn user_created(ctx: &AppContext, user: &UserRow) {
    let hook = slot().read().expect("hooks").clone();
    if let Some(h) = hook {
        h(ctx.clone(), user.clone()).await;
    }
}
