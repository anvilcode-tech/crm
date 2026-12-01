/**
 * Shared core of the panel: the transport to the page agent, the recorded events, grouping into
 * traces (one user action = one trace across browser, HTTP, server, database and mail), a JSON
 * viewer and small DOM helpers. Everything hangs on the global `L`.
 */
const L = (window.L = {});

// append() skips null / undefined / false (like the h() helper), so conditional children can be written inline
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  const native = proto.append;
  proto.append = function (...kids) {
    return native.apply(this, kids.filter((k) => k != null && k !== false));
  };
}
const AGENT = "__lab_agent__";
const PANEL = "__lab_panel__";

// --- DOM helpers -------------------------------------------------------------------------------
L.$ = (sel, root = document) => root.querySelector(sel);
L.el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
/** h("div.cls", {onclick}, child, "text") */
L.h = (spec, props, ...kids) => {
  const [tag, ...cls] = spec.split(".");
  const e = document.createElement(tag || "div");
  if (cls.length) e.className = cls.join(" ");
  if (props && typeof props === "object" && !(props instanceof Node) && !Array.isArray(props)) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k === "text") e.textContent = v;
      else if (k === "value") e.value = v;
      else if (k === "checked" || k === "disabled" || k === "selected") e[k] = !!v;
      else e.setAttribute(k, v === true ? "" : v);
    }
  } else if (props != null) kids.unshift(props);
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
};
L.clear = (e) => {
  while (e.firstChild) e.removeChild(e.firstChild);
  return e;
};
L.fmtTime = (t) => {
  const d = new Date(t);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
};
L.fmtDur = (ms) => (ms == null ? "" : ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : ms + " ms");
L.fmtDate = (t) => new Date(t).toISOString().replace("T", " ").slice(0, 16);
L.short = (v, max = 90) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s && s.length > max ? s.slice(0, max) + "…" : s;
};
L.toast = (msg, bad) => {
  const t = L.$("#toast");
  t.textContent = msg;
  t.className = "show" + (bad ? " bad" : "");
  clearTimeout(L.toast.timer);
  L.toast.timer = setTimeout(() => (t.className = ""), 2600);
};
L.copy = async (text, what = "copied") => {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = L.h("textarea", { value: text });
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  L.toast(what);
};
/** an in-panel confirmation (window.confirm is not available in DevTools panels); resolves true / false */
L.confirm = (message, { ok = "Delete", danger = true } = {}) =>
  new Promise((resolve) => {
    const done = (v) => (back.remove(), document.removeEventListener("keydown", onKey, true), resolve(v));
    const onKey = (e) => {
      if (e.key === "Escape") done(false);
      if (e.key === "Enter") done(true);
    };
    const yes = L.h("button" + (danger ? ".danger" : ".primary"), { onclick: () => done(true) }, ok);
    const back = L.h("div.modal-back", { onclick: (e) => e.target === back && done(false) }, L.h("div.modal", L.h("pre", message), L.h("div.modal-actions", L.h("button", { onclick: () => done(false) }, "Cancel"), yes)));
    document.body.append(back);
    document.addEventListener("keydown", onKey, true);
    yes.focus();
  });
L.statusClass = (s) => (s === "error" || s === 0 || (typeof s === "number" && s >= 500) ? "bad" : typeof s === "number" && s >= 400 ? "warn" : "ok");

/** a segmented chip group; options = [[value,label]] */
L.chips = (options, value, onPick) => {
  const g = L.el("div", "chip-group");
  for (const [v, label] of options) g.append(L.h("button.chip" + (v === value ? ".active" : ""), { onclick: () => onPick(v) }, label));
  return g;
};

/** a vertical (col-resize) divider that resizes `pane` (the element to its left) */
L.divider = (pane, { min = 160, max = 720, key, invert = false } = {}) => {
  const bar = L.el("div", "divider-v");
  const saved = key && Number(localStorage.getItem("lab.w." + key));
  if (saved) pane.style.width = saved + "px";
  bar.addEventListener("mousedown", (ev) => {
    ev.preventDefault();
    const x0 = ev.clientX;
    const w0 = pane.getBoundingClientRect().width;
    const move = (e) => (pane.style.width = Math.max(min, Math.min(max, w0 + (invert ? x0 - e.clientX : e.clientX - x0))) + "px");
    const up = () => {
      removeEventListener("mousemove", move);
      removeEventListener("mouseup", up);
      if (key) localStorage.setItem("lab.w." + key, parseInt(pane.style.width));
    };
    addEventListener("mousemove", move);
    addEventListener("mouseup", up);
  });
  return bar;
};

// --- JSON viewer (expand / collapse), pavlus style --------------------------------------------------
const kindOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
L.viewer = (value, { open = 1, root = "" } = {}) => {
  const box = L.el("div", "viewer");
  box.append(node(root, value, 0, open));
  return box;
};
function leaf(v) {
  const k = kindOf(v);
  const cls = { string: "v-str", number: "v-num", boolean: "v-bool", null: "v-none", undefined: "v-none" }[k] || "";
  return L.el("span", cls, k === "string" ? JSON.stringify(v) : String(v));
}
function node(key, v, depth, open) {
  const k = kindOf(v);
  const wrap = L.el("div", "v-node");
  if (k !== "object" && k !== "array") {
    const row = L.el("div", "v-row");
    row.append(L.el("span", "v-arrow", ""));
    if (key !== "") row.append(L.el("span", "v-key", key), L.el("span", "v-punc", ":"));
    row.append(leaf(v));
    wrap.append(row);
    return wrap;
  }
  const entries = k === "array" ? v.map((x, i) => [String(i), x]) : Object.entries(v);
  const row = L.el("div", "v-row tog");
  const arrow = L.el("span", "v-arrow", "");
  row.append(arrow);
  if (key !== "") row.append(L.el("span", "v-key", key), L.el("span", "v-punc", ":"));
  const preview = L.el("span", "v-brace");
  const kids = L.el("div", "v-kids");
  let built = false;
  const set = (isOpen) => {
    arrow.textContent = isOpen ? "▾" : "▸";
    kids.style.display = isOpen ? "" : "none";
    preview.textContent = isOpen ? (k === "array" ? "[" : "{") : (k === "array" ? "[" : "{") + entries.slice(0, 3).map(([a, b]) => (k === "array" ? "" : a + ": ") + L.short(typeof b === "object" && b ? (Array.isArray(b) ? "[…]" : "{…}") : b, 22)).join(", ") + (entries.length > 3 ? ", …" : "") + (k === "array" ? "]" : "}");
    if (isOpen && !built) {
      built = true;
      for (const [a, b] of entries) kids.append(node(a, b, depth + 1, open));
      if (!entries.length) kids.append(L.el("div", "v-row v-none", "empty"));
    }
  };
  row.append(preview, L.el("span", "v-count", entries.length ? `${entries.length}` : ""));
  row.addEventListener("click", () => set(kids.style.display === "none"));
  set(depth < open);
  wrap.append(row, kids);
  return wrap;
}

// --- state --------------------------------------------------------------------------------------
const S = (L.S = {
  events: [],
  ids: new Set(),
  ver: 0, // bumps whenever events change, so derived data can be cached
  host: null,
  spec: null,
  url: "",
  connected: false,
  waiting: true,
  navigated: false,
  session: null,
});
L.tabs = {}; // name -> { render(), active() }
L.activeTab = "flow";
const listeners = new Set();
L.onChange = (fn) => listeners.add(fn);
L.changed = () => {
  S.ver++;
  for (const fn of listeners) fn();
};

// --- transport -------------------------------------------------------------------------------------
// Two ways to reach the agent: the extension (a port to the background worker) or, when the panel
// runs in an iframe docked in the page, window.parent.
const inExtension = !!(window.chrome && chrome.runtime && chrome.runtime.id);
let port = null;
const TAB_ID = inExtension ? (chrome.devtools ? chrome.devtools.inspectedWindow.tabId : Number(new URLSearchParams(location.search).get("tab"))) : null;

function connect() {
  port = chrome.runtime.connect({ name: "lab@" + TAB_ID });
  port.onMessage.addListener(onMessage);
  port.onDisconnect.addListener(() => {
    port = null;
    S.connected = false;
    L.changed();
    setTimeout(() => {
      connect();
      L.hello();
    }, 400);
  });
}

L.send = (msg) => {
  const out = { source: PANEL, ...msg };
  if (inExtension) port && port.postMessage(out);
  else window.parent.postMessage(out, "*");
};
L.hello = () => {
  S.waiting = true;
  L.send({ cmd: "hello" });
  L.changed();
};

const pending = new Map();
let rpcSeq = 0;
/** ask the host of the page: L.call("rows", {table: "users"}) -> promise */
L.call = (cmd, args) =>
  new Promise((resolve, reject) => {
    const id = ++rpcSeq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("no answer from the page (timeout)"));
    }, 8000);
    pending.set(id, { resolve, reject, timer });
    L.send({ cmd: "call", id, args: { cmd, args } });
  });
L.cmd = (cmd, args) => L.send({ cmd, args });

function onMessage(m) {
  if (!m || m.source !== AGENT) return;
  if (m.replyTo) {
    const p = pending.get(m.replyTo);
    if (!p) return;
    pending.delete(m.replyTo);
    clearTimeout(p.timer);
    m.ok ? p.resolve(m.result) : p.reject(new Error(m.error));
    return;
  }
  if (m.type === "hello") {
    S.connected = true;
    S.waiting = false;
    S.navigated = false;
    S.url = m.url;
    S.host = m.host;
    S.spec = m.spec;
    // a (re)load of the page starts a new recording of the agent; keep the old one and mark the seam
    if (S.events.length) addEvents([{ id: "seam" + Date.now(), t: Date.now(), layer: "browser", kind: "seam", name: "page loaded: " + m.url, status: "ok" }]);
    addEvents(m.events);
    L.changed();
  } else if (m.type === "events") {
    addEvents(m.events);
    L.changed();
  } else if (m.type === "host") {
    S.host = m.host;
    S.spec = m.spec;
    L.changed();
  } else if (m.type === "suite") {
    L.suite && L.suite(m); // the in-page tests (tab-tests.js)
  } else if (m.type === "navigated") {
    S.navigated = true;
    S.connected = false;
    L.changed();
    pollHello();
  }
}

function addEvents(list) {
  for (const e of list) {
    if (S.ids.has(e.id)) continue;
    S.ids.add(e.id);
    S.events.push(e);
  }
  if (S.events.length > 6000) {
    const drop = S.events.splice(0, S.events.length - 5000);
    for (const e of drop) S.ids.delete(e.id);
  }
}

/** start talking to the page: through the extension port, or through window.parent when docked in the page */
L.boot = () => {
  if (inExtension) connect();
  else window.addEventListener("message", (ev) => ev.source === window.parent && onMessage(ev.data));
  L.hello();
  pollHello();
};

let polling = 0;
function pollHello() {
  clearInterval(polling);
  polling = setInterval(() => {
    if (S.connected) return clearInterval(polling);
    L.send({ cmd: "hello" });
  }, 500);
}

L.clearEvents = () => {
  S.events = [];
  S.ids = new Set();
  L.cmd("clear");
  L.changed();
};

// --- traces ------------------------------------------------------------------------------------------
const RANK = { browser: 0, http: 1, server: 2, db: 3, mail: 3 };
/** [start, end] of an event: requests start at t, server-side events are emitted when they finish */
L.span = (e) => (e.layer === "http" ? [e.t, e.t + (e.dur || 0)] : [e.t - (e.dur || 0), e.t]);
L.cmpEvents = (a, b) => L.span(a)[0] - L.span(b)[0] || RANK[a.layer] - RANK[b.layer] || a.t - b.t;

let tracesCache = { ver: -1, list: [] };
/** group events by the user action that caused them (or by request): returns [{key, events, t, dur, ...}] */
L.traces = () => {
  if (tracesCache.ver === S.ver) return tracesCache.list;
  const groups = new Map();
  const reqCause = new Map(); // requests whose cause is not stamped (an app without the agent header)
  for (const e of S.events) if (e.reqId && e.cause) reqCause.set(e.reqId, e.cause);
  for (const e of S.events) {
    const key = ["click", "submit", "nav", "input", "focus", "error", "seam"].includes(e.kind) ? e.cause || e.id : e.cause || reqCause.get(e.reqId) || e.reqId || e.id;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, events: [] }));
    g.events.push(e);
  }
  const list = [];
  for (const g of groups.values()) {
    g.events.sort(L.cmpEvents);
    const spans = g.events.map(L.span);
    g.t = Math.min(...spans.map((s) => s[0]));
    g.end = Math.max(...spans.map((s) => s[1]));
    g.dur = g.end - g.t;
    g.root = g.events[0];
    g.error = g.events.some((e) => e.status === "error" || e.status === 0 || (typeof e.status === "number" && e.status >= 500));
    g.warn = !g.error && g.events.some((e) => typeof e.status === "number" && e.status >= 400);
    g.layers = {};
    for (const e of g.events) g.layers[e.layer] = (g.layers[e.layer] || 0) + 1;
    list.push(g);
  }
  list.sort((a, b) => a.t - b.t);
  tracesCache = { ver: S.ver, list };
  return list;
};

L.eventById = (id) => S.events.find((e) => e.id === id);
L.nodeOf = (id) => (S.spec ? S.spec.nodes.find((n) => n.id === id) : null);
L.nodeLabel = (id) => (L.nodeOf(id) ? L.nodeOf(id).label : id);

L.LAYER = {
  browser: { label: "browser", color: "#c586c0" },
  http: { label: "http", color: "#4fc1ff" },
  server: { label: "server", color: "#dcdcaa" },
  db: { label: "db", color: "#4ec9b0" },
  mail: { label: "mail", color: "#ce9178" },
};
L.layerTag = (layer) => {
  const t = L.el("span", "ltag", L.LAYER[layer] ? L.LAYER[layer].label : layer);
  if (L.LAYER[layer]) t.style.color = L.LAYER[layer].color;
  return t;
};

/** the detail of one event, in the right pane: summary lines + the expand/collapse viewer */
L.eventDetail = (e) => {
  const box = L.el("div", "detail");
  box.append(
    L.h("div.d-head", L.layerTag(e.layer), L.h("b", e.name), e.status != null ? L.h("span.badge." + L.statusClass(e.status), String(e.status)) : null),
    L.h("div.d-meta", L.h("span", L.fmtTime(e.t)), e.dur != null ? L.h("span", L.fmtDur(e.dur)) : null, e.node ? L.h("span.node", e.node) : null, e.reqId ? L.h("span.dim", "req " + e.reqId) : null),
  );
  const d = e.data;
  if (d && d.query && typeof d.query === "string") box.append(L.h("pre.sql", d.query));
  const copyBtn = L.h("button.small", { onclick: () => L.copy(JSON.stringify(e, null, 2), "event copied") }, "copy JSON");
  box.append(L.h("div.d-tools", copyBtn));
  box.append(L.viewer(parseBodies(d), { open: 2 }));
  return box;
};
function parseBodies(d) {
  if (!d || typeof d !== "object") return d ?? {};
  const out = { ...d };
  for (const k of ["request", "response"]) {
    if (typeof out[k] === "string" && out[k]) {
      try {
        out[k] = JSON.parse(out[k]);
      } catch {
        /* keep the text */
      }
    }
  }
  return out;
}
