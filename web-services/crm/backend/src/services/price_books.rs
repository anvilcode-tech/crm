//! Price books: a price list per currency with quantity tiers per product and bundle discounts, and the deterministic quote calculation.
//! A quote uses the highest tier whose minimum quantity is met. Prices and totals use a fixed hundredths scale for every currency code. Bundle rules are applied in ascending
//! rule-id order; a unit can be consumed by at most one rule. Percentage discounts are rounded down to the nearest hundredth after aggregating all occurrences of the rule.
use std::collections::{BTreeMap, BTreeSet};

use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::util::id_of;
use crate::{api::{ApiError, ApiResult}, models::_entities::price_books};

const WHAT: &str = "Price book";

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct PriceTier {
    /// First quantity to which this unit price applies; the first tier starts at 1.
    pub min_quantity: u32,
    /// Price in hundredths of the currency unit (for example, cents for USD).
    pub unit_price_minor: u64,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct PriceBookEntry {
    pub product_id: String,
    pub sku: String,
    pub name: String,
    pub tiers: Vec<PriceTier>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct BundleDiscount {
    pub id: String,
    pub name: String,
    /// Distinct product ids, all required for one occurrence of this bundle.
    pub product_ids: Vec<String>,
    /// Discount in basis points: 1,000 is 10%; the maximum is 10,000.
    pub discount_basis_points: u16,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PriceBook {
    pub id: String,
    pub name: String,
    pub currency: String,
    pub entries: Vec<PriceBookEntry>,
    pub bundles: Vec<BundleDiscount>,
}

#[derive(Debug, Deserialize)]
pub struct Input {
    pub name: String,
    pub currency: String,
    pub entries: Vec<PriceBookEntry>,
    #[serde(default)]
    pub bundles: Vec<BundleDiscount>,
}

#[derive(Debug, Deserialize)]
pub struct QuoteRequest {
    /// Product id to requested quantity. Quantities must be positive.
    pub quantities: BTreeMap<String, i64>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct QuoteLine {
    pub product_id: String,
    pub name: String,
    pub quantity: u32,
    pub unit_price_minor: u64,
    pub line_total_minor: u64,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct AppliedBundle {
    pub bundle_id: String,
    pub bundle_name: String,
    pub occurrences: u32,
    pub discount_minor: u64,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct PriceQuote {
    pub price_book_id: String,
    pub currency: String,
    pub lines: Vec<QuoteLine>,
    pub subtotal_minor: u64,
    pub bundle_discounts: Vec<AppliedBundle>,
    pub total_discount_minor: u64,
    pub total_minor: u64,
}

fn to_book(m: &price_books::Model) -> PriceBook {
    PriceBook {
        id: m.id.to_string(),
        name: m.name.clone(),
        currency: m.currency.clone(),
        entries: serde_json::from_value(m.entries.clone()).unwrap_or_default(),
        bundles: serde_json::from_value(m.bundles.clone()).unwrap_or_default(),
    }
}

fn view(m: &price_books::Model) -> Value {
    let b = to_book(m);
    json!({ "id": b.id, "name": b.name, "currency": b.currency, "entries": b.entries, "bundles": b.bundles })
}

async fn find(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<price_books::Model> {
    price_books::Entity::find_by_id(id_of(id, WHAT)?).one(db).await?.filter(|r| r.workspace_id == pid).ok_or_else(|| ApiError::missing(WHAT))
}

pub async fn list(db: &DatabaseConnection, pid: i64) -> ApiResult<Vec<Value>> {
    Ok(price_books::Entity::find().filter(price_books::Column::WorkspaceId.eq(pid)).order_by_asc(price_books::Column::Id).all(db).await?.iter().map(view).collect())
}

pub async fn get(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<Value> {
    Ok(view(&find(db, pid, id).await?))
}

pub async fn create(db: &DatabaseConnection, pid: i64, input: Input) -> ApiResult<Value> {
    let b = validate_and_build(input).map_err(ApiError::bad_request)?;
    let row = price_books::ActiveModel { workspace_id: Set(pid), name: Set(b.name), currency: Set(b.currency), entries: Set(json!(b.entries)), bundles: Set(json!(b.bundles)), ..Default::default() }.insert(db).await?;
    Ok(view(&row))
}

pub async fn update(db: &DatabaseConnection, pid: i64, id: &str, input: Input) -> ApiResult<Value> {
    let row = find(db, pid, id).await?;
    let b = validate_and_build(input).map_err(ApiError::bad_request)?;
    let mut am = row.into_active_model();
    am.name = Set(b.name);
    am.currency = Set(b.currency);
    am.entries = Set(json!(b.entries));
    am.bundles = Set(json!(b.bundles));
    am.updated_at = Set(chrono::Utc::now().fixed_offset());
    Ok(view(&am.update(db).await?))
}

pub async fn delete(db: &DatabaseConnection, pid: i64, id: &str) -> ApiResult<()> {
    let row = find(db, pid, id).await?;
    price_books::Entity::delete_by_id(row.id).exec(db).await?;
    Ok(())
}

pub async fn quote(db: &DatabaseConnection, pid: i64, id: &str, request: QuoteRequest) -> ApiResult<PriceQuote> {
    let book = to_book(&find(db, pid, id).await?);
    let mut quantities = BTreeMap::new();
    for (product_id, q) in request.quantities {
        if q <= 0 {
            return Err(ApiError::bad_request(format!("Quantity for product {product_id} must be positive")));
        }
        let q = u32::try_from(q).map_err(|_| ApiError::bad_request("Quote amount exceeds supported range"))?;
        quantities.insert(product_id, q);
    }
    calculate_quote(&book, &quantities).map_err(ApiError::bad_request)
}

pub fn validate_and_build(mut request: Input) -> Result<PriceBook, String> {
    let name = request.name.trim();
    if name.is_empty() {
        return Err("Price book name is required".into());
    }
    let currency = request.currency.trim().to_ascii_uppercase();
    if currency.len() != 3 || !currency.bytes().all(|byte| byte.is_ascii_uppercase()) {
        return Err("Currency must be a three-letter code".into());
    }
    if request.entries.is_empty() {
        return Err("A price book must contain at least one product entry".into());
    }

    let mut product_ids = BTreeSet::new();
    for entry in &mut request.entries {
        entry.product_id = entry.product_id.trim().to_owned();
        entry.sku = entry.sku.trim().to_owned();
        entry.name = entry.name.trim().to_owned();
        if entry.product_id.is_empty() || entry.sku.is_empty() || entry.name.is_empty() {
            return Err("Each product entry requires a product id, SKU, and name".into());
        }
        if !product_ids.insert(entry.product_id.clone()) {
            return Err(format!(
                "Duplicate product id: {}",
                entry.product_id
            ));
        }
        if entry.tiers.is_empty() || entry.tiers[0].min_quantity != 1 {
            return Err(format!(
                "Product {} must have a first price tier starting at quantity 1",
                entry.product_id
            ));
        }
        if entry
            .tiers
            .windows(2)
            .any(|tiers| tiers[0].min_quantity >= tiers[1].min_quantity)
        {
            return Err(format!(
                "Price tiers for product {} must have strictly increasing minimum quantities",
                entry.product_id
            ));
        }
    }

    let mut bundle_ids = BTreeSet::new();
    for bundle in &mut request.bundles {
        bundle.id = bundle.id.trim().to_owned();
        bundle.name = bundle.name.trim().to_owned();
        if bundle.id.is_empty() || bundle.name.is_empty() {
            return Err("Each bundle requires an id and a name".into());
        }
        if !bundle_ids.insert(bundle.id.clone()) {
            return Err(format!(
                "Duplicate bundle id: {}",
                bundle.id
            ));
        }
        if !(2..=product_ids.len()).contains(&bundle.product_ids.len()) {
            return Err(format!(
                "Bundle {} must contain at least two products",
                bundle.id
            ));
        }
        let mut bundle_products = BTreeSet::new();
        for product_id in &mut bundle.product_ids {
            *product_id = product_id.trim().to_owned();
            if !product_ids.contains(product_id) {
                return Err(format!(
                    "Bundle {} refers to unknown product {}",
                    bundle.id, product_id
                ));
            }
            if !bundle_products.insert(product_id.clone()) {
                return Err(format!(
                    "Bundle {} contains duplicate product {}",
                    bundle.id, product_id
                ));
            }
        }
        if bundle.discount_basis_points > 10_000 {
            return Err(format!(
                "Bundle {} discount cannot exceed 10,000 basis points",
                bundle.id
            ));
        }
    }

    request
        .entries
        .sort_by(|left, right| left.product_id.cmp(&right.product_id));
    request
        .bundles
        .sort_by(|left, right| left.id.cmp(&right.id));
    Ok(PriceBook {
        id: "0".to_string(), // the database gives the real one
        name: name.to_owned(),
        currency,
        entries: request.entries,
        bundles: request.bundles,
    })
}

fn discounted_amount(amount_minor: u64, discount_basis_points: u16) -> Option<u64> {
    let basis_points = u64::from(discount_basis_points);
    let whole = (amount_minor / 10_000).checked_mul(basis_points)?;
    let fraction = (amount_minor % 10_000) * basis_points / 10_000;
    whole.checked_add(fraction)
}

/// Calculate a quote without floating-point arithmetic or dependence on input
/// collection order. Bundle rule ids define precedence for overlapping rules.
pub fn calculate_quote(
    book: &PriceBook,
    quantities: &BTreeMap<String, u32>,
) -> Result<PriceQuote, String> {
    if quantities.is_empty() {
        return Err("A quote must contain at least one product quantity".into());
    }
    let entries: BTreeMap<String, &PriceBookEntry> = book
        .entries
        .iter()
        .map(|entry| (entry.product_id.clone(), entry))
        .collect();
    for (product_id, quantity) in quantities {
        if *quantity == 0 {
            return Err(format!(
                "Quantity for product {product_id} must be positive"
            ));
        }
        if !entries.contains_key(product_id) {
            return Err(format!("Unknown product id: {product_id}"));
        }
    }

    let mut remaining = quantities.clone();
    let mut prices = BTreeMap::new();
    let mut lines = Vec::new();
    let mut subtotal_minor = 0_u64;
    for (product_id, quantity) in quantities {
        let entry = entries
            .get(product_id)
            .copied()
            .ok_or_else(|| format!("Unknown product id: {product_id}"))?;
        let tier = entry
            .tiers
            .iter()
            .filter(|tier| tier.min_quantity <= *quantity)
            .max_by_key(|tier| tier.min_quantity)
            .ok_or_else(|| format!("No price tier applies to product {product_id}"))?;
        let line_total_minor = tier
            .unit_price_minor
            .checked_mul(u64::from(*quantity))
            .ok_or_else(|| "Quote amount exceeds supported range".to_owned())?;
        subtotal_minor = subtotal_minor
            .checked_add(line_total_minor)
            .ok_or_else(|| "Quote amount exceeds supported range".to_owned())?;
        prices.insert(product_id.clone(), tier.unit_price_minor);
        lines.push(QuoteLine {
            product_id: product_id.clone(),
            name: entry.name.clone(),
            quantity: *quantity,
            unit_price_minor: tier.unit_price_minor,
            line_total_minor,
        });
    }

    let mut bundles = book.bundles.iter().collect::<Vec<_>>();
    bundles.sort_by(|left, right| left.id.cmp(&right.id));
    let mut bundle_discounts = Vec::new();
    let mut total_discount_minor = 0_u64;
    for bundle in bundles {
        let occurrences = bundle
            .product_ids
            .iter()
            .map(|product_id| remaining.get(product_id).copied().unwrap_or_default())
            .min()
            .unwrap_or_default();
        if occurrences == 0 || bundle.discount_basis_points == 0 {
            continue;
        }

        let unit_bundle_total = bundle
            .product_ids
            .iter()
            .try_fold(0_u64, |total, product_id| {
                total.checked_add(prices.get(product_id).copied().unwrap_or_default())
            });
        let discount_minor = unit_bundle_total
            .and_then(|unit_total| unit_total.checked_mul(u64::from(occurrences)))
            .and_then(|total| discounted_amount(total, bundle.discount_basis_points))
            .ok_or_else(|| "Quote amount exceeds supported range".to_owned())?;
        total_discount_minor = total_discount_minor
            .checked_add(discount_minor)
            .ok_or_else(|| "Quote amount exceeds supported range".to_owned())?;
        for product_id in &bundle.product_ids {
            if let Some(remaining_quantity) = remaining.get_mut(product_id) {
                *remaining_quantity -= occurrences;
            }
        }
        bundle_discounts.push(AppliedBundle {
            bundle_id: bundle.id.clone(),
            bundle_name: bundle.name.clone(),
            occurrences,
            discount_minor,
        });
    }

    let total_minor = subtotal_minor
        .checked_sub(total_discount_minor)
        .ok_or_else(|| "Bundle discounts exceed the quote subtotal".to_owned())?;
    Ok(PriceQuote {
        price_book_id: book.id.clone(),
        currency: book.currency.clone(),
        lines,
        subtotal_minor,
        bundle_discounts,
        total_discount_minor,
        total_minor,
    })
}


#[cfg(test)]
mod tests {
    use super::*;

    fn tier(min: u32, price: u64) -> PriceTier {
        PriceTier { min_quantity: min, unit_price_minor: price }
    }

    fn entry(id: &str, name: &str, tiers: Vec<PriceTier>) -> PriceBookEntry {
        PriceBookEntry { product_id: id.into(), sku: id.to_uppercase(), name: name.into(), tiers }
    }

    fn sample_book() -> PriceBook {
        PriceBook {
            id: "book-1".into(),
            name: "Wholesale".into(),
            currency: "USD".into(),
            entries: vec![entry("a", "Alpha", vec![tier(1, 1_000), tier(5, 800)]), entry("b", "Beta", vec![tier(1, 500)]), entry("c", "Gamma", vec![tier(1, 200)])],
            bundles: vec![
                BundleDiscount { id: "z-last".into(), name: "Alpha + Beta".into(), product_ids: vec!["a".into(), "b".into()], discount_basis_points: 1_000 },
                BundleDiscount { id: "a-first".into(), name: "Alpha + Gamma".into(), product_ids: vec!["a".into(), "c".into()], discount_basis_points: 5_000 },
            ],
        }
    }

    fn request(book: &PriceBook) -> Input {
        Input { name: book.name.clone(), currency: book.currency.clone(), entries: book.entries.clone(), bundles: book.bundles.clone() }
    }

    #[test]
    fn quote_selects_quantity_tier_and_applies_overlapping_bundles_by_id() {
        let quantities = BTreeMap::from([("a".to_string(), 5), ("b".to_string(), 1), ("c".to_string(), 1)]);
        let quote = calculate_quote(&sample_book(), &quantities).unwrap();
        assert_eq!(quote.lines[0].unit_price_minor, 800);
        assert_eq!(quote.subtotal_minor, 4_700);
        assert_eq!(quote.bundle_discounts.len(), 2);
        assert_eq!((quote.bundle_discounts[0].bundle_id.as_str(), quote.bundle_discounts[0].discount_minor), ("a-first", 500));
        assert_eq!((quote.bundle_discounts[1].bundle_id.as_str(), quote.bundle_discounts[1].discount_minor), ("z-last", 130));
        assert_eq!(quote.total_minor, 4_070);
    }

    #[test]
    fn quote_rejects_unknown_and_zero_quantity_products() {
        assert_eq!(calculate_quote(&sample_book(), &BTreeMap::from([("missing".to_string(), 1)])).unwrap_err(), "Unknown product id: missing");
        assert_eq!(calculate_quote(&sample_book(), &BTreeMap::from([("a".to_string(), 0)])).unwrap_err(), "Quantity for product a must be positive");
        assert_eq!(calculate_quote(&sample_book(), &BTreeMap::new()).unwrap_err(), "A quote must contain at least one product quantity");
    }

    #[test]
    fn quote_discount_rounding_is_down_in_minor_units() {
        let mut book = sample_book();
        book.bundles = vec![BundleDiscount { id: "fractional".into(), name: "Small discount".into(), product_ids: vec!["b".into(), "c".into()], discount_basis_points: 3_333 }];
        let quote = calculate_quote(&book, &BTreeMap::from([("b".to_string(), 1), ("c".to_string(), 1)])).unwrap();
        assert_eq!(quote.total_discount_minor, 233);
        assert_eq!(quote.total_minor, 467);
    }

    #[test]
    fn creation_normalizes_currency_and_orders_entries_and_bundles() {
        let mut book = sample_book();
        book.entries.reverse();
        book.bundles.reverse();
        let mut input = request(&book);
        input.name = "  Wholesale  ".into();
        input.currency = " usd ".into();
        let created = validate_and_build(input).unwrap();
        assert_eq!((created.name.as_str(), created.currency.as_str()), ("Wholesale", "USD"));
        assert_eq!(created.entries[0].product_id, "a");
        assert_eq!(created.bundles[0].id, "a-first");
    }

    #[test]
    fn creation_rejects_tier_gaps_and_invalid_bundle_references() {
        let mut book = sample_book();
        book.entries[0].tiers[0].min_quantity = 2;
        assert_eq!(validate_and_build(request(&book)).unwrap_err(), "Product a must have a first price tier starting at quantity 1");
        let mut book = sample_book();
        book.bundles[0].product_ids = vec!["a".into(), "nope".into()];
        assert_eq!(validate_and_build(request(&book)).unwrap_err(), "Bundle z-last refers to unknown product nope");
        let mut book = sample_book();
        book.currency = "US".into();
        assert_eq!(validate_and_build(request(&book)).unwrap_err(), "Currency must be a three-letter code");
        let mut book = sample_book();
        book.entries[0].tiers = vec![tier(1, 10), tier(1, 9)];
        assert_eq!(validate_and_build(request(&book)).unwrap_err(), "Price tiers for product a must have strictly increasing minimum quantities");
    }
}
