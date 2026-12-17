(() => {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const { StoreZip } = window.MangaZip;
  const PdfWriter = window.MangaPdf;
  const Parser = window.MangaParser;

  // DOM elements
  const $ = (id) => document.getElementById(id);
  const seriesUrlEl = $("seriesUrl");
  const seriesNameEl = $("seriesName");
  const patternInputEl = $("patternInput");
  const scanBtn = $("scanBtn");
  const toggleGenBtn = $("toggleGenBtn");
  const generatorBox = $("generatorBox");
  const genStartEl = $("genStart");
  const genEndEl = $("genEnd");
  const generateBtn = $("generateBtn");
  const autoDetectedBadge = $("autoDetectedBadge");

  const chapterCountBadge = $("chapterCountBadge");
  const searchInputEl = $("searchInput");
  const rangeInputEl = $("rangeInput");
  const applyRangeBtn = $("applyRangeBtn");
  const masterSelectAllEl = $("masterSelectAll");
  const sortButtons = Array.from(document.querySelectorAll(".sort-btn"));
  const manualOrderTag = $("manualOrderTag");
  const chapterListEl = $("chapterList");

  const structurePreview = $("structurePreview");
  const chapterFormatBtns = Array.from(document.querySelectorAll("#chapterFormatGroup .seg-btn"));
  const imageFormatBtns = Array.from(document.querySelectorAll("#imageFormatGroup .seg-btn"));
  const imageFormatGroupWrap = $("imageFormatGroupWrap");

  const outputModeEl = $("outputMode");
  const splitField = $("splitField");
  const splitMbEl = $("splitMb");
  const fileTemplateEl = $("fileTemplate");
  const concurrencyEl = $("concurrency");
  const chapterDelayEl = $("chapterDelay");
  const zeroPadEl = $("zeroPad");
  const jsFallbackEl = $("jsFallback");

  const startBtn = $("startBtn");
  const pauseBtn = $("pauseBtn");
  const cancelBtn = $("cancelBtn");
  const summaryText = $("summaryText");
  const statusBadge = $("statusBadge");
  const progressArea = $("progressArea");
  const progressLabel = $("progressLabel");
  const progressStats = $("progressStats");
  const progressFill = $("progressFill");
  const logBox = $("logBox");

  // State
  let chapters = []; // [{ id, url, num, numStr, title, dateText, dateMs, originalIndex, selected }]
  let sortKey = "num"; // 'num' | 'title' | 'date' | 'page' | 'manual'
  let sortDir = 1; // 1 = asc, -1 = desc
  let chapterFormat = "cbz"; // 'cbz' | 'pdf' | 'zip'
  let imageFormat = "original"; // 'original' | 'webp' | 'jpg' | 'png'
  let draggedId = null;
  let isRunning = false;
  let isPaused = false;
  let isCancelled = false;

  // Initialize from query param (?url=...)
  const params = new URLSearchParams(location.search);
  const initialUrl = params.get("url") || "";
  if (initialUrl && /^https?:\/\//i.test(initialUrl)) {
    seriesUrlEl.value = initialUrl;
  }

  function setStatus(text, kind = "") {
    statusBadge.textContent = text;
    statusBadge.className = `badge ${kind}`.trim();
  }

  function log(msg, level = "") {
    logBox.classList.remove("hidden");
    const div = document.createElement("div");
    div.className = `log-line ${level}`.trim();
    const t = new Date().toLocaleTimeString("en-US", { hour12: false });
    div.textContent = `[${t}] ${msg}`;
    logBox.appendChild(div);
    logBox.scrollTop = logBox.scrollHeight;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function waitIfPaused() {
    while (isPaused && !isCancelled) {
      await sleep(200);
    }
  }

  function updateSelectionSummary() {
    const selected = chapters.filter((c) => c.selected).length;
    chapterCountBadge.textContent = `${selected} / ${chapters.length} chapters`;
    masterSelectAllEl.disabled = chapters.length === 0;
    // Unchecks automatically whenever even 1 chapter is unchecked
    masterSelectAllEl.checked = chapters.length > 0 && selected === chapters.length;
    startBtn.disabled = isRunning || selected === 0;
    if (selected > 0) {
      const mode = outputModeEl.value === "zip" ? "Single ZIP" : "Separate Files";
      summaryText.textContent = `${selected} selected • ${chapterFormat.toUpperCase()} • ${mode}`;
    } else {
      summaryText.textContent = "";
    }
  }

  function updateSortUI() {
    for (const btn of sortButtons) {
      const key = btn.dataset.sort;
      const isActive = key === sortKey;
      btn.classList.toggle("active", isActive);
      const arrow = btn.querySelector(".sort-arrow");
      if (arrow) {
        arrow.textContent = isActive ? (sortDir === 1 ? "↑" : "↓") : "";
      }
    }
    manualOrderTag.classList.toggle("hidden", sortKey !== "manual");
  }

  function applySort() {
    if (sortKey === "manual") {
      updateSortUI();
      renderChapters();
      return;
    }
    const dir = sortDir;
    chapters.sort((a, b) => {
      if (sortKey === "num") {
        const diff = a.num - b.num;
        return diff !== 0 ? diff * dir : (a.originalIndex - b.originalIndex) * dir;
      }
      if (sortKey === "title") {
        return a.title.localeCompare(b.title, "tr", { numeric: true, sensitivity: "base" }) * dir;
      }
      if (sortKey === "date") {
        const aHas = typeof a.dateMs === "number";
        const bHas = typeof b.dateMs === "number";
        if (aHas && bHas && a.dateMs !== b.dateMs) {
          return (a.dateMs - b.dateMs) * dir;
        }
        if (aHas !== bHas) return aHas ? -1 : 1;
        return (a.num - b.num) * dir;
      }
      if (sortKey === "page") {
        return (a.originalIndex - b.originalIndex) * dir;
      }
      return 0;
    });
    updateSortUI();
    renderChapters();
  }

  function moveChapterById(id, delta) {
    const idx = chapters.findIndex((c) => c.id === id);
    if (idx === -1) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= chapters.length) return;
    const [item] = chapters.splice(idx, 1);
    chapters.splice(targetIdx, 0, item);
    sortKey = "manual";
    updateSortUI();
    renderChapters();
  }

  function reorderChapterDrag(fromId, toId, insertAfter) {
    if (!fromId || !toId || fromId === toId) return;
    const fromIdx = chapters.findIndex((c) => c.id === fromId);
    if (fromIdx === -1) return;
    const [item] = chapters.splice(fromIdx, 1);
    let toIdx = chapters.findIndex((c) => c.id === toId);
    if (toIdx === -1) {
      chapters.push(item);
    } else {
      if (insertAfter) toIdx += 1;
      chapters.splice(toIdx, 0, item);
    }
    sortKey = "manual";
    updateSortUI();
    renderChapters();
  }

  function renderChapters() {
    const q = (searchInputEl.value || "").trim().toLowerCase();
    chapterListEl.innerHTML = "";

    if (!chapters.length) {
      chapterListEl.innerHTML =
        '<div class="empty-state">No chapters found. Enter a chapter URL above and try <strong>Manual Range</strong>.</div>';
      updateSelectionSummary();
      return;
    }

    const frag = document.createDocumentFragment();
    chapters.forEach((ch, index) => {
      if (
        q &&
        !String(ch.numStr).toLowerCase().includes(q) &&
        !ch.title.toLowerCase().includes(q) &&
        !(ch.dateText || "").toLowerCase().includes(q)
      ) {
        return;
      }

      const row = document.createElement("div");
      row.className = `chapter-row ${ch.selected ? "checked" : ""}`;
      row.draggable = true;
      row.dataset.id = ch.id;
      row.title = ch.url;

      // Drag & drop handlers
      row.addEventListener("dragstart", (e) => {
        draggedId = ch.id;
        row.classList.add("dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", ch.id);
        }
      });

      row.addEventListener("dragend", () => {
        draggedId = null;
        row.classList.remove("dragging");
        chapterListEl.querySelectorAll(".drag-over-top, .drag-over-bottom").forEach((el) => {
          el.classList.remove("drag-over-top", "drag-over-bottom");
        });
      });

      row.addEventListener("dragover", (e) => {
        if (!draggedId || draggedId === ch.id) return;
        e.preventDefault();
        const rect = row.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        row.classList.toggle("drag-over-top", !after);
        row.classList.toggle("drag-over-bottom", after);
      });

      row.addEventListener("dragleave", () => {
        row.classList.remove("drag-over-top", "drag-over-bottom");
      });

      row.addEventListener("drop", (e) => {
        e.preventDefault();
        const rect = row.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        row.classList.remove("drag-over-top", "drag-over-bottom");
        reorderChapterDrag(draggedId, ch.id, after);
      });

      const handle = document.createElement("span");
      handle.className = "drag-handle";
      handle.textContent = "⋮⋮";
      handle.title = "Drag to reorder";

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "chapter-cb";
      cb.checked = ch.selected;
      cb.addEventListener("change", () => {
        ch.selected = cb.checked;
        row.classList.toggle("checked", ch.selected);
        updateSelectionSummary();
      });

      const main = document.createElement("div");
      main.className = "chapter-main";
      main.addEventListener("click", () => {
        ch.selected = !ch.selected;
        cb.checked = ch.selected;
        row.classList.toggle("checked", ch.selected);
        updateSelectionSummary();
      });

      const numSpan = document.createElement("span");
      numSpan.className = "chapter-num";
      numSpan.textContent = `#${ch.numStr}`;

      const titleSpan = document.createElement("span");
      titleSpan.className = "chapter-title";
      titleSpan.textContent = ch.title || `Chapter ${ch.numStr}`;

      const pathSpan = document.createElement("span");
      pathSpan.className = "chapter-url-hint";
      try {
        pathSpan.textContent = new URL(ch.url).pathname.split("/").filter(Boolean).pop() || "";
      } catch {
        pathSpan.textContent = "";
      }

      main.append(numSpan, titleSpan, pathSpan);

      const dateSpan = document.createElement("span");
      dateSpan.className = "chapter-date";
      dateSpan.textContent = ch.dateText || "";

      const moveBtns = document.createElement("div");
      moveBtns.className = "move-btns";

      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "move-btn";
      upBtn.textContent = "↑";
      upBtn.title = "Move up";
      upBtn.disabled = index === 0;
      upBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        moveChapterById(ch.id, -1);
      });

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "move-btn";
      downBtn.textContent = "↓";
      downBtn.title = "Move down";
      downBtn.disabled = index === chapters.length - 1;
      downBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        moveChapterById(ch.id, 1);
      });

      moveBtns.append(upBtn, downBtn);
      row.append(handle, cb, main, dateSpan, moveBtns);
      frag.appendChild(row);
    });

    chapterListEl.appendChild(frag);
    updateSelectionSummary();
  }

  // ---- Scan Chapters ----
  async function scanChapters() {
    const url = seriesUrlEl.value.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      alert("Please enter a valid manga page URL (https://...).");
      return;
    }

    scanBtn.disabled = true;
    setStatus("Scanning...", "running");
    logBox.innerHTML = "";
    log(`Fetching manga page: ${url}`);

    try {
      const resp = await fetch(url, { credentials: "include" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} (${resp.statusText})`);
      const html = await resp.text();

      const detectedTitle = Parser.extractSeriesTitle(html, url);
      if (!seriesNameEl.value.trim() || seriesNameEl.dataset.auto === "1") {
        seriesNameEl.value = detectedTitle;
        seriesNameEl.dataset.auto = "1";
      }

      // If pattern was auto-filled from a previous scan, don't force-filter a new scan with it
      const userPattern = patternInputEl.dataset.auto === "1" ? "" : patternInputEl.value.trim();
      const { chapters: found, detectedPattern } = Parser.detectChapters(html, url, userPattern);

      chapters = found.map((c) => ({ ...c, id: c.url, selected: true }));
      sortKey = "num";
      sortDir = 1;

      if (detectedPattern && !userPattern) {
        patternInputEl.value = detectedPattern;
        patternInputEl.dataset.auto = "1";
        patternInputEl.classList.add("has-badge");
        autoDetectedBadge.classList.remove("hidden");
      } else if (!detectedPattern && !userPattern) {
        autoDetectedBadge.classList.add("hidden");
        patternInputEl.classList.remove("has-badge");
      }

      if (chapters.length > 0) {
        const maxNum = Math.max(...chapters.map((c) => c.num));
        genEndEl.value = String(Math.ceil(maxNum));
        log(`Found ${chapters.length} chapters (${chapters[0].numStr} → ${chapters[chapters.length - 1].numStr}).`, "ok");
        setStatus(`${chapters.length} chapters ready`, "done");
      } else {
        log("No chapter links found in page HTML. Try entering an example URL and using 'Manual Range'.", "warn");
        setStatus("No chapters found", "error");
      }

      applySort();
      updateStructurePreview();
    } catch (err) {
      log(`Scan error: ${err.message}`, "err");
      setStatus("Error", "error");
    } finally {
      scanBtn.disabled = false;
    }
  }

  // ---- Generate Chapters from Pattern ----
  function generateFromPattern() {
    const seriesUrl = seriesUrlEl.value.trim();
    const pattern = patternInputEl.value.trim();
    if (!pattern) {
      alert("Please enter an example chapter URL (e.g. https://example.com/manga/my-series/chapter-12) or pattern (chapter-{n}).");
      return;
    }
    const parsed = Parser.parseExamplePattern(pattern, seriesUrl);
    if (!parsed) {
      alert("Could not find a chapter number in that URL. Example: .../chapter-12 or chapter-{n}");
      return;
    }
    const start = Number(genStartEl.value);
    const end = Number(genEndEl.value);
    const generated = Parser.generateChaptersFromRange(pattern, seriesUrl, start, end, 1);
    chapters = generated.map((c) => ({ ...c, id: c.url, selected: true }));
    sortKey = "num";
    sortDir = 1;
    if (!seriesNameEl.value.trim() && seriesUrl) {
      seriesNameEl.value = Parser.extractSeriesTitle("", seriesUrl);
      seriesNameEl.dataset.auto = "1";
    }
    log(`Created ${chapters.length} chapter links (${start} → ${end}).`, "ok");
    setStatus(`${chapters.length} chapters ready`, "done");
    applySort();
    updateStructurePreview();
  }

  // ---- Fetch with retry ----
  async function fetchBytesWithRetry(url, retries = 3) {
    let lastErr;
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const resp = await fetch(url, { credentials: "include" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const buf = await resp.arrayBuffer();
        const ct = resp.headers.get("content-type") || "";
        return { bytes: new Uint8Array(buf), contentType: ct };
      } catch (err) {
        lastErr = err;
        if (attempt < retries) {
          await sleep(400 * attempt);
        }
      }
    }
    throw lastErr;
  }

  async function registerRefererForUrls(imageUrls, refererUrl) {
    const origins = new Set();
    for (const u of imageUrls) {
      try {
        origins.add(new URL(u).origin + "/");
      } catch {
        // ignore
      }
    }
    for (const prefix of origins) {
      try {
        await api.runtime.sendMessage({
          type: "BATCH_REGISTER_REFERER",
          prefix,
          referer: refererUrl,
        });
      } catch {
        // ignore
      }
    }
  }

  async function saveBlobToDownloads(blob, filename) {
    const objUrl = URL.createObjectURL(blob);
    try {
      await api.downloads.download({
        url: objUrl,
        filename,
        saveAs: false,
      });
      // Give browser time to start reading the blob URL
      setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
    } catch (err) {
      URL.revokeObjectURL(objUrl);
      throw err;
    }
  }

  /**
   * Convert raw image bytes to target format ('webp' | 'jpg' | 'png') via Canvas,
   * or return raw bytes untouched if targetFormat === 'original' and dimensions aren't needed.
   */
  async function convertImageBytes(rawBytes, contentType, url, targetFormat) {
    const srcExt = Parser.guessImageExtension(url, contentType);
    if (targetFormat === "original") {
      return { bytes: rawBytes, ext: srcExt, width: 0, height: 0 };
    }

    // Fast path for JPG -> JPG: avoid re-encoding if already JPEG
    if (targetFormat === "jpg" && srcExt === "jpg") {
      const dims = PdfWriter.getJpegDimensions(rawBytes);
      if (dims) {
        return { bytes: rawBytes, ext: "jpg", width: dims.width, height: dims.height };
      }
    }

    // Fast path for same format (webp->webp or png->png)
    if (targetFormat === srcExt && (targetFormat === "webp" || targetFormat === "png")) {
      return { bytes: rawBytes, ext: srcExt, width: 0, height: 0 };
    }

    const mime =
      targetFormat === "jpg" ? "image/jpeg" :
      targetFormat === "png" ? "image/png" : "image/webp";
    const quality = targetFormat === "png" ? undefined : 0.92;

    const srcBlob = new Blob([rawBytes], { type: contentType || `image/${srcExt === "jpg" ? "jpeg" : srcExt}` });
    const bitmap = await createImageBitmap(srcBlob);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (targetFormat === "jpg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(bitmap, 0, 0);
      const outBlob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error(`Could not convert image to ${targetFormat.toUpperCase()}`))),
          mime,
          quality
        );
      });
      const outBuf = await outBlob.arrayBuffer();
      return {
        bytes: new Uint8Array(outBuf),
        ext: targetFormat,
        width: bitmap.width,
        height: bitmap.height,
      };
    } finally {
      bitmap.close();
    }
  }

  function updateStructurePreview() {
    const series = Parser.sanitizeFilename(seriesNameEl.value.trim() || "MySeries");
    const pad = zeroPadEl.checked ? 3 : 0;
    const chFile = Parser.formatChapterFilename("1", fileTemplateEl.value.trim(), pad, chapterFormat);
    const imgExt = imageFormat === "original" ? "webp" : imageFormat;
    const isOuterZip = outputModeEl.value === "zip";
    const outer = isOuterZip ? `${series}.zip` : `Downloads/${series}/`;

    if (chapterFormat === "pdf") {
      structurePreview.textContent = `${outer} → ${chFile}`;
    } else {
      structurePreview.textContent = `${outer} → ${chFile} → 001.${imgExt}`;
    }
  }

  async function downloadChapterArtifact(ch, opts, onPageProgress) {
    const { concurrency, useJsFallback, padDigits, fileTemplate, chapterFmt, imageFmt } = opts;

    // 1. Fast zero-scroll HTML fetch
    const resp = await fetch(ch.url, { credentials: "include" });
    if (!resp.ok) throw new Error(`Could not open chapter page (HTTP ${resp.status})`);
    const html = await resp.text();

    let imageUrls = Parser.extractChapterImages(html, ch.url);

    // 2. Optional JS/SPA fallback ONLY if 0 images found and user enabled it
    if (imageUrls.length === 0 && useJsFallback) {
      log(`Chapter ${ch.numStr}: No images in raw HTML, trying background tab...`, "warn");
      const res = await api.runtime.sendMessage({ type: "BATCH_EXTRACT_VIA_TAB", url: ch.url });
      if (res && res.ok && Array.isArray(res.images)) {
        imageUrls = res.images;
      }
    }

    if (imageUrls.length === 0) {
      throw new Error("No images found");
    }

    await registerRefererForUrls(imageUrls, ch.url);

    // 3. Download all pages in parallel pool
    const results = new Array(imageUrls.length);
    let completed = 0;
    let cursor = 0;

    async function worker() {
      while (cursor < imageUrls.length && !isCancelled) {
        await waitIfPaused();
        if (isCancelled) return;
        const idx = cursor++;
        const imgUrl = imageUrls[idx];
        try {
          const data = await fetchBytesWithRetry(imgUrl, 3);
          results[idx] = { ok: true, url: imgUrl, ...data };
        } catch (err) {
          results[idx] = { ok: false, url: imgUrl, error: err.message };
        }
        completed++;
        onPageProgress(completed, imageUrls.length);
      }
    }

    const workers = [];
    const poolSize = Math.max(1, Math.min(concurrency, imageUrls.length));
    for (let i = 0; i < poolSize; i++) workers.push(worker());
    await Promise.all(workers);

    if (isCancelled) return null;

    // 4. Package according to selected format (cbz | pdf | zip)
    let savedPages = 0;
    let failedPages = 0;
    const filename = Parser.formatChapterFilename(ch.numStr, fileTemplate, padDigits, chapterFmt);

    if (chapterFmt === "pdf") {
      const pdfPages = [];
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (!r || !r.ok) {
          failedPages++;
          continue;
        }
        try {
          const conv = await convertImageBytes(r.bytes, r.contentType, r.url, "jpg");
          pdfPages.push({ jpegBytes: conv.bytes, width: conv.width, height: conv.height });
          savedPages++;
        } catch {
          failedPages++;
        }
      }
      if (savedPages === 0) throw new Error("No pages could be converted for PDF");
      return {
        filename,
        bytes: PdfWriter.buildPdfFromJpegs(pdfPages),
        mime: "application/pdf",
        savedPages,
        failedPages,
      };
    }

    // CBZ or inner Image-ZIP (STORE)
    const archive = new StoreZip();
    const pagePad = Math.max(3, String(imageUrls.length).length);

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (!r || !r.ok) {
        failedPages++;
        continue;
      }
      try {
        const conv = await convertImageBytes(r.bytes, r.contentType, r.url, imageFmt);
        const pageName = `${String(i + 1).padStart(pagePad, "0")}.${conv.ext}`;
        archive.addFile(pageName, conv.bytes);
        savedPages++;
      } catch {
        // Fallback to raw original bytes if conversion fails
        const ext = Parser.guessImageExtension(r.url, r.contentType);
        archive.addFile(`${String(i + 1).padStart(pagePad, "0")}.${ext}`, r.bytes);
        savedPages++;
      }
    }

    if (savedPages === 0) {
      throw new Error("No pages could be downloaded");
    }

    return {
      filename,
      bytes: archive.toUint8Array(),
      mime: chapterFmt === "cbz" ? "application/vnd.comicbook+zip" : "application/zip",
      savedPages,
      failedPages,
    };
  }

  // ---- Main Batch Runner ----
  async function startBatchDownload() {
    const queue = chapters.filter((c) => c.selected);
    if (!queue.length) return;

    const seriesName = Parser.sanitizeFilename(seriesNameEl.value.trim() || "MySeries");
    const outputMode = outputModeEl.value; // 'zip' | 'folder'
    const splitBytes = Math.max(0, Number(splitMbEl.value) || 0) * 1024 * 1024;
    const fileTemplate = fileTemplateEl.value.trim() || `chapter-{n}.${chapterFormat}`;
    const padDigits = zeroPadEl.checked ? Math.max(3, String(Math.ceil(Math.max(...queue.map((c) => c.num)))).length) : 0;
    const concurrency = Math.max(1, Math.min(10, Number(concurrencyEl.value) || 4));
    const chapterDelay = Math.max(0, Number(chapterDelayEl.value) || 0);
    const useJsFallback = jsFallbackEl.checked;
    const chapterFmt = chapterFormat;
    const imageFmt = imageFormat;

    isRunning = true;
    isPaused = false;
    isCancelled = false;

    startBtn.disabled = true;
    scanBtn.disabled = true;
    pauseBtn.classList.remove("hidden");
    cancelBtn.classList.remove("hidden");
    pauseBtn.textContent = "Pause";
    progressArea.classList.remove("hidden");
    setStatus("Downloading...", "running");

    let outerZip = outputMode === "zip" ? new StoreZip() : null;
    let partIndex = 1;
    let partFirstCh = null;
    let partLastCh = null;
    let totalBytes = 0;
    let doneCount = 0;
    let failedChapters = 0;

    async function flushOuterZip(isFinal = false) {
      if (!outerZip || outerZip.fileCount === 0) return;
      const zipName =
        partIndex === 1 && isFinal
          ? `${seriesName}.zip`
          : `${seriesName}_${partFirstCh}-${partLastCh}.zip`;
      log(`Saving archive: ${zipName} (${outerZip.fileCount} chapters, ${formatBytes(outerZip.estimatedBytes)})`, "ok");
      const blob = outerZip.toBlob("application/zip");
      await saveBlobToDownloads(blob, zipName);
      outerZip = new StoreZip();
      partIndex++;
      partFirstCh = null;
      partLastCh = null;
    }

    log(`Batch download started: ${seriesName} — ${queue.length} chapters (${chapterFmt.toUpperCase()} • ${imageFmt.toUpperCase()})`);

    try {
      for (let i = 0; i < queue.length; i++) {
        await waitIfPaused();
        if (isCancelled) break;

        const ch = queue[i];
        progressLabel.textContent = `Downloading Chapter ${ch.numStr}...`;
        progressStats.textContent = `${i}/${queue.length} chapters • ${formatBytes(totalBytes)}`;
        progressFill.style.width = `${Math.round((i / queue.length) * 100)}%`;

        try {
          const result = await downloadChapterArtifact(
            ch,
            { concurrency, useJsFallback, padDigits, fileTemplate, chapterFmt, imageFmt },
            (pDone, pTotal) => {
              progressLabel.textContent = `Chapter ${ch.numStr} — page ${pDone}/${pTotal}`;
            }
          );

          if (!result || isCancelled) break;

          totalBytes += result.bytes.length;
          doneCount++;

          if (outputMode === "folder") {
            const fileBlob = new Blob([result.bytes], { type: result.mime });
            await saveBlobToDownloads(fileBlob, `${seriesName}/${result.filename}`);
            log(`✓ ${seriesName}/${result.filename} (${result.savedPages} pages, ${formatBytes(result.bytes.length)})`, "ok");
          } else {
            if (
              splitBytes > 0 &&
              outerZip.fileCount > 0 &&
              outerZip.estimatedBytes + result.bytes.length > splitBytes
            ) {
              await flushOuterZip(false);
            }
            if (partFirstCh === null) partFirstCh = ch.numStr;
            partLastCh = ch.numStr;
            outerZip.addFile(result.filename, result.bytes);
            const warnNote = result.failedPages > 0 ? ` (${result.failedPages} failed pages)` : "";
            log(`✓ Added ${result.filename} (${result.savedPages} pages, ${formatBytes(result.bytes.length)})${warnNote}`, result.failedPages > 0 ? "warn" : "ok");
          }
        } catch (err) {
          failedChapters++;
          log(`✗ Skipped Chapter ${ch.numStr}: ${err.message}`, "err");
        }

        progressStats.textContent = `${i + 1}/${queue.length} chapters • ${formatBytes(totalBytes)}`;
        progressFill.style.width = `${Math.round(((i + 1) / queue.length) * 100)}%`;

        if (chapterDelay > 0 && i < queue.length - 1 && !isCancelled) {
          await sleep(chapterDelay);
        }
      }

      if (!isCancelled && outputMode === "zip" && outerZip && outerZip.fileCount > 0) {
        await flushOuterZip(true);
      }

      if (isCancelled) {
        setStatus("Cancelled", "error");
        log("Download cancelled by user.", "warn");
      } else {
        setStatus("Done", "done");
        progressLabel.textContent = `Done! ${doneCount} chapters downloaded${failedChapters ? `, ${failedChapters} failed` : ""}.`;
        log(`Finished! Total ${doneCount} chapters, ${formatBytes(totalBytes)}.`, "ok");
      }
    } finally {
      isRunning = false;
      isPaused = false;
      scanBtn.disabled = false;
      pauseBtn.classList.add("hidden");
      cancelBtn.classList.add("hidden");
      updateSelectionSummary();
      try {
        await api.runtime.sendMessage({ type: "BATCH_CLEAR_REFERERS" });
      } catch {
        // ignore
      }
    }
  }

  // ---- Event Listeners ----
  seriesNameEl.addEventListener("input", () => {
    seriesNameEl.dataset.auto = "0";
    updateStructurePreview();
  });

  fileTemplateEl.addEventListener("input", updateStructurePreview);
  zeroPadEl.addEventListener("change", updateStructurePreview);

  chapterFormatBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      chapterFormat = btn.dataset.value;
      chapterFormatBtns.forEach((b) => b.classList.toggle("active", b === btn));
      // Keep fileTemplate extension synced
      const base = (fileTemplateEl.value.trim() || "chapter-{n}").replace(/\.(cbz|pdf|zip)$/i, "");
      fileTemplateEl.value = `${base}.${chapterFormat}`;
      // PDF always embeds JPEG pages
      imageFormatGroupWrap.classList.toggle("disabled", chapterFormat === "pdf");
      updateStructurePreview();
      updateSelectionSummary();
    });
  });

  imageFormatBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      imageFormat = btn.dataset.value;
      imageFormatBtns.forEach((b) => b.classList.toggle("active", b === btn));
      updateStructurePreview();
    });
  });

  patternInputEl.addEventListener("input", () => {
    patternInputEl.dataset.auto = "0";
    autoDetectedBadge.classList.add("hidden");
    patternInputEl.classList.remove("has-badge");
    const p = Parser.parseExamplePattern(patternInputEl.value.trim(), seriesUrlEl.value.trim());
    if (p && p.detectedNum) {
      genEndEl.value = String(Math.ceil(p.detectedNum));
    }
  });

  scanBtn.addEventListener("click", scanChapters);

  toggleGenBtn.addEventListener("click", () => {
    generatorBox.classList.toggle("hidden");
    const p = Parser.parseExamplePattern(patternInputEl.value.trim(), seriesUrlEl.value.trim());
    if (p && p.detectedNum) {
      genEndEl.value = String(Math.ceil(p.detectedNum));
    }
  });

  generateBtn.addEventListener("click", generateFromPattern);

  searchInputEl.addEventListener("input", renderChapters);

  // Master select-all checkbox (top of list)
  masterSelectAllEl.addEventListener("change", () => {
    const target = masterSelectAllEl.checked;
    chapters.forEach((c) => (c.selected = target));
    renderChapters();
  });

  // Sort menu buttons — clicking active flips direction; checkboxes are preserved!
  sortButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.sort;
      if (sortKey === key) {
        sortDir *= -1;
      } else {
        sortKey = key;
        sortDir = 1;
      }
      applySort();
    });
  });

  applyRangeBtn.addEventListener("click", () => {
    const raw = rangeInputEl.value.trim();
    const m = raw.match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)$/);
    if (!m) {
      alert("Enter a range like '1-50' or '10-25'.");
      return;
    }
    const lo = parseFloat(m[1]);
    const hi = parseFloat(m[2]);
    chapters.forEach((c) => {
      c.selected = c.num >= lo && c.num <= hi;
    });
    renderChapters();
  });

  outputModeEl.addEventListener("change", () => {
    splitField.classList.toggle("hidden", outputModeEl.value !== "zip");
    updateSelectionSummary();
    updateStructurePreview();
  });

  startBtn.addEventListener("click", startBatchDownload);

  pauseBtn.addEventListener("click", () => {
    isPaused = !isPaused;
    pauseBtn.textContent = isPaused ? "Resume" : "Pause";
    setStatus(isPaused ? "Paused" : "Downloading...", isPaused ? "" : "running");
  });

  cancelBtn.addEventListener("click", () => {
    isCancelled = true;
    isPaused = false;
  });

  updateStructurePreview();
  updateSortUI();

  // Auto-scan only if opened from a specific manga page (not a site's root homepage)
  if (seriesUrlEl.value) {
    try {
      const u = new URL(seriesUrlEl.value);
      if (u.pathname && u.pathname !== "/") {
        scanChapters();
      }
    } catch {
      // ignore
    }
  }
})();
