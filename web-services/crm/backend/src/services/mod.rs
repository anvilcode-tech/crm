//! The rules of the CRM, one module per area. The controllers only read the request and answer; everything the legacy service decided is decided here.
pub mod account;
pub mod accounts;
pub mod analytics;
pub mod automation;
pub mod contacts;
pub mod documents;
pub mod leads;
pub mod price_books;
pub mod products;
pub mod rate;
pub mod support;
pub mod tasks;
pub mod team_hub;
pub mod util;
pub mod viewer;
