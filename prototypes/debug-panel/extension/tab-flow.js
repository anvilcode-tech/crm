/**
 * Flow: the user flow as one stream. A user action (a click, a submit, a page change) and
 * everything it caused, from the browser through the HTTP request, the server handler, the
 * database queries and the mail, as one trace. Open a trace to see its steps; the right side
 * draws it as a sequence diagram and shows the selected step in detail.
 */
(() => {
  const { h, el, S } = L;
  const F = { open: new Set(), selTrace: null, selEvent: null, layers: new Set(["browser", "http", "server", "db", "mail"]), q: "", errorsOnly: false, typing: false, follow: true };

  // --- svg helper (shared with the map) --------------------------------------------------------
  const NS = "http://www.w3.org/2000/svg";
  L.svg = (tag, attrs = {}, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
    for (const k of kids.flat()) if (k != null) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return e;
  };

  const root = L.$("#tab-flow");
  const bar = el("div", "toolbar");
  const rows = el("div", "rows");
  const left = el("div", "pane");
  left.style.width = "52%";
  left.append(rows);
  const right = el("div", "pane");
  right.style.flex = "1";
  const seqBox = el("div", "seq");
  const detailBox = el("div", "detail-pane");
  right.append(seqBox, detailBox);
  const cols = el("div", "cols");
  cols.append(left, L.divider(left, { min: 280, max: 1000, key: "flow" }), right);
  root.append(bar, cols);

  rows.addEventListener("scroll", () => {
    F.follow = rows.scrollTop + rows.clientHeight >= rows.scrollHeight - 24;
  });

  const matches = (t) => {
    if (!F.q) return true;
    const q = F.q.toLowerCase();
    return t.events.some((e) => (e.name + " " + (e.node || "") + " " + L.short(e.data, 400)).toLowerCase().includes(q));
  };
  const visibleTraces = () =>
    L.traces().filter((t) => {
      if (t.root.kind === "seam") return true;
      if (!F.typing && t.events.length === 1 && (t.root.kind === "input" || t.root.kind === "focus")) return false;
      if (F.errorsOnly && !t.error && !t.warn) return false;
      return matches(t);
    });

  const count = h("span.dim");
  function renderBar() {
    L.clear(bar);
    bar.append(
      h("div.chip-group", ["browser", "http", "server", "db", "mail"].map((l) => h("button.chip.layer-" + l + (F.layers.has(l) ? ".active" : ""), { onclick: () => (F.layers.has(l) ? F.layers.delete(l) : F.layers.add(l), renderBar(), render()) }, l))),
      h("input.filter", { placeholder: "Filter (text in any event)", value: F.q, oninput: (e) => ((F.q = e.target.value), renderRows()) }),
      h("label.chk", h("input", { type: "checkbox", checked: F.errorsOnly, onchange: (e) => ((F.errorsOnly = e.target.checked), renderRows()) }), "errors only"),
      h("label.chk", h("input", { type: "checkbox", checked: F.typing, onchange: (e) => ((F.typing = e.target.checked), renderRows()) }), "typing"),
      h("span.grow"),
      count,
    );
  }

  function eventRow(e, child) {
    const sel = F.selEvent === e.id;
    const dur = e.dur;
    const row = h("div.row.child.l-" + e.layer + (sel ? ".sel" : "") + (e.status === "error" || e.status >= 500 ? ".err" : ""), {
      onclick: (ev) => {
        ev.stopPropagation();
        F.selEvent = e.id;
        renderRows();
        renderRight();
      },
    });
    row.append(h("span.t", L.fmtTime(e.t)), L.layerTag(e.layer), h("span.sum", e.name + (e.node ? "" : "")), e.node ? h("span.node", L.nodeLabel(e.node)) : null, e.status != null && e.layer !== "browser" ? h("span.badge." + L.statusClass(e.status), String(e.status)) : null, h("span.num" + (dur > 400 ? ".slow" : ""), dur != null ? L.fmtDur(dur) : ""));
    return row;
  }

  function traceRow(t) {
    if (t.root.kind === "seam") return h("div.row.seam", t.root.name);
    const many = t.events.length > 1;
    const open = F.open.has(t.key);
    const row = h("div.row" + (F.selTrace === t.key ? ".sel" : "") + (t.error ? ".err" : ""), {
      onclick: () => {
        F.selTrace = t.key;
        F.selEvent = null;
        if (many) open ? F.open.delete(t.key) : F.open.add(t.key);
        renderRows();
        renderRight();
      },
    });
    const pills = h("span.pills", Object.entries(t.layers).filter(([l]) => l !== "browser").map(([l, n]) => h("span.pill.layer-" + l, `${l} ${n}`)));
    row.append(h("span.arrow", many ? (open ? "▾" : "▸") : ""), h("span.t", L.fmtTime(t.t)), L.layerTag(t.root.layer), h("span.sum", t.root.name), many ? pills : null, many ? h("span.num" + (t.dur > 600 ? ".slow" : ""), L.fmtDur(Math.round(t.dur))) : null);
    return row;
  }

  function renderRows() {
    const keep = rows.scrollTop;
    L.clear(rows);
    const list = visibleTraces().slice(-500);
    if (!list.length) rows.append(h("div.empty-tab", S.connected ? h("span", "Nothing recorded yet. Use the app: ", h("b", "every click and request shows up here"), ".") : "Waiting for the page…"));
    for (const t of list) {
      rows.append(traceRow(t));
      if (F.open.has(t.key) && t.events.length > 1) for (const e of t.events) if (F.layers.has(e.layer)) rows.append(eventRow(e, true));
    }
    if (F.follow) rows.scrollTop = rows.scrollHeight;
    else rows.scrollTop = keep;
  }

  function renderRight() {
    L.clear(seqBox);
    L.clear(detailBox);
    const t = L.traces().find((x) => x.key === F.selTrace);
    if (!t || t.root.kind === "seam") {
      seqBox.append(h("div.empty-tab", "Pick a step on the left to see it as a sequence diagram."));
      return;
    }
    seqBox.append(L.sequence(t, F.selEvent, (id) => ((F.selEvent = id), renderRows(), renderRight())));
    const e = F.selEvent && L.eventById(F.selEvent);
    if (e) detailBox.append(L.eventDetail(e));
    else detailBox.append(h("div.empty-tab", "Click a row or an arrow for the details (queries show their SQL and result)."));
  }

  // --- the sequence diagram of one trace ---------------------------------------------------------------------
  L.sequence = (trace, selId, onPick) => {
    const evs = trace.events;
    const routeOf = {};
    for (const e of evs) if (e.layer === "server" && e.kind === "route") routeOf[e.reqId] = e.node || "route." + e.name;
    const parts = new Map();
    const COL = { browser: 0, route: 1, db: 2, mail: 3 };
    const add = (id, col) => {
      if (!parts.has(id)) parts.set(id, { id, col, i: parts.size });
      return parts.get(id);
    };
    const msgs = [];
    let order = 0;
    const m = (o) => msgs.push({ ...o, order: order++ });
    for (const e of evs) {
      const [t0, t1] = L.span(e);
      if (e.layer === "browser") {
        if (e.kind === "seam") continue;
        const a = add(e.node || "Browser", COL.browser);
        m({ key: t0, self: a.id, label: e.name, ev: e, note: true });
      } else if (e.layer === "http") {
        const a = add(e.node || "Browser", COL.browser);
        const to = add(routeOf[e.reqId] || e.name, COL.route);
        m({ key: t0, from: a.id, to: to.id, label: e.name, ev: e, layer: "http" });
        m({ key: t1 + 0.4, from: to.id, to: a.id, label: `${e.status} · ${L.fmtDur(e.dur)}`, ev: e, ret: true, status: e.status, layer: "http" });
      } else if (e.layer === "server" && e.kind === "step") {
        const r = add(routeOf[e.reqId] || "server", COL.route);
        m({ key: t0, self: r.id, label: e.name + (e.dur ? ` · ${L.fmtDur(e.dur)}` : ""), ev: e, note: true });
      } else if (e.layer === "db" || e.layer === "mail") {
        const from = add(e.from || routeOf[e.reqId] || "server", COL.route);
        const to = add(e.node || e.layer, e.layer === "db" ? COL.db : COL.mail);
        const label = e.layer === "db" ? (e.data && e.data.query ? e.data.query.replace(/\s+/g, " ") : e.name) : e.name;
        m({ key: t0, from: from.id, to: to.id, label, ev: e, layer: e.layer });
        m({ key: t1 + 0.2, from: to.id, to: from.id, label: e.layer === "db" ? (e.status === "error" ? "error" : `${(e.data && e.data.rowCount) ?? 0} row(s)`) : String(e.status), ev: e, ret: true, status: e.status, layer: e.layer });
      }
    }
    msgs.sort((a, b) => a.key - b.key || a.order - b.order);
    const list = [...parts.values()].sort((a, b) => a.col - b.col || a.i - b.i);
    list.forEach((p, i) => (p.x = 20 + i * 156 + 78));
    const px = Object.fromEntries(list.map((p) => [p.id, p.x]));
    const W = Math.max(320, 40 + list.length * 156);
    const ROW = 24;
    const H = 52 + msgs.length * ROW + 16;
    const svg = L.svg("svg", { width: W, height: H });
    svg.append(L.svg("defs", {}, ...["ok", "bad", "plain"].map((c) => L.svg("marker", { id: "arr-" + c, viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, L.svg("path", { d: "M0,0 L8,4 L0,8 z", fill: c === "bad" ? "#f44747" : c === "ok" ? "#4ec9b0" : "#808080" })))));
    const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
    for (const p of list) {
      svg.append(L.svg("line", { class: "life", x1: p.x, x2: p.x, y1: 34, y2: H - 6 }));
      const g = L.svg("g", { class: "part" }, L.svg("rect", { x: p.x - 70, y: 6, width: 140, height: 26, rx: 3 }), L.svg("text", { x: p.x, y: 23, "text-anchor": "middle" }, trunc(L.nodeLabel(p.id), 22)));
      svg.append(g);
    }
    msgs.forEach((x, i) => {
      const y = 52 + i * ROW;
      const sel = selId && x.ev.id === selId;
      const g = L.svg("g", { class: "msg" + (sel ? " sel" : ""), onclick: null });
      g.addEventListener("click", () => onPick(x.ev.id));
      if (x.self) {
        const cx = px[x.self];
        const label = trunc(x.label, 34);
        g.append(L.svg("g", { class: "note" }, L.svg("rect", { x: cx + 4, y: y - 11, width: Math.min(260, label.length * 6.4 + 12), height: 18, rx: 3 }), L.svg("text", { x: cx + 10, y: y + 2, class: "lbl" }, label)));
      } else {
        const x1 = px[x.from];
        const x2 = px[x.to];
        const bad = x.ret && L.statusClass(x.status) === "bad";
        const color = bad ? "#f44747" : x.ret ? "#808080" : x.layer && L.LAYER[x.layer] ? L.LAYER[x.layer].color : "#808080";
        const dx = x2 > x1 ? -3 : 3;
        g.append(
          L.svg("line", { class: "ln" + (x.ret ? " ret" : ""), x1, x2: x2 + dx, y1: y, y2: y, stroke: color, "stroke-width": 1.5, "marker-end": `url(#arr-${bad ? "bad" : x.ret ? "plain" : "ok"})` }),
          L.svg("text", { class: "lbl", x: (x1 + x2) / 2, y: y - 4, "text-anchor": "middle", fill: color }, trunc(x.label, Math.max(12, Math.floor(Math.abs(x2 - x1) / 6.2)))),
          L.svg("rect", { x: Math.min(x1, x2), y: y - 12, width: Math.abs(x2 - x1), height: 16, fill: "transparent" }),
        );
      }
      svg.append(g);
    });
    return svg;
  };

  function render() {
    count.textContent = `${S.events.length} events`;
    renderRows();
    const [sl, st] = [seqBox.scrollLeft, seqBox.scrollTop];
    renderRight();
    seqBox.scrollLeft = sl;
    seqBox.scrollTop = st;
  }
  let queued = false;
  L.tabs.flow = {
    render() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        render();
      });
    },
  };
  L.flowSelect = (key) => {
    F.selTrace = key;
    F.open.add(key);
  };
  renderBar();
  render();
})();
