//! The modules of a build, checked before anything runs. The star rule (docs/modules.md): a module depends on the core and on nothing else, so there is
//! no dependency order: the parts of the core come first, the modules follow in the order the binary gave them.
use std::{collections::HashMap, sync::Arc};

use anvilcrm_sdk::Module;
use anyhow::bail;

/// Ids a module may not take: the paths of the core API under `/api`.
pub const RESERVED: [&str; 7] = ["auth", "me", "modules", "workspaces", "workspace", "health", "admin"];

/// `core` is the parts of the core (always first, never switched off); `modules` the rest of the build.
pub fn check(core: Vec<Arc<dyn Module>>, modules: Vec<Arc<dyn Module>>) -> anyhow::Result<Vec<Arc<dyn Module>>> {
    let core_ids: Vec<&'static str> = core.iter().map(|m| m.id()).collect();
    let mut all = core;
    all.extend(modules);
    for (i, m) in all.iter().enumerate() {
        let id = m.id();
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-') {
            bail!("module id {id:?}: use lower-case letters, digits, '-' and '_'");
        }
        if RESERVED.contains(&id) {
            bail!("module id {id:?} is reserved by the core API");
        }
        if all[..i].iter().any(|o| o.id() == id) {
            bail!("module {id:?} is in the build twice (or takes the id of a part of the core)");
        }
    }
    foreign_keys(&all, &core_ids)?;
    Ok(all)
}

/// No module's migration references a table that another module (not the core) creates. Read from the SQL of the migrations: the tables each one creates
/// (`CREATE TABLE`) and the tables it references (`REFERENCES`). A table no migration creates is not checked.
fn foreign_keys(all: &[Arc<dyn Module>], core_ids: &[&str]) -> anyhow::Result<()> {
    let mut owner: HashMap<String, &'static str> = HashMap::new();
    for m in all {
        for mig in m.migrations() {
            for t in names_after(mig.sql, &["create", "table"]) {
                owner.entry(t).or_insert(m.id());
            }
        }
    }
    for m in all.iter().filter(|m| !core_ids.contains(&m.id())) {
        for mig in m.migrations() {
            for t in names_after(mig.sql, &["references"]) {
                if let Some(other) = owner.get(&t).filter(|o| **o != m.id() && !core_ids.contains(o)) {
                    bail!(
                        "migration {}/{} ({}) has a foreign key to {t:?} of module {other:?}: a module may reference only the core's tables; \
                         link to another module's records with (link_kind, link_id)",
                        m.id(),
                        mig.version,
                        mig.name
                    );
                }
            }
        }
    }
    Ok(())
}

/// The table names that follow the words `keyword` (case ignored) in `sql`, skipping `IF NOT EXISTS` and a schema prefix, without quotes; comments are
/// removed first.
fn names_after(sql: &str, keyword: &[&str]) -> Vec<String> {
    let text: String = sql.lines().map(|l| l.split("--").next().unwrap_or("")).collect::<Vec<_>>().join(" ");
    let words: Vec<String> = text
        .split(|c: char| c.is_whitespace() || c == '(' || c == ')' || c == ',' || c == ';')
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
        .collect();
    let mut found = Vec::new();
    let mut i = 0;
    while i + keyword.len() < words.len() {
        if words[i..i + keyword.len()].iter().zip(keyword).all(|(w, k)| w == k) {
            let mut j = i + keyword.len();
            if words[j..].starts_with(&["if".to_owned(), "not".to_owned(), "exists".to_owned()]) {
                j += 3;
            }
            if let Some(name) = words.get(j) {
                let name = name.trim_matches('"');
                found.push(name.rsplit('.').next().unwrap_or(name).trim_matches('"').to_owned());
            }
            i = j;
        }
        i += 1;
    }
    found
}

#[cfg(test)]
mod tests {
    use super::names_after;

    #[test]
    fn reads_created_and_referenced_tables() {
        let sql = "CREATE TABLE IF NOT EXISTS public.deals (id uuid, company_id uuid REFERENCES contacts_companies(id), -- REFERENCES ignored\n x int);";
        assert_eq!(names_after(sql, &["create", "table"]), vec!["deals"]);
        assert_eq!(names_after(sql, &["references"]), vec!["contacts_companies"]);
    }
}
