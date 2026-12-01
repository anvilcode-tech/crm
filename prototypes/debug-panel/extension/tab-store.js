/**
 * Store: the database console. Browse every table of the fake backend like real data:
 *  - a pseudo SQL bar: `select * where assigneeId = u_8`, `delete from tasks where done = true`
 *    (select with filters, order by, limit; delete with filters; no joins, AND only);
 *  - search, sort by a column, paging, check boxes on the rows to delete several at once;
 *  - open a row: edit values in place (a checkbox flips a flag, a text cell takes a new value),
 *    change a reference with a searchable select (a task's user), and follow the links
 *    "referenced by" (a user's tasks) to the list filtered by that user;
 *  - below the grid: every query the app ran, with its SQL, input and output.
 * Edits are written to the store at once; the app sees them after a reload.
 */
(() => {
  const { h, el, S } = L;
  const T = {
    tables: [], cur: "users", q: "", conds: [], proj: null, sort: null, dir: "asc", limit: null, page: 1, size: 50,
    total: 0, rows: [], cols: [], checked: new Set(), sel: null, right: null, editing: null, flash: null,
    loading: false, error: null, rel: {}, stack: [], sqlText: "select * from users", sqlError: null, refs: [], labels: new Map(),
  };

  const root = L.$("#tab-store");
  const side = el("div", "pane");
  side.id = "store-side";
  const main = el("div", "pane");
  main.style.flex = "1";
  const sqlBar = el("div", "sqlbar");
  const bar = el("div", "toolbar nowrap");
  const gridWrap = el("div", "grid-wrap");
  const pager = el("div", "pager");
  const queries = el("div", "queries");
  queries.style.height = "120px";
  const qHead = el("div", "q-head");
  const qRows = el("div", "rows");
  queries.append(qHead, qRows);
  const hDiv = el("div", "divider-h");
  hDiv.addEventListener("mousedown", (ev) => {
    ev.preventDefault();
    const y0 = ev.clientY;
    const h0 = queries.getBoundingClientRect().height;
    const move = (e) => (queries.style.height = Math.max(70, Math.min(500, h0 - (e.clientY - y0))) + "px");
    const up = () => (removeEventListener("mousemove", move), removeEventListener("mouseup", up));
    addEventListener("mousemove", move);
    addEventListener("mouseup", up);
  });
  main.append(sqlBar, bar, gridWrap, pager, hDiv, queries);
  const rightPane = el("div", "pane detail-pane");
  rightPane.style.width = "340px";
  rightPane.style.flex = "none";
  const cols = el("div", "cols");
  cols.append(side, main, L.divider(rightPane, { min: 240, max: 700, key: "store", invert: true }), rightPane);
  root.append(cols);

  // --- the query state <-> pseudo SQL text ---------------------------------------------------------------------
  const quote = (v) => (typeof v === "string" ? (/^[\w.@-]+$/.test(v) && isNaN(Number(v)) && !["true", "false", "null"].includes(v.toLowerCase()) ? v : `'${v.replace(/'/g, "''")}'`) : String(v));
  const condsToSql = (cs) => cs.map((c) => (c.op === "is null" || c.op === "is not null" ? `${c.col} ${c.op}` : c.op === "in" ? `${c.col} in (${c.val.map(quote).join(", ")})` : `${c.col} ${c.op} ${quote(c.val)}`)).join(" and ");
  const sqlOf = () => `select ${T.proj ? T.proj.join(", ") : "*"} from ${T.cur}${T.conds.length ? " where " + condsToSql(T.conds) : ""}${T.sort ? ` order by ${T.sort} ${T.dir}` : ""}${T.limit ? ` limit ${T.limit}` : ""}`;
  const syncSql = () => ((T.sqlText = sqlOf()), (T.sqlError = null), renderSqlBar());

  async function runSql(text) {
    T.sqlText = text;
    T.sqlError = null;
    try {
      const plan = await L.call("parseSql", { text, table: T.cur });
      if (!T.tables.find((t) => t.name === plan.table)) throw new Error(`no such table: ${plan.table} (${T.tables.map((t) => t.name).join(", ")})`);
      if (plan.kind === "select") {
        const known = (T.tables.find((t) => t.name === plan.table) || {}).columns || [];
        const bad = (plan.columns || []).find((c) => !known.includes(c));
        if (bad) throw new Error(`no column "${bad}" in ${plan.table} (${known.join(", ")})`);
        T.cur = plan.table;
        T.conds = plan.conds;
        T.proj = plan.columns;
        T.sort = plan.sort || null;
        T.dir = plan.dir;
        T.limit = plan.limit || null;
        T.q = "";
        T.page = 1;
        T.checked.clear();
        T.sel = null;
        T.right = null;
        renderBar();
        renderSide();
        await loadRows();
        syncSql();
      } else {
        const { count } = await L.call("deleteWhere", { table: plan.table, conds: plan.conds, dryRun: true });
        if (!count) return (T.sqlError = "Nothing matches: no row would be deleted."), renderSqlBar();
        const where = plan.conds.length ? "\nwhere " + condsToSql(plan.conds) : "\n(no WHERE: every row)";
        if (!(await L.confirm(`Delete ${count} row(s) from ${plan.table}?${where}`, { ok: `Delete ${count}` }))) return;
        const r = await L.call("deleteWhere", { table: plan.table, conds: plan.conds });
        L.toast(`deleted ${r.count} row(s) from ${plan.table}`);
        T.cur = plan.table;
        T.checked.clear();
        T.sel = null;
        T.right = null;
        await loadTables();
        syncSql();
      }
    } catch (e) {
      T.sqlError = e.message;
      renderSqlBar();
    }
  }

  /** jump to another table / filter, keeping a way back */
  function navigateTo(table, conds, { sel } = {}) {
    T.stack.push({ cur: T.cur, conds: T.conds, proj: T.proj, sort: T.sort, dir: T.dir, limit: T.limit, q: T.q, sel: T.sel });
    if (T.stack.length > 20) T.stack.shift();
    Object.assign(T, { cur: table, conds, proj: null, sort: null, dir: "asc", limit: null, q: "", page: 1, sel: sel || null, right: sel ? { type: "row" } : null });
    T.checked.clear();
    renderBar();
    renderSide();
    syncSql();
    loadRows();
  }
  function back() {
    const s = T.stack.pop();
    if (!s) return;
    Object.assign(T, s, { page: 1, right: s.sel ? { type: "row" } : null });
    T.checked.clear();
    renderBar();
    renderSide();
    syncSql();
    loadRows();
  }

  // --- data -----------------------------------------------------------------------------------------------------------
  async function loadTables() {
    try {
      T.tables = await L.call("tables");
      T.rel = await L.call("relations").catch(() => ({}));
      if (!T.tables.find((t) => t.name === T.cur) && T.tables[0]) T.cur = T.tables[0].name;
      T.error = null;
    } catch (e) {
      T.error = e.message;
      T.tables = [];
    }
    renderSide();
    await loadRows();
  }

  let seq = 0;
  async function loadRows() {
    if (!T.tables.length) return renderMain();
    const my = ++seq;
    try {
      const r = await L.call("rows", { table: T.cur, q: T.q, conds: T.conds, sort: T.sort, dir: T.dir, page: T.page, size: T.size, limit: T.limit });
      if (my !== seq) return;
      T.rows = r.rows;
      T.total = r.total;
      const all = (T.tables.find((t) => t.name === T.cur) || { columns: [] }).columns;
      T.cols = T.proj ? all.filter((c) => T.proj.includes(c)) : all;
      const present = new Set(T.rows.map((x) => x.id));
      for (const id of [...T.checked]) if (!present.has(id)) T.checked.delete(id);
      T.error = null;
    } catch (e) {
      if (my !== seq) return;
      T.sqlError = e.message;
      T.rows = [];
      T.total = 0;
      renderSqlBar();
    }
    renderBar();
    renderMain();
    loadRefs();
  }

  async function loadRefs() {
    const row = T.rows.find((r) => r.id === T.sel);
    T.refs = [];
    if (row) T.refs = await L.call("refs", { table: T.cur, id: row.id }).catch(() => []);
    renderRight();
  }

  // --- sidebar ----------------------------------------------------------------------------------------------------------
  function renderSide() {
    L.clear(side);
    side.append(h("div.sec", "tables"));
    for (const t of T.tables)
      side.append(
        h("div.tbl-item" + (t.name === T.cur ? ".sel" : ""), { onclick: () => ((T.cur = t.name), Object.assign(T, { conds: [], proj: null, sort: null, dir: "asc", limit: null, q: "", page: 1, sel: null, right: null }), T.checked.clear(), renderBar(), renderSide(), syncSql(), loadRows()) }, h("span", t.name), h("span.n", String(t.count))),
      );
    side.append(h("div.dim", { style: "padding:10px 12px;font-size:11px" }, "Edits are written to the store at once. Reload the app (↻) to see the frontend load them from the \"server\"."));
  }

  // --- the SQL bar -------------------------------------------------------------------------------------------------------------
  const sqlInput = h("input.sql", { spellcheck: "false", placeholder: "select * from tasks where assigneeId = u_8   ·   delete from tasks where done = true" });
  sqlInput.addEventListener("keydown", (e) => e.key === "Enter" && runSql(sqlInput.value));
  sqlInput.addEventListener("input", () => (T.sqlText = sqlInput.value));
  function renderSqlBar() {
    L.clear(sqlBar);
    sqlInput.value = T.sqlText;
    const isDelete = /^\s*delete\b/i.test(T.sqlText);
    sqlBar.append(
      h("div.sql-row", h("span.sql-kw", "SQL"), sqlInput, h("button" + (isDelete ? ".danger" : ".primary"), { onclick: () => runSql(sqlInput.value), title: "Enter" }, isDelete ? "delete…" : "run")),
      T.sqlError ? h("div.sql-err", T.sqlError) : h("div.sql-hint", "select [cols|*] [from t] where a = x and b != y … order by c desc limit n  ·  delete [from t] where …  ·  ops: = != < > <= >= like in is null · the table defaults to the open one"),
    );
  }

  // --- toolbar + grid ----------------------------------------------------------------------------------------------------------
  function renderBar() {
    L.clear(bar);
    bar.append(
      T.stack.length ? h("button", { onclick: back, title: "Back to the previous list" }, "← back") : null,
      h("input.filter", { style: "width:150px;min-width:60px", placeholder: "Search text", value: T.q, oninput: (e) => (clearTimeout(renderBar.t), (renderBar.t = setTimeout(() => ((T.q = e.target.value), (T.page = 1), loadRows()), 220))) }),
      h("button", { onclick: loadTables, title: "Reload the table from the store" }, "refresh"),
      T.checked.size ? h("button.danger", { onclick: deleteChecked }, `delete ${T.checked.size}`) : null,
      T.checked.size ? h("button.small", { onclick: () => (T.checked.clear(), renderBar(), renderMain()), title: "Clear the selection" }, "✕") : null,
      h("span.grow"),
      h("button", { onclick: () => (L.cmd("reload"), L.toast("page reloaded")), title: "Reload the app page: it loads everything from the server again" }, "↻ app"),
    );
  }

  async function deleteChecked() {
    const ids = [...T.checked];
    if (!(await L.confirm(`Delete ${ids.length} row(s) from ${T.cur}?\n${ids.slice(0, 8).join(", ")}${ids.length > 8 ? ", …" : ""}`, { ok: `Delete ${ids.length}` }))) return;
    try {
      const r = await L.call("removeMany", { table: T.cur, ids });
      L.toast(`deleted ${r.count} row(s)`);
      T.checked.clear();
      if (ids.includes(T.sel)) ((T.sel = null), (T.right = null));
      await loadTables();
    } catch (e) {
      L.toast(e.message, true);
    }
  }

  const fmtCell = (col, v) => {
    if (v === null || v === undefined) return h("span.n-null", "null");
    if (typeof v === "number") return h("span." + (col.endsWith("At") && v > 1e12 ? "n-date" : "n-num"), col.endsWith("At") && v > 1e12 ? L.fmtDate(v) : String(v));
    if (typeof v === "object") return h("span.n-str", L.short(v, 60));
    return h("span." + (col === "id" ? "n-id" : T.rel[T.cur] && T.rel[T.cur][col] ? "n-id" : "n-str"), String(v));
  };

  function commit(row, col, raw, orig) {
    let value = raw;
    if (typeof orig === "number") value = Number(raw);
    else if (orig === null && raw === "") value = null;
    if (typeof orig === "number" && isNaN(value)) return L.toast("not a number", true);
    return L.call("patch", { table: T.cur, id: row.id, field: col, value })
      .then((r) => {
        Object.assign(row, r);
        T.flash = `${row.id}.${col}`;
        T.editing = null;
        renderMain();
        renderRight();
        loadRefs();
        setTimeout(() => ((T.flash = null), renderMain()), 900);
      })
      .catch((e) => L.toast(e.message, true));
  }

  function cell(row, col) {
    const v = row[col];
    const td = h("td" + (T.flash === `${row.id}.${col}` ? ".changed" : ""));
    if (col === "id") {
      td.className += " ro";
      td.append(fmtCell(col, v));
      return td;
    }
    if (typeof v === "boolean") {
      td.append(h("input", { type: "checkbox", checked: v, onclick: (e) => e.stopPropagation(), onchange: (e) => commit(row, col, e.target.checked, v) }));
      return td;
    }
    if (typeof v === "object" && v !== null) {
      td.append(fmtCell(col, v));
      return td;
    }
    if (T.editing && T.editing.id === row.id && T.editing.col === col) {
      const input = h("input.cell", { value: v == null ? "" : String(v) });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") commit(row, col, input.value, v);
        if (e.key === "Escape") ((T.editing = null), renderMain());
      });
      input.addEventListener("blur", () => T.editing && commit(row, col, input.value, v));
      input.addEventListener("click", (e) => e.stopPropagation());
      td.append(input);
      queueMicrotask(() => (input.focus(), input.select()));
      return td;
    }
    td.append(h("span.edit", { title: "double-click to edit", ondblclick: (e) => (e.stopPropagation(), (T.editing = { id: row.id, col }), renderMain()) }, fmtCell(col, v)));
    return td;
  }

  function renderMain() {
    const keepL = gridWrap.scrollLeft;
    const keepT = gridWrap.scrollTop;
    L.clear(gridWrap);
    if (T.error) gridWrap.append(h("div.empty-tab", T.error.includes("no debug host") || T.error.includes("timeout") ? h("span", "This page has no debug host: ", h("b", "open a prototype app"), " (the Store needs the fake backend).") : T.error));
    else {
      const allOn = T.rows.length > 0 && T.rows.every((r) => T.checked.has(r.id));
      const someOn = T.rows.some((r) => T.checked.has(r.id));
      const master = h("input", { type: "checkbox", checked: allOn, title: "select all rows of this page", onclick: (e) => e.stopPropagation(), onchange: (e) => (T.rows.forEach((r) => (e.target.checked ? T.checked.add(r.id) : T.checked.delete(r.id))), renderBar(), renderMain()) });
      master.indeterminate = !allOn && someOn;
      const thead = h("tr", h("th.chk", master), T.cols.map((c) => h("th" + (T.sort === c ? ".sorted" : ""), { onclick: () => ((T.dir = T.sort === c && T.dir === "asc" ? "desc" : "asc"), (T.sort = c), (T.page = 1), syncSql(), loadRows()) }, c + (T.sort === c ? (T.dir === "asc" ? " ▲" : " ▼") : ""))));
      const tbody = T.rows.map((r) =>
        h("tr" + (T.sel === r.id ? ".sel" : "") + (T.checked.has(r.id) ? ".checked" : ""), { onclick: () => ((T.sel = r.id), (T.right = { type: "row" }), renderMain(), renderRight(), loadRefs()) }, h("td.chk", h("input", { type: "checkbox", checked: T.checked.has(r.id), onclick: (e) => e.stopPropagation(), onchange: (e) => (e.target.checked ? T.checked.add(r.id) : T.checked.delete(r.id), renderBar(), renderMain()) })), T.cols.map((c) => cell(r, c))),
      );
      gridWrap.append(h("table.grid", h("thead", thead), h("tbody", tbody)));
      if (!T.rows.length) gridWrap.append(h("div.empty-tab", "No rows match."));
    }
    gridWrap.scrollLeft = keepL;
    gridWrap.scrollTop = keepT;
    const pages = Math.max(1, Math.ceil(T.total / T.size));
    L.clear(pager);
    pager.append(
      h("button.small", { disabled: T.page <= 1, onclick: () => (T.page--, loadRows()) }, "‹"),
      h("span", `page ${T.page} of ${pages}`),
      h("button.small", { disabled: T.page >= pages, onclick: () => (T.page++, loadRows()) }, "›"),
      h("span", `${T.total} row(s) in ${T.cur}${T.checked.size ? " · " + T.checked.size + " selected" : ""}`),
      h("span.grow"),
      h("select", { onchange: (e) => ((T.size = Number(e.target.value)), (T.page = 1), loadRows()) }, [25, 50, 100, 200].map((n) => h("option", { value: n, selected: n === T.size }, n + " / page"))),
    );
  }

  // --- the searchable select of a reference (a task's user, a project's owner) --------------------------------------------------
  function labelOf(table, id) {
    const key = table + "." + id;
    return T.labels.get(key);
  }
  function fkSelect(row, col, rel) {
    const cur = row[col];
    const wrap = h("div.fk");
    const text = h("span", cur == null ? "— none —" : labelOf(rel.table, cur) || cur);
    if (cur != null && !labelOf(rel.table, cur))
      L.call("lookup", { table: rel.table, id: cur })
        .then((r) => {
          if (r[0]) (T.labels.set(rel.table + "." + cur, r[0].label), (text.textContent = r[0].label + " "), text.append(h("span.dim", cur)));
        })
        .catch(() => {});
    else if (cur != null) text.append(" ", h("span.dim", cur));
    let menu = null;
    const close = () => menu && (menu.remove(), (menu = null));
    const pick = (id) => (close(), commit(row, col, id, row[col]));
    const open = () => {
      if (menu) return close();
      const input = h("input", { placeholder: `Search ${rel.table} (name, email, id)` });
      const list = h("div.fk-list");
      menu = h("div.fk-menu", input, list);
      wrap.append(menu);
      const load = async () => {
        L.clear(list);
        if (rel.nullable) list.append(h("div.fk-item", { onclick: () => pick(null) }, h("span.dim", "— none —")));
        try {
          const items = await L.call("lookup", { table: rel.table, q: input.value });
          for (const it of items) {
            T.labels.set(rel.table + "." + it.id, it.label);
            list.append(h("div.fk-item" + (it.id === cur ? ".cur" : ""), { onclick: () => pick(it.id) }, h("span", it.label), h("span.dim", it.id)));
          }
          if (!items.length) list.append(h("div.dim", { style: "padding:6px" }, "Nothing found."));
        } catch (e) {
          list.append(h("div.dim", e.message));
        }
      };
      input.addEventListener("input", () => (clearTimeout(load.t), (load.t = setTimeout(load, 180))));
      input.addEventListener("keydown", (e) => e.key === "Escape" && close());
      input.focus();
      load();
    };
    const onDoc = (e) => {
      if (!wrap.isConnected) return document.removeEventListener("click", onDoc);
      if (menu && !wrap.contains(e.target)) close();
    };
    document.addEventListener("click", onDoc);
    wrap.append(h("button.fk-btn", { onclick: open, title: "Change: search and pick" }, text, h("span.dim", " ▾")), cur != null ? h("button.small", { title: `Open this ${rel.table} row`, onclick: () => navigateTo(rel.table, [{ col: "id", op: "=", val: cur }], { sel: cur }) }, "open →") : null);
    return wrap;
  }

  // --- the right pane: a row editor, or the detail of a query ---------------------------------------------------------------------
  function renderRight() {
    L.clear(rightPane);
    if (T.right && T.right.type === "query") {
      const e = L.eventById(T.right.id);
      if (e) return rightPane.append(L.eventDetail(e));
    }
    const row = T.rows.find((r) => r.id === T.sel);
    if (!row) return rightPane.append(h("div.empty-tab", "Click a row to open it. Double-click a cell to edit it, tick a checkbox to flip a flag. Rows have check boxes for deleting several at once."));
    const rels = T.rel[T.cur] || {};
    const form = h("div.form-grid");
    for (const col of Object.keys(row)) {
      const v = row[col];
      form.append(h("label", col));
      if (col === "id") form.append(h("span.n-id", String(v)));
      else if (rels[col]) form.append(fkSelect(row, col, rels[col]));
      else if (typeof v === "boolean") form.append(h("input", { type: "checkbox", checked: v, onchange: (e) => commit(row, col, e.target.checked, v) }));
      else if (typeof v === "object" && v !== null) form.append(h("span.dim", L.short(v, 60)));
      else {
        const input = h("input", { type: "text", value: v == null ? "" : String(v) });
        input.addEventListener("keydown", (e) => e.key === "Enter" && commit(row, col, input.value, v));
        input.addEventListener("change", () => commit(row, col, input.value, v));
        form.append(input);
      }
    }
    const refs = T.refs.length
      ? h("div.detail", h("div.d-section", "referenced by (click to list them)"), T.refs.map((r) => h("div.reflink", { onclick: () => navigateTo(r.table, [{ col: r.field, op: "=", val: row.id }]) }, h("span", [h("b", r.table), h("span.dim", " · " + r.field)]), h("span.n-num", r.count + " →"))))
      : null;
    rightPane.append(
      h("div.detail", h("div.d-head", h("b", `${T.cur} / ${row.id}`)), h("div.d-tools", h("button.small", { onclick: () => L.copy(JSON.stringify(row, null, 2), "row copied") }, "copy JSON"), " ", h("button.small.danger", { onclick: async () => (await L.confirm(`Delete ${row.id} from ${T.cur}?`)) && L.call("removeMany", { table: T.cur, ids: [row.id] }).then(() => ((T.sel = null), loadTables())).catch((e) => L.toast(e.message, true)) }, "delete row"))),
      form,
      refs,
      h("div.detail", h("div.d-section", "as JSON"), L.viewer(row, { open: 1 })),
    );
  }

  // --- the query log: every select and write the app made, with input and output -------------------------------------------------------
  function renderQueries() {
    const list = S.events.filter((e) => e.layer === "db").slice(-120).reverse();
    L.clear(qHead);
    qHead.append(h("span", "queries"), h("span.dim", `${list.length} (newest first)`), h("span.grow"), h("label.chk", h("input", { type: "checkbox", checked: !!renderQueries.writes, onchange: (e) => ((renderQueries.writes = e.target.checked), renderQueries()) }), "writes only"));
    L.clear(qRows);
    for (const e of list) {
      const d = e.data || {};
      if (renderQueries.writes && /^SELECT/.test(d.query || e.name)) continue;
      qRows.append(
        h("div.q-row" + (T.right && T.right.id === e.id ? ".sel" : ""), { onclick: () => ((T.right = { type: "query", id: e.id }), renderQueries(), renderRight()) }, h("span.sql", d.query || e.name), h("span.meta", `${L.fmtTime(e.t)} · ${e.status === "error" ? "error" : d.rowCount != null ? d.rowCount + " row(s)" : "ok"} · ${L.fmtDur(e.dur)}${e.kind === "panel" ? " · from the panel" : ""}`)),
      );
    }
    if (!list.length) qRows.append(h("div.empty-tab", "No queries yet."));
  }

  // keep the grid live: when the app writes, reload it
  let lastSeen = 0;
  let timer = 0;
  L.tabs.store = {
    render() {
      if (!S.connected) return;
      if (!T.tables.length && !T.loading) {
        T.loading = true;
        loadTables().finally(() => (T.loading = false));
      }
      renderQueries();
      const fresh = S.events.slice(lastSeen).filter((e) => e.layer === "server" && e.kind === "route" && e.data && e.data.method !== "GET");
      lastSeen = S.events.length;
      if (fresh.length) {
        clearTimeout(timer);
        timer = setTimeout(loadTables, 250);
      }
    },
    reset() {
      T.tables = [];
      T.loading = false;
    },
  };
  renderSqlBar();
  renderBar();
  renderSide();
  renderMain();
  renderRight();
})();
