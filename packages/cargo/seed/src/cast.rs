//! The people of every service: the same twelve on the local stack, on staging, in the tests and in the prototypes (`<slug>@gmail.com` / `pass`, the avatar of `avatars/<slug>.jpg`).
//! The list is `cast.json`, the one source for Rust (`build.rs` writes `CAST` from it) and for TypeScript (`packages/jsr/cast`). A service keeps what else a person has there (professions,
//! projects, a shop) in its own fixtures and refers to him by slug.

/// A person of the cast.
#[derive(Clone, Copy, Debug)]
pub struct Person {
    pub slug: &'static str,
    /// `[English, Russian]`
    pub name: [&'static str; 2],
    /// what the person does, `[English, Russian]`
    pub role: [&'static str; 2],
}

include!(concat!(env!("OUT_DIR"), "/cast.rs"));
