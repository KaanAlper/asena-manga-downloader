/**
 * Chromium Manifest V3 Service Worker for Asena Manga Downloader Extension.
 * - Uses declarativeNetRequest session rules to attach Referer headers for hotlink-protected CDNs.
 * - Provides optional background-tab image extraction via chrome.scripting.executeScript.
 */
const RULE_ID_BASE = 7000;
const activeRules = new Map(); // prefix -> ruleId
let nextRuleId = RULE_ID_BASE;

async function registerRefererRule(prefix, referer) {
  if (!chrome.declarativeNetRequest || !prefix || !referer) return;

  let ruleId = activeRules.get(prefix);
  if (!ruleId) {
    ruleId = nextRuleId++;
    activeRules.set(prefix, ruleId);
  }

  let urlFilter = prefix;
  try {
    const u = new URL(prefix);
    urlFilter = `||${u.hostname}/`;
  } catch {
    // keep prefix as-is
  }

  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [ruleId],
    addRules: [
      {
        id: ruleId,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            {
              header: "Referer",
              operation: "set",
              value: referer,
            },
          ],
        },
        condition: {
          urlFilter,
          resourceTypes: ["xmlhttprequest", "image", "other"],
        },
      },
    ],
  });
}

async function clearRefererRules() {
  if (!chrome.declarativeNetRequest) return;
  const existing = await chrome.declarativeNetRequest.getSessionRules();
  const ids = existing.map((r) => r.id).filter((id) => id >= RULE_ID_BASE);
  if (ids.length > 0) {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ids });
  }
  activeRules.clear();
  nextRuleId = RULE_ID_BASE;
}

async function extractImagesInBackgroundTab(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 12000);
      function listener(tabId, info) {
        if (tabId === tab.id && info.status === "complete") {
          chrome.tabs.onUpdated.removeListener(listener);
          clearTimeout(timeout);
          setTimeout(resolve, 1800);
        }
      }
      chrome.tabs.onUpdated.addListener(listener);
    });

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const urls = [];
        for (const img of document.querySelectorAll("img")) {
          const src =
            img.getAttribute("data-src") ||
            img.getAttribute("data-lazy-src") ||
            img.getAttribute("data-original") ||
            img.currentSrc ||
            img.src;
          if (src && (src.startsWith("http://") || src.startsWith("https://"))) {
            urls.push(src);
          }
        }
        return urls;
      },
    });
    return Array.isArray(results) && Array.isArray(results[0]?.result)
      ? results[0].result
      : [];
  } finally {
    try {
      await chrome.tabs.remove(tab.id);
    } catch {
      // tab already closed
    }
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "BATCH_REGISTER_REFERER") {
    registerRefererRule(msg.prefix, msg.referer)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "BATCH_CLEAR_REFERERS") {
    clearRefererRules()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "BATCH_EXTRACT_VIA_TAB") {
    extractImagesInBackgroundTab(msg.url)
      .then((images) => sendResponse({ ok: true, images }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
