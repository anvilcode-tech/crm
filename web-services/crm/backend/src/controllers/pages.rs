//! The public pages (everything outside /app, /api): the landing, `/compare`, the blog (`/blog`, `/blog/{slug}`), `/about`, `/contacts`, the demo-request form (htmx), `/lang/{code}`,
//! `robots.txt` and `sitemap.xml`. Tera templates from assets/views, texts from Fluent (assets/i18n/*/pages.ftl, site.ftl and blog.ftl). The same page for every visitor of a language, so Cache-Control lets traefik / a CDN serve it (Vary: the language comes from the cookie / header).
use axum::{
    extract::{FromRequestParts, Path},
    http::{header, request::Parts, HeaderValue, StatusCode},
    Form,
};
use chrono::{Datelike, NaiveDate, Utc};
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

/// The CRMs of the compare page (`/compare`), in the order of the page: the key part of `cmp-<slug>-*` in pages.ftl.
pub const COMPARED: [&str; 8] = ["bitrix", "amo", "megaplan", "retail", "hubspot", "pipedrive", "salesforce", "zoho"];

/// `/compare`: AnvilCode CRM next to the popular CRMs: what each of them does well and where AnvilCode CRM goes further (CRM-5). The only public page that names them.
async fn compare(State(ctx): State<AppContext>, ViewEngine(v): ViewEngine<TeraView>, lang: Lang) -> Result<Response> {
    let site = crate::site_origin(&ctx, &lang);
    let mut data = json!({
        "site_url": site,
        "page_path": "/compare",
        "year": this_year(),
        "demo_url": demo_url(),
        "source_url": SOURCE_URL,
        "order_url": if lang.code() == "ru" { "https://anvilcode.ru/crm" } else { "https://anvilcode.tech/crm" },
        "crms": COMPARED,
    });
    i18n::merge(&mut data, &lang);
    Ok(cached(format::render().view(&v, "pages/compare.html", data)?, &lang))
}

async fn home(State(ctx): State<AppContext>, ViewEngine(v): ViewEngine<TeraView>, lang: Lang) -> Result<Response> {
    let site = crate::site_origin(&ctx, &lang);
    let json_ld = json!({
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "name": "AnvilCode CRM",
        "url": site,
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Any",
        "description": lang.tr("site-description", &[]),
    });
    let mut data = json!({
        "site_url": site,
        "year": this_year(),
        "json_ld": json_ld.to_string().replace('<', "\\u003c"),
        "demo_url": demo_url(),
        "source_url": SOURCE_URL,
        // the studio's site of the same language: the Russian landing orders on anvilcode.ru, the English one on anvilcode.tech
        "order_url": if lang.code() == "ru" { "https://anvilcode.ru/crm" } else { "https://anvilcode.tech/crm" },
    });
    i18n::merge(&mut data, &lang);
    Ok(cached(format::render().view(&v, "pages/home.html", data)?, &lang))
}

/// The blog (CRM-7): the articles of `/blog` and `/blog/{slug}`, like the realplan blog. The texts are Fluent (`assets/i18n/*/blog.ftl`), this is the order of things: slug, date and
/// the blocks of the body. The title and the summary of article `n` are `blog-<n>-title` / `blog-<n>-summary`; a text of the body is `blog-<n>-<kind><block>-<item>`
/// (`blog-2-ul4-1`: the first item of the list that is the fourth block of the second article).
pub mod blog {
    use chrono::NaiveDate;
    use serde_json::{json, Value};

    /// A block of the body: paragraphs (the number of them), a heading or a bulleted list (the number of items).
    #[derive(Clone, Copy)]
    pub enum Block {
        P(usize),
        H2,
        Ul(usize),
    }

    pub struct Article {
        pub n: usize,
        pub slug: &'static str,
        pub published: (i32, u32, u32),
        pub blocks: &'static [Block],
    }

    pub const ARTICLES: [Article; 4] = [
        Article {
            n: 1,
            slug: "one-place-for-customers-and-orders",
            published: (2026, 11, 10),
            blocks: &[Block::P(2), Block::H2, Block::Ul(4), Block::H2, Block::P(2), Block::H2, Block::Ul(3), Block::P(1)],
        },
        Article {
            n: 2,
            slug: "one-project-per-client",
            published: (2026, 11, 17),
            blocks: &[Block::P(2), Block::H2, Block::Ul(3), Block::H2, Block::P(2), Block::H2, Block::Ul(4), Block::P(1)],
        },
        Article {
            n: 3,
            slug: "moving-off-spreadsheets",
            published: (2026, 11, 24),
            blocks: &[Block::P(2), Block::H2, Block::Ul(4), Block::H2, Block::Ul(5), Block::H2, Block::P(2)],
        },
        Article {
            n: 4,
            slug: "sellers-and-money-in-one-view",
            published: (2026, 12, 1),
            blocks: &[Block::P(2), Block::H2, Block::Ul(4), Block::H2, Block::P(2), Block::H2, Block::Ul(3), Block::P(1)],
        },
    ];

    #[must_use]
    pub fn find(slug: &str) -> Option<&'static Article> {
        ARTICLES.iter().find(|a| a.slug == slug)
    }

    /// The articles, the newest first.
    pub fn newest_first() -> impl Iterator<Item = &'static Article> {
        ARTICLES.iter().rev()
    }

    impl Article {
        #[must_use]
        pub fn date(&self) -> NaiveDate {
            NaiveDate::from_ymd_opt(self.published.0, self.published.1, self.published.2).expect("a real date")
        }

        #[must_use]
        pub fn title_key(&self) -> String {
            format!("blog-{}-title", self.n)
        }

        #[must_use]
        pub fn summary_key(&self) -> String {
            format!("blog-{}-summary", self.n)
        }

        /// The body for the template: `{ kind: "p" | "h2" | "ul", keys: [...] }`.
        #[must_use]
        pub fn body(&self) -> Vec<Value> {
            self.blocks
                .iter()
                .enumerate()
                .map(|(i, b)| {
                    let (kind, count) = match *b {
                        Block::P(c) => ("p", c),
                        Block::H2 => ("h2", 1),
                        Block::Ul(c) => ("ul", c),
                    };
                    let keys: Vec<String> = (1..=count).map(|j| format!("blog-{}-{kind}{}-{j}", self.n, i + 1)).collect();
                    json!({ "kind": kind, "keys": keys })
                })
                .collect()
        }
    }
}

/// The date of an article in the language of the page: "November 24, 2026" in English, the day first in Russian.
fn date_label(d: NaiveDate, lang: &Lang) -> String {
    const EN: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    let m = d.month0() as usize;
    if lang.code() == "ru" {
        // the Russian month names (genitive) are Fluent texts: no Cyrillic in the code
        format!("{} {} {}", d.day(), lang.tr(&format!("month-{}", m + 1), &[]), d.year())
    } else {
        format!("{} {}, {}", EN[m], d.day(), d.year())
    }
}

/// What every page of the site gets: the address of the site, the path of the page (canonical, hreflang), the year, the demo, the source and the order links.
fn page_data(ctx: &AppContext, lang: &Lang, path: &str) -> serde_json::Value {
    json!({
        "site_url": crate::site_origin(ctx, lang),
        "page_path": path,
        "year": this_year(),
        "demo_url": demo_url(),
        "source_url": SOURCE_URL,
        "order_url": if lang.code() == "ru" { "https://anvilcode.ru/crm" } else { "https://anvilcode.tech/crm" },
        "studio_url": if lang.code() == "ru" { "https://anvilcode.ru" } else { "https://anvilcode.tech" },
    })
}

fn render_page(v: &TeraView, lang: &Lang, view: &str, mut data: serde_json::Value) -> Result<Response> {
    i18n::merge(&mut data, lang);
    Ok(cached(format::render().view(v, view, data)?, lang))
}

/// What the templates need of an article (the card and the page).
fn article_json(a: &blog::Article, lang: &Lang) -> serde_json::Value {
    json!({
        "n": a.n, "slug": a.slug, "date": date_label(a.date(), lang), "iso": a.date().format("%Y-%m-%d").to_string(),
        "title_key": a.title_key(), "summary_key": a.summary_key(), "body": a.body(),
    })
}

/// `/blog`: the articles, the newest first.
async fn blog_index(State(ctx): State<AppContext>, ViewEngine(v): ViewEngine<TeraView>, lang: Lang) -> Result<Response> {
    let mut data = page_data(&ctx, &lang, "/blog");
    let site = data["site_url"].as_str().unwrap_or_default().to_string();
    let posts: Vec<serde_json::Value> = blog::newest_first()
        .map(|a| json!({ "@type": "BlogPosting", "headline": lang.tr(&a.title_key(), &[]), "datePublished": a.date().format("%Y-%m-%d").to_string(), "url": format!("{site}/blog/{}", a.slug) }))
        .collect();
    let json_ld = json!({
        "@context": "https://schema.org", "@type": "Blog", "name": "AnvilCode CRM", "url": format!("{site}/blog"), "description": lang.tr("blog-description", &[]),
        "inLanguage": lang.code(), "blogPost": posts,
    });
    data["json_ld"] = json!(json_ld.to_string().replace('<', "\\u003c"));
    data["articles"] = json!(blog::newest_first().map(|a| article_json(a, &lang)).collect::<Vec<_>>());
    render_page(&v, &lang, "pages/blog.html", data)
}

/// `/blog/{slug}`: one article; an unknown slug is the 404 page.
async fn blog_article(State(ctx): State<AppContext>, ViewEngine(v): ViewEngine<TeraView>, lang: Lang, Path(slug): Path<String>) -> Result<Response> {
    let Some(a) = blog::find(&slug) else {
        let mut data = json!({ "year": this_year() });
        i18n::merge(&mut data, &lang);
        let mut res = format::render().view(&v, "pages/not_found.html", data)?;
        *res.status_mut() = StatusCode::NOT_FOUND;
        return Ok(res);
    };
    let path = format!("/blog/{}", a.slug);
    let mut data = page_data(&ctx, &lang, &path);
    let site = data["site_url"].as_str().unwrap_or_default().to_string();
    let json_ld = json!({
        "@context": "https://schema.org", "@type": "BlogPosting", "headline": lang.tr(&a.title_key(), &[]), "description": lang.tr(&a.summary_key(), &[]),
        "datePublished": a.date().format("%Y-%m-%d").to_string(), "inLanguage": lang.code(), "mainEntityOfPage": format!("{site}{path}"),
        "author": { "@type": "Organization", "name": "AnvilCode", "url": data["studio_url"] }, "publisher": { "@type": "Organization", "name": "AnvilCode", "url": data["studio_url"] },
    });
    data["json_ld"] = json!(json_ld.to_string().replace('<', "\\u003c"));
    data["article"] = article_json(a, &lang);
    // the other articles under the text, the newest first
    data["more"] = json!(blog::newest_first().filter(|o| o.n != a.n).take(3).map(|o| article_json(o, &lang)).collect::<Vec<_>>());
    render_page(&v, &lang, "pages/article.html", data)
}

/// `/about`: who makes AnvilCode CRM, the mission and the principles.
async fn about(State(ctx): State<AppContext>, ViewEngine(v): ViewEngine<TeraView>, lang: Lang) -> Result<Response> {
    let data = page_data(&ctx, &lang, "/about");
    render_page(&v, &lang, "pages/about.html", data)
}

/// `/contacts`: the ways to reach the team and the demo-request form (`POST /demo-request`, the team's Telegram chat).
async fn contacts(State(ctx): State<AppContext>, ViewEngine(v): ViewEngine<TeraView>, lang: Lang) -> Result<Response> {
    let mut data = page_data(&ctx, &lang, "/contacts");
    data["email"] = json!(CONTACT_EMAIL);
    render_page(&v, &lang, "pages/contacts.html", data)
}

/// The studio's mail address (the one the anvilcode.ru / anvilcode.tech site gives).
pub const CONTACT_EMAIL: &str = "info@anvilcode.tech";

fn text(body: String, content_type: &'static str) -> Response {
    let mut res = body.into_response();
    res.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(PUBLIC_CACHE));
    res
}

async fn robots(State(ctx): State<AppContext>, lang: Lang) -> Response {
    let site = crate::site_origin(&ctx, &lang);
    text(format!("User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api\n\nSitemap: {site}/sitemap.xml\n"), "text/plain; charset=utf-8")
}

async fn sitemap(State(ctx): State<AppContext>, lang: Lang) -> Response {
    let site = crate::site_origin(&ctx, &lang);
    let mut urls = String::new();
    for path in ["/", "/compare", "/blog", "/about", "/contacts"] {
        urls.push_str(&format!("  <url><loc>{site}{path}</loc></url>\n"));
    }
    for a in &blog::ARTICLES {
        urls.push_str(&format!("  <url><loc>{site}/blog/{}</loc><lastmod>{}</lastmod></url>\n", a.slug, a.date().format("%Y-%m-%d")));
    }
    text(
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n{urls}</urlset>\n"),
        "application/xml; charset=utf-8",
    )
}

/// `/lang/ru`: remembers the language in a cookie (a year) and goes back to the page the visitor came from; with a domain per language (`LANG_HOSTS`) it goes to that page on the
/// domain of the language instead.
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
    // a domain per language: the same page on the site of that language (the cookie would not change the language of a domain)
    if let Some(site) = i18n::site_of(&code) {
        let here = i18n::request_host(&parts).map(|h| format!("https://{}", h.split(':').next().unwrap_or("").to_lowercase()));
        if here.as_deref() != Some(site.as_str()) {
            let mut res = axum::response::Redirect::to(&format!("{site}{back}")).into_response();
            res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            return Ok(res);
        }
    }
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

/// The public repository of AnvilCode CRM (CRM-1): the landing's source-code buttons.
pub const SOURCE_URL: &str = "https://github.com/anvilcode-tech/crm";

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
        .add("/compare", get(compare))
        .add("/blog", get(blog_index))
        .add("/blog/{slug}", get(blog_article))
        .add("/about", get(about))
        .add("/contacts", get(contacts))
        .add("/demo-request", post(demo))
        .add("/robots.txt", get(robots))
        .add("/sitemap.xml", get(sitemap))
        .add("/lang/{code}", get(switch))
        .add("/api/locales", get(locales))
}
