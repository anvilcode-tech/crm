//! The shared seed of the lab services (`web-services/<service>/fixtures.md`, "The shared cast"): the fixed twelve people (`CAST`: slug, `[English, Russian]` name and role,
//! `cast.json`) and their avatars, one square JPEG per person, `avatars/<slug>.jpg`, compiled into the binary, so a seed has its people and pictures on the local
//! stack, on staging and in a test without a folder next to the app. `loco_admin::demo` loads them into the `users` table of any service.
//!
//! The pictures are character art of films and series: internal demo data of the lab only (the repository is private), never published with a service.
//! A new person is a line in `cast.json` and a new file in `avatars/` (a square crop around the face, about 400 px, see the fixtures.md of teamfind).
//! Changing this crate rebuilds every backend that depends on it.

include!(concat!(env!("OUT_DIR"), "/avatars.rs"));

mod cast;
pub use cast::{Person, CAST};

/// The password of every person of the cast.
pub const PASSWORD: &str = "pass";

/// The e-mail of a person of the cast (`iron-man@gmail.com`).
pub fn email_of(slug: &str) -> String {
    format!("{slug}@gmail.com")
}

/// Whether an address is one of the cast.
pub fn is_cast_email(email: &str) -> bool {
    CAST.iter().any(|p| email_of(p.slug) == email)
}

/// The JPEG of a person of the cast.
pub fn avatar(slug: &str) -> Option<&'static [u8]> {
    AVATARS.binary_search_by(|(s, _)| (*s).cmp(slug)).ok().map(|i| AVATARS[i].1)
}

/// The avatar as a `data:image/jpeg;base64,...` URL (what the services store in `users.avatar`).
pub fn avatar_data_url(slug: &str) -> Option<String> {
    avatar(slug).map(|b| format!("data:image/jpeg;base64,{}", base64(b)))
}

/// The slugs that have a picture, sorted.
pub fn slugs() -> impl Iterator<Item = &'static str> {
    AVATARS.iter().map(|(s, _)| *s)
}

/// Standard base64 with padding (not worth a dependency).
pub fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (u32::from(c[0]) << 16) | (u32::from(*c.get(1).unwrap_or(&0)) << 8) | u32::from(*c.get(2).unwrap_or(&0));
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}
