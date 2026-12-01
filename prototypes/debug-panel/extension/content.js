/**
 * Relays between the page (agent.js) and the extension.
 * The agent speaks window.postMessage with source "__lab_agent__"; the panel answers through the
 * background worker, which ends up here as window.postMessage with source "__lab_panel__".
 */
const AGENT = "__lab_agent__";
const PANEL = "__lab_panel__";

window.addEventListener("message", (ev) => {
  const d = ev.data;
  if (ev.source === window && d && d.source === AGENT)
    chrome.runtime.sendMessage({ __lab: true, payload: d }).catch(() => {
      /* the panel is not open: nothing to relay to */
    });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.__lab && msg.payload && msg.payload.source === PANEL) window.postMessage(msg.payload, "*");
});

// If an agent is already there, the panel's hello brings its replay; ask once on load.
window.postMessage({ source: PANEL, cmd: "hello" }, "*");
