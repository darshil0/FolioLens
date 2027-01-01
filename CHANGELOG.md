# Changelog

All notable changes to FolioLens are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

* **AI Conflict & Diff Analysis in Compare**: Added `POST /api/compare` (`gemini-helium`, `store: false`, `COMPARE_SCHEMA`) and the **Conflicts & diffs** mode inside `CompareView.tsx` to detect conflicting clauses, material differences, aligned provisions, and missing clauses with severity filters, per-side page ranges, clickable quote links into either PDF pane, Markdown export, progress/cancel, and pair caching.
* **Editable Notes & Tags on Saved Passages**: Added optional `tags` on `BookmarkedPassage`, inline note/tag editing and tag filtering in `Sidebar.tsx`, IndexedDB persistence, and tags output in Markdown and print/PDF bookmark exports.
* **Instant Local Keyword Preview**: Added synchronous client-side keyword search (`findInstantLocalMatches`) shown immediately in `ResultsList.tsx` as you type before running AI search, working even without a Gemini API key.
* **Page Range Picker for Large PDFs**: Added `src/utils/pageRangeUtils.ts` (+ `pageRangeUtils.test.ts`) and inline page-range inputs in `SearchComposer.tsx` and `CompareView.tsx` (e.g. `1-5, 8`).
* **Viewer Page Thumbnails & PDF Outline Navigation**: Added a collapsible **Pages** panel in `PdfViewer.tsx` with lazy-rendered page thumbnails, per-page match counts, and resolved PDF outline bookmarks when available.
* **Keyboard Shortcuts & Reference Modal**: Added global shortcuts (`/`, `1`/`2`/`3`, `j`/`k`, `[`/`]`, `?`, `Escape`) in `App.tsx`, a keyboard button in `Header.tsx`, and `ShortcutsModal.tsx`.
* **Direct Answer in CSV & Markdown Exports**: Extended `matchesToCsv` with an optional `directAnswer` column (with formula escaping) and added `formatSearchResultsAsMarkdown` + a **Markdown** export button in `ResultsList.tsx`.
* **Side-by-Side Document Comparison**: Added the **Compare** tab (`CompareView.tsx`, `compareUtils.ts`, `compareUtils.test.ts`) with **Side-by-side PDFs** (shared highlight term, live `L:X · R:Y` occurrence counts, clickable page-jump links, **Sync pages**, **Swap**, per-pane **Summary**, mobile pane switcher) and **Clauses & results** (integrated search, shared terms, local keyword hits, and comparison CSV export).
* **Direct Synthesized Answers & Inline Citations**: Updated `POST /api/search` to return a concise `answer` grounded in cited passages with citation remapping after sorting (`remapAnswerCitations`, `parseAnswerSegments`) and clickable `[n]` source buttons in `ResultsList.tsx`.
* **Local Persistence (IndexedDB)**: Added `src/utils/storage.ts` to keep uploaded PDFs, summaries, and saved passages across browser refreshes.
* **Saved Passages & Report Exports**: Added passage bookmarking in search results and the sidebar with Markdown download and print/save-as-PDF reports (`exportUtils.ts`, `exportUtils.test.ts`).
* **Document Search Scoping**: Added sidebar checkboxes so users can select which uploaded PDFs are included in each search.
* **Scanned PDF OCR**: Added automatic low-text page detection and on-demand client-side OCR via lazily loaded `tesseract.js` in `Sidebar.tsx` and `PdfViewer.tsx`.
* **Live Progress & Cancellation**: Added `ProgressBanner.tsx` with elapsed timer and **Cancel** control for search, compare search, and summary operations.
* **Test Script**: Added `npm test` in `package.json` to run all six unit test suites (`textIntegrity`, `searchUtils`, `summaryUtils`, `compareUtils`, `exportUtils`, `pageRangeUtils`).
* **Error Boundary**: Added a top-level React `ErrorBoundary` in `src/main.tsx` for graceful crash recovery.
* **Executive Document Summaries**: Added server-side `POST /api/summarize` (`gemini-helium`, `store: false`) returning a structured JSON briefing (overview, key takeaways, key dates/limits/figures, and obligations/risks) with `SummaryModal.tsx`, sidebar/viewer triggers, caching, Markdown/PDF export, `summaryUtils.ts`, and `summaryUtils.test.ts`.

### Changed

* Replaced `doc.write()` in print report export (`openPrintReport`) with a CSP-restricted `iframe.srcdoc` waiting for `onload` and cleaning up on `afterprint`.
* Updated `server.ts` to use `import.meta.dirname` instead of `fileURLToPath`/`__dirname`, shared `parseJsonObject` and `sendGeminiError` helpers, and preserved original uploaded filenames in returned search matches after prompt-attribute sanitization.
* Consolidated `Sidebar` rendering in `App.tsx` via `hideDesktopRail` and reused `triggerTextDownload` for CSV exports.
* Replaced modal backdrop blur with a tinted backdrop (`bg-slate-900/45`) in `SummaryModal.tsx`.
* Removed uninstalled `@fontsource-variable/*` CSS imports from `src/main.tsx` (fonts are loaded via Google Fonts in `index.html`).
* Updated `README.md`, `metadata.json`, and `index.html` to reflect all current features, API endpoints, scripts, and error codes.

### Fixed

* Fixed HTTP `413` responses in `server.ts` to return `code: 'PAYLOAD_TOO_LARGE'` (and added it to `ApiErrorCode`) instead of `INVALID_REQUEST`.
* Fixed `extractErrorDetails` in `server.ts` to map `401` / `UNAUTHENTICATED` / `API_KEY_INVALID` to HTTP `401` (`INVALID_API_KEY`).
* Aligned `keyTakeaways` validation cap in `summaryUtils.ts` (`6`) with `SUMMARY_SCHEMA`.
* Wired missing search errors, missing-key notices, live progress banner, and cancel button into `CompareView` (**Clauses & results** mode), and hid **Sync pages** when not in PDF view.
* Fixed `SearchComposer` page count display to reflect only checked/selected documents.
* Cleared `answer` and compare exact-phrase highlights properly when removing documents, and guarded clicking bookmarks whose source PDF is no longer loaded.
* Cleaned up `pdfPage` when `getPage` resolves after render cancellation and added `Escape` revert support to the PDF viewer page input.
* Fixed mobile header overlap at `390px` width by using an icon-only upload button below the `sm` breakpoint.
* Completed end-to-end audit hardening: added `src/utils/textIntegrity.ts` (NFKC, ligature, smart-quote, soft-hyphen, and hyphenation-aware verbatim verification), stopped silent page clamping in search/summary/compare validation, enforced `maxResults` before remapping inline `[n]` citations, added nonce XML prompt delimiters with untrusted-data rules and internal doc aliases, propagated `AbortSignal`/`timeout_ms` to Gemini, added rate limiting/concurrency guard/`X-Request-Id`/production CSP, added client-side pre-budgeting, OCR cancellation + stale cache invalidation + persisted OCR word boxes, Markdown escaping, tightened CSV formula neutralization, `fileId`-first lookup for history/bookmarks, modal focus traps, `Try again` error boundary recovery, deferred local keyword search, lazy `samplePdfs` import, and accurate total occurrence counts in Compare.

## [1.0.0] - 2026-12-29

### Added

* **Multi-PDF Upload & Sample Documents**: Multi-file drag-and-drop/picker upload (50 MB per file cap) and two client-side 5-page sample PDFs generated on demand with `pdf-lib`.
* **Plain-English Passage Search**: Added `POST /api/search` using `@google/genai` Interactions API (`gemini-helium`, `store: false`) with relevance scores (`0–100`), page numbers, snippets, and match explanations.
* **Missing API Key Handling**: Added `GET /api/health` (boolean status only) and an in-app notice pointing to **Settings > Secrets** while keeping local PDF viewing and keyword highlighting active.
* **Review, Sort & Filter**: Added sorting by relevance or page number (ascending/descending), minimum-score and document filters, and live snippet keyword filtering/highlighting.
* **Built-In PDF Viewer**: Added `pdfjs-dist` canvas rendering with DPR scaling, page jump, zoom/fit-width, cross-line find/highlight, and CSS highlight overlays with bold-aware glyph positioning.
* **CSV Export & Recent Searches**: Added UTF-8 BOM RFC 4180 CSV export with formula-injection neutralization and schema-validated `localStorage` search history.
* **Responsive Layout & Accessibility**: Added desktop split view, mobile tabbed view with slide-over file drawer, keyboard shortcuts, and ARIA labels/live regions.
* **Unit Test Suite**: Added `src/utils/searchUtils.test.ts` covering tokenization, phrase matching, highlighting, sorting, filtering, CSV escaping, history parsing, page budgeting, payload validation, and file-size formatting.

### Fixed

* Hardened `server.ts` with `express.json({ limit: '6mb' })`, JSON error middleware (`400`/`413`), security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`), prompt attribute sanitization, `2,000`-page-per-document caps, and retries for transient upstream errors.
* Prevented search race conditions with `AbortController` and request sequence counters, and cleaned up PDF proxies on removal and unmount.
* Improved PDF highlight accuracy (exact-only `matchedPhrase` focus, cross-line normalized indices, bold font width measurement, zero-width `ResizeObserver` guard, atomic navigation, and `pdfPage.cleanup()`).
* Fixed CSV formula sanitization with leading whitespace, `formatFileSize` rounding at `1024 KB`, sample PDF grammar and alignment, and narrow-viewport header spacing.
* Replaced `__dirname` in `vite.config.ts` with `import.meta.dirname`.
