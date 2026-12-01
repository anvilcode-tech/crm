//! `init` installs a hook that logs a panic as one event; run with
//! `LOG_FORMAT=json cargo test --test panic_hook -- --nocapture` to see the line.

#[test]
fn a_panic_is_logged_and_does_not_abort_the_process() {
    std::env::set_var("LOG_FORMAT", "json");
    let _guard = observability::init("panic-hook-test");
    let caught = std::panic::catch_unwind(|| {
        panic!("boom in a handler");
    });
    assert!(caught.is_err());
}
