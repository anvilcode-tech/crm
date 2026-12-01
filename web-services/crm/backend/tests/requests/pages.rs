use loco_rs::testing::prelude::*;
use crm::app::App;
use serde_json::Value;
use serial_test::serial;

#[tokio::test]
#[serial]
async fn landing_is_rendered_with_its_content() {
    request::<App, _, _>(|request, _ctx| async move {
        let res = request.get("/").await;
        assert_eq!(res.status_code(), 200);
        let html = res.text();
        assert!(html.contains("<title>AnvilCode CRM"), "title");
        assert!(html.contains("One workspace for leads, contacts, tasks and quotes."), "the hero text");
        assert!(html.contains("rel=\"canonical\""), "canonical");
        assert!(html.contains("application/ld+json"), "structured data");
        assert!(html.contains("hx-post=\"/demo-request\""), "the demo form");
        assert!(html.contains("href=\"/app/login\""), "the sign in link");
        assert!(html.contains("href=\"/app\""), "the open the app link");
        assert!(!html.contains("{{") && !html.contains("{%"), "no template tag is left");
        let vary = res.headers().get("vary").and_then(|v| v.to_str().ok()).unwrap_or("").to_lowercase();
        assert!(vary.contains("cookie") && vary.contains("accept-language"), "vary: {vary}");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn language_is_chosen_by_query_cookie_header_then_english() {
    request::<App, _, _>(|request, _ctx| async move {
        let en = request.get("/").await.text();
        let ru = request.get("/?lang=ru").await;
        assert_eq!(ru.status_code(), 200);
        assert!(ru.headers().get("set-cookie").is_some_and(|c| c.to_str().unwrap_or("").starts_with("lang=ru")), "an explicit choice is remembered");
        assert!(ru.text().contains("lang=\"ru\""));
        assert_ne!(ru.text(), en);
        let by_header = request.get("/").add_header(axum::http::header::ACCEPT_LANGUAGE, "ru-RU,ru;q=0.9,en;q=0.8").await.text();
        assert!(by_header.contains("lang=\"ru\""));
        let by_cookie = request.get("/").add_header(axum::http::header::COOKIE, "lang=ru").await.text();
        assert!(by_cookie.contains("lang=\"ru\""));
        let unknown = request.get("/?lang=fr").await.text();
        assert!(unknown.contains("lang=\"en\""));
        let switch = request.get("/lang/ru").add_header(axum::http::header::REFERER, "http://localhost/").await;
        assert_eq!(switch.status_code(), 303);
        assert!(switch.headers().get("set-cookie").is_some_and(|c| c.to_str().unwrap_or("").starts_with("lang=ru")));
        assert_eq!(request.get("/lang/fr").await.status_code(), 404);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn unknown_addresses_are_a_real_404() {
    request::<App, _, _>(|request, _ctx| async move {
        let page = request.get("/no-such-page").await;
        assert_eq!(page.status_code(), 404);
        assert!(page.text().contains("noindex"));
        let api = request.get("/api/no-such-route").await;
        assert_eq!(api.status_code(), 404);
        assert_eq!(api.json::<Value>(), serde_json::json!({ "error": "not found" }));
    })
    .await;
}

#[tokio::test]
#[serial]
async fn robots_and_sitemap() {
    request::<App, _, _>(|request, _ctx| async move {
        let robots = request.get("/robots.txt").await;
        assert_eq!(robots.status_code(), 200);
        assert!(robots.text().contains("Disallow: /app") && robots.text().contains("Sitemap:"));
        let map = request.get("/sitemap.xml").await;
        assert_eq!(map.status_code(), 200);
        assert!(map.text().contains("<urlset"));
    })
    .await;
}

#[tokio::test]
#[serial]
async fn the_demo_request_form_answers_a_status_fragment() {
    request::<App, _, _>(|request, _ctx| async move {
        std::env::remove_var("TG_BOT_API_KEY"); // nothing is sent without a bot key: the request is only logged
        let bad = request.post("/demo-request").form(&[("email", "not-an-email")]).await;
        assert_eq!(bad.status_code(), 200);
        assert!(bad.text().contains("status--error") && bad.text().contains("Please enter a valid email address."), "{}", bad.text());
        let good = request.post("/demo-request").form(&[("email", "ada@example.com")]).await;
        assert!(good.text().contains("status--ok") && good.text().contains("Thanks!"), "{}", good.text());
        let ru = request.post("/demo-request").add_header(axum::http::header::COOKIE, "lang=ru").form(&[("email", "ada@example.com")]).await;
        assert!(ru.text().contains("status--ok") && !ru.text().contains("Thanks!"), "the answer follows the language");
    })
    .await;
}
