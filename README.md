<div align="center">

<img src="icon/128.png" width="88" height="88" alt="Asena Manga Downloader Icon" />

# Asena Manga Downloader Extension

**Fast, clean manga chapter & batch downloader for Firefox and Zen Browser.**  
Auto-detect chapters without scrolling — save as **CBZ**, **PDF**, or **ZIP**.

[![Firefox Add-ons](https://img.shields.io/badge/Firefox%20Add--ons-Install-E05A4F?style=for-the-badge&logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/firefox/addon/asena-manga-downloader/)
[![GitHub Release](https://img.shields.io/github/v/release/KaanAlper/asena-manga-downloader?style=for-the-badge&color=312E81)](https://github.com/KaanAlper/asena-manga-downloader/releases/latest)

![Formats](https://img.shields.io/badge/Formats-CBZ%20%7C%20PDF%20%7C%20ZIP-312E81?style=flat-square)
![Images](https://img.shields.io/badge/Images-Original%20%7C%20WebP%20%7C%20JPG%20%7C%20PNG-22C55E?style=flat-square)
![Clean](https://img.shields.io/badge/Zero%20Ads%20%26%20Trackers-100%25%20Local-64748B?style=flat-square)

</div>

---

## Screenshots

<div align="center">
  <img src="screenshots/batch-chapters.png" alt="Batch Chapter Scanner & Sortable List" width="820" />
  <br /><br />
  <img src="screenshots/batch-download.png" alt="Format & Download Controls" width="820" />
  <br /><br />
  <img src="screenshots/popup.png" alt="Toolbar Popup" width="320" />
</div>

---

## Features

- **Zero-Scroll Fast Scanning** — Fetches chapter pages directly in the background without opening or scrolling tabs.
- **Auto-Detected URL Patterns** — Paste a series URL and chapters are detected automatically; use **Manual Range** when a site paginates chapters.
- **Smart Chapter Controls** — Check/uncheck chapters (with a master select-all toggle), sort by **Number, Name, Release Date, or Page Order** (click again to reverse without losing your ticks), and drag-and-drop or move rows manually.
- **Multiple Output Formats** — Save each chapter as **CBZ**, **PDF**, or **Image ZIP**, with optional **WebP / JPG / PNG** conversion.
- **Large Series Friendly** — Bundle everything into one ZIP, auto-split by size (MB), or save chapters straight to `Downloads/MySeries/`.
- **Single-Chapter Mode Included** — Quick one-click download right from the toolbar popup while reading.

---

## Archive Structure

```text
CBZ Mode                        PDF Mode                        Image ZIP Mode
────────                        ────────                        ──────────────
MySeries.zip                    MySeries.zip                    MySeries.zip
├── chapter-001.cbz             ├── chapter-001.pdf             ├── chapter-001.zip
│   ├── 001.webp                ├── chapter-002.pdf             │   ├── 001.jpg
│   └── 002.webp                └── chapter-003.pdf             │   └── 002.jpg
└── chapter-002.cbz                                             └── chapter-002.zip
```

---

## Installation (Firefox & Zen Browser)

### Option 1 — Firefox Add-ons Store (Recommended)
Install directly from **[Firefox Add-ons (AMO)](https://addons.mozilla.org/firefox/addon/asena-manga-downloader/)** — works permanently on Firefox, Zen Browser, and Firefox for Android with automatic updates.

### Option 2 — Quick Local Load (Temporary)
1. Open `about:debugging#/runtime/this-firefox` in your browser.
2. Click **Load Temporary Add-on...**
3. Select [`manifest.json`](./manifest.json).

---

## Project Structure

| Path | Description |
| --- | --- |
| `manifest.json` | Firefox / Zen Manifest V2 configuration |
| `batch.html`, `batch.js`, `batch.css` | Full-tab Batch Downloader UI & download engine |
| `lib/chapter-parser.js` | Series title, chapter link, date, and zero-scroll image parser |
| `lib/zip.js` | Pure-JS STORE ZIP32 / CBZ writer (UTF-8 + CRC32) |
| `lib/pdf.js` | Pure-JS PDF 1.4 writer (1 image per page, exact aspect ratio) |
| `lib/batch-referer.js` | Scoped `Referer` header helper for hotlink-protected image CDNs |
| `popup.html`, `downloader.html`, `background.js` | Single-chapter popup & downloader |
