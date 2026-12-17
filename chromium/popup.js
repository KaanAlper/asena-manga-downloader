(() => {
  const { StoreZip } = window.MangaZip;
  const PdfWriter = window.MangaPdf;
  const Parser = window.MangaParser;

  const pageCountEl = document.getElementById("pageCount");
  const pageLabelEl = document.getElementById("pageLabel");
  const progressFillEl = document.getElementById("progressFill");
  const primaryBtn = document.getElementById("primaryBtn");
  const primaryTextEl = document.getElementById("primaryText");
  const pdfBtn = document.getElementById("pdfBtn");
  const statusLineEl = document.getElementById("statusLine");
  const openBatchBtn = document.getElementById("openBatchBtn");

  let activeTab = null;
  let detectedImages = [];
  let isBusy = false;

  async function scanCurrentTab() {
    if (isBusy) return;
    isBusy = true;
    primaryBtn.disabled = true;
    primaryTextEl.textContent = "Scanning...";
    statusLineEl.textContent = "Scanning current page...";
    progressFillEl.style.width = "30%";

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      activeTab = tab || null;

      if (!activeTab || !activeTab.url || !/^https?:\/\//i.test(activeTab.url)) {
        throw new Error("Open a manga page first.");
      }

      const resp = await fetch(activeTab.url, { credentials: "include" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      detectedImages = Parser.extractChapterImages(html, activeTab.url);

      // Fallback to live DOM <img> elements if raw HTML returned 0 (SPA/JS sites)
      if (detectedImages.length === 0 && activeTab.id) {
        const res = await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          func: () =>
            Array.from(document.querySelectorAll("img"))
              .map(
                (img) =>
                  img.getAttribute("data-src") ||
                  img.getAttribute("data-lazy-src") ||
                  img.getAttribute("data-original") ||
                  img.currentSrc ||
                  img.src
              )
              .filter((u) => u && /^https?:\/\//i.test(u)),
        });
        const domUrls = res?.[0]?.result || [];
        if (domUrls.length > 0) {
          detectedImages = Parser.extractChapterImages(
            domUrls.map((u) => `<img src="${u}">`).join(""),
            activeTab.url
          );
        }
      }

      pageCountEl.textContent = String(detectedImages.length);
      pageLabelEl.textContent = detectedImages.length === 1 ? "image source" : "image sources";
      progressFillEl.style.width = detectedImages.length > 0 ? "100%" : "0%";

      if (detectedImages.length > 0) {
        primaryTextEl.textContent = "Download CBZ";
        pdfBtn.classList.remove("hidden");
        statusLineEl.textContent = `Found ${detectedImages.length} pages. Ready to download.`;
      } else {
        primaryTextEl.textContent = "Detect manga images";
        pdfBtn.classList.add("hidden");
        statusLineEl.textContent = "No chapter images found. Use Batch Downloader for series pages.";
      }
    } catch (err) {
      progressFillEl.style.width = "0%";
      primaryTextEl.textContent = "Detect manga images";
      statusLineEl.textContent = err.message || "Could not scan this page.";
    } finally {
      isBusy = false;
      primaryBtn.disabled = false;
    }
  }

  async function toJpegPage(rawBytes, contentType, url) {
    const srcExt = Parser.guessImageExtension(url, contentType);
    if (srcExt === "jpg") {
      const dims = PdfWriter.getJpegDimensions(rawBytes);
      if (dims) return { jpegBytes: rawBytes, width: dims.width, height: dims.height };
    }
    const blob = new Blob([rawBytes], { type: contentType || "image/webp" });
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0);
      const outBlob = await new Promise((res, rej) =>
        canvas.toBlob((b) => (b ? res(b) : rej(new Error("JPEG encode failed"))), "image/jpeg", 0.92)
      );
      return {
        jpegBytes: new Uint8Array(await outBlob.arrayBuffer()),
        width: bitmap.width,
        height: bitmap.height,
      };
    } finally {
      bitmap.close();
    }
  }

  async function downloadChapter(format) {
    if (isBusy || !activeTab || detectedImages.length === 0) return;
    isBusy = true;
    primaryBtn.disabled = true;
    pdfBtn.disabled = true;
    progressFillEl.style.width = "0%";
    statusLineEl.textContent = `Downloading ${detectedImages.length} pages...`;

    try {
      const origins = new Set();
      for (const u of detectedImages) {
        try {
          origins.add(new URL(u).origin + "/");
        } catch {
          // ignore
        }
      }
      for (const prefix of origins) {
        await chrome.runtime.sendMessage({
          type: "BATCH_REGISTER_REFERER",
          prefix,
          referer: activeTab.url,
        });
      }

      const pages = [];
      for (let i = 0; i < detectedImages.length; i++) {
        const url = detectedImages[i];
        const resp = await fetch(url, { credentials: "include" });
        if (resp.ok) {
          pages.push({
            url,
            bytes: new Uint8Array(await resp.arrayBuffer()),
            contentType: resp.headers.get("content-type") || "",
          });
        }
        progressFillEl.style.width = `${Math.round(((i + 1) / detectedImages.length) * 100)}%`;
        statusLineEl.textContent = `Downloaded ${i + 1} / ${detectedImages.length}...`;
      }

      if (pages.length === 0) throw new Error("No pages downloaded.");

      const baseName = Parser.sanitizeFilename(activeTab.title || "chapter", "chapter");
      let outBlob;
      let filename;

      if (format === "pdf") {
        statusLineEl.textContent = "Building PDF...";
        const pdfPages = [];
        for (const p of pages) {
          pdfPages.push(await toJpegPage(p.bytes, p.contentType, p.url));
        }
        outBlob = new Blob([PdfWriter.buildPdfFromJpegs(pdfPages)], { type: "application/pdf" });
        filename = `${baseName}.pdf`;
      } else {
        const cbz = new StoreZip();
        const pad = Math.max(3, String(pages.length).length);
        pages.forEach((p, idx) => {
          const ext = Parser.guessImageExtension(p.url, p.contentType);
          cbz.addFile(`${String(idx + 1).padStart(pad, "0")}.${ext}`, p.bytes);
        });
        outBlob = cbz.toBlob("application/vnd.comicbook+zip");
        filename = `${baseName}.cbz`;
      }

      const objUrl = URL.createObjectURL(outBlob);
      await chrome.downloads.download({ url: objUrl, filename, saveAs: false });
      setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
      statusLineEl.textContent = `Saved ${filename} (${pages.length} pages).`;
    } catch (err) {
      statusLineEl.textContent = `Error: ${err.message}`;
    } finally {
      isBusy = false;
      primaryBtn.disabled = false;
      pdfBtn.disabled = false;
      try {
        await chrome.runtime.sendMessage({ type: "BATCH_CLEAR_REFERERS" });
      } catch {
        // ignore
      }
    }
  }

  primaryBtn.addEventListener("click", () => {
    if (detectedImages.length > 0) {
      downloadChapter("cbz");
    } else {
      scanCurrentTab();
    }
  });

  pdfBtn.addEventListener("click", () => downloadChapter("pdf"));

  openBatchBtn.addEventListener("click", async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = chrome.runtime.getURL("batch.html") + (tab?.url ? `?url=${encodeURIComponent(tab.url)}` : "");
    await chrome.tabs.create({ url, active: true });
    window.close();
  });
})();
