/**
 * Mail: the mailbox of the fake mail server. Every message the app sent is here (also the ones that
 * failed), filtered by recipient, status or text. The mail server mode makes the "server" misbehave:
 * refuse the connection, time out, reject the recipient, or answer slowly, to see what the app does.
 */
(() => {
  const { h, el, S } = L;
  const M = { mails: [], mode: "ok", sel: null, q: "", to: "", status: "all", error: null, loaded: false };
  const MODES = [
    ["ok", "works", "Every message is delivered after a short pause."],
    ["down", "refuses", "ECONNREFUSED: the SMTP server is not reachable. Sending fails after 40 ms."],
    ["timeout", "times out", "ETIMEDOUT: the server never answers; sending fails after 2.5 s (a loading state that lasts)."],
    ["reject", "rejects recipient", "550 Mailbox unavailable: the server answers but refuses this recipient."],
    ["slow", "slow", "The message is delivered, but after 1.8 s."],
  ];

  const root = L.$("#tab-mail");
  const modeCard = el("div", "mode-card");
  const bar = el("div", "toolbar");
  const list = el("div", "rows");
  const left = el("div", "pane");
  left.style.width = "46%";
  left.append(bar, list);
  const view = el("div", "pane detail-pane");
  const cols = el("div", "cols");
  cols.append(left, L.divider(left, { min: 260, max: 900, key: "mail" }), view);
  root.append(modeCard, cols);

  async function load() {
    try {
      const [mails, mode] = await Promise.all([L.call("mails", {}), L.call("mailMode")]);
      M.mails = mails;
      M.mode = mode.mode;
      M.error = null;
      M.loaded = true;
    } catch (e) {
      M.error = e.message;
    }
    renderAll();
  }

  async function setMode(mode) {
    await L.call("setMailMode", { mode }).catch((e) => L.toast(e.message, true));
    M.mode = mode;
    renderMode();
  }

  function renderMode() {
    L.clear(modeCard);
    const cur = MODES.find((m) => m[0] === M.mode) || MODES[0];
    modeCard.append(
      h("span.dim", "mail server:"),
      L.chips(MODES.map((m) => [m[0], m[1]]), M.mode, setMode),
      h("span.hint" + (M.mode === "ok" ? "" : ".mode-bad"), cur[2]),
      h("button.small.danger", { onclick: () => L.call("clearMails").then(load) }, "clear mailbox"),
    );
  }

  const links = (m) => [...new Set((m.text.match(/https?:\/\/[^\s"'<>]+/g) || []).map((u) => u.replace(/[).,]+$/, "")))];

  function visible() {
    return M.mails.filter((m) => (!M.to || m.to === M.to) && (M.status === "all" || m.status === M.status) && (!M.q || (m.subject + m.to + m.text).toLowerCase().includes(M.q.toLowerCase())));
  }

  function renderBar() {
    const tos = [...new Set(M.mails.map((m) => m.to))];
    L.clear(bar);
    bar.append(
      h("select", { onchange: (e) => ((M.to = e.target.value), renderList()) }, h("option", { value: "" }, "all recipients"), tos.map((t) => h("option", { value: t, selected: t === M.to }, t))),
      L.chips([["all", "all"], ["delivered", "delivered"], ["failed", "failed"]], M.status, (v) => ((M.status = v), renderBar(), renderList())),
      h("input.filter", { placeholder: "Search subject or text", value: M.q, oninput: (e) => ((M.q = e.target.value), renderList()) }),
    );
  }

  function renderList() {
    L.clear(list);
    const v = visible();
    if (M.error) list.append(h("div.empty-tab", M.error.includes("no debug host") || M.error.includes("timeout") ? "This page has no debug host: open a prototype app." : M.error));
    else if (!v.length) list.append(h("div.empty-tab", M.mails.length ? "No mail matches the filter." : h("span", h("b", "The mailbox is empty."), " Register a user in the app and the confirmation mail shows up here.")));
    for (const m of v)
      list.append(h("div.mail-row" + (M.sel === m.id ? ".sel" : ""), { onclick: () => ((M.sel = m.id), renderList(), renderView()) }, h("div.top", h("span.dim", L.fmtTime(m.createdAt)), h("span", m.to), h("span.grow"), h("span.badge." + (m.status === "failed" ? "bad" : "ok"), m.status)), h("div.subj", m.subject)));
  }

  function renderView() {
    L.clear(view);
    const m = M.mails.find((x) => x.id === M.sel);
    if (!m) return view.append(h("div.empty-tab", "Pick a message."));
    const frame = h("iframe.mail-body", { sandbox: "", srcdoc: `<body style="font:14px system-ui;color:#222">${m.html}</body>` });
    view.append(
      h("div.mail-view", h("h2", m.subject), h("div.mail-meta", h("span", "from"), h("b", m.from), h("span", "to"), h("b", m.to), h("span", "sent"), h("b", new Date(m.createdAt).toLocaleString("en-GB")), h("span", "status"), h("b", m.status), m.userId ? h("span", "user") : null, m.userId ? h("b", m.userId) : null), m.error ? h("div.alert", m.error) : null, frame, h("div.d-section", "links in this message"), h("div.mail-links", links(m).map((u) => h("button", { title: "Open this link in the app", onclick: () => open(u) }, "open → " + u)), links(m).length ? null : h("span.dim", "none")), h("div.d-section", "plain text"), h("pre.sql", m.text)),
    );
  }

  function open(url) {
    try {
      const u = new URL(url);
      L.cmd("go", { path: u.pathname + u.search });
      L.toast("opened in the app");
    } catch {
      L.cmd("open", { url });
    }
  }

  function renderAll() {
    renderMode();
    renderBar();
    renderList();
    renderView();
  }

  let lastSeen = 0;
  let timer = 0;
  L.tabs.mail = {
    render() {
      if (!S.connected) return;
      if (!M.loaded) load();
      const fresh = S.events.slice(lastSeen).some((e) => e.layer === "mail");
      lastSeen = S.events.length;
      if (fresh) {
        clearTimeout(timer);
        timer = setTimeout(load, 150);
      }
    },
    reset() {
      M.loaded = false;
    },
    unread: () => M.mails.length,
  };
  renderAll();
})();
