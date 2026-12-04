//! Contacts: the people of the directory, with a searchable, sortable, paged list (the numbers around the page are what the list screen shows).
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::{Deserialize, Serialize};

use super::util::{id_of, text, valid_email};
use crate::{api::{ApiError, ApiResult}, models::_entities::contacts};

const DEFAULT_PER_PAGE: usize = 25;
const MAX_PER_PAGE: usize = 100;
const MAX_FACET_COMPANIES: usize = 200;
const WHAT: &str = "Contact";

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Contact {
    pub id: String,
    pub name: String,
    pub email: String,
    pub company: String,
    pub title: String,
}

impl From<&contacts::Model> for Contact {
    fn from(m: &contacts::Model) -> Self {
        Self { id: m.id.to_string(), name: m.name.clone(), email: m.email.clone(), company: m.company.clone(), title: m.title.clone() }
    }
}

#[derive(Debug, Deserialize)]
pub struct Input {
    pub name: String,
    pub email: String,
    pub company: Option<String>,
    pub title: Option<String>,
}

/// The query string of `GET /api/crm/contacts/search`; every part is optional.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Query {
    pub q: Option<String>,
    pub company: Option<String>,
    pub sort: Option<String>,
    pub order: Option<String>,
    pub page: Option<usize>,
    pub per_page: Option<usize>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct CompanyCount {
    pub name: String,
    pub count: usize,
}

#[derive(Clone, Debug, Serialize)]
pub struct Page {
    pub items: Vec<Contact>,
    pub total: usize,
    pub page: usize,
    pub per_page: usize,
    pub pages: usize,
    pub sort: String,
    pub order: String,
    pub companies: Vec<CompanyCount>,
    pub total_all: usize,
    pub company_count: usize,
    pub with_title: usize,
}

pub async fn all(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Contact>> {
    Ok(contacts::Entity::find().filter(contacts::Column::WorkspaceId.eq(pid)).order_by_asc(contacts::Column::Id).all(db).await?.iter().map(Contact::from).collect())
}

pub async fn search(db: &DatabaseConnection, pid: i64, query: &Query) -> ApiResult<Page> {
    Ok(build_page(all(db, pid).await?, query))
}

fn sort_key(c: &Contact, field: &str) -> String {
    match field {
        "email" => &c.email,
        "company" => &c.company,
        "title" => &c.title,
        _ => &c.name,
    }
    .to_lowercase()
}

fn matches_text(c: &Contact, needle: &str) -> bool {
    needle.is_empty() || [&c.name, &c.email, &c.company, &c.title].iter().any(|f| f.to_lowercase().contains(needle))
}

/// Filters, sorts and slices `all`. An unknown sort field falls back to the name, the page is clamped into range and `per_page` is kept between 1 and 100, so any query string
/// gives a sensible page. The company facet counts ignore the company filter (they follow the search text).
#[must_use]
pub fn build_page(all: Vec<Contact>, query: &Query) -> Page {
    let total_all = all.len();
    let with_title = all.iter().filter(|c| !c.title.trim().is_empty()).count();
    let mut companies_all: Vec<String> = all.iter().map(|c| c.company.trim().to_lowercase()).filter(|c| !c.is_empty()).collect();
    companies_all.sort_unstable();
    companies_all.dedup();

    let needle = query.q.as_deref().unwrap_or("").trim().to_lowercase();
    let searched: Vec<Contact> = all.into_iter().filter(|c| matches_text(c, &needle)).collect();

    let mut counts: Vec<CompanyCount> = Vec::new();
    for c in &searched {
        let name = c.company.trim();
        if name.is_empty() {
            continue;
        }
        match counts.iter_mut().find(|e| e.name.eq_ignore_ascii_case(name)) {
            Some(e) => e.count += 1,
            None => counts.push(CompanyCount { name: name.to_owned(), count: 1 }),
        }
    }
    counts.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    counts.truncate(MAX_FACET_COMPANIES);

    let company = query.company.as_deref().map(str::trim).filter(|c| !c.is_empty());
    let mut matching: Vec<Contact> = searched.into_iter().filter(|c| company.is_none_or(|w| c.company.trim().eq_ignore_ascii_case(w))).collect();

    let field = match query.sort.as_deref() {
        Some(f @ ("name" | "email" | "company" | "title")) => f,
        _ => "name",
    };
    let descending = query.order.as_deref() == Some("desc");
    matching.sort_by(|a, b| {
        let o = sort_key(a, field).cmp(&sort_key(b, field)).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())).then_with(|| a.id.cmp(&b.id));
        if descending { o.reverse() } else { o }
    });

    let total = matching.len();
    let per_page = query.per_page.unwrap_or(DEFAULT_PER_PAGE).clamp(1, MAX_PER_PAGE);
    let pages = total.div_ceil(per_page).max(1);
    let page = query.page.unwrap_or(1).clamp(1, pages);
    let items = matching.into_iter().skip((page - 1) * per_page).take(per_page).collect();

    Page {
        items,
        total,
        page,
        per_page,
        pages,
        sort: field.to_owned(),
        order: if descending { "desc" } else { "asc" }.to_owned(),
        companies: counts,
        total_all,
        company_count: companies_all.len(),
        with_title,
    }
}

fn check(input: Input) -> ApiResult<(String, String, String, String)> {
    let name = input.name.trim().to_string();
    let email = input.email.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("Name is required"));
    }
    if !valid_email(&email) {
        return Err(ApiError::bad_request("A valid email address is required"));
    }
    Ok((name, email, text(input.company), text(input.title)))
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<contacts::Model> {
    contacts::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Contact> {
    Ok(Contact::from(&find(db, pid, id).await?))
}

pub async fn create(db: &DatabaseConnection, pid: i64, input: Input) -> ApiResult<Contact> {
    let (name, email, company, title) = check(input)?;
    let row = contacts::ActiveModel { workspace_id: Set(pid), name: Set(name), email: Set(email), company: Set(company), title: Set(title), ..Default::default() }.insert(db).await?;
    Ok(Contact::from(&row))
}

pub async fn update(db: &DatabaseConnection, pid: i64, id: &str, input: Input) -> ApiResult<Contact> {
    let (name, email, company, title) = check(input)?;
    let mut am = find(db, pid, id).await?.into_active_model();
    am.name = Set(name);
    am.email = Set(email);
    am.company = Set(company);
    am.title = Set(title);
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(Contact::from(&am.update(db).await?))
}

pub async fn delete(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find(db, pid, id).await?;
    contacts::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn contact(n: usize, name: &str, company: &str, title: &str) -> Contact {
        Contact { id: format!("id-{n:03}"), name: name.to_owned(), email: format!("{}@{}.test", name.to_lowercase().replace(' ', "."), company.to_lowercase()), company: company.to_owned(), title: title.to_owned() }
    }

    fn sample() -> Vec<Contact> {
        vec![
            contact(1, "Grace Hopper", "Navy", "Admiral"),
            contact(2, "Ada Lovelace", "Engines", "CEO"),
            contact(3, "Alan Turing", "Bletchley", ""),
            contact(4, "Linus Torvalds", "Engines", "Fellow"),
            contact(5, "Zed Last", "", ""),
        ]
    }

    fn names(p: &Page) -> Vec<&str> {
        p.items.iter().map(|c| c.name.as_str()).collect()
    }

    #[test]
    fn by_default_it_sorts_by_name_ascending() {
        let p = build_page(sample(), &Query::default());
        assert_eq!(names(&p), ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Linus Torvalds", "Zed Last"]);
        assert_eq!((p.total, p.page, p.pages, p.per_page), (5, 1, 1, 25));
    }

    #[test]
    fn sorting_can_use_another_field_and_reverse() {
        let p = build_page(sample(), &Query { sort: Some("company".into()), order: Some("desc".into()), ..Default::default() });
        assert_eq!(names(&p), ["Grace Hopper", "Linus Torvalds", "Ada Lovelace", "Alan Turing", "Zed Last"]);
        assert_eq!((p.sort.as_str(), p.order.as_str()), ("company", "desc"));
        let p = build_page(sample(), &Query { sort: Some("password".into()), ..Default::default() });
        assert_eq!(p.sort, "name");
    }

    #[test]
    fn text_search_covers_name_email_company_and_title() {
        let search = |q: &str| build_page(sample(), &Query { q: Some(q.into()), ..Default::default() }).total;
        assert_eq!(search("ada"), 1);
        assert_eq!(search("  ENGINES "), 2);
        assert_eq!(search("admiral"), 1);
        assert_eq!(search("@bletchley.test"), 1);
        assert_eq!(search("nobody"), 0);
        assert_eq!(search(""), 5);
    }

    #[test]
    fn the_company_filter_is_exact_and_facets_ignore_it() {
        let p = build_page(sample(), &Query { company: Some("engines".into()), ..Default::default() });
        assert_eq!(names(&p), ["Ada Lovelace", "Linus Torvalds"]);
        assert_eq!((p.total, p.total_all), (2, 5));
        let p = build_page(sample(), &Query { company: Some("Navy".into()), ..Default::default() });
        assert_eq!(p.companies, vec![CompanyCount { name: "Engines".into(), count: 2 }, CompanyCount { name: "Bletchley".into(), count: 1 }, CompanyCount { name: "Navy".into(), count: 1 }]);
    }

    #[test]
    fn pages_are_sliced_and_clamped() {
        let many: Vec<Contact> = (0..53).map(|n| contact(n, &format!("Person {n:02}"), "Acme", "Staff")).collect();
        let page = |page, per_page| build_page(many.clone(), &Query { page: Some(page), per_page: Some(per_page), ..Default::default() });
        let second = page(2, 20);
        assert_eq!((second.items.len(), second.pages, second.page), (20, 3, 2));
        assert_eq!(second.items[0].name, "Person 20");
        assert_eq!(page(3, 20).items.len(), 13);
        assert_eq!(page(99, 20).page, 3);
        assert_eq!(page(0, 20).page, 1);
        assert_eq!(page(1, 0).per_page, 1);
        assert_eq!(page(1, 1000).per_page, 100);
    }

    #[test]
    fn an_empty_result_has_one_page_and_summaries_cover_everyone() {
        let p = build_page(sample(), &Query { q: Some("zzz".into()), page: Some(4), ..Default::default() });
        assert_eq!((p.total, p.pages, p.page), (0, 1, 1));
        let p = build_page(sample(), &Query { q: Some("ada".into()), ..Default::default() });
        assert_eq!((p.total_all, p.company_count, p.with_title), (5, 3, 3));
    }
}
