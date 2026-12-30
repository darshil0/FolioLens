# FolioLens

FolioLens is a web app for uploading one or more PDF files, asking plain-English questions, and reviewing the most relevant passages with exact page numbers, highlighted context snippets, and explanations of why each passage matches.

## Features

- **Multi-PDF upload & sample documents**: Drag and drop or select multiple PDF files (up to 50 MB per file), or click **Try sample PDFs** to load two built-in 5-page sample documents immediately.
- **Plain-English passage search**: Uses Gemini (`gemini-helium` via the `@google/genai` Interactions API on the server) to locate verbatim passages with calibrated relevance scores (`0–100`), page numbers, context snippets, and match explanations.
- **Executive document summaries**: Click **Summary** on any document in the sidebar or in the PDF viewer toolbar to generate a structured executive briefing (overview, key takeaways, key dates/limits/figures, and obligations/risks) with clickable `p. N` links that jump directly to the cited page, clipboard copy, regenerate, and per-document caching.
- **Graceful missing-key behavior**: If `GEMINI_API_KEY` is not set, the app loads cleanly without crashing and displays a clear notice while keeping PDF uploading, page browsing, and in-viewer keyword highlighting fully usable.
- **Review, sort & filter**: Sort matches by relevance or page number (ascending/descending), filter out weaker matches with the minimum relevance slider, filter by document, and live-filter/highlight keywords inside snippets.
- **Fast built-in PDF viewer**: Powered by `pdfjs-dist` with device-pixel-ratio crispness, page jump input, zoom/fit-width controls, cross-line phrase search (`Find & highlight in PDF`), and hardware-accelerated CSS highlight overlays decoupled from canvas redraws.
- **CSV export**: Exports the currently visible (sorted and filtered) matches as a UTF-8 CSV file with spreadsheet formula-injection protection.
- **Recent searches**: Persists recent questions and matched passages in `localStorage` so you can quickly reopen or rerun them, with validation on restore.
- **Responsive & accessible**: Side-by-side split view on desktop, tabbed view with slide-over file drawer on mobile, keyboard support (`Escape` to close drawer, `Enter`/`Shift+Enter` to step viewer highlights), and screen-reader labels.

## Prerequisites

- Node.js 22+
- A `GEMINI_API_KEY` configured in your environment (or in **Settings > Secrets** when running in AI Studio) for plain-English AI passage search and executive summaries.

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

   Do not expose `GEMINI_API_KEY` with a `VITE_` prefix—it is read only by `server.ts`.

3. **Run the development server**

   ```bash
   npm run dev
   ```

   The Express + Vite server listens on `http://localhost:3000` (or `process.env.PORT` if set).

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Express server with Vite middleware in development mode (`tsx server.ts`). |
| `npm run build` | Builds the frontend bundle into `dist/` with Vite. |
| `npm start` | Runs the server (`node server.ts`). |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`). |
| `npx --yes tsx --test src/utils/searchUtils.test.ts src/utils/summaryUtils.test.ts` | Runs the unit test suites for search, highlighting, sorting, filtering, CSV escaping, history parsing, summary page sampling, and payload validation. |

## API Endpoints

### `GET /api/health`

Reports whether the server has a Gemini API key configured without exposing the key value.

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
| :--- | :--- | :--- |
| `400` | `INVALID_REQUEST` | Missing/invalid question, invalid document list, unreadable empty text, or malformed JSON body. |
| `400` / `403` | `INVALID_API_KEY` | Gemini API key rejected or unauthorized. |
| `413` | `INVALID_REQUEST` | Request payload exceeds the `6mb` JSON body limit. |
| `429` | `RATE_LIMITED` | Gemini rate limit or quota reached. |
| `502` | `MODEL_ERROR` | Model error, missing model, or malformed model output. |
| `503` | `MISSING_API_KEY` | `GEMINI_API_KEY` is not configured on the server. |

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
│   │   ├── HighlightedText.tsx     # Safe memoized React <mark> snippet highlighter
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

- **Local PDF parsing**: Uploaded PDFs are parsed directly in the browser with `pdfjs-dist` (no files are written to disk on the server).
- **Large document budgeting**: When total extracted text exceeds the prompt character budget (`180,000` characters, `12,000` characters per page for search; `140,000` characters, `10,000` characters per page for summaries), `selectRelevantPagesForContext` ranks pages by query-term overlap and `selectPagesForSummary` evenly samples representative pages (always keeping the first and last readable pages) while preserving original page numbers and displaying a truncation notice.
- **Fast highlight rendering**: Page text geometry is cached once during indexing. When searching inside the viewer or opening a passage, highlight rectangles are computed purely in memory using normalized offset maps (so cross-line phrases match) and proportional bold-aware glyph widths, then rendered as CSS overlays above the PDF canvas without redrawing the canvas.
- **Exact-only match focus**: When an AI match provides a verbatim `matchedPhrase` found on the target page, the viewer highlights that exact passage cleanly rather than scattering highlights across unrelated common words.

## Safety & Privacy

- `GEMINI_API_KEY` is accessed strictly server-side; the client only receives a boolean configuration status from `/api/health`.
- Gemini requests use `store: false` so prompts and document text are not retained server-side.
- Upload handling enforces PDF checks, a 50 MB file cap, non-empty validation, friendly password-protected PDF errors, and a `2,000`-page-per-document server cap.
- Document IDs and names are sanitized before insertion into prompt delimiters, and all returned matches are validated and page-clamped against the submitted documents.
- CSV export prefixes potential formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`, including after leading whitespace) with a single quote and escapes RFC 4180 delimiters.
- Highlighted text is rendered strictly through React elements (no `dangerouslySetInnerHTML`), and `localStorage` search history entries are validated before use.
