export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PdfDocumentMeta {
  id: string;
  name: string;
  sizeBytes: number;
  pageCount: number;
  addedAt: number;
  pages: PdfPageText[];
}

export interface SearchMatch {
  id: string;
  fileId: string;
  fileName: string;
  pageNumber: number;
  relevanceScore: number; // 0 to 100
  snippet: string;
  matchedPhrase: string;
  reason: string;
}

export type SortMode = 'relevance' | 'page';
export type SortDirection = 'asc' | 'desc';

export interface SearchHistoryEntry {
  id: string;
  query: string;
  timestamp: number;
  docNames: string[];
  matchCount: number;
  topScore: number | null;
  matches: SearchMatch[];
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
  matches: SearchMatch[];
  pagesAnalyzed: number;
  totalPages: number;
  truncated: boolean;
  model: string;
}

export interface SearchApiErrorResponse {
  code:
    | 'MISSING_API_KEY'
    | 'INVALID_REQUEST'
    | 'INVALID_API_KEY'
    | 'RATE_LIMITED'
    | 'MODEL_ERROR'
    | 'INTERNAL_ERROR';
  error: string;
}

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
  generatedAt: number;
  model: string;
}

export interface SummarizeApiRequest {
  document: SearchApiDocumentPayload;
}

export interface SummarizeApiSuccessResponse {
  summary: DocumentSummary;
}

