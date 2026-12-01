/**
 * Tests: the in-page tests of the prototype (suite/*.suite.js), run by suite.js inside the page. A test is plain JavaScript that
 * clicks, types, drags and asserts on the real UI; a cursor, the path, the click ripple and the typed text show on the page while it runs.
 * Because the actions are real DOM events, the Flow, HTTP and Store tabs show what each step caused (the request, the handler, the queries,
 * the mail), and the Map shows what the whole run covered.
 *
 * The tab has two panels side by side: the list of all the tests of all the files on the left, and the console on the right (the steps of the
 * running test, or of the test you clicked, with its error). The bar between them changes their widths. Every test, and every file, has a ▶ button that
 * runs just that. The state lives in the page (suite.js keeps the events of the runs), so it survives a page reload (a test can reload the page)
 * and a panel that is opened late.
 * The tests and the API: ../tests.md
 */
(() => {
  const { h, el, S } = L;
  const SPEEDS = [
    [0, "full speed"],
    [150, "150 ms"],
    [300, "300 ms"],
    [600, "600 ms"],
  ];
  const ALL_DATA = [
    ["none", "empty store"],
    ["demo", "demo data"],
  ];
  let DATA = ALL_DATA; // an app can support fewer choices (suite.config({ seeds: ["demo"] })): the page tells us in the state message
  const ICON = { pending: "○", passed: "✓", failed: "✗", timedOut: "✗", skipped: "−", interrupted: "−" };

  /** the files whose tests are folded in the list (remembered) */
  function loadCollapsed() {
    try { return new Set(JSON.parse(localStorage.getItem("lab.suite.collapsed") || "[]")); } catch { return new Set(); }
  }
  const T = { tests: [], t0: 0, t1: 0, stopped: false, current: null, lastRan: null, selected: null, running: false, end: null, fx: true, seed: localStorage.getItem("lab.suite.seed") === "demo" ? "demo" : "none", speed: Number(localStorage.getItem("lab.suite.speed") ?? 300), only: "", collapsed: loadCollapsed() };
  let lastScrolled = null;
  let asked = false;

  const find = (id) => T.tests.find((t) => t.id === id);
  const findStep = (sid) => {
    for (let i = T.tests.length - 1; i >= 0; i--) {
      const st = T.tests[i].steps.find((s) => s.sid === sid);
      if (st) return st;
    }
  };
  const blank = (t) => ({ status: "pending", duration: 0, error: "", startedAt: 0, steps: [], inRun: false, ...t });
  const inRun = () => T.tests.filter((t) => t.inRun);

  // --- the state: built from the events of suite.js (they include the earlier runs, so a test that is not in the last run keeps its result) ---
  function apply(ev) {
    switch (ev.type) {
      case "begin": {
        const ids = new Set(ev.tests.map((t) => t.id));
        for (const t of T.tests) {
          t.inRun = ids.has(t.id);
          if (t.inRun) Object.assign(t, { status: "pending", duration: 0, error: "", startedAt: 0, steps: [] });
        }
        T.current = null;
        T.t0 = ev.t || 0;
        T.t1 = 0;
        T.stopped = false;
        T.selected = null; // a new run: the console follows the running test again
        T.end = null;
        T.running = true;
        lastScrolled = null;
        break;
      }
      case "testBegin": {
        const t = find(ev.id);
        if (t) Object.assign(t, { status: "running", startedAt: ev.t });
        T.current = ev.id;
        T.lastRan = ev.id; // the console shows the test that ran last when nothing runs and nothing is pinned
        break;
      }
      case "stepBegin": {
        const t = find(ev.id);
        if (t) {
          t.steps.push({ sid: ev.sid, title: ev.title, detail: ev.detail || "", line: ev.line, category: ev.category, status: "running" });
          if (t.steps.length > 80) t.steps.shift();
        }
        break;
      }
      case "stepEnd": {
        const st = findStep(ev.sid);
        if (st) st.status = ev.ok ? "done" : "failed";
        break;
      }
      case "testEnd": {
        const t = find(ev.id);
        if (t) {
          Object.assign(t, { status: ev.status, duration: ev.duration, error: ev.error });
          for (const s of t.steps) if (s.status === "running") s.status = "done";
        }
        if (T.current === ev.id) T.current = null;
        break;
      }
      case "end":
        T.end = ev.status;
        break;
      case "exit":
        T.running = false;
        T.t1 = ev.t || 0;
        T.stopped = ev.code === null; // Stop (or a cut-off run), not a run that came to its end
        T.current = null;
        for (const t of T.tests) {
          if (!t.inRun) continue;
          if (t.status === "running") t.status = "interrupted";
          else if (t.status === "pending") t.status = "skipped";
        }
        break;
    }
  }

  /** messages of suite.js (core.js hands them over) */
  L.suite = (m) => {
    if (m.kind === "state") {
      T.fx = m.fx;
      DATA = m.seeds ? ALL_DATA.filter(([v]) => m.seeds.includes(v)) : ALL_DATA;
      if (!DATA.some(([v]) => v === T.seed)) T.seed = DATA[0][0];
      T.tests = m.tests.map((t) => blank(t));
      T.current = null;
      T.t0 = T.t1 = 0;
      T.stopped = false;
      T.lastRan = null;
      T.end = null;
      T.running = false;
      for (const ev of m.log) apply(ev);
      T.running = m.running;
    } else if (m.kind === "event") apply(m.ev);
    badge();
    L.changed();
  };

  // ask the page for its state whenever the connection is (re)made: the page may have loaded before the panel opened
  L.onChange(() => {
    if (S.connected && !asked) {
      asked = true;
      L.cmd("suite.state");
    } else if (!S.connected) asked = false;
  });

  const counts = () => {
    const run = inRun();
    const n = (...st) => run.filter((t) => st.includes(t.status)).length;
    const passed = n("passed");
    const failed = n("failed", "timedOut");
    return { total: run.length, passed, failed, done: passed + failed + n("skipped", "interrupted") };
  };

  /** a little state on the tab button, so a run can be followed from any tab */
  function badge() {
    const btn = L.$('#tabs button[data-tab="tests"]');
    if (!btn) return;
    const c = counts();
    let box = btn.querySelector(".count");
    if (!box) btn.append((box = el("span", "count")));
    box.textContent = T.running ? `${c.done}/${c.total}` : c.failed ? `✗ ${c.failed}` : c.total && c.passed === c.total ? "✓" : "";
    box.style.color = c.failed ? "var(--bad)" : T.running ? "var(--accent)" : "var(--ok)";
  }

  // --- running ----------------------------------------------------------------------------------------------------------
  // 842 ms, 42.3 s, 2 min 5 s
  function fmtTime(ms) {
    if (!(ms >= 0)) return "";
    if (ms < 1000) return Math.round(ms) + " ms";
    const sec = ms / 1000;
    if (sec < 60) return sec.toFixed(1) + " s";
    const min = Math.floor(sec / 60);
    return min + " min " + Math.round(sec - min * 60) + " s";
  }
  const canRun = () => S.connected && !T.running;
  const runIds = (ids) => canRun() && L.cmd("suite.run", { slowMo: T.speed, ids, seed: T.seed });
  const runAll = () => canRun() && L.cmd("suite.run", { slowMo: T.speed, only: T.only.trim() || undefined, seed: T.seed });

  // --- the layout (built once): toolbar, progress bar, then [list | console] with a bar between them to change the widths ---------------
  const root = L.$("#tab-tests");
  const runBtn = h("button.primary", { onclick: () => (T.running ? L.cmd("suite.stop") : runAll()) }, "Run all");
  const only = h("input.t-only", {
    placeholder: "only tests whose title contains…",
    oninput: (e) => (T.only = e.target.value),
    onkeydown: (e) => e.key === "Enter" && runAll(),
  });
  const speedBox = el("span", "t-speed");
  const dataBox = el("span", "t-speed"); // what the app starts each test with: an empty store (instant) or the demo data (slower)
  /** the pause before each action: a preset chip or any value from 0 to 10000 ms */
  const delay = h("input.t-delay", {
    type: "number",
    min: 0,
    max: 10000,
    step: 50,
    title: "Custom pause before each action, in ms (0 to 10000)",
    "aria-label": "Custom pause in milliseconds",
    oninput: (e) => {
      const v = Number(e.target.value);
      if (e.target.value !== "" && Number.isFinite(v) && v >= 0) setSpeed(Math.min(10000, Math.round(v)), false);
    },
  });
  function setSpeed(v, syncInput = true) {
    T.speed = v;
    localStorage.setItem("lab.suite.speed", String(v));
    if (syncInput) delay.value = v;
    render();
  }
  const fxBox = h("input", { type: "checkbox", onchange: (e) => ((T.fx = e.target.checked), L.cmd("suite.fx", { on: T.fx })) });
  const toolbar = h("div.toolbar", runBtn, only, h("span.sep"), h("span.dim", "pause before each action"), speedBox, delay, h("span.dim", "ms"), h("span.sep"), h("span.dim", { title: "What the app holds when each test starts: an empty store resets instantly, the demo data (about a thousand people and their projects) takes longer. A test can ask for the demo data itself." }, "data after reset"), dataBox, h("span.sep"), h("label.t-fx", fxBox, " cursor and banner on the page"));
  const bar = el("div", "t-bar"); // one segment per test of the run: green passed, red failed, pulsing running, dim still to run
  const countsEl = el("div", "t-counts");
  const list = el("div", "t-list");
  const left = h("div.pane.t-left", list);
  left.style.width = "46%";
  const consoleTitle = el("div", "t-nowt");
  const consoleErr = el("pre", "t-err");
  const feed = el("div", "t-feed");
  const consolePane = h("div.pane.grow.t-console", consoleTitle, consoleErr, feed);
  const cols = h("div.cols", left, L.divider(left, { min: 220, max: 1100, key: "tests-list" }), consolePane);
  root.append(toolbar, bar, countsEl, cols);

  const setText = (n, t) => n.textContent !== t && (n.textContent = t);
  const setCls = (n, c) => n.className !== c && (n.className = c);
  const stepText = (s) => (s.detail ? `${s.title}  ${s.detail}` : s.title);

  // --- the console: the steps of the running test, of the test you clicked, or of the last one; a list that scrolls and follows the newest step ---
  const feedRows = new Map(); // sid -> { row, ico, text }
  let feedTest = null;
  function renderFeed(test) {
    if ((test ? test.id : null) !== feedTest) {
      feedTest = test ? test.id : null;
      L.clear(feed);
      feedRows.clear();
    }
    if (!test) return;
    const atEnd = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 6;
    const alive = new Set(test.steps.map((s) => s.sid));
    for (const [sid, r] of feedRows) if (!alive.has(sid)) (r.row.remove(), feedRows.delete(sid));
    for (const st of test.steps) {
      let r = feedRows.get(st.sid);
      if (!r) {
        const row = el("div", "t-step");
        const ico = el("span", "t-ico");
        const text = el("span", "s");
        row.append(ico, text);
        feed.append(row);
        feedRows.set(st.sid, (r = { row, ico, text }));
        setText(text, (st.line ? "L" + st.line + "  " : "") + stepText(st));
        text.title = stepText(st);
      }
      setCls(r.row, "t-step" + (st.category === "expect" ? " exp" : "") + (st.status === "failed" ? " bad" : ""));
      setCls(r.ico, "t-ico" + (st.status === "running" ? " run" : ""));
      setText(r.ico, st.status === "running" ? "" : st.status === "failed" ? "✗" : "✓");
    }
    if (atEnd) feed.scrollTop = feed.scrollHeight; // follow the newest step, unless the reader scrolled up
  }

  function renderConsole() {
    const picked = T.selected && find(T.selected);
    const cur = T.current && find(T.current);
    const last = picked || cur || (T.lastRan && find(T.lastRan)) || [...T.tests].reverse().find((t) => t.steps.length) || null;
    let title = "Click ▶ on a test or a file to run it, or Run all. Click a test to see its steps here.";
    if (last) {
      const when = last.status === "running" ? `${L.fmtDur(Date.now() - last.startedAt)}` : last.duration ? L.fmtDur(last.duration) : "";
      title = `${last.status === "running" ? "▶" : ICON[last.status] || ""} ${last.title}  ${when}${picked ? "   (pinned: click it again to follow the run)" : ""}`;
    } else if (T.running) title = "starting…";
    setText(consoleTitle, title);
    setText(consoleErr, last && last.error ? last.error : "");
    consoleErr.style.display = last && last.error ? "" : "none";
    renderFeed(last);
  }

  // --- the list of all the tests, grouped by file; ▶ runs one test or one file ----------------------------------------------------
  const rows = new Map(); // test id -> { row, ico, dur, play }
  const fileBtns = []; // { btn, ids }
  const files = new Map(); // file -> { head, chev, rows: [row elements] }: the header folds and unfolds the tests of its file
  let listKey = "";

  function applyFold(file) {
    const f = files.get(file);
    if (!f) return;
    const folded = T.collapsed.has(file);
    for (const r of f.rows) r.hidden = folded;
    setText(f.chev, folded ? "▸" : "▾");
    f.head.setAttribute("aria-expanded", String(!folded));
  }
  function toggleFile(file) {
    if (T.collapsed.has(file)) T.collapsed.delete(file);
    else T.collapsed.add(file);
    try { localStorage.setItem("lab.suite.collapsed", JSON.stringify([...T.collapsed])); } catch { /* private window */ }
    applyFold(file);
  }

  function buildList() {
    L.clear(list);
    rows.clear();
    fileBtns.length = 0;
    files.clear();
    let file = null;
    for (const t of T.tests) {
      if (t.file !== file) {
        file = t.file;
        const ids = T.tests.filter((x) => x.file === file).map((x) => x.id);
        const btn = h("button.t-play", { title: `Run the ${ids.length} tests of ${file}`, "aria-label": `Run all tests of ${file}`, onclick: (e) => (e.stopPropagation(), runIds(ids)) }, "▶");
        fileBtns.push({ btn });
        const name = file;
        const chev = el("span", "t-chev");
        const head = h("div.t-file", { role: "button", tabindex: "0", title: "Fold or unfold the tests of this file", onclick: () => toggleFile(name), onkeydown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggleFile(name)) }, chev, h("span.t-fname", file || ""), h("span.t-fcount", String(ids.length)), btn);
        files.set(name, { head, chev, rows: [] });
        list.append(head);
      }
      const ico = el("span", "t-ico");
      const dur = el("span", "t-dur");
      const play = h("button.t-play", { title: "Run this test", "aria-label": `Run: ${t.title}`, onclick: (e) => (e.stopPropagation(), runIds([t.id])) }, "▶");
      const row = h("div.t-row", { onclick: () => ((T.selected = T.selected === t.id ? null : t.id), render()) }, ico, h("span.t-title", t.title), dur, play);
      list.append(row);
      files.get(file).rows.push(row);
      rows.set(t.id, { row, ico, dur, play });
    }
    for (const name of files.keys()) applyFold(name);
  }

  function renderList() {
    if (!S.connected || !T.tests.length) {
      const key = !S.connected ? "off" : "none";
      if (listKey !== key) {
        listKey = key;
        rows.clear();
        fileBtns.length = 0;
        files.clear();
        L.clear(list);
        list.append(
          !S.connected
            ? h("div.empty-tab", "waiting for the page…")
            : h("div.empty-tab", h("b", "No tests on this page."), h("div", "Add suite/*.suite.js to the prototype (see debug-panel/tests.md) and reload.")),
        );
      }
      return;
    }
    const key = T.tests.map((t) => t.id).join(",");
    if (key !== listKey) {
      listKey = key;
      buildList();
    }
    for (const { btn } of fileBtns) btn.disabled = !canRun();
    for (const t of T.tests) {
      const v = rows.get(t.id);
      if (!v) continue;
      const running = t.status === "running";
      const old = !t.inRun && t.status !== "pending"; // the result of an earlier run
      setCls(v.row, `t-row has st-${t.status}${t.id === T.current ? " cur" : ""}${t.id === T.selected ? " sel" : ""}${old ? " old" : ""}`);
      setCls(v.ico, running ? "t-ico run" : "t-ico");
      setText(v.ico, running ? "" : ICON[t.status] || "");
      setText(v.dur, t.duration ? L.fmtDur(t.duration) : "");
      v.play.disabled = !canRun();
      if (t.id === T.current && lastScrolled !== t.id) {
        lastScrolled = t.id;
        v.row.scrollIntoView({ block: "nearest" });
      }
    }
  }

  function render() {
    const c = counts();
    setText(runBtn, T.running ? "Stop" : "Run all");
    setCls(runBtn, T.running ? "danger" : "primary");
    runBtn.disabled = !S.connected;
    only.disabled = T.running;
    fxBox.checked = T.fx;
    L.clear(speedBox);
    speedBox.append(L.chips(SPEEDS, T.speed, (v) => setSpeed(v)));
    L.clear(dataBox);
    dataBox.append(L.chips(DATA, T.seed, (v) => ((T.seed = v), localStorage.setItem("lab.suite.seed", v), render())));
    if (delay.ownerDocument.activeElement !== delay) delay.value = T.speed; // not while the user is typing in it
    const run = inRun();
    if (bar.children.length !== run.length) bar.replaceChildren(...run.map(() => document.createElement("i")));
    run.forEach((t, i) => {
      const mark = t.status === "passed" ? "ok" : t.status === "failed" || t.status === "timedOut" ? "bad" : t.status === "running" ? "run" : t.status === "pending" ? "" : "skip";
      if (bar.children[i].className !== mark) bar.children[i].className = mark;
    });
    const took = !T.running && T.t0 && T.t1 ? fmtTime(T.t1 - T.t0) : "";
    setText(countsEl, c.total ? `${c.done}/${c.total} done · ${c.passed} passed · ${c.failed} failed` + (took ? (T.stopped ? ` · stopped after ${took}` : ` · took ${took}`) : "") + (c.total < T.tests.length ? `  (${c.total} of ${T.tests.length} tests in this run)` : "") : "");
    renderConsole();
    renderList();
    badge();
  }

  // the elapsed time of the running test ticks without a message
  setInterval(() => L.activeTab === "tests" && T.running && renderConsole(), 250);

  L.tabs.tests = { render, reset() {} }; // the state comes from the page (state message), not from the connection
})();
