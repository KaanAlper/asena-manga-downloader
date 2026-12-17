/**
 * Zero-scroll HTML & script-JSON parser for manga series chapters and chapter page images.
 * Works in both Browser (extension pages) and Node.js (automated tests).
 */
(function (root) {
  function decodeHtmlEntities(str) {
    if (!str) return "";
    return str
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function resolveUrl(raw, baseUrl) {
    if (!raw) return null;
    const cleaned = decodeHtmlEntities(String(raw).trim());
    if (!cleaned || cleaned.startsWith("javascript:") || cleaned.startsWith("mailto:") || cleaned.startsWith("#")) {
      return null;
    }
    try {
      const u = new URL(cleaned, baseUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      return u.href;
    } catch {
      return null;
    }
  }

  function normalizeChapterUrl(urlStr) {
    try {
      const u = new URL(urlStr);
      u.hash = "";
      u.pathname = u.pathname.replace(/\/+$/, "") || "/";
      return u.href;
    } catch {
      return urlStr;
    }
  }

  function sanitizeFilename(name, fallback = "Manga") {
    const cleaned = (name || "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/, "");
    return cleaned.slice(0, 90) || fallback;
  }

  /**
   * Extract clean series title from HTML (JSON-LD ComicSeries -> og:title -> <title> -> URL slug).
   */
  function extractSeriesTitle(html, pageUrl) {
    // 1. JSON-LD ComicSeries / Book
    const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = ldRegex.exec(html)) !== null) {
      try {
        const obj = JSON.parse(m[1].trim());
        const items = Array.isArray(obj) ? obj : [obj];
        for (const it of items) {
          if (it && typeof it.name === "string" && it.name.trim()) {
            const t = String(it["@type"] || "").toLowerCase();
            if (t.includes("comic") || t.includes("book") || t.includes("series") || t.includes("creative")) {
              return sanitizeFilename(decodeHtmlEntities(it.name));
            }
          }
        }
      } catch {
        // ignore invalid JSON-LD
      }
    }

    // 2. og:title or <title>
    const ogMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const rawTitle = decodeHtmlEntities((ogMatch && ogMatch[1]) || (titleMatch && titleMatch[1]) || "");
    if (rawTitle) {
      const cleaned = rawTitle
        .replace(/\s*[\|\-–—:]\s*[^\|\-–—:]+$/, "")
        .replace(/\b(manga\s*oku|türkçe\s*oku|read\s*online|read\s*manga|online\s*oku|manga)\b/gi, "")
        .replace(/\s+/g, " ")
        .trim();
      if (cleaned.length >= 2) {
        return sanitizeFilename(cleaned);
      }
    }

    // 3. URL slug fallback
    try {
      const u = new URL(pageUrl);
      const segs = u.pathname.split("/").filter(Boolean);
      const slug = segs[segs.length - 1] || u.hostname;
      const pretty = decodeURIComponent(slug)
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
      return sanitizeFilename(pretty);
    } catch {
      return "Manga";
    }
  }

  /**
   * Parse an example chapter URL (e.g. https://example.com/manga/ornek-seri/bolum-12)
   * or pattern (e.g. bolum-{n}) into a matcher regex and URL generator.
   */
  function parseExamplePattern(patternInput, seriesUrl) {
    const raw = (patternInput || "").trim();
    if (!raw) return null;

    // Case A: Explicit {n} placeholder
    if (raw.includes("{n}")) {
      let fullTemplate = raw;
      if (!/^https?:\/\//i.test(raw)) {
        try {
          const base = seriesUrl.replace(/\/+$/, "");
          fullTemplate = raw.startsWith("/")
            ? new URL(raw, seriesUrl).href
            : `${base}/${raw}`;
        } catch {
          fullTemplate = raw;
        }
      }
      const norm = fullTemplate.replace(/\/+$/, "");
      const [prefix, suffix] = norm.split("{n}");
      const regex = new RegExp(
        "^" + escapeRegex(prefix) + "(\\d+(?:[.-]\\d+)?)" + escapeRegex(suffix || "") + "/?$",
        "i"
      );
      return {
        template: norm,
        prefix,
        suffix: suffix || "",
        regex,
        detectedNum: null,
        buildUrl: (num) => `${prefix}${num}${suffix || ""}`,
      };
    }

    // Case B: Full or relative example chapter URL like https://example.com/manga/ornek-seri/bolum-12
    const resolved = resolveUrl(raw, seriesUrl) || raw;
    const norm = normalizeChapterUrl(resolved);

    // Find the last numeric token in the pathname
    let u;
    try {
      u = new URL(norm);
    } catch {
      return null;
    }

    const path = u.pathname;
    // Match last number (including decimals like 255.5 or 255-5 after a separator)
    const numMatch = path.match(/^(.*?)(\d+(?:[.-]\d+)?)([^/\d]*)$/);
    if (!numMatch) return null;

    const pathPrefix = numMatch[1];
    const numStr = numMatch[2];
    const pathSuffix = numMatch[3] || "";
    const prefix = `${u.origin}${pathPrefix}`;
    const suffix = pathSuffix;
    const regex = new RegExp(
      "^" + escapeRegex(prefix) + "(\\d+(?:[.-]\\d+)?)" + escapeRegex(suffix) + "/?$",
      "i"
    );
    const detectedNum = parseFloat(numStr.replace("-", "."));

    return {
      template: `${prefix}{n}${suffix}`,
      prefix,
      suffix,
      regex,
      detectedNum: Number.isFinite(detectedNum) ? detectedNum : null,
      buildUrl: (num) => `${prefix}${num}${suffix}`,
    };
  }

  /**
   * Parse chapter number from a URL path or link text.
   */
  function parseChapterNum(numStr) {
    if (!numStr) return NaN;
    // Handle 12-5 -> 12.5
    const normalized = String(numStr).replace(/-/g, ".");
    const val = parseFloat(normalized);
    return Number.isFinite(val) ? val : NaN;
  }

  const MONTHS_MAP = {
    // Turkish
    ocak: 0, oca: 0,
    "şubat": 1, subat: 1, "şub": 1, sub: 1,
    mart: 2, mar: 2,
    nisan: 3, nis: 3,
    "mayıs": 4, mayis: 4, may: 4,
    haziran: 5, haz: 5,
    temmuz: 6, tem: 6,
    "ağustos": 7, agustos: 7, "ağu": 7, agu: 7,
    "eylül": 8, eylul: 8, eyl: 8,
    ekim: 9, eki: 9,
    "kasım": 10, kasim: 10, kas: 10,
    "aralık": 11, aralik: 11, ara: 11,
    // English
    january: 0, jan: 0,
    february: 1, feb: 1,
    march: 2,
    april: 3, apr: 3,
    june: 5, jun: 5,
    july: 6, jul: 6,
    august: 7, aug: 7,
    september: 8, sep: 8, sept: 8,
    october: 9, oct: 9,
    november: 10, nov: 10,
    december: 11, dec: 11,
  };

  /**
   * Parse Turkish/English absolute or relative release dates from text/datetime.
   * Returns { dateText, dateMs } or { dateText: "", dateMs: null }.
   */
  function extractReleaseDate(text, isoHint = "") {
    if (isoHint) {
      const t = Date.parse(isoHint);
      if (Number.isFinite(t)) {
        return { dateText: isoHint.slice(0, 10), dateMs: t };
      }
    }
    const raw = (text || "").trim();
    if (!raw) return { dateText: "", dateMs: null };

    // 1. ISO YYYY-MM-DD
    let m = raw.match(/\b(20\d{2}|19\d{2})[-./](\d{1,2})[-./](\d{1,2})\b/);
    if (m) {
      const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
      return { dateText: m[0], dateMs: ms };
    }

    // 2. DD.MM.YYYY or DD/MM/YYYY
    m = raw.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|19\d{2})\b/);
    if (m) {
      const ms = Date.UTC(+m[3], +m[2] - 1, +m[1]);
      return { dateText: m[0], dateMs: ms };
    }

    // 3. "07 Aralık 2026" or "7 Dec 2026"
    m = raw.match(/\b(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(20\d{2}|19\d{2})\b/);
    if (m) {
      const mon = MONTHS_MAP[m[2].toLocaleLowerCase("tr-TR")];
      if (mon !== undefined) {
        return { dateText: m[0], dateMs: Date.UTC(+m[3], mon, +m[1]) };
      }
    }

    // 4. "Dec 07, 2026" or "December 7 2026"
    m = raw.match(/\b([A-Za-z]+)\s+(\d{1,2}),?\s+(20\d{2}|19\d{2})\b/);
    if (m) {
      const mon = MONTHS_MAP[m[1].toLowerCase()];
      if (mon !== undefined) {
        return { dateText: m[0], dateMs: Date.UTC(+m[3], mon, +m[2]) };
      }
    }

    // 5. Relative Turkish/English dates
    const now = Date.now();
    const lower = raw.toLocaleLowerCase("tr-TR");
    if (/\b(bugün|today)\b/.test(lower)) {
      return { dateText: "Bugün", dateMs: now };
    }
    if (/\b(dün|yesterday)\b/.test(lower)) {
      return { dateText: "Dün", dateMs: now - 86400e3 };
    }
    m = lower.match(/\b(\d+)\s*(saniye|dakika|saat|gün|hafta|ay|yıl|second|minute|hour|day|week|month|year)s?\s*(?:önce|ago)\b/);
    if (m) {
      const val = +m[1];
      const unit = m[2];
      const mult =
        unit.startsWith("san") || unit.startsWith("sec") ? 1e3 :
        unit.startsWith("dak") || unit.startsWith("min") ? 60e3 :
        unit.startsWith("saa") || unit.startsWith("hou") ? 3600e3 :
        unit.startsWith("gün") || unit.startsWith("day") ? 86400e3 :
        unit.startsWith("haf") || unit.startsWith("wee") ? 7 * 86400e3 :
        unit.startsWith("ay") || unit.startsWith("mon") ? 30 * 86400e3 :
        365 * 86400e3;
      return { dateText: m[0], dateMs: now - val * mult };
    }

    return { dateText: "", dateMs: null };
  }

  /**
   * Extract all <a href="..."> links from HTML, along with clean title and nearby release date.
   */
  function extractLinks(html, baseUrl) {
    const links = [];
    if (typeof DOMParser !== "undefined") {
      const doc = new DOMParser().parseFromString(html, "text/html");
      let idx = 0;
      for (const a of doc.querySelectorAll("a[href]")) {
        const href = resolveUrl(a.getAttribute("href"), baseUrl);
        if (!href) continue;

        const timeEl = a.querySelector("time") || (a.parentElement && a.parentElement.querySelector("time"));
        const isoHint = timeEl ? (timeEl.getAttribute("datetime") || "") : "";
        const fullText = (a.textContent || "").replace(/\s+/g, " ").trim();
        const parentText = a.parentElement && a.parentElement.children.length <= 4
          ? (a.parentElement.textContent || "").replace(/\s+/g, " ").trim()
          : "";

        let dateInfo = extractReleaseDate(fullText, isoHint);
        if (!dateInfo.dateMs && parentText) {
          dateInfo = extractReleaseDate(parentText, isoHint);
        }

        // Prefer <strong>/<h3>/<h4> or text with date stripped for clean title
        const strongEl = a.querySelector("strong, h2, h3, h4, .chapter-title, .title");
        let title = strongEl
          ? (strongEl.textContent || "").replace(/\s+/g, " ").trim()
          : fullText;
        if (dateInfo.dateText && title.includes(dateInfo.dateText)) {
          title = title.replace(dateInfo.dateText, "").replace(/\s+/g, " ").trim();
        }

        links.push({
          url: normalizeChapterUrl(href),
          text: title || fullText,
          dateText: dateInfo.dateText,
          dateMs: dateInfo.dateMs,
          originalIndex: idx++,
        });
      }
      return links;
    }

    // Regex fallback for Node.js/Deno tests
    const aRegex = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    let idx = 0;
    while ((m = aRegex.exec(html)) !== null) {
      const rawHref = m[1] || m[2] || m[3];
      const href = resolveUrl(rawHref, baseUrl);
      if (href) {
        const inner = m[4] || "";
        const fullText = decodeHtmlEntities(inner.replace(/<[^>]+>/g, " "))
          .replace(/\s+/g, " ")
          .trim();
        const dateInfo = extractReleaseDate(fullText);
        const strongM = inner.match(/<(?:strong|h[2-4])[^>]*>([\s\S]*?)<\/(?:strong|h[2-4])>/i);
        let title = strongM
          ? decodeHtmlEntities(strongM[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
          : fullText;
        if (dateInfo.dateText && title.includes(dateInfo.dateText)) {
          title = title.replace(dateInfo.dateText, "").replace(/\s+/g, " ").trim();
        }
        links.push({
          url: normalizeChapterUrl(href),
          text: title || fullText,
          dateText: dateInfo.dateText,
          dateMs: dateInfo.dateMs,
          originalIndex: idx++,
        });
      }
    }
    return links;
  }

  /**
   * Detect all chapter links on a manga series page.
   * Supports both automatic clustering and explicit example URL/pattern filtering.
   */
  function detectChapters(html, seriesUrl, examplePattern = "") {
    const normSeries = normalizeChapterUrl(seriesUrl);
    const allLinks = extractLinks(html, seriesUrl);
    const seen = new Map();

    // Mode 1: Explicit example URL or pattern
    const parsedPat = parseExamplePattern(examplePattern, seriesUrl);
    if (parsedPat) {
      for (const link of allLinks) {
        const m = link.url.match(parsedPat.regex);
        if (!m) continue;
        const num = parseChapterNum(m[1]);
        if (!Number.isFinite(num)) continue;
        const existing = seen.get(link.url);
        if (!existing) {
          seen.set(link.url, {
            url: link.url,
            num,
            numStr: m[1],
            title: link.text || `Chapter ${m[1]}`,
            dateText: link.dateText || "",
            dateMs: link.dateMs ?? null,
            originalIndex: link.originalIndex,
          });
        } else if (!existing.dateMs && link.dateMs) {
          existing.dateText = link.dateText;
          existing.dateMs = link.dateMs;
          if (link.text) existing.title = link.text;
          existing.originalIndex = link.originalIndex;
        }
      }
      return {
        chapters: Array.from(seen.values()).sort((a, b) => a.num - b.num),
        detectedPattern: parsedPat.template,
      };
    }

    // Mode 2: Automatic chapter link clustering
    let seriesU;
    try {
      seriesU = new URL(normSeries);
    } catch {
      return { chapters: [], detectedPattern: "" };
    }

    const seriesPath = seriesU.pathname.replace(/\/+$/, "");
    // On a site's root homepage (e.g. https://example.com/), don't pick a random series from homepage cards
    if (!seriesPath || seriesPath === "/") {
      return { chapters: [], detectedPattern: "" };
    }
    const isAnimePage = /\/(?:anime|watch|izle)\b/i.test(seriesPath);
    const clusters = new Map(); // template -> Map(url -> chapterObj)

    for (const link of allLinks) {
      if (link.url === normSeries) continue;
      let u;
      try {
        u = new URL(link.url);
      } catch {
        continue;
      }
      if (u.origin !== seriesU.origin) continue;

      const path = u.pathname.replace(/\/+$/, "");
      // Skip anime/video episode links when scanning a manga page
      if (!isAnimePage && /\/(?:anime|sezon-\d+|season-\d+)\b/i.test(path)) continue;
      const isUnderSeries = seriesPath.length > 1 && path.startsWith(seriesPath + "/");

      // Match chapter keyword + number, OR direct child under series path ending in a number
      let match = path.match(
        /^(.*?(?:bolum|bölüm|chapter|chap|ch|episode|ep|c)[-_\/]?)(\d+(?:[.-]\d+)?)([^/]*)$/i
      );
      if (!match && isUnderSeries) {
        const rel = path.slice(seriesPath.length);
        const relMatch = rel.match(/^(\/[^/\d]*?)(\d+(?:[.-]\d+)?)([^/]*)$/);
        if (relMatch) {
          match = [path, seriesPath + relMatch[1], relMatch[2], relMatch[3]];
        }
      }
      if (!match) continue;

      // Skip pagination links like ?page=2 or /page/2
      if (/\/page\/?$/i.test(match[1])) continue;

      const num = parseChapterNum(match[2]);
      if (!Number.isFinite(num)) continue;

      const template = `${u.origin}${match[1]}{n}${match[3] || ""}`;
      if (!clusters.has(template)) {
        clusters.set(template, new Map());
      }
      const bucket = clusters.get(template);
      const existing = bucket.get(link.url);
      if (!existing) {
        bucket.set(link.url, {
          url: link.url,
          num,
          numStr: match[2],
          title: link.text || `Chapter ${match[2]}`,
          dateText: link.dateText || "",
          dateMs: link.dateMs ?? null,
          originalIndex: link.originalIndex,
          isUnderSeries,
        });
      } else if (!existing.dateMs && link.dateMs) {
        existing.dateText = link.dateText;
        existing.dateMs = link.dateMs;
        if (link.text) existing.title = link.text;
        existing.originalIndex = link.originalIndex;
      }
    }

    // Pick best cluster: strongly prefer clusters under seriesPath with most unique chapters
    let bestTemplate = "";
    let bestBucket = null;
    let bestScore = -1;

    for (const [tmpl, bucket] of clusters.entries()) {
      const count = bucket.size;
      const underBonus = tmpl.startsWith(`${seriesU.origin}${seriesPath}/`) ? 1000 : 0;
      const score = underBonus + count;
      if (score > bestScore) {
        bestScore = score;
        bestTemplate = tmpl;
        bestBucket = bucket;
      }
    }

    if (!bestBucket) {
      return { chapters: [], detectedPattern: "" };
    }

    const chapters = Array.from(bestBucket.values())
      .map(({ url, num, numStr, title, dateText, dateMs, originalIndex }) => ({
        url,
        num,
        numStr,
        title,
        dateText,
        dateMs,
        originalIndex,
      }))
      .sort((a, b) => a.num - b.num);

    return { chapters, detectedPattern: bestTemplate };
  }

  /**
   * Generate chapter list from a pattern/example URL and numeric range [start..end].
   */
  function generateChaptersFromRange(patternInput, seriesUrl, startNum, endNum, step = 1) {
    const parsed = parseExamplePattern(patternInput, seriesUrl);
    if (!parsed) return [];
    const from = Math.max(0, Number(startNum));
    const to = Math.max(from, Number(endNum));
    const inc = Math.max(0.5, Number(step) || 1);
    const out = [];
    let idx = 0;
    for (let n = from; n <= to + 1e-9; n = Math.round((n + inc) * 100) / 100) {
      const numStr = String(n);
      out.push({
        url: parsed.buildUrl(numStr),
        num: n,
        numStr,
        title: `Chapter ${numStr}`,
        dateText: "",
        dateMs: null,
        originalIndex: idx++,
      });
      if (out.length >= 2000) break;
    }
    return out;
  }

  // ---- Zero-scroll Chapter Image Extraction ----

  const NOISE_URL_RE =
    /(?:\/(?:logo|icon|icons|favicon|avatar|avatars|profile|banner|banners|ads?|advert|settings|static\/img|assets\/img|wp-includes|gravatar|emoji|smiley|optimized\/v1)\/|manga-opening|manga-closing|site-logo|placeholder|spinner|loading\.gif|1x1\.|blank\.|pixel\.|doubleclick|googlesyndication|facebook\.com|twitter\.com|discord\.|patreon\.|ko-fi\.|\.svg(?:$|\?))/i;

  const IMAGE_EXT_RE = /\.(?:webp|jpe?g|png|avif|gif)(?:$|\?|#)/i;

  function pickBestSrcset(srcset) {
    if (!srcset) return null;
    const items = srcset
      .split(",")
      .map((s) => s.trim().split(/\s+/))
      .filter((parts) => parts[0]);
    if (!items.length) return null;
    return items[items.length - 1][0];
  }

  function extractInlineScriptImages(html, chapterUrl) {
    const found = [];
    const scriptRe = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
    let sm;
    while ((sm = scriptRe.exec(html)) !== null) {
      const body = sm[1];
      if (!body || body.length > 500000) continue;
      // Match quoted image URLs (handles escaped slashes \/)
      const urlRe = /["'](https?:\\?\/\\?\/[^"'\s<>]+\.(?:webp|jpe?g|png|avif)(?:\?[^"'\s<>]*)?)["']/gi;
      let um;
      while ((um = urlRe.exec(body)) !== null) {
        const raw = um[1].replace(/\\\//g, "/").replace(/\\u0026/g, "&");
        const resolved = resolveUrl(raw, chapterUrl);
        if (resolved && !NOISE_URL_RE.test(resolved)) {
          found.push(resolved);
        }
      }
    }
    return found;
  }

  function getDirectoryKey(urlStr) {
    try {
      const u = new URL(urlStr);
      const parts = u.pathname.split("/");
      parts.pop(); // remove filename
      return `${u.origin}${parts.join("/")}/`;
    } catch {
      return "";
    }
  }

  function getFilename(urlStr) {
    try {
      const u = new URL(urlStr);
      return u.pathname.split("/").pop() || "";
    } catch {
      return "";
    }
  }

  /**
   * Extract ordered manga page image URLs from raw chapter HTML without opening a tab or scrolling.
   */
  function extractChapterImages(html, chapterUrl) {
    const rawCandidates = [];

    if (typeof DOMParser !== "undefined") {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const imgs = doc.querySelectorAll("img");
      for (const img of imgs) {
        const raw =
          img.getAttribute("data-src") ||
          img.getAttribute("data-lazy-src") ||
          img.getAttribute("data-original") ||
          img.getAttribute("data-url") ||
          img.getAttribute("data-cfsrc") ||
          img.getAttribute("src") ||
          pickBestSrcset(img.getAttribute("data-srcset") || img.getAttribute("srcset"));
        const resolved = resolveUrl(raw, chapterUrl);
        if (resolved) rawCandidates.push(resolved);
      }
    } else {
      // Regex fallback for Node.js tests
      const imgRe = /<img\b[^>]*>/gi;
      let m;
      while ((m = imgRe.exec(html)) !== null) {
        const tag = m[0];
        const attrOrder = ["data-src", "data-lazy-src", "data-original", "data-url", "data-cfsrc", "src"];
        let chosen = null;
        for (const attr of attrOrder) {
          const am = tag.match(new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`, "i"));
          if (am && (am[1] || am[2])) {
            chosen = am[1] || am[2];
            break;
          }
        }
        if (!chosen) {
          const sm = tag.match(/\b(?:data-srcset|srcset)\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
          if (sm) chosen = pickBestSrcset(sm[1] || sm[2]);
        }
        const resolved = resolveUrl(chosen, chapterUrl);
        if (resolved) rawCandidates.push(resolved);
      }
    }

    // Deduplicate while preserving reading order & filter obvious noise
    const filtered = [];
    const seen = new Set();
    for (const url of rawCandidates) {
      if (seen.has(url)) continue;
      if (NOISE_URL_RE.test(url)) continue;
      if (!IMAGE_EXT_RE.test(url) && !/\/(?:image|img|page|media|cdn)\//i.test(url)) continue;
      seen.add(url);
      filtered.push(url);
    }

    // Also check inline script JSON if DOM <img> yielded < 2 images
    let candidates = filtered;
    if (candidates.length < 2) {
      const scriptImgs = extractInlineScriptImages(html, chapterUrl);
      for (const url of scriptImgs) {
        if (!seen.has(url)) {
          seen.add(url);
          candidates.push(url);
        }
      }
    }

    if (candidates.length <= 2) {
      return candidates;
    }

    // Cluster by URL directory prefix so site thumbnails/related covers are excluded
    const clusters = new Map();
    for (const url of candidates) {
      const key = getDirectoryKey(url);
      if (!clusters.has(key)) clusters.set(key, []);
      clusters.get(key).push(url);
    }

    // Score each cluster: count + sequential numeric filename bonus
    let bestKey = "";
    let bestScore = -1;
    for (const [key, list] of clusters.entries()) {
      let numericCount = 0;
      for (const u of list) {
        if (/^\d{1,4}(?:[_-]\d+)?\.(?:webp|jpe?g|png|avif|gif)$/i.test(getFilename(u))) {
          numericCount++;
        }
      }
      const score = list.length * 10 + numericCount * 5;
      if (score > bestScore) {
        bestScore = score;
        bestKey = key;
      }
    }

    const bestList = clusters.get(bestKey) || candidates;
    // If dominant cluster has >= 3 images, return only that cluster (cleanest result)
    if (bestList.length >= 3) {
      return bestList;
    }
    return candidates;
  }

  function formatChapterFilename(numStr, template = "chapter-{n}.cbz", padDigits = 3, ext = "cbz") {
    let formattedNum = String(numStr);
    if (padDigits > 0) {
      const parts = formattedNum.split(/[.-]/);
      parts[0] = parts[0].padStart(padDigits, "0");
      formattedNum = parts.join(".");
    }
    const cleanExt = (ext || "cbz").replace(/^\./, "").toLowerCase();
    let base = (template || `chapter-{n}.${cleanExt}`).replace(/\{n\}/g, formattedNum);
    base = base.replace(/\.(cbz|pdf|zip)$/i, "");
    return sanitizeFilename(`${base}.${cleanExt}`, `chapter-${formattedNum}.${cleanExt}`);
  }

  function guessImageExtension(urlStr, contentType = "") {
    const ct = (contentType || "").toLowerCase();
    if (ct.includes("webp")) return "webp";
    if (ct.includes("png")) return "png";
    if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
    if (ct.includes("avif")) return "avif";
    if (ct.includes("gif")) return "gif";
    try {
      const m = new URL(urlStr).pathname.match(/\.(webp|png|jpe?g|avif|gif)$/i);
      if (m) return m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
    } catch {
      // ignore
    }
    return "jpg";
  }

  const api = {
    decodeHtmlEntities,
    sanitizeFilename,
    extractSeriesTitle,
    parseExamplePattern,
    detectChapters,
    generateChaptersFromRange,
    extractChapterImages,
    formatChapterFilename,
    guessImageExtension,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.MangaParser = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
