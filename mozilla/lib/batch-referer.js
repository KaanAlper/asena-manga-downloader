/**
 * Lightweight background Referer helper for the Batch CBZ/ZIP downloader.
 * Only modifies headers for URLs explicitly registered by batch.js during active downloads.
 */
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  if (!api || !api.runtime || !api.webRequest) return;

  // Map<originOrPrefix, refererUrl>
  const refererRules = new Map();

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "BATCH_REGISTER_REFERER") {
      if (msg.prefix && msg.referer) {
        refererRules.set(msg.prefix, msg.referer);
      }
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === "BATCH_CLEAR_REFERERS") {
      refererRules.clear();
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === "BATCH_EXTRACT_VIA_TAB") {
      extractImagesInBackgroundTab(msg.url)
        .then((images) => sendResponse({ ok: true, images }))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
  });

  api.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
      if (refererRules.size === 0) return;
      // Only touch requests initiated by the extension itself (tabId === -1 or moz-extension origin)
      const isExt =
        details.tabId === -1 ||
        (details.originUrl && details.originUrl.startsWith("moz-extension://")) ||
        (details.initiator && details.initiator.startsWith("chrome-extension://"));
      if (!isExt) return;

      let matchedReferer = null;
      for (const [prefix, ref] of refererRules.entries()) {
        if (details.url.startsWith(prefix)) {
          matchedReferer = ref;
          break;
        }
      }
      if (!matchedReferer) return;

      const headers = details.requestHeaders || [];
      let found = false;
      for (const h of headers) {
        if (h.name.toLowerCase() === "referer") {
          h.value = matchedReferer;
          found = true;
          break;
        }
      }
      if (!found) {
        headers.push({ name: "Referer", value: matchedReferer });
      }
      return { requestHeaders: headers };
    },
    { urls: ["http://*/*", "https://*/*"] },
    ["blocking", "requestHeaders"]
  );

  /**
   * Optional JS/SPA fallback: opens an inactive tab, waits for DOM images, extracts URLs, closes tab.
   */
  async function extractImagesInBackgroundTab(url) {
    const tab = await api.tabs.create({ url, active: false });
    try {
      await new Promise((resolve) => {
        const timeout = setTimeout(resolve, 12000);
        function listener(tabId, info) {
          if (tabId === tab.id && info.status === "complete") {
            api.tabs.onUpdated.removeListener(listener);
            clearTimeout(timeout);
            setTimeout(resolve, 1800);
          }
        }
        api.tabs.onUpdated.addListener(listener);
      });

      const results = await api.tabs.executeScript(tab.id, {
        code: `(() => {
          const urls = [];
          for (const img of document.querySelectorAll('img')) {
            const src = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || img.currentSrc || img.src;
            if (src && (src.startsWith('http://') || src.startsWith('https://'))) {
              urls.push(src);
            }
          }
          return urls;
        })();`,
      });
      return Array.isArray(results) && Array.isArray(results[0]) ? results[0] : [];
    } finally {
      try {
        await api.tabs.remove(tab.id);
      } catch {
        // already closed
      }
    }
  }
})();
