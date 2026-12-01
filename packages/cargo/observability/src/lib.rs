//! observability — shared telemetry bootstrap for all service-lab backends.
//!
//! One call in `main` sets up (explicit, env-driven, graceful when the
//! collector is absent):
//!
//! - **stdout logging** — `tracing_subscriber::fmt` with `EnvFilter`
//!   (`RUST_LOG`, default `info`). Docker captures it, Grafana Alloy ships it to
//!   Loki; no OTLP logs duplication. `LOG_FORMAT=json` writes one JSON object per
//!   event (what production uses: `| json` in Loki); colors only on a terminal.
//! - **trace ids in logs** — in JSON mode every line carries the request span with its
//!   `trace_id`; Grafana turns it into an "Open trace" link (Loki -> Tempo) and Tempo
//!   finds the logs of a trace the other way round.
//! - **panics** — a hook logs every panic as ONE event (target `panic`) with
//!   location, message and the full backtrace, so a stack trace is a single
//!   Loki line instead of dozens of unrelated ones. (Function names need a
//!   binary that keeps its symbols; the Dockerfiles strip only the debug info.)
//! - **failed requests** — [`track_http_metrics`] logs every 5xx (ERROR) and
//!   404 (WARN) with method, path, route, status and duration.
//! - **traces** — `tracing_opentelemetry` layer exporting OTLP/HTTP-protobuf
//!   (Tempo). Enabled only when `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` (or the
//!   generic `OTEL_EXPORTER_OTLP_ENDPOINT`) is set — locally nothing is
//!   exported, on prod it just works via env.
//! - **metrics** — a global `SdkMeterProvider` with a periodic OTLP exporter
//!   (Prometheus OTLP receiver). Enabled only when
//!   `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` (or generic) is set.
//! - **HTTP RED metrics** — [`track_http_metrics`]: request count + duration
//!   histogram per `method/route/status` (recorded via the global meter, noop
//!   when metrics are off).
//!
//! All exporter settings (endpoint, headers, timeout, compression,
//! temporality) are read from standard `OTEL_EXPORTER_OTLP_*` env vars by the
//! SDK — the crate adds no custom knobs for them.
//!
//! ```no_run
//! let guard = observability::init("my-service");
//! // ... build the axum router, then:
//! // let app = router
//! //     .layer(axum::middleware::from_fn(observability::track_http_metrics))
//! //     .layer(observability::OtelAxumLayer::default());
//! // axum::serve(listener, app).await?;
//! guard.shutdown(); // flush spans/metrics before exit
//! ```

pub use axum_tracing_opentelemetry::middleware::OtelAxumLayer;

mod metrics;
pub use metrics::track_http_metrics;

#[cfg(feature = "loco")]
pub mod loco;

use opentelemetry::trace::TracerProvider as _;
use opentelemetry_sdk::Resource;
use std::env;
use tracing_subscriber::util::SubscriberInitExt;

/// Keeps the telemetry providers alive; call [`Guard::shutdown`] on exit to
/// flush everything that is still batched.
#[must_use = "dropping the guard without shutdown() loses buffered telemetry"]
pub struct Guard {
    tracer_provider: Option<opentelemetry_sdk::trace::SdkTracerProvider>,
    meter_provider: Option<opentelemetry_sdk::metrics::SdkMeterProvider>,
}

impl Guard {
    /// Flush and shut down both pipelines. Blocking; call after the server
    /// stopped serving (not from async context).
    pub fn shutdown(self) {
        if let Some(provider) = &self.tracer_provider {
            if let Err(err) = provider.shutdown() {
                eprintln!("observability: tracer provider shutdown error: {err:?}");
            }
        }
        if let Some(provider) = &self.meter_provider {
            if let Err(err) = provider.shutdown() {
                eprintln!("observability: meter provider shutdown error: {err:?}");
            }
        }
    }
}

fn env_set(var: &str) -> bool {
    env::var_os(var).is_some_and(|v| !v.is_empty())
}

/// OTLP traces are exported only when an endpoint is explicitly configured;
/// without it the exporter would forever retry localhost:4318.
fn traces_enabled() -> bool {
    env_set("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT") || env_set("OTEL_EXPORTER_OTLP_ENDPOINT")
}

fn metrics_enabled() -> bool {
    env_set("OTEL_EXPORTER_OTLP_METRICS_ENDPOINT") || env_set("OTEL_EXPORTER_OTLP_ENDPOINT")
}

/// `service.name` + optional `deployment.environment.name` (from
/// `DEPLOYMENT_ENV`, our compose convention). `OTEL_SERVICE_NAME` /
/// `OTEL_RESOURCE_ATTRIBUTES` are honored too, but the explicit
/// `service_name` argument wins.
fn build_resource(service_name: &str) -> Resource {
    let mut builder = Resource::builder().with_service_name(service_name.to_owned());
    if let Ok(env_name) = env::var("DEPLOYMENT_ENV") {
        if !env_name.is_empty() {
            builder = builder.with_attribute(opentelemetry::KeyValue::new(
                "deployment.environment.name",
                env_name,
            ));
        }
    }
    builder.build()
}

/// Install the global tracing subscriber (+ optional OTLP pipelines).
///
/// Never panics: if an exporter fails to build (bad endpoint env etc.) the
/// app still starts with stdout-only logging.
pub fn init(service_name: &str) -> Guard {
    use opentelemetry::global;
    use opentelemetry_otlp::{MetricExporter, SpanExporter};
    use tracing_subscriber::layer::SubscriberExt as _;

    let env_filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"));

    let resource = build_resource(service_name);

    // W3C trace context: a `traceparent` header of the caller (traefik) becomes the parent of the request span, and
    // outgoing calls can pass it on
    global::set_text_map_propagator(opentelemetry_sdk::propagation::TraceContextPropagator::new());

    let mut guard = Guard {
        tracer_provider: None,
        meter_provider: None,
    };
    let mut tracer_layer = None;

    if traces_enabled() {
        match SpanExporter::builder().with_http().build() {
            Ok(exporter) => {
                let provider = opentelemetry_sdk::trace::SdkTracerProvider::builder()
                    .with_batch_exporter(exporter)
                    .with_resource(resource.clone())
                    .build();
                global::set_tracer_provider(provider.clone());
                let tracer = provider.tracer(service_name.to_owned());
                tracer_layer = Some(tracing_opentelemetry::layer().with_tracer(tracer));
                guard.tracer_provider = Some(provider);
            }
            Err(err) => eprintln!("observability: OTLP span exporter disabled ({err})"),
        }
    }

    if metrics_enabled() {
        match MetricExporter::builder().with_http().build() {
            Ok(exporter) => {
                let provider = opentelemetry_sdk::metrics::SdkMeterProvider::builder()
                    .with_periodic_exporter(exporter)
                    .with_resource(resource)
                    // SDK default histogram buckets are ms-oriented (0, 5, 10 …);
                    // our duration instrument is in seconds.
                    .with_view(|instrument| {
                        (instrument.name() == "http.server.request.duration").then(|| {
                            opentelemetry_sdk::metrics::Stream::builder()
                                .with_aggregation(
                                    opentelemetry_sdk::metrics::Aggregation::ExplicitBucketHistogram {
                                        boundaries: vec![
                                            0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5,
                                            5.0, 10.0,
                                        ],
                                        record_min_max: true,
                                    },
                                )
                                .build()
                                .expect("valid stream")
                        })
                    })
                    .build();
                global::set_meter_provider(provider.clone());
                guard.meter_provider = Some(provider);
            }
            Err(err) => eprintln!("observability: OTLP metric exporter disabled ({err})"),
        }
    }

    let json = env::var("LOG_FORMAT").is_ok_and(|v| v.eq_ignore_ascii_case("json"));
    // current_span + span_list: the line carries the request span (`trace_id`, route, status) and its parents
    let fmt_json = json.then(|| {
        tracing_subscriber::fmt::layer()
            .json()
            .with_current_span(true)
            .with_span_list(true)
    });
    let fmt_text = (!json).then(|| {
        tracing_subscriber::fmt::layer().with_ansi(std::io::IsTerminal::is_terminal(&std::io::stdout()))
    });
    tracing_subscriber::registry()
        .with(tracer_layer)
        .with(fmt_json)
        .with(fmt_text)
        .with(env_filter)
        .init();

    install_panic_hook();

    guard
}

/// Logs a panic as a single `tracing` event (target `panic`) with the backtrace; the default hook would print
/// the same over many stderr lines that a log shipper treats as unrelated entries.
fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        let backtrace = std::backtrace::Backtrace::force_capture();
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_default();
        let message = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_owned()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "panic with a non-string payload".to_owned()
        };
        let thread = std::thread::current();
        tracing::error!(
            target: "panic",
            location,
            thread = thread.name().unwrap_or("<unnamed>"),
            backtrace = %backtrace,
            "panic: {message}"
        );
    }));
}
