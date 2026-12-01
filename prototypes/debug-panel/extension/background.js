/**
 * Keeps ports open between the panel (devtools tab and/or a standalone window) and the content
 * script of one tab. The port name carries the tab id (`lab@<tabId>`); a tab can have several panels.
 */
const ports = new Map(); // tabId -> Set<port>
const popupWins = new Map(); // tabId -> window id of its standalone panel

function portsOf(tabId) {
  let set = ports.get(tabId);
  if (!set) ports.set(tabId, (set = new Set()));
  return set;
}

chrome.runtime.onConnect.addListener((port) => {
  const tabId = Number(port.name.split("@")[1]);
  if (!Number.isFinite(tabId)) return;
  const set = portsOf(tabId);
  set.add(port);

  // a standalone panel runs panel.html?tab=<id>; remember its window so the shortcut focuses it
  const query = port.sender?.url?.split("?")[1];
  const ownTab = query ? Number(new URLSearchParams(query).get("tab")) : null;
  const winId = ownTab === tabId ? port.sender?.tab?.windowId : undefined;
  if (winId != null) popupWins.set(tabId, winId);
  port.onDisconnect.addListener(() => {
    set.delete(port);
    if (!set.size) ports.delete(tabId);
    if (winId != null && popupWins.get(tabId) === winId) popupWins.delete(tabId);
  });

  // panel -> content script -> page
  port.onMessage.addListener((msg) => {
    chrome.tabs.sendMessage(tabId, { __lab: true, payload: msg }).catch(() => {});
  });
});

// content script -> every panel of that tab
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.__lab && sender.tab) {
    const set = ports.get(sender.tab.id);
    if (set) for (const port of set) port.postMessage(msg.payload);
  }
});

// a document (re)load drops the page-side agent: tell the panels
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== "loading") return;
  const set = ports.get(tabId);
  if (set) for (const port of set) port.postMessage({ source: "__lab_agent__", type: "navigated" });
});

chrome.commands?.onCommand.addListener((command) => {
  if (command !== "open-panel") return;
  chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    if (!tab || tab.id == null) return;
    const open = popupWins.get(tab.id);
    if (open != null) {
      chrome.windows.update(open, { focused: true }).catch(() => {
        popupWins.delete(tab.id);
        openPopup(tab.id);
      });
      return;
    }
    openPopup(tab.id);
  });
});

function openPopup(tabId) {
  const W = 1180;
  const H = 760;
  chrome.windows.create({ url: `panel.html?tab=${tabId}`, type: "popup", width: W, height: H }).then((win) => {
    popupWins.set(tabId, win.id);
    // Chrome opens the popup fullscreen when the active window is maximized: set the bounds again
    chrome.windows.update(win.id, { state: "normal" }).then(() => chrome.windows.update(win.id, { width: W, height: H })).catch(() => {});
  });
}
