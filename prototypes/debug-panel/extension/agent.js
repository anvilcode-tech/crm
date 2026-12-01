/**
 * The in-page agent. Runs in the page itself (the extension injects it with world: "MAIN";
 * in dev the app loads it with a script tag, so the panel also works docked in the page).
 *
 * It records what the BROWSER does (clicks, submits, typing, navigation, errors, every fetch to the
 * API with its request and response) and merges it with what the BACKEND reports: an app that
 * runs its backend in the page (or any backend with a debug channel) registers a host:
 *
 *   window.__labDebugHost = {
 *     name: "Taskboard",
 *     spec,                                   // the app spec (nodes, edges, scenarios)
 *     subscribe(fn) -> unsubscribe,           // trace events of the server, store and mail layers
 *     call(cmd, args) -> Promise,             // store / mail / rules / session commands
 *   }
 *   window.dispatchEvent(new Event("lab-debug-host"))
 *
 * Without a host the panel still shows the browser and HTTP layers of any web app.
 *
 * Talks to the panel with window.postMessage: { source: "__lab_agent__" } out, { source: "__lab_panel__" } in.
 */
(() => {
  if (window.__labAgent) return;
  const AGENT = "__lab_agent__";
  const PANEL = "__lab_panel__";
  const MAX_EVENTS = 3000;
  const CAUSE_WINDOW = 1500; // ms: a request started this soon after an action belongs to it
  const apiPrefix = (window.__labConfig && window.__labConfig.apiPrefix) || "/api";

  const events = [];
  const frames = new Set(); // panels docked in an iframe of this page
  let host = null;
  let unsubscribe = null;
  let seq = 0;
  let lastAction = null; // { id, t }
  let queue = [];
  let flushTimer = 0;

  // --- output ---------------------------------------------------------------------------------
  function post(msg) {
    const out = { source: AGENT, ...msg };
    window.postMessage(out, "*");
    for (const f of frames) {
      try {
        f.postMessage(out, "*");
      } catch {
        frames.delete(f);
      }
    }
  }

  function push(ev) {
    events.push(ev);
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
    queue.push(ev);
    if (!flushTimer) flushTimer = setTimeout(flush, 40);
  }

  function flush() {
    flushTimer = 0;
    if (!queue.length) return;
    const batch = queue;
    queue = [];
    post({ type: "events", events: batch });
  }

  function emit(e) {
    const ev = { id: "b" + ++seq, t: Date.now(), layer: "browser", status: "ok", ...e };
    // a submit right after a click is the same user action: the click stays the cause of the requests
    if (ev.kind === "submit" && lastAction && lastAction.kind === "click" && ev.t - lastAction.t < 400) ev.cause = lastAction.id;
    else if (["click", "submit", "nav", "input"].includes(ev.kind)) lastAction = { id: ev.id, t: ev.t, kind: ev.kind };
    push(ev);
    return ev;
  }

  const clone = (v) => {
    try {
      return JSON.parse(JSON.stringify(v));
    } catch {
      return String(v);
    }
  };

  // --- the host (backend side) ------------------------------------------------------------------
  function attachHost() {
    const h = window.__labDebugHost;
    if (!h || h === host) return;
    if (unsubscribe) unsubscribe();
    host = h;
    unsubscribe = h.subscribe((e) => push(clone(e)));
    post({ type: "host", ...hostInfo() });
  }
  const hostInfo = () => ({ host: host ? { name: host.name } : null, spec: host ? clone(host.spec) : null });
  window.addEventListener("lab-debug-host", attachHost);

  // --- browser events -----------------------------------------------------------------------------
  const specOf = (el) => {
    const n = el && el.closest && el.closest("[data-spec]");
    return n ? n.getAttribute("data-spec") : undefined;
  };

  function describe(el) {
    const t = el.closest("button,a,input,select,textarea,label,[role=button]") || el;
    const text = t.getAttribute("aria-label") || (t.innerText || "").trim().split("\n")[0] || t.getAttribute("placeholder") || t.getAttribute("name") || t.getAttribute("data-testid") || t.tagName.toLowerCase();
    return { tag: t.tagName.toLowerCase(), text: text.slice(0, 60), testid: t.getAttribute("data-testid") || undefined };
  }

  document.addEventListener(
    "click",
    (ev) => {
      const el = ev.target;
      if (!(el instanceof Element) || el.closest("[data-lab-ignore]")) return;
      const d = describe(el);
      // clicking into a text field is not an action of its own: it is only noise next to typing
      const textual = el.closest("textarea,select") || (el.closest("input") && !["checkbox", "radio", "submit", "button"].includes(el.closest("input").type));
      emit({ kind: textual ? "focus" : "click", name: `${textual ? "focus" : "click"} ${d.tag} "${d.text}"`, node: specOf(el), data: { ...d, path: location.pathname + location.search } });
    },
    true,
  );

  document.addEventListener(
    "submit",
    (ev) => {
      const el = ev.target;
      const node = specOf(el);
      emit({ kind: "submit", name: `submit ${node || "form"}`, node, data: { path: location.pathname } });
    },
    true,
  );

  const typing = new Map();
  document.addEventListener(
    "input",
    (ev) => {
      const el = ev.target;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return;
      if (el.type === "checkbox" || el.type === "radio") return; // those are clicks
      clearTimeout(typing.get(el));
      typing.set(
        el,
        setTimeout(() => {
          const field = el.getAttribute("data-testid") || el.name || el.type;
          const masked = el.type === "password";
          emit({ kind: "input", name: `type in ${field}`, node: specOf(el), data: { field, length: el.value.length, value: masked ? "***" : el.value.slice(0, 80) } });
        }, 450),
      );
    },
    true,
  );

  // navigation: a spec screen is chosen by its URL pattern
  const screenOf = (path) => {
    const screens = (host && host.spec && host.spec.nodes ? host.spec.nodes : []).filter((n) => n.kind === "screen" && n.path);
    for (const s of screens) {
      const re = new RegExp("^" + s.path.replace(/:[^/]+/g, "[^/]+") + "/?$");
      if (re.test(path)) return s.id;
    }
    return undefined;
  };
  let lastPath = null;
  function nav(kind) {
    const full = location.pathname + location.search;
    if (full === lastPath) return;
    lastPath = full;
    emit({ kind: "nav", name: `${kind} ${full}`, node: screenOf(location.pathname), data: { path: location.pathname, search: location.search, how: kind } });
  }
  for (const m of ["pushState", "replaceState"]) {
    const orig = history[m];
    history[m] = function (...args) {
      const r = orig.apply(this, args);
      queueMicrotask(() => nav(m === "pushState" ? "go to" : "redirect to"));
      return r;
    };
  }
  window.addEventListener("popstate", () => nav("back to"));
  // the first page load is a nav too (a host may not be there yet: re-tag it when it arrives)
  nav("open");
  window.addEventListener("lab-debug-host", () => {
    const first = events.find((e) => e.kind === "nav" && !e.node);
    if (first) first.node = screenOf(location.pathname);
  });

  window.addEventListener("error", (ev) => emit({ kind: "error", name: `error: ${ev.message}`, status: "error", data: { message: ev.message, source: ev.filename, line: ev.lineno } }));
  window.addEventListener("unhandledrejection", (ev) => emit({ kind: "error", name: `unhandled rejection: ${String(ev.reason && ev.reason.message ? ev.reason.message : ev.reason)}`, status: "error", data: { reason: String(ev.reason) } }));

  // --- fetch: the browser side of every API request ----------------------------------------------------
  let reqSeq = 0;
  const origFetch = window.fetch.bind(window);
  // an app without a service worker (private window, no support) can route /api itself through this hook
  const realFetch = (...a) => (window.__labFetchHook || origFetch)(...a);
  const maskSecrets = (s) => s.replace(/"(password|passwordHash|token)":"[^"]*"/g, '"$1":"***"');
  const clip = (s) => maskSecrets(s.length > 20000 ? s.slice(0, 20000) + "…" : s);

  window.fetch = async function (input, init) {
    let req;
    try {
      req = new Request(input, init);
    } catch {
      return realFetch(input, init);
    }
    const url = new URL(req.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith(apiPrefix) || url.pathname.startsWith(apiPrefix + "/_debug")) return realFetch(input, init);

    const reqId = "r" + ++reqSeq + "-" + Math.random().toString(36).slice(2, 6);
    const t0 = Date.now();
    const p0 = performance.now();
    const cause = lastAction && t0 - lastAction.t <= CAUSE_WINDOW ? lastAction.id : undefined;
    const from = req.headers.get("x-lab-from") || undefined;
    req.headers.set("x-lab-id", reqId);
    if (cause) req.headers.set("x-lab-cause", cause);
    const reqText = ["GET", "HEAD"].includes(req.method) ? "" : await req.clone().text().catch(() => "");

    const done = (status, resText, error) =>
      push({
        id: "h" + reqId,
        t: t0,
        layer: "http",
        kind: "request",
        name: `${req.method} ${url.pathname}`,
        node: from,
        reqId,
        cause,
        dur: Math.round(performance.now() - p0),
        status: error ? "error" : status,
        data: { method: req.method, url: url.pathname + url.search, query: Object.fromEntries(url.searchParams), request: clip(reqText), response: clip(resText || ""), error },
      });

    try {
      const res = await realFetch(req);
      res.clone().text().then((txt) => done(res.status, txt), () => done(res.status, ""));
      return res;
    } catch (e) {
      done(0, "", String(e));
      throw e;
    }
  };

  // --- the panel ---------------------------------------------------------------------------------------
  window.addEventListener("message", async (ev) => {
    const m = ev.data;
    if (!m || m.source !== PANEL) return;
    if (ev.source && ev.source !== window) frames.add(ev.source);
    attachHost();
    const reply = (extra) => post({ replyTo: m.id, ...extra });
    try {
      if (m.cmd === "hello") {
        post({ type: "hello", url: location.href, title: document.title, events: events.slice(-2500), ...hostInfo() });
      } else if (m.cmd === "call") {
        if (!host) throw new Error("this page has no debug host: it is not a prototype app");
        reply({ ok: true, result: clone(await host.call(m.args.cmd, m.args.args)) });
      } else if (m.cmd === "open") {
        location.href = m.args.url;
      } else if (m.cmd === "go") {
        history.pushState({}, "", m.args.path);
        window.dispatchEvent(new PopStateEvent("popstate"));
      } else if (m.cmd === "clear") {
        events.length = 0;
      } else if (m.cmd === "reload") {
        location.reload();
      }
    } catch (e) {
      reply({ ok: false, error: String(e && e.message ? e.message : e) });
    }
  });

  window.__labAgent = { events, emit, push, origFetch };
  attachHost();
})();
