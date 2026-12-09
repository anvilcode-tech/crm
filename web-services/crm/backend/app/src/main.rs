//! The AnvilCRM of this repository. Another build (with a third-party module) is the same few lines in its own crate.
#[cfg(feature = "lab-cast")]
mod lab_cast;

use anvilcrm_sdk::Module;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    #[allow(unused_mut)]
    let mut modules: Vec<Box<dyn Module>> = Vec::new();
    #[cfg(feature = "reports")]
    modules.push(Box::new(anvilcrm_reports::Reports));
    #[cfg(feature = "notes")]
    modules.push(Box::new(anvilcrm_notes::Notes));
    #[cfg(feature = "deals")]
    modules.push(Box::new(anvilcrm_deals::Deals));
    #[cfg(feature = "agency")]
    modules.push(Box::new(anvilcrm_agency::Agency));
    #[cfg(feature = "tasks")]
    modules.push(Box::new(anvilcrm_tasks::Tasks));
    #[cfg(feature = "invoices")]
    modules.push(Box::new(anvilcrm_invoices::Invoices));
    #[cfg(feature = "lab-cast")]
    modules.push(Box::new(lab_cast::LabCast));
    anvilcrm_server::run(modules).await
}
