/** Page numbers throughout the app are 1-based. */
export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PdfDocumentMeta {
  id: string;
  name: string;
  sizeBytes: number;
  pageCount: number;
  /** Epoch milliseconds. */
  addedAt: number;
  pages: PdfPageText[];
  scannedPages?: number[];
  ocrCompleted?: boolean;
}

export interface SearchMatch {
  id: string;
  fileId: string;
  fileName: string;
  pageNumber: number;
  /** 0 to 100. */
  relevanceScore: number;
  snippet: string;
  matchedPhrase: string;
  reason: string;
}

export const SORT_MODES = ['relevance', 'page'] as const;
export type SortMode = (typeof SORT_MODES)[number];

export const SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export interface SearchHistoryEntry {
  id: string;
  query: string;
  /** Epoch milliseconds. */
  timestamp: number;
  docNames: string[];
  matchCount: number;
  topScore: number | null;
  /** Persisted to localStorage; consider capping stored matches to limit quota use. */
  matches: SearchMatch[];
  answer?: string;
}

export interface BookmarkedPassage {
  id: string;
  query: string;
  savedAt: number;
  match: SearchMatch;
  note?: string;
}

export interface ProgressState {
  stage: string;
  detail?: string;
  startedAt: number;
  progressPct?: number | null;
}

export interface ApiHealthResponse {
  geminiConfigured: boolean;
  model: string;
}

export interface SearchApiDocumentPayload {
  id: string;
  name: string;
  pageCount: number;
  pages: PdfPageText[];
}

export interface SearchApiRequest {
  query: string;
  documents: SearchApiDocumentPayload[];
  maxResults?: number;
}

export interface SearchApiSuccessResponse {
  query: string;
  answer?: string;
  matches: SearchMatch[];
  pagesAnalyzed: number;
  totalPages: number;
  truncated: boolean;
  model: string;
}

export type ApiErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_REQUEST'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_API_KEY'
  | 'RATE_LIMITED'
  | 'MODEL_ERROR'
  | 'INTERNAL_ERROR';

/** Shared by the search and summarize endpoints. */
export interface ApiErrorResponse {
  code: ApiErrorCode;
  error: string;
}

/** @deprecated Use ApiErrorResponse. */
export type SearchApiErrorResponse = ApiErrorResponse;

export interface HighlightRange {
  start: number;
  end: number;
  exact: boolean;
}

export interface TextSegment {
  text: string;
  highlighted: boolean;
  exact: boolean;
}

export interface ViewerOccurrence {
  id: string;
  fileId: string;
  fileName: string;
  pageNumber: number;
  matchIndexOnPage: number;
  preview: string;
  matchedText: string;
}

export interface SummaryItem {
  text: string;
  /** 1-based page, or null when the model gave no page reference. */
  pageNumber: number | null;
}

export interface DocumentSummary {
  documentId: string;
  documentName: string;
  overview: string;
  keyTakeaways: SummaryItem[];
  keyFiguresAndDates: SummaryItem[];
  actionItemsAndRisks: SummaryItem[];
  pagesAnalyzed: number;
  totalPages: number;
  truncated: boolean;
  /** Epoch milliseconds. */
  generatedAt: number;
  model: string;
}

export interface SummarizeApiRequest {
  document: SearchApiDocumentPayload;
}

export interface SummarizeApiSuccessResponse {
  summary: DocumentSummary;
}

export function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ApiErrorResponse).code === 'string' &&
    typeof (value as ApiErrorResponse).error === 'string'
  );
}

export function isSearchSuccess(value: unknown): value is SearchApiSuccessResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as SearchApiSuccessResponse).matches)
  );
}

export function isSummarizeSuccess(value: unknown): value is SummarizeApiSuccessResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SummarizeApiSuccessResponse).summary === 'object' &&
    (value as SummarizeApiSuccessResponse).summary !== null
  );
}
