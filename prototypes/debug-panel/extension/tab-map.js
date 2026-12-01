/**
 * Map: the spec of the app as a live diagram. The nodes and edges are declared in the app's spec
 * (screens, components, routes, tables, mail); the panel lays the spec out and lights up what
 * really happens while you use the app:
 *   - blue node / edge   it was exercised (with a counter),
 *   - dim                in the spec, never seen at runtime (coverage),
 *   - red dashed edge    seen at runtime but missing in the spec (drift),
 *   - scenarios          the user scenarios of the spec as checklists that tick off while you do them.
 * The same spec exports to Mermaid and to a Playwright journey skeleton.
 */
(() => {
  const { h, el, S } = L;
  const COLS = [
    { id: "screen", label: "Screens", match: (n) => n.kind === "screen" },
    { id: "component", label: "Components", match: (n) => n.kind === "component" },
    { id: "api", label: "API", match: (n) => n.layer === "api" },
    { id: "data", label: "Data", match: (n) => n.layer === "data" },
    { id: "external", label: "External", match: (n) => n.layer === "external" },
  ];
  const BW = 156;
  const BH = 26;
  const GAP = 10;
  const CW = BW + 64;
  const M = { sel: null, scenario: null, since: {}, codeRoutes: null, flashT: 0 };

  const root = L.$("#tab-map");
  const wrap = el("div", "map-wrap");
  const side = el("div", "pane detail-pane");
  side.style.width = "340px";
  side.style.flex = "none";
  const cols = el("div", "cols");
  cols.append(wrap, L.divider(side, { min: 260, max: 640, key: "map", invert: true }), side);
  root.append(cols);

  const key = (a, b) => a + "→" + b;
  const isStruct = (spec, e) => {
    const to = spec.nodes.find((n) => n.id === e.to);
    return !!to && to.layer === "frontend";
  };

  /** what really happened: node hits, observed edges, nodes/edges unknown to the spec */
  function observe(spec) {
    const ids = new Set(spec.nodes.map((n) => n.id));
    const hits = new Map();
    const last = new Map();
    const edges = new Map();
    const routeOf = {};
    for (const e of S.events) if (e.layer === "server" && e.kind === "route" && e.node) routeOf[e.reqId] = e.node;
    const hit = (id, e) => {
      if (!id) return;
      hits.set(id, (hits.get(id) || 0) + 1);
      last.set(id, e);
    };
    const edge = (a, b) => {
      if (!a || !b) return;
      const k = key(a, b);
      edges.set(k, (edges.get(k) || 0) + 1);
    };
    for (const e of S.events) {
      if (e.layer === "http") {
        hit(e.node, e);
        edge(e.node, routeOf[e.reqId]);
      } else if (e.layer === "server" && e.kind === "route") hit(e.node, e);
      else if (e.layer === "db" || e.layer === "mail") {
        hit(e.node, e);
        edge(e.from || routeOf[e.reqId], e.node);
      } else if (e.layer === "browser") hit(e.node, e);
    }
    const unknownNodes = [...hits.keys()].filter((id) => !ids.has(id));
    const specEdges = new Set(spec.edges.map((e) => key(e.from, e.to)));
    const drift = [...edges.keys()].filter((k) => !specEdges.has(k));
    return { hits, last, edges, unknownNodes, drift };
  }

  function layout(spec) {
    const pos = new Map();
    let maxY = 0;
    COLS.forEach((c, ci) => {
      const nodes = spec.nodes.filter((n) => COLS.find((x) => x.match(n)) === c);
      nodes.forEach((n, i) => {
        const y = 40 + i * (BH + GAP);
        pos.set(n.id, { x: 20 + ci * CW, y, node: n });
        maxY = Math.max(maxY, y + BH);
      });
    });
    return { pos, w: 40 + COLS.length * CW - 64, h: maxY + 24 };
  }

  const curve = (a, b) => {
    const x1 = a.x + BW;
    const y1 = a.y + BH / 2;
    const x2 = b.x;
    const y2 = b.y + BH / 2;
    if (b.x <= a.x) {
      // backwards or same column: loop around on the left side
      const dx = 40;
      return `M${a.x},${y1} C${a.x - dx},${y1} ${b.x - dx},${y2} ${b.x},${y2}`;
    }
    const mx = (x1 + x2) / 2;
    return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
  };

  // --- scenarios --------------------------------------------------------------------------------------
  function progress(sc) {
    const since = M.since[sc.id] || 0;
    let i = 0;
    const done = [];
    for (const e of [...S.events].sort(L.cmpEvents)) {
      if (i >= sc.steps.length) break;
      if (e.t < since) continue;
      const st = sc.steps[i].match;
      if (e.node !== st.node) continue;
      if (st.kind && e.kind !== st.kind) continue;
      if (st.status != null && e.status !== st.status) continue;
      if (st.name && !new RegExp(st.name).test(e.name)) continue;
      done.push(e);
      i++;
    }
    return done;
  }

  const slug = (s) => s.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "");
  function mermaid(spec) {
    const out = ["flowchart LR"];
    for (const c of COLS) {
      const ns = spec.nodes.filter((n) => COLS.find((x) => x.match(n)) === c);
      if (!ns.length) continue;
      out.push(`  subgraph ${c.id}["${c.label}"]`);
      for (const n of ns) out.push(`    ${slug(n.id)}["${n.label.replace(/"/g, "'")}"]`);
      out.push("  end");
    }
    for (const e of spec.edges) out.push(`  ${slug(e.from)} -->${e.label ? `|${e.label}|` : ""} ${slug(e.to)}`);
    return out.join("\n");
  }
  function journey(sc) {
    return [`import { test } from "@playwright/test";`, ``, `test(${JSON.stringify(sc.name)}, async ({ page }) => {`, ...sc.steps.map((s) => `  await test.step(${JSON.stringify(s.label)}, async () => {\n    // expect: ${s.match.node}${s.match.status != null ? " " + s.match.status : ""}\n  });`), `});`].join("\n");
  }

  // --- drawing ----------------------------------------------------------------------------------------------
  function drawMap(spec, o) {
    const { pos, w, h: H } = layout(spec);
    const svg = L.svg("svg", { width: Math.max(w, 600), height: H });
    COLS.forEach((c, ci) => svg.append(L.svg("text", { class: "m-col", x: 20 + ci * CW, y: 22 }, c.label)));
    const sel = M.sel;
    const related = new Set();
    if (sel) {
      related.add(sel);
      for (const e of spec.edges) if (e.from === sel || e.to === sel) (related.add(e.from), related.add(e.to));
      for (const k of o.drift) {
        const [a, b] = k.split("→");
        if (a === sel || b === sel) (related.add(a), related.add(b));
      }
    }
    const drawEdge = (a, b, cls, title) => {
      const p = L.svg("path", { class: "m-edge " + cls + (sel && !(a === sel || b === sel) ? " dim" : ""), d: curve(pos.get(a), pos.get(b)) });
      if (title) p.append(L.svg("title", {}, title));
      svg.append(p);
    };
    for (const e of spec.edges) {
      const seen = o.edges.get(key(e.from, e.to)) || 0;
      drawEdge(e.from, e.to, isStruct(spec, e) ? "struct" : seen ? "seen" : "", `${e.from} → ${e.to}${e.label ? " (" + e.label + ")" : ""}${seen ? " · seen " + seen + "×" : ""}`);
    }
    for (const k of o.drift) {
      const [a, b] = k.split("→");
      if (pos.has(a) && pos.has(b)) drawEdge(a, b, "drift", `NOT IN THE SPEC: ${a} → ${b} (${o.edges.get(k)}×)`);
    }
    const now = Date.now();
    let flash = false;
    for (const [id, p] of pos) {
      const n = p.node;
      const c = o.hits.get(id) || 0;
      const lastEv = o.last.get(id);
      const hot = lastEv && now - lastEv.t < 1200;
      flash = flash || hot;
      const cls = ["m-node", c ? "hit" : "cold", sel === id ? "sel" : "", hot ? "flash" : "", lastEv && (lastEv.status === "error" || lastEv.status >= 500) ? "bad" : "", sel && !related.has(id) ? "faded" : ""].filter(Boolean).join(" ");
      const g = L.svg("g", { class: cls, transform: `translate(${p.x},${p.y})`, opacity: sel && !related.has(id) ? 0.35 : 1 });
      g.addEventListener("click", () => ((M.sel = M.sel === id ? null : id), render()));
      g.append(L.svg("rect", { width: BW, height: BH, rx: 4 }), L.svg("text", { x: 8, y: 17 }, n.label.length > 22 ? n.label.slice(0, 21) + "…" : n.label), c ? L.svg("text", { class: "cnt", x: BW - 6, y: 17, "text-anchor": "end" }, c) : null, L.svg("title", {}, `${n.id}\n${n.doc}`));
      svg.append(g);
    }
    if (flash) {
      clearTimeout(M.flashT);
      M.flashT = setTimeout(render, 1300);
    }
    return svg;
  }

  // --- the side panel ------------------------------------------------------------------------------------------------
  function drawSide(spec, o) {
    L.clear(side);
    const dynamic = spec.edges.filter((e) => !isStruct(spec, e));
    const seenEdges = dynamic.filter((e) => o.edges.has(key(e.from, e.to))).length;
    const hitNodes = spec.nodes.filter((n) => o.hits.has(n.id)).length;
    side.append(h("div.sec", h("span", "coverage"), h("span.grow"), h("button.small", { onclick: () => L.copy(mermaid(spec), "Mermaid copied") }, "Mermaid"), h("button.small", { onclick: () => L.copy(JSON.stringify(spec, null, 2), "spec JSON copied") }, "JSON")), h("div.cov", h("span", [h("b", `${hitNodes}/${spec.nodes.length}`), " nodes used"]), h("span", [h("b", `${seenEdges}/${dynamic.length}`), " calls seen"])));
    const bar = h("div.prog", h("div"));
    bar.firstChild.style.width = Math.round((seenEdges / Math.max(1, dynamic.length)) * 100) + "%";
    side.append(bar);

    // the selected node
    const n = M.sel && spec.nodes.find((x) => x.id === M.sel);
    if (n) {
      const uses = spec.edges.filter((e) => e.from === n.id).map((e) => e.to);
      const usedBy = spec.edges.filter((e) => e.to === n.id).map((e) => e.from);
      const link = (id) => h("div.step", h("span.mark", "→"), h("a.node", { href: "#", onclick: (ev) => (ev.preventDefault(), (M.sel = id), render()) }, id));
      const evs = S.events.filter((e) => e.node === n.id).slice(-6).reverse();
      side.append(
        h("div.sec", "selected"),
        h("div.detail", h("div.d-head", h("b", n.label), h("span.pill", n.kind)), h("div.d-meta", h("span.node", n.id), h("span", `${o.hits.get(n.id) || 0}× seen`)), h("div", n.doc), n.path ? h("div.dim", "URL " + n.path) : null),
        uses.length ? h("div.sec", "uses") : null,
        ...uses.map(link),
        usedBy.length ? h("div.sec", "used by") : null,
        ...usedBy.map(link),
        evs.length ? h("div.sec", "last events") : null,
        ...evs.map((e) => h("div.row", { onclick: () => openInFlow(e) }, h("span.t", L.fmtTime(e.t)), h("span.sum", e.name), e.status != null && e.layer !== "browser" ? h("span.badge." + L.statusClass(e.status), String(e.status)) : null)),
      );
    }

    // the scenarios
    side.append(h("div.sec", "scenarios"));
    for (const sc of spec.scenarios) {
      const done = progress(sc);
      const open = M.scenario === sc.id;
      side.append(h("div.row", { onclick: () => ((M.scenario = open ? null : sc.id), render()) }, h("span.arrow", open ? "▾" : "▸"), h("span.sum", sc.name), h("span.num", `${done.length}/${sc.steps.length}`)));
      const p = h("div.prog", h("div"));
      p.firstChild.style.width = Math.round((done.length / sc.steps.length) * 100) + "%";
      side.append(p);
      if (open) {
        side.append(h("div.dim", { style: "padding:2px 10px 6px" }, sc.doc));
        sc.steps.forEach((s, i) => side.append(h("div.step" + (i < done.length ? ".done" : i === done.length ? ".next" : ""), { style: "cursor:pointer", onclick: () => ((M.sel = s.match.node), render()) }, h("span.mark", i < done.length ? "✓" : i === done.length ? "▶" : "○"), h("span", s.label))));
        side.append(h("div", { style: "padding:4px 10px" }, h("button.small", { onclick: () => ((M.since[sc.id] = Date.now()), render()) }, "restart"), " ", h("button.small", { onclick: () => L.copy(journey(sc), "journey skeleton copied") }, "copy Playwright journey")));
      }
    }

    // drift
    side.append(h("div.sec", "drift between spec and runtime"));
    const items = [];
    for (const k of o.drift) items.push(`call not in the spec: ${k.replace("→", " → ")}`);
    for (const id of o.unknownNodes) items.push(`node not in the spec: ${id}`);
    if (M.codeRoutes) {
      const specRoutes = new Set(spec.nodes.filter((x) => x.kind === "route").map((x) => x.id));
      const code = new Set(M.codeRoutes.map((r) => `route.${r.method} ${r.path}`));
      for (const id of code) if (!specRoutes.has(id)) items.push(`route in the code, not in the spec: ${id.slice(6)}`);
      for (const id of specRoutes) if (!code.has(id)) items.push(`route in the spec, not in the code: ${id.slice(6)}`);
    }
    if (!items.length) side.append(h("div.drift-item.good", "No drift: what ran matches the spec."));
    for (const t of items) side.append(h("div.drift-item", "⚠ " + t));
    const cold = spec.nodes.filter((x) => x.layer !== "frontend" && !o.hits.has(x.id));
    side.append(h("div.sec", `never exercised (${cold.length})`));
    side.append(h("div.dim", { style: "padding:0 10px 10px;line-height:1.7" }, cold.length ? cold.map((x) => h("span.pill", { style: "cursor:pointer", onclick: () => ((M.sel = x.id), render()) }, x.label)) : "Everything in the spec was used."));
  }

  function openInFlow(e) {
    const t = L.traces().find((g) => g.events.includes(e));
    if (!t) return;
    L.flowSelect(t.key);
    L.showTab("flow");
  }

  function render() {
    const spec = S.spec;
    if (!spec) {
      L.clear(wrap);
      L.clear(side);
      wrap.append(h("div.empty-tab", h("p", h("b", "No spec on this page.")), h("p", "The map draws the app spec the page registers in ", h("code", "window.__labDebugHost.spec"), "; the Taskboard prototype has one.")));
      return;
    }
    const o = observe(spec);
    const keepL = wrap.scrollLeft;
    const keepT = wrap.scrollTop;
    L.clear(wrap);
    wrap.append(drawMap(spec, o));
    wrap.scrollLeft = keepL;
    wrap.scrollTop = keepT;
    drawSide(spec, o);
  }

  let queued = false;
  L.tabs.map = {
    render() {
      if (S.connected && S.host && !M.codeRoutes) L.call("routes").then((r) => ((M.codeRoutes = r), render())).catch(() => {});
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => ((queued = false), render()));
    },
    reset() {
      M.codeRoutes = null;
    },
  };
  render();
})();
