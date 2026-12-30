# Changelog

All notable changes to FolioLens are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

* **Executive Document Summaries**: Added server-side `POST /api/summarize` (`gemini-helium`, `store: false`) returning a structured JSON briefing (overview, key takeaways, key dates/limits/figures, and obligations/risks).
* **Summary UI & Page Navigation**: Added `SummaryModal.tsx` with `Escape` to close, clickable `p. N` page links, copy-to-clipboard feedback, regenerate control, loading skeletons, and missing-key/error states.
* **Sidebar & Viewer Triggers**: Added **Summary** / **View summary** actions in the sidebar and a **Summary** button in the PDF viewer toolbar, with per-document caching and abort handling on cancel or removal.
* **Summary Utilities & Tests**: Added `src/utils/summaryUtils.ts` (even page sampling, payload validation/clamping, plain-text formatting) and `src/utils/summaryUtils.test.ts`.
* **Documentation**: Added and updated `README.md` for features, prerequisites, setup, API endpoints, architecture notes, safety/privacy safeguards, and `/api/summarize`.

### Changed

* Shared JSON parsing (`parseJsonObject`) and Gemini error mapping (`sendGeminiError`) across `/api/search` and `/api/summarize` in `server.ts`.
* Replaced modal backdrop blur with a tinted backdrop (`bg-slate-900/45`).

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

* Hardened `server.ts` with `express.json({ limit: '6mb' })`, JSON error middleware (`400`/`413`), security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`), prompt attribute sanitization, `2,000`-page-per-document caps, and retries for transient upstream errors (verify `413` code and `400`/`401`/`403` key-error mapping against the handler).
* Prevented search race conditions with `AbortController` and request sequence counters, and cleaned up PDF proxies on removal and unmount.
* Improved PDF highlight accuracy (exact-only `matchedPhrase` focus, cross-line normalized indices, bold font width measurement, zero-width `ResizeObserver` guard, atomic navigation, and `pdfPage.cleanup()`).
* Fixed CSV formula sanitization with leading whitespace, `formatFileSize` rounding at `1024 KB`, sample PDF grammar and alignment, and narrow-viewport header spacing.
* Replaced `__dirname` in `vite.config.ts` with `import.meta.dirname`.

[unreleased]: /compare/v1.0.0...HEAD
[1.0.0]: /releases/tag/v1.0.0
