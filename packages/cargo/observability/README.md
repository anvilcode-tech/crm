# observability

The shared telemetry of the loco backends (`web-services/*/backend`), ported from the observability crate of the 1.x apps. Loco itself only brings `tracing` and its own logger: there is no OpenTelemetry or metrics in loco, so this crate adds it.

```toml
observability = { path = "../../../packages/cargo/observability", features = ["loco"] }
```

```rust
// Hooks
fn init_logger(_ctx: &AppContext) -> Result<bool> { observability::loco::init_logger::<Self>() }
// Hooks::initializers
Box::new(observability::loco::ObservabilityInitializer)
```

What it does (all from the environment, nothing to configure in a config file):

- **logs** to stdout through `tracing_subscriber`: `RUST_LOG` (default `info`), `LOG_FORMAT=json` writes one JSON object per event (production and staging; alloy ships the container logs to Loki), the line carries the request span with its `trace_id`;
- **panics** are one event (target `panic`) with the backtrace, not dozens of stderr lines;
- **failed requests**: every 5xx is an ERROR and every 404 a WARN event (target `http`) with method, path, route, status and duration;
- **traces**: a span per request (the parent is the `traceparent` header of traefik), exported as OTLP/HTTP when `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` (or `OTEL_EXPORTER_OTLP_ENDPOINT`) is set - Tempo;
- **metrics**: `http.server.request.count` and `http.server.request.duration` (seconds) by method, route and status, pushed as OTLP when `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` is set - the OTLP receiver of Prometheus;
- `DEPLOYMENT_ENV` becomes the resource attribute `deployment.environment.name` (`prod`, `stage`, `infra`).

Without the endpoints nothing is exported (development). The compose templates of `bootstrap/` set the variables; see `bootstrap/OBSERVABILITY.md` for the dashboards.
