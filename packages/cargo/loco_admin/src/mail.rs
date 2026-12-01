//! The sender of the mails of a service. loco's default (`System <system@example.com>`) is refused by a real SMTP server
//! ("550 5.7.1 You are not allowed to send messages as system@example.com"): a letter has to come from the mailbox the service signs in with.
//!
//! ```ignore
//! impl Mailer for AuthMailer {
//!     fn opts() -> MailerOpts {
//!         MailerOpts { from: loco_admin::mail_from("TeamFind"), ..Default::default() }
//!     }
//! }
//! ```

/// `MAILER_FROM` when it is set; else `<name> <MAILER_USER>` (the SMTP login is the mailbox, as on Timeweb); without a login (the test Mailpit of staging,
/// the mail catcher of the dev stack) `<name> <noreply@<host of HOST>>`, and `<name> <noreply@example.com>` when there is no `HOST` either.
#[must_use]
pub fn mail_from(name: &str) -> String {
    let env = |k: &str| std::env::var(k).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    if let Some(from) = env("MAILER_FROM") {
        return from;
    }
    let mailbox = env("MAILER_USER").filter(|u| u.contains('@')).unwrap_or_else(|| {
        let host = env("HOST").map(|h| h.trim_start_matches("https://").trim_start_matches("http://").split(['/', ':']).next().unwrap_or("").to_string());
        format!("noreply@{}", host.filter(|h| h.contains('.')).unwrap_or_else(|| "example.com".into()))
    });
    format!("{name} <{mailbox}>")
}
