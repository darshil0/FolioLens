/** Page numbers throughout the app are 1-based physical PDF page indexes. */
export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PersistedOcrWordBox {
  str: string;
  xRatio: number;
  yRatio: number;
  wRatio: number;
  hRatio: number;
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
  /** Lightweight normalized word boxes for OCR'd pages so highlights survive browser refresh. */
  ocrWordBoxesByPage?: Record<number, PersistedOcrWordBox[]>;
}

export interface SearchMatch {
  id: string;
  fileId: string;
  fileName: string;
  /** 1-based physical PDF page index. */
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
  /** Persisted to localStorage; capped at 12 matches per entry to protect quota. */
  matches: SearchMatch[];
  answer?: string;
}

export interface BookmarkedPassage {
  id: string;
  query: string;
  savedAt: number;
  match: SearchMatch;
  note?: string;
  tags?: string[];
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
  /** Optional metadata when client pre-budgets large multi-PDF payloads under the JSON cap. */
  clientTotalPages?: number;
  clientTruncated?: boolean;
}

export interface SearchApiSuccessResponse {
  query: string;
  answer?: string;
  matches: SearchMatch[];
  pagesAnalyzed: number;
  totalPages: number;
  truncated: boolean;
  model: string;
  droppedUnverifiedCount?: number;
}

export type ApiErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_REQUEST'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_API_KEY'
  | 'RATE_LIMITED'
  | 'MODEL_ERROR'
  | 'INTERNAL_ERROR';

/** Shared by the search, summarize, and compare endpoints. */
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
  /** 1-based physical page index, or null when unreferenced or unverified. */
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
  clientTotalPages?: number;
  clientTruncated?: boolean;
}

export interface SummarizeApiSuccessResponse {
  summary: DocumentSummary;
}

export type ComparisonDiffSeverity = 'conflict' | 'difference' | 'aligned';

export interface ComparisonDiffItem {
  id: string;
  topic: string;
  severity: ComparisonDiffSeverity;
  explanation: string;
  leftQuote: string;
  leftPage: number | null;
  rightQuote: string;
  rightPage: number | null;
}

export interface DocumentComparisonDiff {
  leftDocumentId: string;
  leftDocumentName: string;
  rightDocumentId: string;
  rightDocumentName: string;
  focusQuery: string;
  overview: string;
  findings: ComparisonDiffItem[];
  missingFromLeft: string[];
  missingFromRight: string[];
  leftPagesAnalyzed: number;
  leftTotalPages: number;
  rightPagesAnalyzed: number;
  rightTotalPages: number;
  truncated: boolean;
  /** Epoch milliseconds. */
  generatedAt: number;
  model: string;
}

export interface CompareApiRequest {
  leftDocument: SearchApiDocumentPayload;
  rightDocument: SearchApiDocumentPayload;
  focusQuery?: string;
  clientLeftTotalPages?: number;
  clientRightTotalPages?: number;
  clientTruncated?: boolean;
}

export interface CompareApiSuccessResponse {
  comparison: DocumentComparisonDiff;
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

export function isCompareSuccess(value: unknown): value is CompareApiSuccessResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as CompareApiSuccessResponse).comparison === 'object' &&
    (value as CompareApiSuccessResponse).comparison !== null &&
    Array.isArray((value as CompareApiSuccessResponse).comparison.findings)
  );
}
