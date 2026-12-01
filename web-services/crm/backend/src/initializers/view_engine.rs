//! Tera: the public pages (everything outside /app and /api) are rendered here, from assets/views.
//! `t(key="...", lang=lang, ...)` is the Fluent function (src/i18n.rs, assets/i18n).
//! Also the fallback for an unknown address: a Tera 404 page, or `{"error":"not found"}` under /api (the answer of the prototype).
use async_trait::async_trait;
use axum::{
    http::{StatusCode, Uri},
    response::{Html, IntoResponse, Response},
    Extension, Json, Router as AxumRouter,
};
use fluent_templates::FluentLoader;
use loco_rs::{
    app::{AppContext, Initializer},
    controller::views::{engines, ViewEngine, ViewRenderer},
    Error, Result,
};
use serde_json::json;

use crate::{controllers::pages, i18n::{self, Lang}};

#[allow(clippy::module_name_repetitions)]
pub struct ViewEngineInitializer;

#[async_trait]
impl Initializer for ViewEngineInitializer {
    fn name(&self) -> String {
        "view-engine".to_string()
    }

    async fn after_routes(&self, router: AxumRouter, ctx: &AppContext) -> Result<AxumRouter> {
        let loader = i18n::loader().map_err(|e| Error::string(&e))?;
        let engine = engines::TeraView::build_with_post_process(move |tera| {
            tera.register_function("t", FluentLoader::new(loader.clone()));
            Ok(())
        })?;
        // the context goes into the extensions too: the `Lang` extractor reads the language of the signed-in account from the database
        Ok(router
            .fallback(not_found)
            .layer(Extension(ViewEngine::from(engine)))
            .layer(Extension(ctx.clone())))
    }
}

async fn not_found(ViewEngine(v): ViewEngine<engines::TeraView>, lang: Lang, uri: Uri) -> Response {
    if uri.path().starts_with("/api") {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "not found" }))).into_response();
    }
    let mut data = json!({ "year": pages::this_year() });
    i18n::merge(&mut data, &lang);
    match v.render("pages/not_found.html", data) {
        Ok(body) => (StatusCode::NOT_FOUND, Html(body)).into_response(),
        Err(_) => (StatusCode::NOT_FOUND, "Page not found").into_response(),
    }
}
