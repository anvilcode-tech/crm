//! The integrations of a workspace: the address a site form sends its leads to, the Telegram bot (messages with a "Take" button), the webhooks other systems get, and the log of
//! what was sent. Only a manager of the workspace sees and changes them. The token of the bot and the secret of a webhook are never shown again after they are saved.
use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    time::Duration,
};

use fluent_templates::fluent_bundle::FluentValue;
use hmac::{Hmac, Mac};
use loco_rs::{app::AppContext, mailer::{Email, Mailer}};
use sea_orm::{DatabaseConnection, TransactionTrait};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use uuid::Uuid;

use super::{automation, engine, sql::{self, n, s}, util::id_of, workspaces::Scope};
use crate::{api::{ApiError, ApiResult}, i18n::Lang, mailers::auth::AuthMailer};

/// The events a webhook can ask for.
pub const EVENTS: [&str; 3] = ["lead.created", "lead.stage_changed", "lead.updated"];
const MAX_WEBHOOKS: usize = 10;

fn secret() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

// --- settings ----------------------------------------------------------------------------------------------------------------------------------

/// The row of the workspace, made when it is asked for the first time.
async fn row(db: &DatabaseConnection, pid: i64) -> ApiResult<Value> {
    sql::run(db, "INSERT INTO integrations (workspace_id, form_key) VALUES ($1, $2) ON CONFLICT (workspace_id) DO NOTHING", vec![pid.into(), secret().into()]).await?;
    sql::one(db, "SELECT * FROM integrations WHERE workspace_id = $1", vec![pid.into()]).await?.ok_or_else(ApiError::not_found)
}

/// `GET /integrations`.
pub async fn get(ctx: &AppContext, s: &Scope) -> ApiResult<Value> {
    s.require_manager()?;
    let (db, pid) = (&ctx.db, s.pid);
    let r = row(db, pid).await?;
    let requests = sql::rows(db, "SELECT id::text, created_at, source, name, result, lead_id::text, EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id) AS lead_exists FROM form_requests WHERE workspace_id = $1 ORDER BY form_requests.id DESC LIMIT 20", vec![pid.into()]).await?;
    let hooks = sql::rows(db, "SELECT id::text, url, events, enabled FROM webhooks WHERE workspace_id = $1 ORDER BY webhooks.id", vec![pid.into()]).await?;
    let deliveries = sql::rows(db, "SELECT id::text, created_at, channel, target, state, attempts, next_at, error FROM deliveries WHERE workspace_id = $1 ORDER BY deliveries.id DESC LIMIT 50", vec![pid.into()]).await?;
    Ok(json!({
        "form": { "url": format!("{}/api/hooks/leads/{}", crate::app_origin(ctx), self::s(&r, "form_key")), "requests": requests },
        "telegram": telegram_view(&r),
        "webhooks": hooks,
        "deliveries": deliveries,
    }))
}

fn telegram_view(r: &Value) -> Value {
    json!({ "bot": s(r, "telegram_bot"), "chat": s(r, "telegram_title"), "connected": !s(r, "telegram_token").is_empty() && !s(r, "telegram_chat").is_empty(), "error": s(r, "telegram_error") })
}

/// `POST /integrations/form/reset`: a new address, the old one stops at once.
pub async fn reset_form(ctx: &AppContext, s: &Scope) -> ApiResult<Value> {
    s.require_manager()?;
    row(&ctx.db, s.pid).await?;
    sql::run(&ctx.db, "UPDATE integrations SET form_key = $1 WHERE workspace_id = $2", vec![secret().into(), s.pid.into()]).await?;
    get(ctx, s).await
}

// --- leads from a site form ----------------------------------------------------------------------------------------------------------------------

/// A lead as a site form describes it.
#[derive(Debug, Default, PartialEq)]
pub struct FormLead {
    pub name: String,
    pub phone: String,
    pub email: String,
    pub company: String,
    pub note: String,
    pub source: String,
}

fn cut(v: &str, max: usize) -> String {
    v.trim().chars().take(max).collect()
}

/// The fields of Tilda (`Name`, `Phone`), of WordPress Contact Form 7 (`your-name`, `your-message`) and of a plain form; a field nobody knows goes into the note with its name.
#[must_use]
pub fn read_form(fields: &[(String, String)], origin: &str) -> FormLead {
    let mut l = FormLead::default();
    let mut rest = Vec::new();
    for (key, value) in fields {
        let value = value.trim();
        if value.is_empty() {
            continue;
        }
        let plain: String = key.to_lowercase().chars().filter(char::is_ascii_alphanumeric).collect();
        let plain = plain.strip_prefix("your").unwrap_or(&plain);
        let slot = match plain {
            "name" | "fullname" | "firstname" | "fio" => Some((&mut l.name, 200)),
            "phone" | "tel" | "telephone" | "mobile" => Some((&mut l.phone, 40)),
            "email" | "mail" => Some((&mut l.email, 254)),
            "company" | "organization" => Some((&mut l.company, 200)),
            "message" | "comment" | "comments" | "note" | "text" | "textarea" => Some((&mut l.note, 4000)),
            // what Tilda and Contact Form 7 send about themselves
            "formid" | "formname" | "tranid" | "cookies" | "test" => continue,
            _ => None,
        };
        match slot {
            Some((field, max)) if field.is_empty() => *field = cut(value, max),
            _ if rest.len() < 30 => rest.push(format!("{}: {}", cut(key, 60), cut(value, 500))),
            _ => {}
        }
    }
    if !super::util::valid_email(&l.email) && !l.email.is_empty() {
        rest.push(format!("email: {}", std::mem::take(&mut l.email)));
    }
    if !rest.is_empty() {
        l.note = [std::mem::take(&mut l.note), rest.join("\n")].into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join("\n\n");
    }
    l.source = cut(origin, 200);
    if l.name.is_empty() {
        l.name = if l.phone.is_empty() { l.email.clone() } else { l.phone.clone() };
    }
    l
}

/// Digits of a phone for the comparison; the Russian trunk prefix 8 is the country code 7.
#[must_use]
pub fn digits(phone: &str) -> String {
    let d: String = phone.chars().filter(char::is_ascii_digit).collect();
    if d.len() == 11 && d.starts_with('8') { format!("7{}", &d[1..]) } else { d }
}

/// `POST /api/hooks/leads/{key}`: a new lead, or, when an open lead with this phone or address is there, a note on that one. `None` = nothing to answer to (no phone, no address).
pub async fn form_lead(db: &DatabaseConnection, key: &str, lead: FormLead) -> ApiResult<Value> {
    let pid = n(&sql::one(db, "SELECT workspace_id FROM integrations WHERE form_key = $1", vec![key.into()]).await?.ok_or_else(ApiError::not_found)?, "workspace_id");
    super::rate::hit(db, "form_lead", &pid.to_string(), 120, 60).await?;
    if lead.phone.is_empty() && lead.email.is_empty() {
        return Err(ApiError::bad_request("A phone or an e-mail is required"));
    }
    let tx = db.begin().await?;
    // two clicks on the button of a form come at the same time
    sql::run(&tx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", vec![format!("crm-form-{pid}").into()]).await?;
    let same = sql::one(
        &tx,
        "SELECT id, note FROM leads WHERE workspace_id = $1 AND status NOT IN ('Won', 'Lost')
           AND (($2 <> '' AND lower(email) = lower($2)) OR ($3 <> '' AND regexp_replace(regexp_replace(phone, '\\D', '', 'g'), '^8(\\d{10})$', '7\\1') = $3)) ORDER BY id DESC LIMIT 1",
        vec![pid.into(), lead.email.clone().into(), digits(&lead.phone).into()],
    )
    .await?;
    let (id, result) = if let Some(old) = same {
        let added = format!("--- {} {}\n{}", chrono::Utc::now().format("%Y-%m-%d %H:%M UTC"), lead.source, lead.note);
        let note = [s(&old, "note"), added.trim()].into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join("\n\n");
        let skip = note.chars().count().saturating_sub(10_000); // the newest part stays
        sql::run(&tx, "UPDATE leads SET note = $1, phone = CASE WHEN phone = '' THEN $2 ELSE phone END, email = CASE WHEN email = '' THEN $3 ELSE email END, updated_at = now() WHERE id = $4",
            vec![note.chars().skip(skip).collect::<String>().into(), lead.phone.clone().into(), lead.email.clone().into(), n(&old, "id").into()]).await?;
        (n(&old, "id"), "repeated")
    } else {
        let company = if lead.company.is_empty() { lead.name.clone() } else { lead.company.clone() };
        let made = sql::one(&tx, "INSERT INTO leads (workspace_id, name, company, email, phone, source, note) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
            vec![pid.into(), lead.name.clone().into(), company.into(), lead.email.clone().into(), lead.phone.clone().into(), lead.source.clone().into(), lead.note.chars().take(10_000).collect::<String>().into()]).await?;
        (made.as_ref().map_or(0, |m| n(m, "id")), "new")
    };
    sql::run(&tx, "INSERT INTO form_requests (workspace_id, source, name, result, lead_id) VALUES ($1, $2, $3, $4, $5)", vec![pid.into(), lead.source.into(), lead.name.into(), result.into(), id.into()]).await?;
    tx.commit().await?;
    Ok(json!({ "ok": true, "result": result }))
}

/// "Ada Lovelace, Analytical Engines, +44 ..., ada@..."
#[must_use]
pub fn contact_line(lead: &Value) -> String {
    let company = if s(lead, "company") == s(lead, "name") { "" } else { s(lead, "company") };
    [s(lead, "name"), company, s(lead, "phone"), s(lead, "email")].into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join(", ")
}

// --- Telegram ------------------------------------------------------------------------------------------------------------------------------------

/// One method of the Bot API. The address has the token in it, so an error never carries the address.
async fn telegram(token: &str, method: &str, body: &Value) -> Result<Value, String> {
    let base = std::env::var("TG_API_BASE").ok().map(|v| v.trim().trim_end_matches('/').to_string()).filter(|v| !v.is_empty()).unwrap_or_else(|| "https://api.telegram.org".into());
    let client = reqwest::Client::builder().timeout(Duration::from_secs(10)).build().map_err(|e| e.without_url().to_string())?;
    let res = client.post(format!("{base}/bot{token}/{method}")).json(body).send().await.map_err(|e| format!("Telegram cannot be reached: {}", e.without_url()))?;
    let answer: Value = res.json().await.map_err(|_| "Telegram gave an unreadable answer".to_string())?;
    if answer["ok"].as_bool() == Some(true) {
        Ok(answer["result"].clone())
    } else {
        Err(format!("Telegram: {}", answer["description"].as_str().unwrap_or("refused")))
    }
}

#[derive(Debug, Deserialize)]
pub struct BotInput {
    pub token: String,
}

/// `PUT /integrations/telegram`: checks the token with Telegram and keeps it; the chat is chosen next.
pub async fn set_bot(ctx: &AppContext, s: &Scope, lang: &Lang, input: BotInput) -> ApiResult<Value> {
    s.require_manager()?;
    let token = input.token.trim().to_string();
    // the token goes into an address: only its own alphabet
    let shaped = token.split_once(':').is_some_and(|(id, key)| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()) && key.len() >= 20 && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'));
    if !shaped {
        return Err(ApiError::bad_request("This is not a token of a Telegram bot"));
    }
    row(&ctx.db, s.pid).await?;
    if sql::one(&ctx.db, "SELECT 1 AS x FROM integrations WHERE telegram_token = $1 AND workspace_id <> $2", vec![token.clone().into(), s.pid.into()]).await?.is_some() {
        return Err(ApiError::conflict("This bot already works for another workspace"));
    }
    let me = telegram(&token, "getMe", &json!({})).await.map_err(ApiError::bad_request)?;
    sql::run(&ctx.db, "UPDATE integrations SET telegram_token = $1, telegram_bot = $2, telegram_chat = '', telegram_title = '', telegram_offset = 0, telegram_error = '', lang = $3 WHERE workspace_id = $4",
        vec![token.into(), me["username"].as_str().unwrap_or_default().into(), lang.code().into(), s.pid.into()]).await?;
    get(ctx, s).await
}

/// `GET /integrations/telegram/chats`: where somebody wrote to the bot or added it lately.
pub async fn chats(ctx: &AppContext, s: &Scope) -> ApiResult<Vec<Value>> {
    s.require_manager()?;
    let r = row(&ctx.db, s.pid).await?;
    if self::s(&r, "telegram_token").is_empty() {
        return Err(ApiError::bad_request("Save the token of the bot first"));
    }
    let updates = telegram(self::s(&r, "telegram_token"), "getUpdates", &json!({ "timeout": 0, "allowed_updates": UPDATES })).await.map_err(ApiError::bad_request)?;
    Ok(chats_of(&updates))
}

const UPDATES: [&str; 3] = ["message", "my_chat_member", "callback_query"];

fn chats_of(updates: &Value) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    for u in updates.as_array().into_iter().flatten() {
        let chat = if u["message"].is_object() { &u["message"]["chat"] } else { &u["my_chat_member"]["chat"] };
        let Some(id) = chat["id"].as_i64() else { continue };
        let title = chat["title"].as_str().map_or_else(|| person(chat), str::to_string);
        let id = id.to_string();
        out.retain(|c| s(c, "id") != id);
        out.insert(0, json!({ "id": id, "title": title }));
    }
    out
}

fn person(p: &Value) -> String {
    let full = [p["first_name"].as_str().unwrap_or_default(), p["last_name"].as_str().unwrap_or_default()].join(" ").trim().to_string();
    if full.is_empty() { p["username"].as_str().unwrap_or("Telegram").to_string() } else { full }
}

#[derive(Debug, Deserialize)]
pub struct ChatInput {
    pub id: String,
    pub title: String,
}

/// `PUT /integrations/telegram/chat`: sends a greeting there; the chat is kept when it arrived.
pub async fn set_chat(ctx: &AppContext, s: &Scope, input: ChatInput) -> ApiResult<Value> {
    s.require_manager()?;
    let r = row(&ctx.db, s.pid).await?;
    let id = input.id.trim().parse::<i64>().map_err(|_| ApiError::bad_request("Choose a chat"))?;
    if self::s(&r, "telegram_token").is_empty() {
        return Err(ApiError::bad_request("Save the token of the bot first"));
    }
    let lang = Lang::offered_code(self::s(&r, "lang"));
    telegram(self::s(&r, "telegram_token"), "sendMessage", &json!({ "chat_id": id, "text": lang.tr("bot-hello", &[("workspace", FluentValue::from(s.workspace.name.clone()))]) })).await.map_err(ApiError::bad_request)?;
    sql::run(&ctx.db, "UPDATE integrations SET telegram_chat = $1, telegram_title = $2, telegram_error = '' WHERE workspace_id = $3", vec![id.to_string().into(), cut(&input.title, 200).into(), s.pid.into()]).await?;
    get(ctx, s).await
}

/// `DELETE /integrations/telegram`.
pub async fn forget_bot(ctx: &AppContext, s: &Scope) -> ApiResult<Value> {
    s.require_manager()?;
    sql::run(&ctx.db, "UPDATE integrations SET telegram_token = '', telegram_bot = '', telegram_chat = '', telegram_title = '', telegram_offset = 0, telegram_error = '' WHERE workspace_id = $1", vec![s.pid.into()]).await?;
    get(ctx, s).await
}

/// Reads the presses of the "Take" buttons of every connected bot (asked for, so the CRM needs no public address). An answer of Telegram that is an error is shown on the page.
pub async fn read_buttons(db: &DatabaseConnection) -> ApiResult<()> {
    for r in sql::rows(db, "SELECT * FROM integrations WHERE telegram_token <> '' AND telegram_chat <> ''", vec![]).await? {
        let (pid, token) = (n(&r, "workspace_id"), s(&r, "telegram_token"));
        let error = match telegram(token, "getUpdates", &json!({ "offset": n(&r, "telegram_offset"), "timeout": 0, "allowed_updates": UPDATES })).await {
            Ok(updates) => {
                for u in updates.as_array().into_iter().flatten() {
                    if u["callback_query"].is_object() {
                        press(db, &r, &u["callback_query"]).await?;
                    }
                    sql::run(db, "UPDATE integrations SET telegram_offset = $1 WHERE workspace_id = $2 AND telegram_token = $3", vec![(u["update_id"].as_i64().unwrap_or(0) + 1).into(), pid.into(), token.into()]).await?;
                }
                String::new()
            }
            Err(e) => e,
        };
        if error != s(&r, "telegram_error") {
            sql::run(db, "UPDATE integrations SET telegram_error = $1 WHERE workspace_id = $2", vec![error.into(), pid.into()]).await?;
        }
    }
    Ok(())
}

/// Somebody pressed "Take": the lead gets this person as its owner, unless another one was faster. Only a press in the chat of the workspace counts.
async fn press(db: &DatabaseConnection, r: &Value, q: &Value) -> ApiResult<()> {
    let token = s(r, "telegram_token");
    let here = q["message"]["chat"]["id"].as_i64().is_some_and(|id| id.to_string() == s(r, "telegram_chat"));
    let lead = q["data"].as_str().and_then(|d| d.strip_prefix("take:")).and_then(|id| id.parse::<i64>().ok()).filter(|_| here);
    let lang = Lang::offered_code(s(r, "lang"));
    let mut text = String::new();
    if let Some(id) = lead {
        let who = cut(&person(&q["from"]), 200);
        sql::run(db, "UPDATE leads SET owner = $1, updated_at = now() WHERE id = $2 AND workspace_id = $3 AND owner = ''", vec![who.into(), id.into(), n(r, "workspace_id").into()]).await?;
        match sql::one(db, "SELECT owner FROM leads WHERE id = $1 AND workspace_id = $2", vec![id.into(), n(r, "workspace_id").into()]).await? {
            Some(l) => {
                text = lang.tr("bot-taken", &[("owner", FluentValue::from(s(&l, "owner").to_string()))]);
                let mut rows = vec![json!([{ "text": text, "callback_data": "done" }])];
                rows.extend(q["message"]["reply_markup"]["inline_keyboard"].as_array().into_iter().flatten().filter(|row| row[0]["url"].is_string()).cloned());
                let _ = telegram(token, "editMessageReplyMarkup", &json!({ "chat_id": q["message"]["chat"]["id"], "message_id": q["message"]["message_id"], "reply_markup": { "inline_keyboard": rows } })).await;
            }
            None => text = lang.tr("bot-gone", &[]),
        }
    }
    let _ = telegram(token, "answerCallbackQuery", &json!({ "callback_query_id": q["id"], "text": text })).await;
    Ok(())
}

// --- webhooks ------------------------------------------------------------------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct WebhookInput {
    pub url: String,
    pub events: Vec<String>,
    pub enabled: Option<bool>,
}

fn check_webhook(input: &WebhookInput) -> ApiResult<(String, Value)> {
    let url = reqwest::Url::parse(input.url.trim()).map_err(|_| ApiError::bad_request("Enter a full address: https://..."))?;
    let secure = url.scheme() == "https" || (url.scheme() == "http" && private_allowed());
    if !secure || url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() || url.as_str().len() > 1000 {
        return Err(ApiError::bad_request("Enter a full address: https://..."));
    }
    let events: Vec<&str> = EVENTS.into_iter().filter(|e| input.events.iter().any(|i| i == e)).collect();
    if events.is_empty() {
        return Err(ApiError::bad_request("Choose at least one event"));
    }
    Ok((url.to_string(), json!(events)))
}

/// `POST /integrations/webhooks`: the answer has the secret, this one time.
pub async fn add_webhook(db: &DatabaseConnection, s: &Scope, input: WebhookInput) -> ApiResult<Value> {
    s.require_manager()?;
    let (url, events) = check_webhook(&input)?;
    if sql::rows(db, "SELECT id FROM webhooks WHERE workspace_id = $1", vec![s.pid.into()]).await?.len() >= MAX_WEBHOOKS {
        return Err(ApiError::bad_request("A workspace can have 10 webhooks"));
    }
    sql::one(db, "INSERT INTO webhooks (workspace_id, url, secret, events) VALUES ($1, $2, $3, $4) RETURNING id::text, url, events, enabled, secret", vec![s.pid.into(), url.into(), secret().into(), events.into()]).await?.ok_or_else(ApiError::not_found)
}

pub async fn set_webhook(db: &DatabaseConnection, s: &Scope, id: &str, input: WebhookInput) -> ApiResult<Value> {
    s.require_manager()?;
    let (url, events) = check_webhook(&input)?;
    sql::one(db, "UPDATE webhooks SET url = $1, events = $2, enabled = coalesce($3, enabled) WHERE id = $4 AND workspace_id = $5 RETURNING id::text, url, events, enabled",
        vec![url.into(), events.into(), input.enabled.into(), id_of(id, "Webhook")?.into(), s.pid.into()]).await?.ok_or_else(|| ApiError::missing("Webhook"))
}

pub async fn delete_webhook(db: &DatabaseConnection, s: &Scope, id: &str) -> ApiResult<()> {
    s.require_manager()?;
    if sql::run(db, "DELETE FROM webhooks WHERE id = $1 AND workspace_id = $2", vec![id_of(id, "Webhook")?.into(), s.pid.into()]).await? == 0 {
        return Err(ApiError::missing("Webhook"));
    }
    Ok(())
}

/// Puts a call to every webhook that asked for this event into the queue.
pub async fn queue_webhooks(db: &DatabaseConnection, event: &Value) -> ApiResult<()> {
    let (pid, kind) = (n(event, "workspace_id"), s(event, "kind"));
    for w in sql::rows(db, "SELECT id, url FROM webhooks WHERE workspace_id = $1 AND enabled AND events @> to_jsonb($2::text)", vec![pid.into(), kind.into()]).await? {
        let body = json!({ "id": n(event, "id").to_string(), "event": kind, "at": event["created_at"], "lead": public_lead(&event["after"]), "before": event["before"].is_object().then(|| public_lead(&event["before"])) });
        engine::queue(db, pid, Some(n(&w, "id")), "webhook", s(&w, "url"), &body).await?;
    }
    Ok(())
}

/// A lead the way the API shows it (the id is a text).
fn public_lead(l: &Value) -> Value {
    let mut out = Map::new();
    for k in ["name", "company", "email", "phone", "status", "qualification_score", "outcome_reason", "source", "owner", "note", "created_at", "updated_at"] {
        out.insert(k.into(), l[k].clone());
    }
    out.insert("id".into(), json!(n(l, "id").to_string()));
    Value::Object(out)
}

fn private_allowed() -> bool {
    std::env::var("WEBHOOKS_PRIVATE").is_ok_and(|v| v == "1" || v.eq_ignore_ascii_case("true"))
}

/// Addresses of this machine and of private networks: a webhook must not reach the services behind the CRM.
#[must_use]
pub fn is_private(ip: IpAddr) -> bool {
    let v4 = |a: Ipv4Addr| {
        let o = a.octets();
        a.is_private() || a.is_loopback() || a.is_link_local() || a.is_multicast() || a.is_broadcast() || a.is_documentation() || o[0] == 0 || o[0] >= 240 || (o[0] == 100 && (64..128).contains(&o[1])) || (o[0] == 198 && (18..20).contains(&o[1])) || (o[0] == 192 && o[1] == 0 && o[2] == 0)
    };
    match ip {
        IpAddr::V4(a) => v4(a),
        IpAddr::V6(a) => {
            let g = a.segments();
            // IPv4 inside IPv6: mapped, compatible, NAT64 and 6to4 (embedded in the 2nd and 3rd group)
            let inner = |hi: u16, lo: u16| v4(Ipv4Addr::from((u32::from(hi) << 16) | u32::from(lo)));
            a.is_loopback() || a.is_unspecified() || a.is_multicast() || (g[0] & 0xfe00) == 0xfc00 || (g[0] & 0xffc0) == 0xfe80 || a == Ipv6Addr::LOCALHOST
                || (g[..5] == [0, 0, 0, 0, 0] && (g[5] == 0 || g[5] == 0xffff) && inner(g[6], g[7]))
                || (g[0] == 0x64 && g[1] == 0xff9b && inner(g[6], g[7]))
                || (g[0] == 0x2002 && inner(g[1], g[2]))
        }
    }
}

/// Calls a webhook. The name is resolved here, checked and then used as it was checked (a second lookup could answer differently); redirects are not followed.
async fn call(url: &str, secret: &str, body: &Value) -> Result<(), String> {
    let url = reqwest::Url::parse(url).map_err(|_| "The address is wrong".to_string())?;
    let host = url.host_str().ok_or("The address is wrong")?.trim_matches(['[', ']']).to_string();
    let port = url.port_or_known_default().unwrap_or(443);
    let found: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), port)).await.map_err(|_| "The host name is unknown".to_string())?.collect();
    if found.is_empty() || (!private_allowed() && found.iter().any(|a| is_private(a.ip()))) {
        return Err("The address is in a private network".into());
    }
    let text = body.to_string();
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(secret.as_bytes()).map_err(|e| e.to_string())?;
    mac.update(text.as_bytes());
    let sign = hex::encode(mac.finalize().into_bytes());
    let client = reqwest::Client::builder().timeout(Duration::from_secs(10)).redirect(reqwest::redirect::Policy::none()).no_proxy().resolve_to_addrs(&host, &found).build().map_err(|e| e.without_url().to_string())?;
    let res = client.post(url).header("content-type", "application/json").header("x-crm-signature", format!("sha256={sign}")).body(text).send().await.map_err(|e| if e.is_timeout() { "No answer in 10 seconds".to_string() } else { "The server cannot be reached".to_string() })?;
    if res.status().is_success() { Ok(()) } else { Err(format!("The server answered {}", res.status().as_u16())) }
}

// --- sending -------------------------------------------------------------------------------------------------------------------------------------

/// Sends one row of `deliveries`.
pub async fn send(ctx: &AppContext, d: &Value) -> Result<(), String> {
    let db = &ctx.db;
    let pid = n(d, "workspace_id");
    let broken = |_| "The database does not answer".to_string();
    let lead_id = n(&d["body"], "lead_id");
    match s(d, "channel") {
        "webhook" => {
            let w = sql::one(db, "SELECT url, secret FROM webhooks WHERE id = $1 AND enabled", vec![n(d, "webhook_id").into()]).await.map_err(broken)?.ok_or("The webhook is off")?;
            call(s(&w, "url"), s(&w, "secret"), &d["body"]).await
        }
        "telegram" => {
            let r = sql::one(db, "SELECT * FROM integrations WHERE workspace_id = $1 AND telegram_token <> '' AND telegram_chat <> ''", vec![pid.into()]).await.map_err(broken)?.ok_or("Telegram is not connected")?;
            let lang = Lang::offered_code(s(&r, "lang"));
            let mut keys = vec![json!([{ "text": lang.tr("bot-take", &[]), "callback_data": format!("take:{lead_id}") }])];
            let link = lead_link(ctx, lead_id);
            if link.starts_with("https://") {
                keys.push(json!([{ "text": lang.tr("bot-open", &[]), "url": link }]));
            }
            telegram(s(&r, "telegram_token"), "sendMessage", &json!({ "chat_id": s(&r, "telegram_chat").parse::<i64>().unwrap_or_default(), "text": s(&d["body"], "text"), "reply_markup": { "inline_keyboard": keys } })).await.map(|_| ())
        }
        "email" => {
            let to = s(d, "target");
            // a person who left the workspace gets nothing more
            if !automation::is_member(db, pid, to).await.map_err(|e| e.error)? {
                return Err("This person is not in the workspace any more".into());
            }
            let lead = sql::one(db, "SELECT * FROM leads WHERE id = $1 AND workspace_id = $2", vec![lead_id.into(), pid.into()]).await.map_err(broken)?.ok_or("The lead was deleted")?;
            let user = sql::one(db, "SELECT * FROM users WHERE lower(email) = lower($1)", vec![to.into()]).await.map_err(broken)?.unwrap_or_default();
            let lang = Lang::offered_code(s(&user, "locale"));
            let name: String = s(&lead, "name").chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
            let text = format!("{}\n\n{}\n{}\n\n{}", s(&d["body"], "rule"), contact_line(&lead), s(&lead, "note"), lead_link(ctx, lead_id));
            let html = format!("<p><b>{}</b></p><p>{}</p><p style=\"white-space:pre-line\">{}</p><p><a href=\"{}\">{}</a></p>", esc(s(&d["body"], "rule")), esc(&contact_line(&lead)), esc(s(&lead, "note")), esc(&lead_link(ctx, lead_id)), esc(&lang.tr("bot-open", &[])));
            AuthMailer::mail(ctx, &Email { to: to.into(), subject: lang.tr("mail-lead-subject", &[("name", FluentValue::from(name))]), text, html, ..Default::default() }).await.map_err(|e| { tracing::error!(error = %e, "automation mail"); "The mail could not be sent".to_string() })
        }
        _ => Err("Unknown channel".into()),
    }
}

fn lead_link(ctx: &AppContext, id: i64) -> String {
    format!("{}/app/leads/{id}", crate::app_origin(ctx))
}

fn esc(v: &str) -> String {
    v.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn form(fields: &[(&str, &str)]) -> FormLead {
        read_form(&fields.iter().map(|(k, v)| ((*k).to_string(), (*v).to_string())).collect::<Vec<_>>(), "shop.example")
    }

    #[test]
    fn the_fields_of_the_usual_forms_are_known() {
        let tilda = form(&[("Name", "Ada"), ("Phone", "+7 900 000-00-00"), ("Color", "red"), ("formid", "form1"), ("utm_source", "yandex")]);
        assert_eq!((tilda.name.as_str(), tilda.phone.as_str(), tilda.note.as_str()), ("Ada", "+7 900 000-00-00", "Color: red\nutm_source: yandex"));
        let cf7 = form(&[("your-name", "Ada"), ("your-email", "ada@example.com"), ("your-message", "Hello")]);
        assert_eq!((cf7.email.as_str(), cf7.note.as_str(), cf7.source.as_str()), ("ada@example.com", "Hello", "shop.example"));
    }

    #[test]
    fn a_form_without_a_name_uses_the_contact_and_a_wrong_address_is_kept_as_text() {
        assert_eq!(form(&[("phone", "123")]).name, "123");
        let l = form(&[("email", "not an address"), ("phone", "1")]);
        assert_eq!((l.email.as_str(), l.note.as_str()), ("", "email: not an address"));
    }

    #[test]
    fn phones_are_compared_by_digits() {
        assert_eq!(digits("8 (900) 000-00-00"), "79000000000");
        assert_eq!(digits("+7 900 000 00 00"), "79000000000");
        assert_eq!(digits("+44 20 5550"), "44205550");
    }

    #[test]
    fn private_addresses_are_refused() {
        for ip in ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:7f00:1::"] {
            assert!(is_private(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"] {
            assert!(!is_private(ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn the_chats_of_a_bot_are_listed_once_the_newest_first() {
        let u = json!([{ "message": { "chat": { "id": 1, "first_name": "Ada" } } }, { "my_chat_member": { "chat": { "id": -5, "title": "Sales" } } }, { "message": { "chat": { "id": 1, "first_name": "Ada" } } }]);
        assert_eq!(chats_of(&u), vec![json!({ "id": "1", "title": "Ada" }), json!({ "id": "-5", "title": "Sales" })]);
    }
}
