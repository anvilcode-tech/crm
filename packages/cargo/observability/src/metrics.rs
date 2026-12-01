//! HTTP RED metrics (rate / errors / duration) for axum, recorded through the
//! global OTel meter — pushed by the periodic OTLP exporter, no scraping
//! endpoint needed.
//!
//! Attach after routing so the matched path (not the raw URL — keeps label
//! cardinality bounded) is available:
//!
//! ```no_run
//! # use axum::Router;
//! # fn wrap(router: Router) -> Router {
//! router.layer(axum::middleware::from_fn(track_http_metrics))
//! # }
//! ```

use std::sync::OnceLock;
use std::time::Instant;

use axum::extract::MatchedPath;
use axum::http::Request;
use axum::middleware::Next;
use axum::response::Response;
use opentelemetry::KeyValue;

/// Instruments are cached process-wide; built from the global meter (noop
/// when metrics are disabled — recording stays cheap).
struct HttpInstruments {
    request_count: opentelemetry::metrics::Counter<u64>,
    request_duration: opentelemetry::metrics::Histogram<f64>,
}

fn instruments() -> &'static HttpInstruments {
    static INSTRUMENTS: OnceLock<HttpInstruments> = OnceLock::new();
    INSTRUMENTS.get_or_init(|| {
        let meter = opentelemetry::global::meter(env!("CARGO_PKG_NAME"));
        HttpInstruments {
            request_count: meter
                .u64_counter("http.server.request.count")
                .with_unit("{request}")
                .with_description("Number of HTTP requests handled")
                .build(),
            request_duration: meter
                .f64_histogram("http.server.request.duration")
                .with_unit("s")
                .with_description("HTTP request handling duration")
                .build(),
        }
    })
}

/// axum middleware (use with [`axum::middleware::from_fn`]): counts every
/// request and records its duration, labeled with method, matched route and
/// response status.
pub async fn track_http_metrics(req: Request<axum::body::Body>, next: Next) -> Response {
    let start = Instant::now();
    // The request span (OtelAxumLayer, outside this middleware) declares an empty `trace_id` field: fill it, and every
    // log event written while the request is handled carries the id of its trace in the JSON log line.
    if let Some(trace_id) = tracing_opentelemetry_instrumentation_sdk::find_current_trace_id() {
        tracing::Span::current().record("trace_id", trace_id.as_str());
    }
    let method = req.method().as_str().to_owned();
    // only the path (never the query: tokens and emails travel there); goes to the log, not to a metric label
    let path = req.uri().path().to_owned();
    // Raw paths of unmatched requests (404s, static files behind a fallback)
    // must not become labels — infinite cardinality.
    let route = req
        .extensions()
        .get::<MatchedPath>()
        .map(|path| path.as_str().to_owned())
        .unwrap_or_else(|| "unmatched".to_owned());

    let response = next.run(req).await;

    let status = response.status();
    let elapsed = start.elapsed();
    log_failed_request(&method, &path, &route, status.as_u16(), elapsed);

    let labels = [
        KeyValue::new("http.request.method", method),
        KeyValue::new("http.route", route),
        KeyValue::new("http.response.status_code", i64::from(status.as_u16())),
    ];
    let instruments = instruments();
    instruments.request_count.add(1, &labels);
    instruments
        .request_duration
        .record(elapsed.as_secs_f64(), &labels);

    response
}

/// One log event per failed request, with target `http`: 5xx at ERROR, 404 at WARN (a page or an API route that does
/// not exist), the other 4xx at INFO (a 401 on an expired session is normal). In Grafana/Loki:
/// `{container="lab-crm-1"} | json | target="http"`.
fn log_failed_request(method: &str, path: &str, route: &str, status: u16, elapsed: std::time::Duration) {
    let duration_ms = elapsed.as_millis() as u64;
    match status {
        500..=599 => {
            tracing::error!(target: "http", method, path, route, status, duration_ms, "request failed")
        }
        404 => tracing::warn!(target: "http", method, path, route, status, duration_ms, "not found"),
        400..=499 => {
            tracing::info!(target: "http", method, path, route, status, duration_ms, "request rejected")
        }
        _ => {}
    }
}
