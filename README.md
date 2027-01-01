# FolioLens

FolioLens is a web app for uploading one or more PDF files, asking plain-English questions, and reviewing a synthesized direct answer alongside the most relevant passages with exact page numbers, highlighted context snippets, match explanations, executive summaries, saved passages, OCR for scanned PDFs, and side-by-side document comparison.

## Features

* **Multi-PDF upload & sample documents**: Drag and drop or select multiple PDF files (up to 50 MB per file), or click **Try sample PDFs** to generate and load two 5-page sample documents on demand in the browser.
* **Local persistence across refreshes**: Uploaded PDFs, extracted text, generated summaries, and bookmarked passages are stored locally in IndexedDB so your workspace survives browser refreshes. Recent searches are saved in `localStorage` with schema validation on restore.
* **Plain-English search, instant local preview & direct answers**: Shows instant client-side keyword matches while typing (works offline and without an API key), and uses Gemini (`gemini-helium` via the `@google/genai` Interactions API on the server) to return a concise direct answer with clickable inline `[n]` citations plus verbatim ranked passages (`0–100` relevance score), page numbers, context snippets, and match explanations.
* **Document search scoping & page ranges**: Use sidebar checkboxes to choose which uploaded PDFs are included in each search, and enter custom page ranges (for example, `1-5, 8`) to focus search or comparison on specific chapters of large PDFs.
* **Side-by-side document comparison & AI conflict analysis**: Switch to the **Compare** tab to inspect two PDFs simultaneously across three modes: **Side-by-side PDFs** (shared highlight term, live `L:X · R:Y` occurrence counts, clickable page-jump links, synchronized page stepping, quick swap, per-pane summaries), **Clauses & results** (integrated search, shared keywords, comparison CSV export), and **Conflicts & diffs** (`POST /api/compare` automatically detects contradictions, differences, aligned clauses, and omissions with severity filters, per-side page ranges, clickable quote links, and Markdown export).
* **Executive document summaries**: Click **Summary** on any document in the sidebar or PDF viewer toolbar to generate a structured briefing (overview, up to 6 key takeaways, up to 6 key dates/limits/figures, and up to 5 obligations/risks) with clickable `p. N` links, copy-to-clipboard, Markdown export, print/save-as-PDF, regenerate, and per-document caching.
* **Saved passages with editable notes & tags**: Bookmark passages from search results, add or edit notes and comma-separated tags saved locally in IndexedDB, filter bookmarks by tag, reopen citations directly in the viewer, and export saved passages (including notes and tags) as Markdown or a print-ready PDF report.
* **Scanned PDF OCR**: Automatically detects pages with little selectable text and offers on-demand client-side OCR via lazily loaded `tesseract.js` with a **Cancel** control, persisted word-box geometry for post-refresh highlights, and automatic invalidation of stale cached summaries/diffs.
* **Live progress & cancel**: Shows elapsed time, current stage (with quiet screen-reader live region), and a **Cancel** control while running search, comparison, summary, or OCR requests. Server-side Gemini calls propagate client cancellation via `AbortSignal`.
* **Fast built-in PDF viewer**: Powered by `pdfjs-dist` with DPR canvas scaling, a collapsible **Pages** thumbnail strip and PDF outline navigation drawer (with match counts per page), page jump input (`Enter` to jump, `Escape` to revert), zoom/fit-width controls, cross-line phrase search (`Find & highlight in PDF`), and CSS highlight overlays decoupled from canvas redraws.
* **Review, sort, filter & exports**: Sort matches by relevance or page number (ascending/descending), filter by minimum relevance score, document, or inline keyword, and export search results (including the direct answer) as UTF-8 CSV (with spreadsheet formula-injection protection) or Markdown.
* **Graceful missing-key behavior**: If `GEMINI_API_KEY` is not configured, the app loads cleanly with a clear notice pointing to **Settings > Secrets** while keeping PDF uploads, local browsing, instant keyword preview, OCR, comparison, and keyword highlighting usable.
* **Keyboard shortcuts & responsive design**: Split view on desktop, full-width dual panes in Compare mode, mobile tabbed view with slide-over file drawer, global shortcuts (`/`, `1`/`2`/`3`, `j`/`k`, `[`/`]`, `?` reference modal, `Escape`), error boundary recovery, and ARIA labels/live regions.

## Prerequisites

* Node.js 22.18+ (required for `import.meta.dirname` and running `server.ts` directly with native TypeScript type-stripping; tested on Node `22.24.0`)
* `@google/genai` `^2.4.0` (verified installed `2.32.0`, Interactions API `store: false`, structured JSON output, `signal`, and `timeout_ms`)
* `GEMINI_API_KEY` in the server environment (or **Settings > Secrets** in AI Studio)

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` and set your key:

   ```bash
   GEMINI_API_KEY="your-gemini-api-key"
   ```

   Do not prefix `GEMINI_API_KEY` with `VITE_`; it is read only by `server.ts`.

3. **Run the development server**

   ```bash
   npm run dev
   ```

   The Express + Vite server listens on `http://localhost:3000` (or `process.env.PORT`).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts Express with Vite middleware in development mode (`tsx server.ts`). |
| `npm run build` | Builds the frontend bundle into `dist/` via Vite. |
| `npm start` | Starts the Express server in production (`node server.ts`, requires a Node runtime with TypeScript stripping/loader or `tsx server.ts`). |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit` only; no ESLint config is included). |
| `npm test` | Runs all 6 unit test suites (`textIntegrity`, `searchUtils`, `summaryUtils`, `compareUtils`, `exportUtils`, and `pageRangeUtils`) via `tsx --test`. |

## API Endpoints

### `GET /api/health`

Reports whether `GEMINI_API_KEY` is configured without exposing the secret.

```json
{
  "geminiConfigured": true,
  "model": "gemini-helium"
}
```

### `POST /api/search`

Analyzes extracted page text from selected PDFs and returns a synthesized direct answer with remapped inline `[n]` citations plus ranked, validated passage matches.

**Request body**

```json
{
  "query": "How long is customer data retained and purged after termination?",
  "documents": [
    {
      "id": "doc-1",
      "name": "Policy.pdf",
      "pageCount": 5,
      "pages": [{ "pageNumber": 1, "text": "..." }]
    }
  ],
  "maxResults": 12
}
```

**Success response (`200`)**

```json
{
  "query": "...",
  "answer": "Live customer records are permanently deleted within 30 calendar days [1].",
  "matches": [
    {
      "id": "doc-1-p3-0-96",
      "fileId": "doc-1",
      "fileName": "Policy.pdf",
      "pageNumber": 3,
      "relevanceScore": 96,
      "matchedPhrase": "permanently deleted from primary databases within 30 calendar days",
      "snippet": "...",
      "reason": "..."
    }
  ],
  "pagesAnalyzed": 10,
  "totalPages": 10,
  "truncated": false,
  "droppedUnverifiedCount": 0,
  "model": "gemini-helium"
}
```

### `POST /api/summarize`

Generates a structured executive summary for a single uploaded PDF document.

**Request body**

```json
{
  "document": {
    "id": "doc-1",
    "name": "Policy.pdf",
    "pageCount": 5,
    "pages": [{ "pageNumber": 1, "text": "..." }]
  }
}
```

**Success response (`200`)**

```json
{
  "summary": {
    "documentId": "doc-1",
    "documentName": "Policy.pdf",
    "overview": "...",
    "keyTakeaways": [{ "text": "...", "pageNumber": 2 }],
    "keyFiguresAndDates": [{ "text": "...", "pageNumber": 3 }],
    "actionItemsAndRisks": [{ "text": "...", "pageNumber": 4 }],
    "pagesAnalyzed": 5,
    "totalPages": 5,
    "truncated": false,
    "generatedAt": 1735518000000,
    "model": "gemini-helium"
  }
}
```

### `POST /api/compare`

Compares two uploaded PDF documents (optionally scoped to page ranges and a focus topic) and returns structured clause conflicts, differences, aligned clauses, and notable omissions.

**Request body**

```json
{
  "leftDocument": { "id": "doc-1", "name": "Left.pdf", "pageCount": 5, "pages": [{ "pageNumber": 1, "text": "..." }] },
  "rightDocument": { "id": "doc-2", "name": "Right.pdf", "pageCount": 5, "pages": [{ "pageNumber": 1, "text": "..." }] },
  "focusQuery": "retention and breach notification"
}
```

**Success response (`200`)**

```json
{
  "comparison": {
    "leftDocumentId": "doc-1",
    "leftDocumentName": "Left.pdf",
    "rightDocumentId": "doc-2",
    "rightDocumentName": "Right.pdf",
    "focusQuery": "retention and breach notification",
    "overview": "...",
    "findings": [
      {
        "id": "diff-0-conflict",
        "topic": "Breach notification window",
        "severity": "conflict",
        "explanation": "...",
        "leftQuote": "...",
        "leftPage": 2,
        "rightQuote": "...",
        "rightPage": 4
      }
    ],
    "missingFromLeft": [],
    "missingFromRight": [],
    "leftPagesAnalyzed": 5,
    "leftTotalPages": 5,
    "rightPagesAnalyzed": 5,
    "rightTotalPages": 5,
    "truncated": false,
    "generatedAt": 1735518000000,
    "model": "gemini-helium"
  }
}
```

**Error responses**

All errors return JSON with `{ "code": string, "error": string }`:

| Status | Code | Meaning |
| --- | --- | --- |
| `400` | `INVALID_REQUEST` | Missing/invalid question, invalid document list, empty text, or malformed JSON. |
| `401` / `403` | `INVALID_API_KEY` | Gemini API key invalid, unauthenticated (`401`), or lacking permission (`403`). |
| `413` | `PAYLOAD_TOO_LARGE` | Request JSON exceeds the `6 MB` body limit. |
| `429` | `RATE_LIMITED` | Gemini rate limit/quota reached, or server per-IP / concurrency limit triggered. |
| `502` | `MODEL_ERROR` | Model error, unavailable model, or malformed output. |
| `503` | `MISSING_API_KEY` | `GEMINI_API_KEY` is not set on the server. |
| `504` | `MODEL_ERROR` | Model request timed out (`90s` server limit). |

Every response includes an `X-Request-Id` header for correlating safe structured server logs (queries, PDF contents, and API keys are never logged).

## Project Structure

```text
├── server.ts                       # Express server, /api/health, /api/search, /api/summarize, /api/compare, Vite integration
├── index.html                      # App shell, metadata, and Google Fonts
├── vite.config.ts                  # Vite configuration
├── src/
│   ├── main.tsx                    # React entry point with ErrorBoundary
│   ├── App.tsx                     # Workspace state, IndexedDB hydration, uploads, shortcuts, search/summary/OCR, Compare
│   ├── types.ts                    # Shared TypeScript interfaces and runtime response guards
│   ├── index.css                   # Tailwind v4 theme and highlight overlay styles
│   ├── components/
│   │   ├── Header.tsx              # Top navigation (Search, PDF Viewer, Compare), shortcuts trigger, upload button
│   │   ├── Sidebar.tsx             # Documents (scope checkboxes, Summary, OCR), Saved passages (notes/tags), Recent searches
│   │   ├── SearchComposer.tsx      # Plain-English question input, sample prompts, and page range picker
│   │   ├── ResultsList.tsx         # Instant local preview, direct answer card, citations, passages, bookmarks, CSV/Markdown
│   │   ├── CompareView.tsx         # Side-by-side PDFs, Clauses & results, and Conflicts & diffs workspace
│   │   ├── PdfViewer.tsx           # PDF canvas renderer, collapsible thumbnails/outline, page/zoom/OCR bar, find/highlight
│   │   ├── SummaryModal.tsx        # Executive summary dialog with page links, copy, Markdown/PDF export, regenerate
│   │   ├── ShortcutsModal.tsx      # Keyboard shortcuts reference dialog
│   │   ├── ProgressBanner.tsx      # Live elapsed-time progress banner with cancel button
│   │   ├── HighlightedText.tsx     # Memoized React <mark> snippet highlighter
│   │   └── ApiKeyNotice.tsx        # Missing-key and error notice banner
│   └── utils/
│       ├── pdfService.ts           # pdfjs-dist indexing, cached geometry, highlight boxes, tesseract.js OCR
│       ├── samplePdfs.ts           # On-demand client-side sample PDF generator (pdf-lib)
│       ├── storage.ts              # IndexedDB persistence for documents, summaries, and bookmarks
│       ├── pageRangeUtils.ts       # Page range parser, document filter, range formatter, and tag parser
│       ├── pageRangeUtils.test.ts  # Unit tests for page range and tag helpers
│       ├── textIntegrity.ts        # Canonical normalization, verbatim quote verification, prompt tag/attr sanitization
│       ├── textIntegrity.test.ts   # Unit tests for normalization, verbatim repair/rejection, and prompt sanitization
│       ├── searchUtils.ts          # Search, instant local preview, highlight, sort, filter, CSV, citation remap, validation
│       ├── searchUtils.test.ts     # Unit tests for search helpers
│       ├── summaryUtils.ts         # Summary page sampling, payload validation, and plain-text formatter
│       ├── summaryUtils.test.ts    # Unit tests for summary helpers
│       ├── compareUtils.ts         # Match grouping, shared terms, local hits, full counts, comparison CSV, AI diff validation
│       ├── compareUtils.test.ts    # Unit tests for comparison helpers
│       ├── exportUtils.ts          # Escaped Markdown formatters, download, CSP print report
│       └── exportUtils.test.ts     # Unit tests for citation remapping and Markdown/print HTML helpers
```

## Architecture Notes

* **Physical page numbering**: All page numbers, ranges, jump inputs, thumbnails, summaries, and citations use **1-based physical PDF page indexes** (not printed Roman-numeral or front-matter labels).
* **Local PDF parsing & OCR**: PDFs are parsed in the browser via `pdfjs-dist` (with `page.cleanup()` in `finally` blocks) and optionally OCR'd via lazily loaded `tesseract.js` (with cancel support, canvas memory teardown, and persisted word boxes in IndexedDB); no uploaded binaries are written to disk on the server.
* **Client-side persistence**: IndexedDB stores uploaded PDF bytes, extracted page text, OCR word boxes, summaries, and bookmarks (surfacing a warning if storage is full/restricted); `localStorage` stores up to 12 validated recent search entries.
* **Large document budgeting**: Prompt caps are **character-based approximations** (`180,000` chars / `12,000` per page for search, `160,000` chars split evenly / `10,000` per page for compare diffs, and `140,000` chars / `10,000` per page for summaries — roughly ~35k–45k English tokens depending on script/density). Clients pre-budget requests using the same selectors before sending JSON to keep payloads well under the `6 MB` Express body cap while reporting original `clientTotalPages` / `clientTruncated`. `selectRelevantPagesForContext` ranks pages by query-term overlap (falling back to even sampling keeping first/last pages on vague queries); `selectPagesForSummary` and `selectPagesForComparison` sample proportionally while flagging `truncated: true` if any single page is clipped.
* **Fast highlight rendering**: Cached page text geometry computes canonical cross-line offset maps (Unicode NFKC, ligatures, smart quotes/dashes, soft hyphens, line-break hyphenation) and rotated-aware bounding boxes in memory, rendering CSS overlays above the canvas without redraws. Note: proportional glyph slicing assumes LTR scripts; RTL or tightly kerned complex layouts may show slight horizontal offset.
* **Exact-only match focus**: When `matchedPhrase` is verified verbatim on the target page, only that passage is highlighted.

## Safety & Privacy

* `GEMINI_API_KEY` stays server-side; `/api/health` returns only a boolean flag.
* Gemini requests set `store: false`, `timeout_ms: 90000`, and propagate client disconnect cancellation via `AbortSignal`.
* Server protects AI endpoints with an in-memory per-IP sliding-window rate limiter (`30 req/min/IP`), an `8`-request concurrency cap, `X-Request-Id` headers, `Permissions-Policy`, and a production `Content-Security-Policy`.
* Uploads enforce PDF checks, `50 MB` file size, non-empty text, password-protected PDF errors, and a `2,000`-page limit on both client and server.
* Untrusted PDF text and filenames are wrapped in randomized per-request XML delimiter tags (`neutralizeDelimiterTag` + `sanitizePromptAttr`) with internal collision-proof document aliases (`doc_1`, `doc_2`) and explicit untrusted-data instructions in all system prompts.
* Every returned search snippet, `matchedPhrase`, and comparison quote is **verified verbatim** against submitted page text (invalid/out-of-range page numbers are rejected or cleared to `null` rather than silently clamped; page repair happens only on a unique cross-page verbatim match). Search matches are sliced to `maxResults` before remapping inline `[n]` citations.
* CSV export escapes RFC 4180 delimiters and prefixes formula triggers (`=`, `+`, `-`, `@`, `|`, `\t`, `\r`, `\v`, `\f`, including after leading whitespace) with `'`.
* Markdown exports escape inline syntax characters and heading prefixes in blockquotes; highlights render via React elements (no `dangerouslySetInnerHTML`), print reports render inside a CSP-restricted `iframe.srcdoc` with HTML escaping, and stored `localStorage`/IndexedDB entries are validated on load.
