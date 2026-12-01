/** Wires the header, the tabs and the session switcher; boots the connection. */
(() => {
  const { h, el, S } = L;

  // --- tabs ---------------------------------------------------------------------------------------------------
  L.showTab = (name) => {
    L.activeTab = name;
    for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("active", b.dataset.tab === name);
    for (const s of document.querySelectorAll(".tab")) s.classList.toggle("active", s.id === "tab-" + name);
    localStorage.setItem("lab.tab", name);
    refresh();
  };
  for (const b of document.querySelectorAll("#tabs button")) b.addEventListener("click", () => L.showTab(b.dataset.tab));

  let queued = false;
  function refresh() {
    renderStatus();
    const t = L.tabs[L.activeTab];
    if (t && !queued) {
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        L.tabs[L.activeTab] && L.tabs[L.activeTab].render();
      });
    }
  }
  L.onChange(refresh);

  // --- header -----------------------------------------------------------------------------------------------------
  function renderStatus() {
    const dot = L.$("#dot");
    const st = L.$("#status");
    dot.className = S.connected ? "on" : S.waiting || S.navigated ? "wait" : "off";
    if (S.connected) st.textContent = `${S.host ? S.host.name : new URL(S.url).host} — ${S.events.length} events` + (S.host ? "" : " (no debug host: browser and HTTP only)");
    else if (S.navigated) st.textContent = "page changed — waiting for the agent…";
    else st.textContent = "waiting for the page agent… (reload the page if the extension was just installed)";
  }

  L.$("#rescan").addEventListener("click", () => L.hello());
  // docked in a page: the hide icon asks the page to close the dock (the page listens for this message)
  const hide = L.$("#hide");
  if (window.parent === window) hide.remove();
  else hide.addEventListener("click", () => window.parent.postMessage({ lab: "hide-panel" }, "*"));
  L.$("#clear").addEventListener("click", () => L.clearEvents());
  L.$("#reset").addEventListener("click", async () => {
    if (!(await L.confirm("Throw all the data away and seed it again?\nSessions are lost too.", { ok: "Reset data" }))) return;
    try {
      await L.call("reset", {});
      localStorage.setItem("lab.reset", "1");
      L.cmd("reload");
      L.toast("data re-seeded");
    } catch (e) {
      L.toast(e.message, true);
    }
  });

  // --- the session: who is logged in (to switch, the page has its own users panel; the panel only shows it) ----------------------
  const sessionBox = L.$("#session");
  async function renderSession() {
    L.clear(sessionBox);
    if (!S.connected || !S.host) return;
    let who = null;
    try {
      who = await L.call("session");
    } catch {
      /* no session command */
    }
    S.session = who;
    L.clear(sessionBox);
    sessionBox.append(h("span.dim", "user:"), h("span.who" + (who && who.user ? "" : ".none"), who && who.user ? `${who.user.name} (${who.user.role})` : "nobody"));
  }

  // refresh the session box when something auth related happened
  let lastLen = 0;
  L.onChange(() => {
    if (!S.connected) return;
    const fresh = S.events.slice(lastLen);
    lastLen = S.events.length;
    if (!S.session && !renderSession.busy) (renderSession.busy = true, renderSession().finally(() => (renderSession.busy = false)));
    else if (fresh.some((e) => e.layer === "server" && e.kind === "route" && /\/auth\//.test(e.data && e.data.path))) setTimeout(renderSession, 120);
  });

  // when the page reloads the agent says hello again: tabs must forget what they loaded
  let wasConnected = false;
  L.onChange(() => {
    if (S.connected && !wasConnected) {
      for (const t of Object.values(L.tabs)) t.reset && t.reset();
      S.session = null;
    }
    wasConnected = S.connected;
  });

  // --- boot ------------------------------------------------------------------------------------------------------------------
  const saved = localStorage.getItem("lab.tab");
  L.showTab(saved && L.tabs[saved] ? saved : "flow");
  L.boot();
})();
