# FolioLens

FolioLens is a web app for uploading one or more PDF files, asking plain-English questions, and reviewing a synthesized direct answer alongside the most relevant passages with exact page numbers, highlighted context snippets, match explanations, executive summaries, saved passages, OCR for scanned PDFs, and side-by-side document comparison.

## Features

* **Multi-PDF upload & sample documents**: Drag and drop or select multiple PDF files (up to 50 MB per file), or click **Try sample PDFs** to generate and load two 5-page sample documents on demand in the browser.
* **Local persistence across refreshes**: Uploaded PDFs, extracted text, generated summaries, and bookmarked passages are stored locally in IndexedDB so your workspace survives browser refreshes. Recent searches are saved in `localStorage` with schema validation on restore.
* **Plain-English search & direct answers**: Uses Gemini (`gemini-helium` via the `@google/genai` Interactions API on the server) to return a concise direct answer with clickable inline `[n]` citations plus verbatim ranked passages (`0–100` relevance score), page numbers, context snippets, and match explanations.
* **Document search scoping**: Use sidebar checkboxes to choose which uploaded PDFs are included in each search when two or more files are loaded.
* **Side-by-side document comparison**: Switch to the **Compare** tab to inspect two PDFs simultaneously with a shared highlight term, live occurrence counts (`L:X · R:Y`), clickable page-jump links, synchronized page stepping, quick swap, per-pane summaries, and a **Clauses & results** view showing matching excerpts, shared keywords, and comparison CSV export.
* **Executive document summaries**: Click **Summary** on any document in the sidebar or PDF viewer toolbar to generate a structured briefing (overview, up to 6 key takeaways, up to 6 key dates/limits/figures, and up to 5 obligations/risks) with clickable `p. N` links, copy-to-clipboard, Markdown export, print/save-as-PDF, regenerate, and per-document caching.
* **Saved passages (bookmarks) & report export**: Bookmark passages from search results, reopen them directly in the viewer, and export saved passages as Markdown or a print-ready PDF report.
* **Scanned PDF OCR**: Automatically detects pages with little selectable text and offers on-demand client-side OCR via lazily loaded `tesseract.js`.
* **Live progress & cancel**: Shows elapsed time, current stage, and a **Cancel** control while running search or summary requests.
* **Fast built-in PDF viewer**: Powered by `pdfjs-dist` with DPR canvas scaling, page jump input (`Enter` to jump, `Escape` to revert), zoom/fit-width controls, cross-line phrase search (`Find & highlight in PDF`), and CSS highlight overlays decoupled from canvas redraws.
* **Review, sort, filter & CSV export**: Sort matches by relevance or page number (ascending/descending), filter by minimum relevance score, document, or inline keyword, and export visible matches to UTF-8 CSV with spreadsheet formula-injection protection.
* **Graceful missing-key behavior**: If `GEMINI_API_KEY` is not configured, the app loads cleanly with a clear notice pointing to **Settings > Secrets** while keeping PDF uploads, local browsing, OCR, comparison, and instant keyword highlighting usable.
* **Responsive & accessible**: Split view on desktop, full-width dual panes in Compare mode, mobile tabbed view with slide-over file drawer, keyboard support (`Escape`, `Enter`, `Shift+Enter`), error boundary recovery, and ARIA labels/live regions.

## Prerequisites

* Node.js 22+ (required for `import.meta.dirname` and running `server.ts`)
* `@google/genai` `^2.4.0` (Interactions API `store: false` and structured JSON output support)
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
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`). |
| `npm test` | Runs all unit test suites (`searchUtils`, `summaryUtils`, `compareUtils`, and `exportUtils`) via `tsx --test`. |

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
| `401` / `403` | `INVALID_API_KEY` | Gemini API key invalid, unauthenticated (`401`), or lacking permission (`403`). |
| `413` | `PAYLOAD_TOO_LARGE` | Request JSON exceeds the `6 MB` body limit. |
| `429` | `RATE_LIMITED` | Gemini rate limit or quota reached. |
| `502` | `MODEL_ERROR` | Model error, unavailable model, or malformed output. |
| `503` | `MISSING_API_KEY` | `GEMINI_API_KEY` is not set on the server. |

## Project Structure

```text
├── server.ts                       # Express server, /api/health, /api/search, /api/summarize, Vite integration
├── index.html                      # App shell, metadata, and Google Fonts
├── vite.config.ts                  # Vite configuration
├── src/
│   ├── main.tsx                    # React entry point with ErrorBoundary
│   ├── App.tsx                     # Workspace state, IndexedDB hydration, uploads, search/summary/OCR, Compare
│   ├── types.ts                    # Shared TypeScript interfaces and runtime response guards
│   ├── index.css                   # Tailwind v4 theme and highlight overlay styles
│   ├── components/
│   │   ├── Header.tsx              # Top navigation (Search, PDF Viewer, Compare) and upload trigger
│   │   ├── Sidebar.tsx             # Documents (scope checkboxes, Summary, OCR), Saved passages, Recent searches
│   │   ├── SearchComposer.tsx      # Plain-English question input and sample prompts
│   │   ├── ResultsList.tsx         # Direct answer card, inline citations, sortable/filterable passages, bookmarks, CSV
│   │   ├── CompareView.tsx         # Side-by-side PDFs and Clauses & results comparison workspace
│   │   ├── PdfViewer.tsx           # PDF canvas renderer, page/zoom/OCR bar, Summary trigger, find/highlight bar
│   │   ├── SummaryModal.tsx        # Executive summary dialog with page links, copy, Markdown/PDF export, regenerate
│   │   ├── ProgressBanner.tsx      # Live elapsed-time progress banner with cancel button
│   │   ├── HighlightedText.tsx     # Memoized React <mark> snippet highlighter
│   │   └── ApiKeyNotice.tsx        # Missing-key and error notice banner
│   └── utils/
│       ├── pdfService.ts           # pdfjs-dist indexing, cached geometry, highlight boxes, tesseract.js OCR
│       ├── samplePdfs.ts           # On-demand client-side sample PDF generator (pdf-lib)
│       ├── storage.ts              # IndexedDB persistence for documents, summaries, and bookmarks
│       ├── searchUtils.ts          # Search, highlight, sort, filter, CSV, history, citation remap, and validation
│       ├── searchUtils.test.ts     # Unit tests for search helpers
│       ├── summaryUtils.ts         # Summary page sampling, payload validation, and plain-text formatter
│       ├── summaryUtils.test.ts    # Unit tests for summary helpers
│       ├── compareUtils.ts         # Side-by-side match grouping, shared term scan, local hits, comparison CSV
│       ├── compareUtils.test.ts    # Unit tests for comparison helpers
│       ├── exportUtils.ts          # Markdown formatters, text/CSV download helper, CSP-restricted print report
│       └── exportUtils.test.ts     # Unit tests for citation remapping and Markdown/print HTML helpers
```

## Architecture Notes

* **Local PDF parsing & OCR**: PDFs are parsed in the browser via `pdfjs-dist` and optionally OCR'd via lazily loaded `tesseract.js`; no uploaded binaries are written to disk on the server.
* **Client-side persistence**: IndexedDB stores uploaded PDF bytes, extracted page text, summaries, and bookmarks; `localStorage` stores up to 12 validated recent search entries.
* **Large document budgeting**: Prompt caps are `180,000` chars (`12,000`/page) for search and `140,000` chars (`10,000`/page) for summaries. `selectRelevantPagesForContext` ranks pages by query-term overlap; `selectPagesForSummary` evenly samples pages while retaining the first and last readable pages. Very large multi-document payloads can still hit the `6 MB` Express JSON limit (`413 PAYLOAD_TOO_LARGE`) before character budgeting.
* **Fast highlight rendering**: Cached page text geometry computes normalized cross-line offset maps and proportional glyph boxes in memory, rendering CSS overlays above the canvas without redraws.
* **Exact-only match focus**: When `matchedPhrase` is present on the target page, only that passage is highlighted.

## Safety & Privacy

* `GEMINI_API_KEY` stays server-side; `/api/health` returns only a boolean flag.
* Gemini requests set `store: false` to avoid server-side interaction retention.
* Uploads enforce PDF checks, `50 MB` file size, non-empty text, password-protected PDF errors, and a `2,000`-page server cap.
* Document IDs and names are sanitized before prompt insertion while preserving original display names in returned matches; returned matches and summaries are validated and page-clamped.
* CSV export escapes RFC 4180 delimiters and prefixes formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, including after leading whitespace) with `'`.
* Highlights render via React elements (no `dangerouslySetInnerHTML`), print reports render inside a CSP-restricted `iframe.srcdoc` with HTML escaping, and stored `localStorage`/IndexedDB entries are validated on load.
