//! Builds the table of the avatars from `avatars/*.jpg` (a new picture is a new file there, no list to keep) and the list of the people from `cast.json`.
use std::{env, fs, path::Path};

fn main() {
    let dir = Path::new(&env::var("CARGO_MANIFEST_DIR").expect("manifest dir")).join("avatars");
    println!("cargo:rerun-if-changed={}", dir.display());
    // the open-source copy of the CRM has no avatars (dev/tools/export-crm-oss.sh): the people then have no picture
    let mut slugs: Vec<String> = fs::read_dir(&dir)
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".jpg")).map(str::to_string))
        .collect();
    slugs.sort();
    let mut out = String::from("/// `(slug, jpeg)`, sorted by slug.\npub static AVATARS: &[(&str, &[u8])] = &[\n");
    for s in &slugs {
        out.push_str(&format!("    ({s:?}, include_bytes!({:?})),\n", dir.join(format!("{s}.jpg")).display().to_string()));
    }
    out.push_str("];\n");
    fs::write(Path::new(&env::var("OUT_DIR").expect("out dir")).join("avatars.rs"), out).expect("write avatars.rs");

    let cast = Path::new(&env::var("CARGO_MANIFEST_DIR").expect("manifest dir")).join("cast.json");
    println!("cargo:rerun-if-changed={}", cast.display());
    let people: serde_json::Value = serde_json::from_str(&fs::read_to_string(&cast).expect("cast.json")).expect("cast.json is JSON");
    let mut out = String::from("/// The whole cast.\npub static CAST: &[Person] = &[\n");
    for p in people.as_array().expect("cast.json is a list") {
        let pair = |k: &str| format!("[{:?}, {:?}]", p[k][0].as_str().expect("English"), p[k][1].as_str().expect("Russian"));
        let slug = p["slug"].as_str().expect("slug");
        assert!(slugs.is_empty() || slugs.iter().any(|s| s == slug), "{slug} has no avatars/{slug}.jpg");
        out.push_str(&format!("    Person {{ slug: {slug:?}, name: {}, role: {} }},\n", pair("name"), pair("role")));
    }
    out.push_str("];\n");
    fs::write(Path::new(&env::var("OUT_DIR").expect("out dir")).join("cast.rs"), out).expect("write cast.rs");
}
