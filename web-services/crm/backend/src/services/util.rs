//! Small helpers of the services: ids, trimming, the e-mail check and the clocks.
use chrono::{DateTime, SecondsFormat, Utc};

use crate::api::{ApiError, ApiResult};

/// The id of a path: a number, else the thing is simply not there (`Lead not found`).
pub fn id_of(id: &str, what: &str) -> ApiResult<i64> {
    id.trim().parse::<i64>().map_err(|_| ApiError::missing(what))
}

/// An optional text, trimmed; empty is none.
#[must_use]
pub fn opt(v: Option<String>) -> Option<String> {
    v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// An optional text, trimmed; none is empty.
#[must_use]
pub fn text(v: Option<String>) -> String {
    v.unwrap_or_default().trim().to_string()
}

/// The strict e-mail check of the directory (contacts, people of an account).
#[must_use]
pub fn valid_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else { return false };
    if local.is_empty()
        || local.len() > 64
        || domain.len() > 253
        || domain.contains('@')
        || local.starts_with('.')
        || local.ends_with('.')
        || local.contains("..")
        || !local.bytes().all(|b| b.is_ascii_alphanumeric() || b".!#$%&'*+/=?^_`{|}~-".contains(&b))
    {
        return false;
    }
    let labels: Vec<&str> = domain.split('.').collect();
    labels.len() >= 2 && labels.iter().all(|l| !l.is_empty() && l.len() <= 63 && !l.starts_with('-') && !l.ends_with('-') && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
}

/// The light e-mail check of the quotes: one `@`, a local part, a dotted domain.
#[must_use]
pub fn light_email(email: &str) -> bool {
    let mut parts = email.split('@');
    matches!((parts.next(), parts.next(), parts.next()), (Some(local), Some(domain), None) if !local.is_empty() && domain.contains('.') && !domain.starts_with('.') && !domain.ends_with('.'))
}

/// An instant as the API writes it: UTC, milliseconds, `Z`.
#[must_use]
pub fn iso(t: impl Into<DateTime<Utc>>) -> String {
    t.into().to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Unix seconds now.
#[must_use]
pub fn now_secs() -> i64 {
    Utc::now().timestamp()
}

/// `YYYY-MM-DD` or nothing; anything else is None (the caller refuses it).
#[must_use]
pub fn ymd(s: &str) -> Option<chrono::NaiveDate> {
    chrono::NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").ok()
}
