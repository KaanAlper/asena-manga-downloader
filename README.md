# Asena Manga Downloader Extension

A clean Firefox / Zen Browser extension for downloading single manga chapters or full series in bulk as **CBZ**, **PDF**, or **ZIP**.

## Features
- **Clean & Private:** Zero ads, zero promo banners, zero external proxy APIs.
- **Single-Chapter & Batch Modes:** Keep quick single-chapter downloads from the popup, or open the full **Batch Downloader** tab.
- **No Scrolling Needed:** Fetches chapter HTML and embedded image lists directly in the background without opening or scrolling tabs.
- **Smart Chapter Detection:** Auto-detects chapters from a series page (e.g. `https://example.com/manga/my-series`), or filter/generate chapters using an example URL (`.../chapter-12`) or pattern (`chapter-{n}`).
- **Sort & Reorder:** Sort by Number, Name, Release Date, or Page Order (click again to reverse), drag-and-drop or move rows with `↑`/`↓`, and pick exact chapters with checkboxes without losing your selection when sorting.
- **Flexible Formats:** Save each chapter as **CBZ**, **PDF**, or **Image ZIP** (`001.jpg`, `002.jpg`, ...) with optional **WebP / JPG / PNG** conversion, bundled into one `MySeries.zip` (with optional auto-split) or saved into `Downloads/MySeries/`.

## Install in Zen Browser / Firefox

### Quick Load (Temporary)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**
3. Select `manifest.json` from this folder.

### Permanent Install
- **Option 1 (`about:config`):** Set `xpinstall.signatures.required` to `false` (if supported by your Zen build), then drag and drop `asena-manga-downloader.xpi` into the browser window.
- **Option 2 (Mozilla AMO Unlisted):** Upload `asena-manga-downloader.xpi` to Mozilla Add-ons Developer Hub as **On your own (Unlisted)** to get a signed `.xpi` for personal use.
