/**
 * HTTP: the requests of the app, like a network panel, but through all the layers: what the browser
 * sent, which handler ran, which queries it made and what the database answered, which mail it sent,
 * and what came back. The rules section is the latency simulator: slow a route down or make it fail.
 */
(() => {
  const { h, el, S } = L;
  const H = { sel: null, q: "", method: "all", failed: false, rulesOpen: false, rules: [], dbDelay: 3, follow: true };

  const root = L.$("#tab-http");
  const bar = el("div", "toolbar");
  const rulesBox = el("div", "rules");
  const rows = el("div", "rows");
  const left = el("div", "pane");
  left.style.width = "50%";
  left.append(bar, rulesBox, rows);
  const detail = el("div", "pane detail-pane");
  const cols = el("div", "cols");
  cols.append(left, L.divider(left, { min: 280, max: 1000, key: "http" }), detail);
  root.append(cols);
  rows.addEventListener("scroll", () => (H.follow = rows.scrollTop + rows.clientHeight >= rows.scrollHeight - 24));

  const requests = () =>
    S.events.filter((e) => e.layer === "http" && e.kind === "request").filter((e) => {
      if (H.method !== "all" && e.data.method !== H.method) return false;
      if (H.failed && !(e.status === 0 || e.status === "error" || e.status >= 400)) return false;
      return !H.q || (e.data.url + " " + e.data.request + " " + e.data.response).toLowerCase().includes(H.q.toLowerCase());
    });

  function renderBar() {
    L.clear(bar);
    bar.append(
      L.chips([["all", "all"], ["GET", "GET"], ["POST", "POST"], ["PATCH", "PATCH"]], H.method, (v) => ((H.method = v), renderBar(), renderRows())),
      h("input.filter", { placeholder: "Filter url or body", value: H.q, oninput: (e) => ((H.q = e.target.value), renderRows()) }),
      h("label.chk", h("input", { type: "checkbox", checked: H.failed, onchange: (e) => ((H.failed = e.target.checked), renderRows()) }), "failed only"),
      h("span.grow"),
      h("button" + (H.rulesOpen ? ".primary" : ""), { onclick: () => ((H.rulesOpen = !H.rulesOpen), loadRules()) }, `rules${H.rules.filter((r) => r.enabled).length ? " (" + H.rules.filter((r) => r.enabled).length + ")" : ""}`),
    );
  }

  async function loadRules() {
    if (S.connected && S.host) {
      try {
        H.rules = await L.call("rules");
        H.dbDelay = (await L.call("dbDelay")).ms;
      } catch {
        /* no host */
      }
    }
    renderBar();
    renderRules();
  }

  function renderRules() {
    L.clear(rulesBox);
    rulesBox.style.display = H.rulesOpen ? "" : "none";
    if (!H.rulesOpen) return;
    const patch = (r, p) => L.call("patchRule", { id: r.id, patch: p }).then((x) => (Object.assign(r, x), renderBar()));
    rulesBox.append(h("div.dim", { style: "margin-bottom:4px" }, "Network rules (the latency simulator). A route pattern is METHOD /path with * as a wildcard."));
    for (const r of H.rules)
      rulesBox.append(
        h("div.rule", h("input", { type: "checkbox", checked: r.enabled, onchange: (e) => patch(r, { enabled: e.target.checked }) }), h("input", { type: "text", value: r.match, onchange: (e) => patch(r, { match: e.target.value }) }), "delay", h("input", { type: "number", value: r.delayMs, min: 0, step: 100, onchange: (e) => patch(r, { delayMs: Number(e.target.value) }) }), "ms · fail with", h("input", { type: "number", value: r.failStatus, min: 0, max: 599, onchange: (e) => patch(r, { failStatus: Number(e.target.value) }) }), "(0 = no)", h("button.small.danger", { onclick: () => L.call("removeRule", { id: r.id }).then(loadRules) }, "×")),
      );
    rulesBox.append(
      h("div.rule", h("button.small", { onclick: () => L.call("addRule", {}).then(loadRules) }, "+ rule"), h("button.small", { onclick: () => L.call("addRule", { match: "POST /api/auth/*", delayMs: 1500, failStatus: 0 }).then(loadRules) }, "+ slow login/register"), h("button.small", { onclick: () => L.call("addRule", { match: "GET /api/projects*", delayMs: 0, failStatus: 500 }).then(loadRules) }, "+ break the project list"), h("span.grow"), "database latency", h("input", { type: "number", value: H.dbDelay, min: 0, step: 5, onchange: (e) => L.call("setDbDelay", { ms: Number(e.target.value) }).then((r) => (H.dbDelay = r.ms)) }), "ms per query"),
    );
  }

  function renderRows() {
    const keep = rows.scrollTop;
    L.clear(rows);
    const list = requests();
    rows.append(h("div.row.head", h("span.method", "method"), h("span.sum", "request"), h("span.num", "status"), h("span.num", "time")));
    if (!list.length) rows.append(h("div.empty-tab", S.connected ? "No API requests yet." : "Waiting for the page…"));
    for (const e of list.slice(-400)) {
      const d = e.data;
      rows.append(
        h("div.row" + (H.sel === e.id ? ".sel" : ""), { onclick: () => ((H.sel = e.id), renderRows(), renderDetail()) }, h("span.method.m-" + d.method, d.method), h("span.sum", d.url), h("span.badge." + L.statusClass(e.status), e.status === "error" ? "ERR" : String(e.status)), h("span.num" + (e.dur > 500 ? ".slow" : ""), L.fmtDur(e.dur))),
      );
    }
    rows.scrollTop = H.follow ? rows.scrollHeight : keep;
  }

  /** the layers of one request on a shared time axis: browser fetch, server handler, queries, mail */
  function waterfall(req) {
    const inReq = S.events.filter((e) => e.reqId === req.reqId);
    const t0 = req.t;
    const total = Math.max(req.dur, 1);
    const wf = h("div.wf");
    const item = (label, layer, ev, depth = 0) => {
      const [a, b] = L.span(ev);
      const left = Math.max(0, ((a - t0) / total) * 100);
      const width = Math.min(100 - left, Math.max(0.8, ((b - a) / total) * 100));
      const bar = h("div.wf-bar");
      bar.style.cssText = `left:${left}%;width:${width}%;background:${L.LAYER[layer].color}`;
      return h("div.wf-row", { onclick: () => showEvent(ev) }, h("span.wf-label", { style: `padding-left:${depth * 14}px`, title: label }, label), h("span.wf-track", bar), h("span.wf-dur", L.fmtDur(ev.dur)));
    };
    wf.append(item("browser → " + req.name, "http", req));
    for (const e of inReq.filter((x) => x.layer === "server" && x.kind === "route")) wf.append(item("server: " + e.name, "server", e, 1));
    for (const e of inReq.filter((x) => x.layer === "server" && x.kind === "step").sort(L.cmpEvents)) wf.append(item("step: " + e.name, "server", e, 2));
    for (const e of inReq.filter((x) => x.layer === "db").sort(L.cmpEvents)) wf.append(item((e.data.query || e.name).replace(/\s+/g, " "), "db", e, 2));
    for (const e of inReq.filter((x) => x.layer === "mail")) wf.append(item("mail: " + e.name + " → " + (e.data.to || ""), "mail", e, 2));
    return wf;
  }

  let extra = null;
  function showEvent(ev) {
    extra = ev.id;
    renderDetail();
  }

  function renderDetail() {
    L.clear(detail);
    const e = S.events.find((x) => x.id === H.sel);
    if (!e) return detail.append(h("div.empty-tab", "Pick a request to see it through every layer."));
    const d = e.data;
    const route = S.events.find((x) => x.reqId === e.reqId && x.layer === "server" && x.kind === "route");
    const parse = (s) => {
      try {
        return JSON.parse(s);
      } catch {
        return s || null;
      }
    };
    const sub = extra && S.events.find((x) => x.id === extra && x.reqId === e.reqId && x.id !== e.id);
    detail.append(
      h("div.detail", h("div.d-head", h("span.method.m-" + d.method, d.method), h("b", d.url), h("span.badge." + L.statusClass(e.status), String(e.status))), h("div.d-meta", h("span", L.fmtTime(e.t)), h("span", L.fmtDur(e.dur)), e.node ? h("span", ["from ", h("span.node", e.node)]) : null, route && route.node ? h("span", ["handled by ", h("span.node", route.node)]) : null, e.cause ? h("span.cause", "caused by " + (L.eventById(e.cause) || { name: e.cause }).name) : null), route && route.data && route.data.injected ? h("div.alert", `Answered by a network rule (${route.data.injected}), not by the handler.`) : null, h("div.d-section", "layers"), waterfall(e), sub ? h("div", h("div.d-section", "selected layer"), L.eventDetail(sub)) : null, h("div.d-section", "request"), L.viewer({ query: d.query, body: parse(d.request) }, { open: 2 }), h("div.d-section", "response"), L.viewer(parse(d.response), { open: 2 }), h("div.d-tools", h("button.small", { onclick: () => L.copy(curl(e), "curl copied") }, "copy as curl"), " ", h("button.small", { onclick: () => L.copy(JSON.stringify(e, null, 2), "event copied") }, "copy JSON"))),
    );
  }

  const curl = (e) => `curl -X ${e.data.method} '${S.url ? new URL(S.url).origin : ""}${e.data.url}'${e.data.request ? ` -H 'content-type: application/json' -d '${e.data.request}'` : ""}`;

  L.tabs.http = {
    render() {
      renderRows();
      if (!H.sel) renderDetail();
    },
    reset() {},
  };
  renderBar();
  renderRules();
  renderRows();
  renderDetail();
})();
