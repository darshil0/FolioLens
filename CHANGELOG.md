# Changelog

All notable changes to FolioLens are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Executive Document Summaries**: Added a server-side `POST /api/summarize` endpoint powered by Gemini (`gemini-helium`, `store: false`) returning a structured JSON executive briefing with an overview, key takeaways, key dates/limits/figures, and obligations/risks.
- **Summary UI & Page Navigation**: Added `SummaryModal.tsx` with accessible keyboard closing (`Escape`), clickable `p. N` page citation links that jump straight to the exact page in the PDF viewer, copy-to-clipboard with confirmation feedback, regenerate control, loading skeletons, and graceful error/missing-key handling.
- **Sidebar & Viewer Triggers**: Added **Summary** / **View summary** triggers to each document row in the sidebar and a **Summary** button in the PDF viewer toolbar, backed by per-document caching and abort handling on cancel or document removal.
- **Summary Utilities & Tests**: Added `src/utils/summaryUtils.ts` (even page sampling for large documents, payload validation/clamping, and plain-text formatting) and `src/utils/summaryUtils.test.ts` (4 unit tests).
- **Documentation**: Added comprehensive `README.md` covering features, prerequisites, setup, API endpoints, project structure, architecture notes, and safety/privacy safeguards. Updated `README.md` for the executive summary feature and `/api/summarize`.

### Changed
- Refactored `server.ts` to share JSON object parsing (`parseJsonObject`) and Gemini error mapping (`sendGeminiError`) across `/api/search` and `/api/summarize`.
- Replaced modal backdrop blur with a clean tinted backdrop (`bg-slate-900/45`) for crisp framing and faster rendering.

## [1.0.0] - 2026-12-29

### Added
- **Multi-PDF Upload & Sample Documents**: Drag-and-drop or file picker upload for multiple PDFs (up to 50 MB per file), plus two on-demand 5-page sample PDFs generated client-side with `pdf-lib`.
- **Plain-English Passage Search**: Express backend `POST /api/search` endpoint using `@google/genai` Interactions API (`gemini-helium`, `store: false`) to return verbatim passages with calibrated relevance scores (`0–100`), page numbers, snippets, and plain-English match explanations.
- **Missing API Key Handling**: `GET /api/health` endpoint reporting configuration status without exposing secrets; clear in-app notice directing users to **Settings > Secrets** while keeping PDF upload, browsing, and keyword highlighting working.
- **Review, Sort & Filter**: Sort matches by relevance or page number (ascending/descending), filter by minimum score, filter by document, and live-filter/highlight keywords within snippets.
- **Built-In PDF Viewer**: `pdfjs-dist` canvas renderer with DPR scaling, page jump input, zoom/fit-width controls, cross-line in-viewer find/highlight, and decoupled CSS highlight overlays with bold-aware proportional glyph positioning.
- **CSV Export & Recent Searches**: Safe RFC 4180 CSV export with formula-injection neutralization and UTF-8 BOM, plus `localStorage`-persisted recent searches with schema validation on restore.
- **Responsive Layout & Accessibility**: Side-by-side desktop workspace, tabbed mobile layout with slide-over file drawer, keyboard shortcuts, and ARIA labels/live regions.
- **Unit Test Suite**: Added `src/utils/searchUtils.test.ts` covering tokenization, cross-line phrase matching, word-boundary highlighting, sorting, filtering, CSV escaping, history parsing, page budgeting, payload validation, and file-size formatting.

### Fixed
- Hardened `server.ts` with `express.json({ limit: '6mb' })`, JSON error middleware (`400`/`413`), security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`), prompt attribute sanitization, `2,000`-page-per-document caps, and retry handling for transient upstream errors.
- Prevented race conditions on rapid searches with `AbortController` and request sequence counters, plus proper PDF proxy cleanup on document removal and unmount.
- Improved PDF viewer highlight accuracy (exact-only focus for AI `matchedPhrase`, cross-line normalized index mapping, bold font width measurement, zero-width `ResizeObserver` guard, atomic document/page navigation, and `pdfPage.cleanup()`).
- Fixed CSV formula sanitization with leading whitespace, `formatFileSize` rounding at `1024 KB`, sample PDF possessive grammar and right-alignment, and mobile header spacing at narrow viewports.
- Replaced deprecated `__dirname` usage in `vite.config.ts` with `import.meta.dirname`.
