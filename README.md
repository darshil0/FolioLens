### Issues Identified & Fixed

1. **`npm start` runs raw TypeScript (`node server.ts`)**: Node.js 22+ does not execute `.ts` entrypoints via `node server.ts` without a loader/transpiler or compiled output (`dist/server.js`). Updated to reference the compiled build or `tsx`.
2. **Error table ambiguities**:
* Split `400` / `403` `INVALID_API_KEY` so HTTP status semantics are clear (`401`/`403` for unauthorized/rejected keys; `400` kept for malformed requests).
* Flagged `413` reusing `INVALID_REQUEST` (distinct from `400` validation failures; use `PAYLOAD_TOO_LARGE` if the server supports it).


3. **SDK & API version clarity**: Noted `@google/genai` `>= 2.3.0` and the Interactions API `steps` schema requirement (post-June 2026).
4. **Sample PDF wording**: Clarified that the two 5-page sample PDFs are generated on demand client-side via `pdf-lib` rather than pre-bundled static assets.
5. **Budget vs. payload size note**: Added a cross-reference between the `6 MB` JSON body limit and the `180,000` / `140,000` character prompt budgets.

---

# FolioLens

FolioLens is a web app for uploading one or more PDF files, asking plain-English questions, and reviewing the most relevant passages with exact page numbers, highlighted context snippets, and explanations of why each passage matches.

## Features

* **Multi-PDF upload & sample documents**: Drag and drop or select multiple PDF files (up to 50 MB per file), or click **Try sample PDFs** to generate and load two 5-page sample documents on demand in the browser.
* **Plain-English passage search**: Uses Gemini (`gemini-helium` via the `@google/genai` Interactions API on the server) to locate verbatim passages with calibrated relevance scores (`0–100`), page numbers, context snippets, and match explanations.
* **Executive document summaries**: Click **Summary** on any document in the sidebar or in the PDF viewer toolbar to generate a structured executive briefing (overview, key takeaways, key dates/limits/figures, and obligations/risks) with clickable `p. N` links that jump directly to the cited page, clipboard copy, regenerate, and per-document caching.
* **Graceful missing-key behavior**: If `GEMINI_API_KEY` is not set, the app loads without crashing and displays a notice while keeping PDF uploading, page browsing, and in-viewer keyword highlighting usable.
* **Review, sort & filter**: Sort matches by relevance or page number (ascending/descending), filter by minimum relevance score, filter by document, and live-filter/highlight keywords inside snippets.
* **Fast built-in PDF viewer**: Powered by `pdfjs-dist` with device-pixel-ratio rendering, page jump input, zoom/fit-width controls, cross-line phrase search (`Find & highlight in PDF`), and CSS highlight overlays decoupled from canvas redraws.
* **CSV export**: Exports visible (sorted and filtered) matches as a UTF-8 CSV file with spreadsheet formula-injection protection.
* **Recent searches**: Persists recent questions and matched passages in `localStorage` with schema validation on restore.
* **Responsive & accessible**: Side-by-side split view on desktop, tabbed view with slide-over file drawer on mobile, keyboard support (`Escape`, `Enter`, `Shift+Enter`), and ARIA labels.

## Prerequisites

* Node.js 22+
* `@google/genai` `>= 2.3.0` (Interactions API `steps` schema support)
* `GEMINI_API_KEY` in the server environment (or **Settings > Secrets** in AI Studio).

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
| `npm run build` | Builds the frontend bundle into `dist/` (and server output if configured). |
| `npm start` | Runs the compiled server (e.g., `node dist/server.js`); avoid `node server.ts` directly without a TS loader. |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`). |
| `npx --yes tsx --test src/utils/searchUtils.test.ts src/utils/summaryUtils.test.ts` | Runs unit tests for search, highlighting, sorting, filtering, CSV escaping, history parsing, summary page sampling, and payload validation. |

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

Analyzes extracted page text from uploaded PDFs and returns ranked, validated passage matches.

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

**Error responses**

All errors return JSON with `{ "code": string, "error": string }`:

| Status | Code | Meaning |
| --- | --- | --- |
| `400` | `INVALID_REQUEST` | Missing/invalid question, invalid document list, empty text, or malformed JSON. |
| `401` / `403` | `INVALID_API_KEY` | Gemini API key rejected or unauthorized (verify if your server maps rejected keys to `400`). |
| `413` | `PAYLOAD_TOO_LARGE` (or `INVALID_REQUEST` in current handler) | Request JSON exceeds the `6 MB` body limit. |
| `429` | `RATE_LIMITED` | Gemini rate limit or quota reached. |
| `502` | `MODEL_ERROR` | Model error, unavailable model, or malformed output. |
| `503` | `MISSING_API_KEY` | `GEMINI_API_KEY` is not set on the server. |

## Project Structure

```text
├── server.ts                       # Express server, /api/health, /api/search, /api/summarize, Vite integration
├── index.html                      # App shell, metadata, and Google Fonts
├── vite.config.ts                  # Vite configuration
├── src/
│   ├── App.tsx                     # Workspace state, uploads, search/summary requests, history, CSV export
│   ├── types.ts                    # Shared TypeScript interfaces
│   ├── index.css                   # Tailwind v4 theme and highlight overlay styles
│   ├── components/
│   │   ├── Header.tsx              # Top bar navigation and upload action
│   │   ├── Sidebar.tsx             # Uploaded documents rail (with Summary triggers) and recent searches
│   │   ├── SearchComposer.tsx      # Plain-English question input and sample prompts
│   │   ├── ResultsList.tsx         # Sortable, filterable passage list and CSV export control
│   │   ├── PdfViewer.tsx           # PDF canvas renderer, page/zoom controls, Summary button, and find/highlight bar
│   │   ├── SummaryModal.tsx        # Executive summary dialog with page links, copy, and regenerate controls
│   │   ├── HighlightedText.tsx     # Memoized React <mark> snippet highlighter
│   │   └── ApiKeyNotice.tsx        # Missing-key and error notice banner
│   └── utils/
│       ├── pdfService.ts           # pdfjs-dist indexing, cached geometry, proportional highlight boxes
│       ├── samplePdfs.ts           # On-demand client-side sample PDF generator (pdf-lib)
│       ├── searchUtils.ts          # Pure search, highlight, sort, filter, CSV, and validation helpers
│       ├── searchUtils.test.ts     # Node test runner unit tests for search helpers
│       ├── summaryUtils.ts         # Summary page sampling, payload validation, and plain-text formatter
│       └── summaryUtils.test.ts    # Node test runner unit tests for summary helpers

```

## Architecture Notes

* **Local PDF parsing**: PDFs are parsed in the browser via `pdfjs-dist`; no uploaded binaries are persisted on disk by the server.
* **Large document budgeting**: Prompt caps are `180,000` chars (`12,000`/page) for search and `140,000` chars (`10,000`/page) for summaries. `selectRelevantPagesForContext` ranks pages by query-term overlap; `selectPagesForSummary` evenly samples pages while retaining first and last readable pages and surfacing truncation notices. Large multi-document payloads can still hit the `6 MB` Express JSON limit before character budgeting.
* **Fast highlight rendering**: Cached page text geometry computes normalized cross-line offset maps and proportional glyph boxes in memory, rendering CSS overlays above the canvas without redraws.
* **Exact-only match focus**: When `matchedPhrase` is present on the target page, only that passage is highlighted.

## Safety & Privacy

* `GEMINI_API_KEY` stays server-side; `/api/health` returns only a boolean flag.
* Requests set `store: false` to avoid server-side interaction retention.
* Uploads enforce PDF checks, `50 MB` file size, non-empty text, password-protected PDF errors, and a `2,000`-page server cap.
* Document IDs and names are sanitized before prompt insertion; returned matches are validated and page-clamped.
* CSV export escapes RFC 4180 delimiters and prefixes formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, including after leading whitespace) with `'`.
* Highlights render via React elements (no `dangerouslySetInnerHTML`), and `localStorage` entries are validated on load.
