//! Languages of the public pages (Tera), the e-mails and the texts the backend writes itself (Fluent: assets/i18n/<locale>/*.ftl).
//! The language of a request: the domain when `LANG_HOSTS` gives it one (production: crm.anvilcode.ru is Russian, crm.anvilcode.tech is English; nothing else changes it there) ->
//! `?lang=` -> the setting of the signed-in account -> the `lang` cookie -> `Accept-Language` -> English. The locales on offer are `LOCALES` (default "en,ru").
//! Russian plurals (one / few / many) are Fluent selectors in the .ftl files, not code.
use std::{collections::HashMap, convert::Infallible, sync::{Arc, OnceLock}};

use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts},
};
use fluent_templates::{fluent_bundle::FluentValue, ArcLoader, Loader};
use serde_json::{json, Value};
use unic_langid::{langid, LanguageIdentifier};

pub const COOKIE: &str = "lang";
const DIR: &str = "assets/i18n";

fn loader_cell() -> &'static OnceLock<Arc<ArcLoader>> {
    static L: OnceLock<Arc<ArcLoader>> = OnceLock::new();
    &L
}

/// The one loader of the process: Tera's `t()` function and `tr()` below use it.
///
/// # Errors
/// When a .ftl file cannot be read or parsed.
pub fn loader() -> Result<Arc<ArcLoader>, String> {
    if let Some(l) = loader_cell().get() {
        return Ok(l.clone());
    }
    let l = Arc::new(
        ArcLoader::builder(DIR, langid!("en-US"))
            .customize(|bundle| bundle.set_use_isolating(false)) // no invisible direction marks around the arguments
            .build()
            .map_err(|e| e.to_string())?,
    );
    Ok(loader_cell().get_or_init(|| l).clone())
}

/// The locales on offer: `LOCALES` (default "en,ru"), the first one is the default of the site.
#[must_use]
pub fn locales() -> &'static Vec<String> {
    static L: OnceLock<Vec<String>> = OnceLock::new();
    L.get_or_init(|| {
        let v: Vec<String> = std::env::var("LOCALES")
            .unwrap_or_else(|_| "en,ru".into())
            .split(',')
            .map(|s| s.trim().to_lowercase())
            .filter(|s| tag_of(s).is_some())
            .collect();
        if v.is_empty() { vec!["en".into()] } else { v }
    })
}

/// The domains that fix the language (`LANG_HOSTS`, "crm.anvilcode.ru=ru,crm.anvilcode.tech=en"): each language is its own site, the switch of the header leads to
/// the same page on the other domain, and the canonical, hreflang and sitemap addresses use the domain of the language. Empty (the dev stack, staging): one host for all languages.
#[must_use]
pub fn lang_hosts() -> &'static Vec<(String, String)> {
    static L: OnceLock<Vec<(String, String)>> = OnceLock::new();
    L.get_or_init(|| {
        std::env::var("LANG_HOSTS")
            .unwrap_or_default()
            .split(',')
            .filter_map(|p| p.split_once('='))
            .map(|(h, c)| (h.trim().to_lowercase(), c.trim().to_lowercase()))
            .filter(|(h, c)| !h.is_empty() && locales().contains(c))
            .collect()
    })
}

/// The address of the site of a language (`https://crm.anvilcode.tech` for "en"), when `LANG_HOSTS` gives the language a domain.
#[must_use]
pub fn site_of(code: &str) -> Option<String> {
    lang_hosts().iter().find(|(_, c)| c == code).map(|(h, _)| format!("https://{h}"))
}

/// The language of a domain of `LANG_HOSTS` ("crm.anvilcode.tech:443" counts as "crm.anvilcode.tech").
fn from_host(host: &str) -> Option<Lang> {
    let host = host.split(':').next().unwrap_or("").trim().to_lowercase();
    lang_hosts().iter().find(|(h, _)| *h == host).map(|(_, c)| Lang(c.clone(), false))
}

/// The domain of a request (the `Host` header; traefik passes it through).
#[must_use]
pub fn request_host(parts: &Parts) -> Option<&str> {
    parts.headers.get(header::HOST).and_then(|v| v.to_str().ok()).or_else(|| parts.uri.host())
}

fn tag_of(code: &str) -> Option<&'static str> {
    match code {
        "en" => Some("en-US"),
        "ru" => Some("ru-RU"),
        _ => None,
    }
}

/// The language of a request.
#[derive(Clone, Debug)]
pub struct Lang(pub String, pub bool);

impl Lang {
    #[must_use]
    pub fn code(&self) -> &str {
        &self.0
    }
    #[must_use]
    pub fn tag(&self) -> &'static str {
        tag_of(&self.0).unwrap_or("en-US")
    }
    /// The language for a code (English when it is not offered): the templates' functions know the code only.
    #[must_use]
    pub fn offered_code(code: &str) -> Self {
        Self::offered(code).unwrap_or_else(|| Self("en".into(), false))
    }
    fn offered(code: &str) -> Option<Self> {
        let c = code.trim().to_lowercase();
        locales().contains(&c).then_some(Self(c, false))
    }

    /// The part every template gets: the language, the tag for `t(lang=...)` and the list for the switcher.
    #[must_use]
    pub fn ctx(&self) -> Value {
        // with domains per language: the address of each language's site (the switch links there, the pages name them as hreflang alternates)
        let sites: serde_json::Map<String, Value> = locales().iter().filter_map(|c| site_of(c).map(|s| (c.clone(), json!(s)))).collect();
        let sites = (sites.len() == locales().len()).then_some(sites);
        json!({ "lang": self.tag(), "lang_code": self.0, "locales": locales(), "lang_sites": sites, "x_default_site": sites.as_ref().and_then(|_| lang_hosts().first().map(|(h, _)| format!("https://{h}"))) })
    }

    /// The placeholder of a picker that says what to do and gives examples: "Select skills (Rust, React, Figma)". `what` is the key of the plural noun.
    #[must_use]
    pub fn hint(&self, what: &str, examples: &[String]) -> String {
        self.tr("picker-hint", &[("what", FluentValue::from(self.tr(what, &[]))), ("examples", FluentValue::from(examples.join(", ")))])
    }

    /// A text of the current language (English when the key has no translation).
    #[must_use]
    pub fn tr(&self, key: &str, args: &[(&str, FluentValue<'_>)]) -> String {
        let Ok(l) = loader() else { return key.to_string() };
        let id: LanguageIdentifier = self.tag().parse().unwrap_or_else(|_| langid!("en-US"));
        let map: HashMap<std::borrow::Cow<'static, str>, FluentValue<'_>> = args.iter().map(|(k, v)| ((*k).to_string().into(), v.clone())).collect();
        if map.is_empty() { l.try_lookup(&id, key) } else { l.try_lookup_with_args(&id, key, &map) }.unwrap_or_else(|| key.to_string())
    }
}

fn from_query(q: &str) -> Option<Lang> {
    // an explicit `?lang=` is a choice: the response remembers it in the cookie, so the htmx requests and the links of the page keep the language
    form_urlencoded::parse(q.as_bytes()).find(|(k, _)| k == "lang").and_then(|(_, v)| Lang::offered(&v)).map(|l| Lang(l.0, true))
}

fn from_cookie(h: &str) -> Option<Lang> {
    h.split(';').filter_map(|p| p.trim().split_once('=')).find(|(k, _)| *k == COOKIE).and_then(|(_, v)| Lang::offered(v))
}

/// "ru-RU,ru;q=0.9,en;q=0.8": the first language we offer, by the weight the browser gave.
fn from_accept(h: &str) -> Option<Lang> {
    let mut items: Vec<(f32, String)> = h
        .split(',')
        .filter_map(|p| {
            let mut it = p.trim().split(';');
            let tag = it.next()?.split('-').next()?.to_string();
            let q = it.find_map(|x| x.trim().strip_prefix("q=").and_then(|n| n.parse().ok())).unwrap_or(1.0);
            Some((q, tag))
        })
        .collect();
    items.sort_by(|a, b| b.0.total_cmp(&a.0));
    items.into_iter().find_map(|(_, t)| Lang::offered(&t))
}

/// The language saved on the account of whoever signs the request (the HttpOnly cookie `auth_token` or a Bearer token), when it is one we offer. The application
/// context comes from the request extensions (the view engine initializer puts it there), so the extractor works under any router state.
async fn from_account(parts: &mut Parts) -> Option<Lang> {
    use axum::extract::FromRequestParts as _;
    let ctx = parts.extensions.get::<loco_rs::app::AppContext>().cloned()?;
    let jwt = loco_rs::prelude::auth::JWT::from_request_parts(parts, &ctx).await.ok()?;
    let user = crate::models::users::Model::find_by_pid(&ctx.db, &jwt.claims.pid).await.ok()?;
    crate::services::account::account_language(&user).and_then(|l| Lang::offered(&l))
}

impl<S: Send + Sync> FromRequestParts<S> for Lang {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Infallible> {
        if let Some(l) = request_host(parts).and_then(from_host) {
            return Ok(l);
        }
        if let Some(l) = parts.uri.query().and_then(from_query) {
            return Ok(l);
        }
        if let Some(l) = from_account(parts).await {
            return Ok(l);
        }
        let h = |name| parts.headers.get(name).and_then(|v| v.to_str().ok());
        Ok(h(header::COOKIE)
            .and_then(from_cookie)
            .or_else(|| h(header::ACCEPT_LANGUAGE).and_then(from_accept))
            .unwrap_or_else(|| Lang(locales()[0].clone(), false)))
    }
}

/// Puts the language of the request into the data of a template (`lang`, `lang_code`, `locales`).
pub fn merge(data: &mut Value, lang: &Lang) {
    if let (Value::Object(m), Value::Object(extra)) = (data, lang.ctx()) {
        m.extend(extra);
    }
}

/// Writes the `lang` cookie (a year); `None` removes it. Whoever sets it also keeps the response out of shared caches.
pub fn set_cookie(res: &mut axum::response::Response, code: Option<&str>) {
    let secure = std::env::var("APP_HOST").is_ok_and(|h| h.starts_with("https://"));
    let (value, age) = code.map_or((String::new(), 0), |c| (c.to_string(), 31_536_000));
    let cookie = format!("{COOKIE}={value}; Path=/; Max-Age={age}; SameSite=Lax{}", if secure { "; Secure" } else { "" });
    if let Ok(v) = axum::http::HeaderValue::from_str(&cookie) {
        res.headers_mut().append(header::SET_COOKIE, v);
        res.headers_mut().insert(header::CACHE_CONTROL, axum::http::HeaderValue::from_static("private, max-age=0"));
    }
}

/// Remembers a language chosen with `?lang=` (a year); a request that only inherited its language does not touch the cookie.
pub fn remember(res: &mut axum::response::Response, lang: &Lang) {
    if lang.1 {
        set_cookie(res, Some(&lang.0));
    }
}
