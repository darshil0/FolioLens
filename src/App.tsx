import { type DragEvent, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Loader2, Upload } from 'lucide-react';
import {
  isApiErrorResponse,
  isCompareSuccess,
  isSearchSuccess,
  isSummarizeSuccess,
  type ApiHealthResponse,
  type BookmarkedPassage,
  type CompareApiRequest,
  type DocumentComparisonDiff,
  type DocumentSummary,
  type ProgressState,
  type SearchApiRequest,
  type SearchHistoryEntry,
  type SearchMatch,
  type SortDirection,
  type SortMode,
  type SummarizeApiRequest,
} from './types';
import {
  addRecentSearch,
  filterMatches,
  findInstantLocalMatches,
  type InstantLocalMatch,
  matchesToCsv,
  parseRecentSearches,
  selectRelevantPagesForContext,
  sortMatches,
} from './utils/searchUtils';
import { selectPagesForSummary } from './utils/summaryUtils';
import { selectPagesForComparison } from './utils/compareUtils';
import { filterDocumentPagesByRange, parsePageRange } from './utils/pageRangeUtils';
import type { LoadedPdfRecord } from './utils/pdfService';
import {
  loadAndIndexPdf,
  loadPdfFromArrayBuffer,
  runOcrOnPdfRecord,
} from './utils/pdfService';
import {
  clearStoredBookmarks,
  deleteStoredBookmark,
  deleteStoredDocument,
  deleteStoredSummary,
  loadAllStoredBookmarks,
  loadAllStoredDocuments,
  loadAllStoredSummaries,
  saveStoredBookmark,
  saveStoredDocument,
  saveStoredSummary,
  updateStoredDocumentMeta,
} from './utils/storage';
import {
  buildBookmarksPrintHtml,
  formatBookmarksAsMarkdown,
  formatSearchResultsAsMarkdown,
  openPrintReport,
  slugifyFilename,
  triggerTextDownload,
} from './utils/exportUtils';
import { Header, type WorkspaceTab } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { SearchComposer } from './components/SearchComposer';
import { getBookmarkKey, ResultsList } from './components/ResultsList';
import { PdfViewer } from './components/PdfViewer';
import { ApiKeyNotice } from './components/ApiKeyNotice';
import { SummaryModal } from './components/SummaryModal';
import { CompareView, type CompareMode } from './components/CompareView';
import { ShortcutsModal } from './components/ShortcutsModal';

const HISTORY_STORAGE_KEY = 'foliolens_recent_searches_v1';

const SAMPLE_FILENAMES = new Set([
  'Acme_Cloud_Security_and_Privacy_Policy.pdf',
  'Northwind_Master_Services_Agreement_2026.pdf',
]);

const SUGGESTED_QUESTIONS = [
  'How long is customer data retained and purged after termination?',
  'What is the deadline for notifying customers of a security breach?',
  'What are the payment terms and liability cap?',
];

function makeId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${uuid}`;
}

function parseJsonSafe(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const summarySeqRef = useRef(0);
  const compareAbortRef = useRef<AbortController | null>(null);
  const compareSeqRef = useRef(0);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const ocrDocIdRef = useRef<string | null>(null);
  const recordsRef = useRef<LoadedPdfRecord[]>([]);
  const summariesRef = useRef<Record<string, DocumentSummary>>({});
  const allMatchesRef = useRef<SearchMatch[]>([]);
  const dragDepthRef = useRef(0);

  const [records, setRecords] = useState<LoadedPdfRecord[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [searchError, setSearchError] = useState<{
    variant: 'missing' | 'error';
    message: string;
  } | null>(null);
  const [dismissedMissingNotice, setDismissedMissingNotice] = useState(false);

  const [query, setQuery] = useState('');
  const [searchPageRange, setSearchPageRange] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [answer, setAnswer] = useState('');
  const [allMatches, setAllMatches] = useState<SearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState<ProgressState | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [truncatedInfo, setTruncatedInfo] = useState<{
    pagesAnalyzed: number;
    totalPages: number;
  } | null>(null);

  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(() => new Set());
  const [bookmarks, setBookmarks] = useState<BookmarkedPassage[]>([]);
  const [ocrDocId, setOcrDocId] = useState<string | null>(null);
  const [ocrStatusText, setOcrStatusText] = useState<string | null>(null);

  const [sortMode, setSortMode] = useState<SortMode>('relevance');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [minScore, setMinScore] = useState<number>(0);
  const [fileFilter, setFileFilter] = useState<string>('all');
  const [termFilter, setTermFilter] = useState<string>('');

  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [viewerPage, setViewerPage] = useState<number>(1);
  const [viewerHighlightQuery, setViewerHighlightQuery] = useState<string>('');
  const [viewerExactPhrase, setViewerExactPhrase] = useState<string | undefined>(undefined);
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('search');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [compareLeftDocId, setCompareLeftDocId] = useState<string | null>(null);
  const [compareRightDocId, setCompareRightDocId] = useState<string | null>(null);
  const [compareLeftPage, setCompareLeftPage] = useState<number>(1);
  const [compareRightPage, setCompareRightPage] = useState<number>(1);
  const [compareSyncPages, setCompareSyncPages] = useState<boolean>(false);
  const [compareHighlight, setCompareHighlight] = useState<string>('');
  const [compareLeftExactPhrase, setCompareLeftExactPhrase] = useState<string | undefined>(undefined);
  const [compareRightExactPhrase, setCompareRightExactPhrase] = useState<string | undefined>(undefined);
  const [compareMode, setCompareMode] = useState<CompareMode>('pdfs');
  const [comparisonDiffByPair, setComparisonDiffByPair] = useState<Record<string, DocumentComparisonDiff>>({});
  const [isComparingDiff, setIsComparingDiff] = useState(false);
  const [compareProgress, setCompareProgress] = useState<ProgressState | null>(null);
  const [compareError, setCompareError] = useState<{
    variant: 'missing' | 'error';
    message: string;
  } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [summariesByDocId, setSummariesByDocId] = useState<Record<string, DocumentSummary>>({});
  const [summaryModalDocId, setSummaryModalDocId] = useState<string | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryProgress, setSummaryProgress] = useState<ProgressState | null>(null);
  const [summaryError, setSummaryError] = useState<{
    variant: 'missing' | 'error';
    message: string;
  } | null>(null);

  const [recentSearches, setRecentSearches] = useState<SearchHistoryEntry[]>(() => {
    try {
      return parseRecentSearches(window.localStorage.getItem(HISTORY_STORAGE_KEY));
    } catch {
      return [];
    }
  });

  // Single source of truth for record updates: keeps ref and state in sync
  const commitRecords = useCallback(
    (updater: (prev: LoadedPdfRecord[]) => LoadedPdfRecord[]) => {
      const next = updater(recordsRef.current);
      recordsRef.current = next;
      setRecords(next);
      return next;
    },
    []
  );

  const cancelSearch = useCallback(() => {
    searchAbortRef.current?.abort();
    searchSeqRef.current += 1;
    setIsSearching(false);
    setSearchProgress(null);
  }, []);

  useEffect(() => {
    summariesRef.current = summariesByDocId;
  }, [summariesByDocId]);

  useEffect(() => {
    allMatchesRef.current = allMatches;
  }, [allMatches]);

  const cancelDiff = useCallback(() => {
    compareAbortRef.current?.abort();
    compareSeqRef.current += 1;
    setIsComparingDiff(false);
    setCompareProgress(null);
  }, []);

  const cancelOcr = useCallback(() => {
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
  }, []);

  // Clean up in-flight requests & pdfjs workers on unmount
  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      summaryAbortRef.current?.abort();
      compareAbortRef.current?.abort();
      ocrAbortRef.current?.abort();
      for (const rec of recordsRef.current) {
        rec.destroy().catch(() => {});
      }
    };
  }, []);

  // Check server Gemini API key configuration without ever exposing any secret
  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ApiHealthResponse | null) => {
        if (!active || !data) return;
        setGeminiConfigured(Boolean(data.geminiConfigured));
      })
      .catch(() => {
        if (active) setGeminiConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);

  // Hydrate previously uploaded PDFs, summaries, and bookmarks from IndexedDB
  useEffect(() => {
    let active = true;
    (async () => {
      const [storedDocs, storedSummaries, storedBookmarks] = await Promise.all([
        loadAllStoredDocuments(),
        loadAllStoredSummaries(),
        loadAllStoredBookmarks(),
      ]);
      if (!active) return;
      if (Object.keys(storedSummaries).length > 0) {
        setSummariesByDocId(storedSummaries);
      }
      if (storedBookmarks.length > 0) {
        setBookmarks(storedBookmarks);
      }
      if (storedDocs.length > 0) {
        const restored: LoadedPdfRecord[] = [];
        for (const item of storedDocs) {
          try {
            const rec = await loadPdfFromArrayBuffer(item.rawBytes, {
              id: item.meta.id,
              name: item.meta.name,
              sizeBytes: item.meta.sizeBytes,
              addedAt: item.meta.addedAt,
              ocrPagesOverride: item.meta.ocrCompleted ? item.meta.pages : undefined,
              ocrWordBoxesByPage: item.meta.ocrWordBoxesByPage,
              ocrCompleted: item.meta.ocrCompleted,
            });
            restored.push(rec);
          } catch {
            // Skip unreadable stored PDFs gracefully
          }
        }
        if (!active) {
          restored.forEach((r) => r.destroy().catch(() => {}));
          return;
        }
        if (restored.length > 0) {
          const existingIds = new Set(recordsRef.current.map((r) => r.meta.id));
          const unique = restored.filter((r) => !existingIds.has(r.meta.id));
          const allNext = commitRecords((prev) => [...prev, ...unique]);
          setSelectedDocIds((prev) => {
            const next = new Set(prev);
            for (const r of unique) next.add(r.meta.id);
            return next;
          });
          setActiveDocId((prev) => prev ?? allNext[0]?.meta.id ?? null);
          setCompareLeftDocId((prev) => prev ?? allNext[0]?.meta.id ?? null);
          setCompareRightDocId((prev) =>
            prev ?? (allNext.length > 1 ? allNext[1].meta.id : allNext[0]?.meta.id ?? null)
          );
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [commitRecords]);

  // Persist recent searches locally
  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(recentSearches));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [recentSearches]);

  // Reset drag overlay if a drag ends or is cancelled outside our handlers
  useEffect(() => {
    const reset = () => {
      dragDepthRef.current = 0;
      setIsDragging(false);
    };
    window.addEventListener('dragend', reset);
    window.addEventListener('drop', reset);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('dragend', reset);
      window.removeEventListener('drop', reset);
      window.removeEventListener('blur', reset);
    };
  }, []);

  const documents = useMemo(() => records.map((r) => r.meta), [records]);
  const selectedDocuments = useMemo(
    () => documents.filter((doc) => selectedDocIds.has(doc.id)),
    [documents, selectedDocIds]
  );
  const selectedTotalPages = useMemo(
    () => selectedDocuments.reduce((sum, doc) => sum + doc.pageCount, 0),
    [selectedDocuments]
  );
  const maxSelectedPageCount = useMemo(
    () => selectedDocuments.reduce((max, doc) => Math.max(max, doc.pageCount), 1),
    [selectedDocuments]
  );
  const parsedSearchPageRange = useMemo(
    () => parsePageRange(searchPageRange, maxSelectedPageCount),
    [searchPageRange, maxSelectedPageCount]
  );

  const deferredQuery = useDeferredValue(query);

  const instantLocalMatches = useMemo(() => {
    if (hasSearched || allMatches.length > 0 || isSearching || parsedSearchPageRange.error) {
      return [];
    }
    const scopedDocs =
      selectedDocuments.length > 0 ? selectedDocuments : documents;
    const rangedDocs = scopedDocs.map((doc) =>
      filterDocumentPagesByRange(doc, parsedSearchPageRange.pages)
    );
    return findInstantLocalMatches(rangedDocs, deferredQuery, 8);
  }, [
    hasSearched,
    allMatches.length,
    isSearching,
    parsedSearchPageRange,
    selectedDocuments,
    documents,
    deferredQuery,
  ]);

  const hasSampleDocs = useMemo(
    () => documents.some((doc) => SAMPLE_FILENAMES.has(doc.name)),
    [documents]
  );

  const visibleMatches = useMemo(() => {
    const filtered = filterMatches(allMatches, minScore, fileFilter, termFilter);
    return sortMatches(filtered, sortMode, sortDirection);
  }, [allMatches, minScore, fileFilter, termFilter, sortMode, sortDirection]);

  const ingestFiles = useCallback(
    async (fileList: File[]) => {
      if (fileList.length === 0) return;
      setUploadError(null);
      setIsLoadingFiles(true);
      try {
        const loaded: LoadedPdfRecord[] = [];
        const errors: string[] = [];
        const seen = new Set(recordsRef.current.map((r) => r.meta.name));
        for (const file of fileList) {
          if (seen.has(file.name)) {
            errors.push(`"${file.name}" is already loaded.`);
            continue;
          }
          try {
            const rec = await loadAndIndexPdf(file);
            loaded.push(rec);
            seen.add(file.name);
          } catch (err) {
            errors.push(err instanceof Error ? err.message : `Could not read "${file.name}".`);
          }
        }
        if (loaded.length > 0) {
          const allNext = commitRecords((prev) => [...prev, ...loaded]);
          void Promise.all(
            loaded.map((rec) =>
              saveStoredDocument({ id: rec.meta.id, meta: rec.meta, rawBytes: rec.rawBytes })
            )
          ).then((results) => {
            if (results.some((ok) => !ok)) {
              setUploadError(
                'Local browser storage appears full or restricted. Uploaded PDFs remain available for this session only.'
              );
            }
          });
          setSelectedDocIds((prev) => {
            const next = new Set(prev);
            for (const rec of loaded) next.add(rec.meta.id);
            return next;
          });
          setActiveDocId((prev) => prev ?? loaded[0].meta.id);
          setCompareLeftDocId((prev) => prev ?? allNext[0]?.meta.id ?? null);
          setCompareRightDocId((prev) =>
            prev ?? (allNext.length > 1 ? allNext[1].meta.id : allNext[0]?.meta.id ?? null)
          );
        }
        if (errors.length > 0) {
          setUploadError(errors.join(' '));
        }
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [commitRecords]
  );

  const handleUploadClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleLoadSamples = useCallback(async () => {
    setUploadError(null);
    setIsLoadingFiles(true);
    try {
      const { createSamplePdfFiles } = await import('./utils/samplePdfs');
      const sampleFiles = await createSamplePdfFiles();
      const existingNames = new Set(recordsRef.current.map((r) => r.meta.name));
      const filesToLoad = sampleFiles.filter((file) => !existingNames.has(file.name));
      if (filesToLoad.length === 0) {
        setSidebarOpen(false);
        return;
      }

      const loaded: LoadedPdfRecord[] = [];
      for (const file of filesToLoad) {
        loaded.push(await loadAndIndexPdf(file));
      }

      // Functional commit reads the latest records, so concurrent uploads are kept
      const allNext = commitRecords((prev) => [...prev, ...loaded]);
      void Promise.all(
        loaded.map((rec) =>
          saveStoredDocument({ id: rec.meta.id, meta: rec.meta, rawBytes: rec.rawBytes })
        )
      ).then((results) => {
        if (results.some((ok) => !ok)) {
          setUploadError(
            'Local browser storage appears full or restricted. Sample PDFs remain available for this session only.'
          );
        }
      });
      setSelectedDocIds((prev) => {
        const next = new Set(prev);
        for (const rec of loaded) next.add(rec.meta.id);
        return next;
      });
      setActiveDocId((prev) => prev ?? loaded[0]?.meta.id ?? null);
      setCompareLeftDocId((prev) => prev ?? allNext[0]?.meta.id ?? null);
      setCompareRightDocId((prev) =>
        prev ?? (allNext.length > 1 ? allNext[1].meta.id : allNext[0]?.meta.id ?? null)
      );
      setSidebarOpen(false);
    } catch {
      setUploadError('Could not generate the sample PDF documents.');
    } finally {
      setIsLoadingFiles(false);
    }
  }, [commitRecords]);

  const handleRemoveDocument = useCallback(
    (docId: string) => {
      const target = recordsRef.current.find((r) => r.meta.id === docId);
      cancelSearch();
      if (ocrDocIdRef.current === docId) {
        cancelOcr();
      }
      const next = commitRecords((prev) => prev.filter((r) => r.meta.id !== docId));

      if (target) {
        target.destroy().catch(() => {});
      }
      void deleteStoredDocument(docId);
      setSelectedDocIds((prev) => {
        if (!prev.has(docId)) return prev;
        const copy = new Set(prev);
        copy.delete(docId);
        return copy;
      });

      setActiveDocId((curr) => (curr === docId ? next[0]?.meta.id ?? null : curr));
      setCompareLeftDocId((curr) => (curr === docId ? next[0]?.meta.id ?? null : curr));
      setCompareRightDocId((curr) =>
        curr === docId
          ? next.length > 1
            ? next[1].meta.id
            : next[0]?.meta.id ?? null
          : curr
      );
      if (compareLeftDocId === docId) {
        setCompareLeftPage(1);
        setCompareLeftExactPhrase(undefined);
      }
      if (compareRightDocId === docId) {
        setCompareRightPage(1);
        setCompareRightExactPhrase(undefined);
      }
      const prevMatches = allMatchesRef.current;
      setAllMatches((prev) => prev.filter((m) => m.fileId !== docId));
      setActiveMatchId((curr) =>
        curr && prevMatches.find((m) => m.id === curr)?.fileId === docId ? null : curr
      );
      setFileFilter((curr) => (curr === docId ? 'all' : curr));
      setSummariesByDocId((prev) => {
        if (!(docId in prev)) return prev;
        const copy = { ...prev };
        delete copy[docId];
        return copy;
      });
      setComparisonDiffByPair((prev) => {
        const keys = Object.keys(prev).filter(
          (k) => prev[k].leftDocumentId === docId || prev[k].rightDocumentId === docId
        );
        if (keys.length === 0) return prev;
        const copy = { ...prev };
        for (const k of keys) delete copy[k];
        return copy;
      });
      if (summaryModalDocId === docId) {
        summaryAbortRef.current?.abort();
        summarySeqRef.current += 1;
        setSummaryModalDocId(null);
        setIsSummarizing(false);
        setSummaryProgress(null);
        setSummaryError(null);
      }

      if (next.length === 0) {
        setHasSearched(false);
        setSubmittedQuery('');
        setAnswer('');
        setTruncatedInfo(null);
        setActiveMatchId(null);
        setViewerPage(1);
        setViewerHighlightQuery('');
        setViewerExactPhrase(undefined);
        setSearchError(null);
      } else if (activeDocId === docId) {
        setViewerPage(1);
        setViewerHighlightQuery('');
        setViewerExactPhrase(undefined);
      }
    },
    [activeDocId, compareLeftDocId, compareRightDocId, summaryModalDocId, cancelSearch, cancelOcr, commitRecords]
  );

  const handleSearch = useCallback(
    async (overrideQuery?: unknown) => {
      const q = (typeof overrideQuery === 'string' ? overrideQuery : query).trim();
      const liveRecords = recordsRef.current;
      const scopedRecords =
        selectedDocIds.size > 0
          ? liveRecords.filter((r) => selectedDocIds.has(r.meta.id))
          : liveRecords;
      if (!q || scopedRecords.length === 0 || parsedSearchPageRange.error) return;

      // Cancel any previous in-flight request so stale results cannot overwrite
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const reqSeq = searchSeqRef.current + 1;
      searchSeqRef.current = reqSeq;

      setSearchError(null);
      setAnswer('');
      setIsSearching(true);
      setSearchProgress({
        stage: `Analyzing ${scopedRecords.length} ${scopedRecords.length === 1 ? 'document' : 'documents'}…`,
        detail: 'Ranking passages and synthesizing a direct answer.',
        startedAt: Date.now(),
      });
      setHasSearched(true);
      setSubmittedQuery(q);
      setTruncatedInfo(null);
      setActiveMatchId(null);

      try {
        const rangedDocs = scopedRecords.map((r) =>
          filterDocumentPagesByRange(r.meta, parsedSearchPageRange.pages)
        );
        if (rangedDocs.every((d) => d.pages.every((p) => !p.text.trim()))) {
          setSearchError({
            variant: 'error',
            message:
              'No readable text exists in the selected page range. Widen the range or run OCR on scanned pages.',
          });
          setIsSearching(false);
          setSearchProgress(null);
          return;
        }
        // Pre-budget client-side to keep payload well under the 6 MB server cap
        const preBudgeted = selectRelevantPagesForContext(rangedDocs, q);
        const body: SearchApiRequest = {
          query: q,
          documents: preBudgeted.documents.map((doc) => ({
            id: doc.id,
            name: doc.name,
            pageCount: doc.pageCount,
            pages: doc.pages,
          })),
          maxResults: 12,
          clientTotalPages: preBudgeted.totalPages,
          clientTruncated: preBudgeted.truncated,
        };

        const response = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(body),
        });

        const payload = parseJsonSafe(await response.text());

        if (reqSeq !== searchSeqRef.current) return;

        if (!response.ok) {
          if (isApiErrorResponse(payload) && payload.code === 'MISSING_API_KEY') {
            setGeminiConfigured(false);
            setDismissedMissingNotice(false);
            setSearchError({ variant: 'missing', message: payload.error });
          } else {
            setSearchError({
              variant: 'error',
              message:
                (isApiErrorResponse(payload) && payload.error) ||
                `Search request failed (HTTP ${response.status}). Please try again.`,
            });
          }
          setAllMatches([]);
          return;
        }

        if (!isSearchSuccess(payload)) {
          setSearchError({
            variant: 'error',
            message: 'Received an unexpected response from the search server.',
          });
          setAllMatches([]);
          return;
        }

        const success = payload;
        setGeminiConfigured(true);
        setAllMatches(success.matches);
        setAnswer(typeof success.answer === 'string' ? success.answer : '');
        if (success.truncated) {
          setTruncatedInfo({
            pagesAnalyzed: success.pagesAnalyzed,
            totalPages: success.totalPages,
          });
        }

        const historyEntry: SearchHistoryEntry = {
          id: makeId('srch'),
          query: q,
          timestamp: Date.now(),
          docNames: scopedRecords.map((r) => r.meta.name),
          matchCount: success.matches.length,
          topScore:
            success.matches.length > 0
              ? Math.max(...success.matches.map((m) => m.relevanceScore))
              : null,
          matches: success.matches,
          answer: typeof success.answer === 'string' ? success.answer : undefined,
        };
        setRecentSearches((prev) => addRecentSearch(prev, historyEntry));

        if (success.matches.length > 0) {
          const top = success.matches[0];
          setActiveMatchId(top.id);
          setActiveDocId(top.fileId);
          setViewerPage(top.pageNumber);
          setViewerExactPhrase(top.matchedPhrase || undefined);
          setViewerHighlightQuery(top.matchedPhrase || q);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (reqSeq !== searchSeqRef.current) return;
        setSearchError({
          variant: 'error',
          message: 'Network error while reaching the search server. Please try again.',
        });
      } finally {
        if (reqSeq === searchSeqRef.current) {
          setIsSearching(false);
          setSearchProgress(null);
        }
      }
    },
    [query, selectedDocIds, parsedSearchPageRange]
  );

  const handleOpenMatch = useCallback(
    (match: SearchMatch) => {
      setActiveMatchId(match.id);
      setActiveDocId(match.fileId);
      setViewerPage(match.pageNumber);
      setViewerExactPhrase(match.matchedPhrase || undefined);
      setViewerHighlightQuery(match.matchedPhrase || submittedQuery || query);
      setActiveTab('viewer');
    },
    [submittedQuery, query]
  );

  const handleOpenLocalMatch = useCallback((item: InstantLocalMatch) => {
    setActiveDocId(item.fileId);
    setViewerPage(item.pageNumber);
    setViewerExactPhrase(item.matchedTerm || undefined);
    setViewerHighlightQuery(item.matchedTerm || query);
    setActiveTab('viewer');
  }, [query]);

  const handleReuseSearch = useCallback(
    (entry: SearchHistoryEntry) => {
      cancelSearch();
      setQuery(entry.query);
      setSubmittedQuery(entry.query);
      setAnswer(entry.answer ?? '');
      setSidebarOpen(false);
      setActiveTab('search');
      setMinScore(0);
      setFileFilter('all');
      setTermFilter('');

      const liveRecords = recordsRef.current;
      const docById = new Map(liveRecords.map((r) => [r.meta.id, r.meta]));
      const nameCounts = new Map<string, number>();
      for (const r of liveRecords) {
        nameCounts.set(r.meta.name, (nameCounts.get(r.meta.name) ?? 0) + 1);
      }
      const uniqueDocByName = new Map(
        liveRecords
          .filter((r) => nameCounts.get(r.meta.name) === 1)
          .map((r) => [r.meta.name, r.meta])
      );
      const reusable = entry.matches
        .map((m) => {
          const live = docById.get(m.fileId) ?? uniqueDocByName.get(m.fileName);
          if (!live) return null;
          if (!Number.isInteger(m.pageNumber) || m.pageNumber < 1 || m.pageNumber > live.pageCount) {
            return null;
          }
          return {
            ...m,
            fileId: live.id,
            fileName: live.name,
          };
        })
        .filter((m): m is SearchMatch => m !== null);

      if (reusable.length > 0) {
        setAllMatches(reusable);
        setHasSearched(true);
        setSearchError(null);
        setTruncatedInfo(null);
        setActiveMatchId(reusable[0].id);
        setActiveDocId(reusable[0].fileId);
        setViewerPage(reusable[0].pageNumber);
        setViewerExactPhrase(reusable[0].matchedPhrase || undefined);
        setViewerHighlightQuery(reusable[0].matchedPhrase || entry.query);
      } else if (liveRecords.length > 0) {
        void handleSearch(entry.query);
      }
    },
    [handleSearch, cancelSearch]
  );

  const handleExportCsv = useCallback(() => {
    if (visibleMatches.length === 0) return;
    const csv = `\uFEFF${matchesToCsv(visibleMatches, submittedQuery || query, {
      directAnswer: answer,
    })}`;
    triggerTextDownload(
      csv,
      `foliolens-matches-${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8;'
    );
  }, [visibleMatches, submittedQuery, query, answer]);

  const handleExportSearchMarkdown = useCallback(() => {
    if (visibleMatches.length === 0 && !answer.trim()) return;
    const q = submittedQuery || query;
    const md = formatSearchResultsAsMarkdown(q, answer, visibleMatches);
    triggerTextDownload(
      md,
      `foliolens-search-${slugifyFilename(q || 'results')}.md`
    );
  }, [visibleMatches, submittedQuery, query, answer]);

  const handleSortModeChange = useCallback((mode: SortMode) => {
    setSortMode(mode);
    setSortDirection(mode === 'relevance' ? 'desc' : 'asc');
  }, []);

  const handleResetFilters = useCallback(() => {
    setMinScore(0);
    setFileFilter('all');
    setTermFilter('');
  }, []);

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const dropped = Array.from(e.dataTransfer.files).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (dropped.length > 0) {
      void ingestFiles(dropped);
    } else if (e.dataTransfer.files.length > 0) {
      setUploadError('Please drop PDF files (.pdf).');
    }
  };

  const handleViewerNavigate = useCallback((docId: string, page: number) => {
    setActiveDocId(docId);
    setViewerPage(page);
  }, []);

  const handleCompareSwap = useCallback(() => {
    setCompareLeftDocId(compareRightDocId);
    setCompareRightDocId(compareLeftDocId);
    setCompareLeftPage(compareRightPage);
    setCompareRightPage(compareLeftPage);
    setCompareLeftExactPhrase(compareRightExactPhrase);
    setCompareRightExactPhrase(compareLeftExactPhrase);
  }, [
    compareLeftDocId,
    compareRightDocId,
    compareLeftPage,
    compareRightPage,
    compareLeftExactPhrase,
    compareRightExactPhrase,
  ]);

  const handleOpenMatchInCompare = useCallback(
    (side: 'left' | 'right', match: SearchMatch) => {
      if (side === 'left') {
        setCompareLeftDocId(match.fileId);
        setCompareLeftPage(match.pageNumber);
        setCompareLeftExactPhrase(match.matchedPhrase || undefined);
      } else {
        setCompareRightDocId(match.fileId);
        setCompareRightPage(match.pageNumber);
        setCompareRightExactPhrase(match.matchedPhrase || undefined);
      }
      setCompareHighlight(match.matchedPhrase || submittedQuery || query);
      setCompareMode('pdfs');
    },
    [submittedQuery, query]
  );

  const comparePairKey = useMemo(() => {
    const l = compareLeftDocId ?? records[0]?.meta.id ?? '';
    const r = compareRightDocId ?? records[1]?.meta.id ?? records[0]?.meta.id ?? '';
    return `${l}::${r}`;
  }, [compareLeftDocId, compareRightDocId, records]);

  const activeComparisonDiff = comparisonDiffByPair[comparePairKey] ?? null;

  const handleAnalyzeDiff = useCallback(
    async ({
      focusQuery,
      leftPages,
      rightPages,
    }: {
      focusQuery: string;
      leftPages: number[] | null;
      rightPages: number[] | null;
    }) => {
      const live = recordsRef.current;
      const leftRec = live.find((r) => r.meta.id === compareLeftDocId) ?? live[0];
      const rightRec = live.find((r) => r.meta.id === compareRightDocId) ?? live[1] ?? live[0];
      if (!leftRec || !rightRec) return;

      const pairKey = `${leftRec.meta.id}::${rightRec.meta.id}`;
      compareAbortRef.current?.abort();
      const controller = new AbortController();
      compareAbortRef.current = controller;
      const reqSeq = compareSeqRef.current + 1;
      compareSeqRef.current = reqSeq;

      setCompareError(null);
      setIsComparingDiff(true);
      setCompareProgress({
        stage: 'Comparing clauses across both PDFs…',
        detail: `Detecting conflicts and differences between ${leftRec.meta.name} and ${rightRec.meta.name}.`,
        startedAt: Date.now(),
      });

      try {
        const rangedLeft = filterDocumentPagesByRange(leftRec.meta, leftPages);
        const rangedRight = filterDocumentPagesByRange(rightRec.meta, rightPages);
        if (
          rangedLeft.pages.every((p) => !p.text.trim()) ||
          rangedRight.pages.every((p) => !p.text.trim())
        ) {
          setCompareError({
            variant: 'error',
            message:
              'Both selected page ranges must contain readable text. Widen the range or run OCR on scanned pages first.',
          });
          setIsComparingDiff(false);
          setCompareProgress(null);
          return;
        }
        // Pre-budget client-side to keep payload well under the 6 MB server cap
        const preBudgeted = selectPagesForComparison(rangedLeft.pages, rangedRight.pages);
        const body: CompareApiRequest = {
          leftDocument: {
            id: rangedLeft.id,
            name: rangedLeft.name,
            pageCount: rangedLeft.pageCount,
            pages: preBudgeted.leftPages,
          },
          rightDocument: {
            id: rangedRight.id,
            name: rangedRight.name,
            pageCount: rangedRight.pageCount,
            pages: preBudgeted.rightPages,
          },
          focusQuery: focusQuery || undefined,
          clientLeftTotalPages: preBudgeted.leftTotalPages,
          clientRightTotalPages: preBudgeted.rightTotalPages,
          clientTruncated: preBudgeted.truncated,
        };

        const response = await fetch('/api/compare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(body),
        });

        const payload = parseJsonSafe(await response.text());
        if (reqSeq !== compareSeqRef.current) return;

        if (!response.ok) {
          if (isApiErrorResponse(payload) && payload.code === 'MISSING_API_KEY') {
            setGeminiConfigured(false);
            setDismissedMissingNotice(false);
            setCompareError({ variant: 'missing', message: payload.error });
          } else {
            setCompareError({
              variant: 'error',
              message:
                (isApiErrorResponse(payload) && payload.error) ||
                `Comparison failed (HTTP ${response.status}). Please try again.`,
            });
          }
          return;
        }

        if (!isCompareSuccess(payload)) {
          setCompareError({
            variant: 'error',
            message: 'Received an unexpected response from the comparison server.',
          });
          return;
        }

        setGeminiConfigured(true);
        setComparisonDiffByPair((prev) => ({
          ...prev,
          [pairKey]: payload.comparison,
        }));
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (reqSeq !== compareSeqRef.current) return;
        setCompareError({
          variant: 'error',
          message: 'Network error while comparing documents. Please try again.',
        });
      } finally {
        if (reqSeq === compareSeqRef.current) {
          setIsComparingDiff(false);
          setCompareProgress(null);
        }
      }
    },
    [compareLeftDocId, compareRightDocId]
  );

  const handleJumpToDiffQuote = useCallback(
    (side: 'left' | 'right', page: number, quote: string) => {
      const shortPhrase = quote.trim().slice(0, 120) || undefined;
      if (side === 'left') {
        setCompareLeftPage(page);
        setCompareLeftExactPhrase(shortPhrase);
      } else {
        setCompareRightPage(page);
        setCompareRightExactPhrase(shortPhrase);
      }
      if (shortPhrase) setCompareHighlight(shortPhrase);
      setCompareMode('pdfs');
    },
    []
  );

  const handleOpenSummary = useCallback(async (docId: string, forceRegenerate = false) => {
    const target = recordsRef.current.find((r) => r.meta.id === docId);
    if (!target) return;

    setSidebarOpen(false);
    setSummaryModalDocId(docId);
    setSummaryError(null);

    summaryAbortRef.current?.abort();

    if (!forceRegenerate && summariesRef.current[docId]) {
      summarySeqRef.current += 1;
      setIsSummarizing(false);
      return;
    }

    const controller = new AbortController();
    summaryAbortRef.current = controller;
    const reqSeq = summarySeqRef.current + 1;
    summarySeqRef.current = reqSeq;

    setIsSummarizing(true);
    setSummaryProgress({
      stage: `Summarizing ${target.meta.name}…`,
      detail: `Reviewing ${target.meta.pageCount} ${target.meta.pageCount === 1 ? 'page' : 'pages'}.`,
      startedAt: Date.now(),
    });

    try {
      // Pre-budget client-side to keep payload well under the 6 MB server cap
      const preBudgeted = selectPagesForSummary(target.meta.pages);
      const body: SummarizeApiRequest = {
        document: {
          id: target.meta.id,
          name: target.meta.name,
          pageCount: target.meta.pageCount,
          pages: preBudgeted.pages,
        },
        clientTotalPages: preBudgeted.totalPages,
        clientTruncated: preBudgeted.truncated,
      };

      const response = await fetch('/api/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(body),
      });

      const payload = parseJsonSafe(await response.text());

      if (reqSeq !== summarySeqRef.current) return;

      if (!response.ok) {
        if (isApiErrorResponse(payload) && payload.code === 'MISSING_API_KEY') {
          setGeminiConfigured(false);
          setDismissedMissingNotice(false);
          setSummaryError({ variant: 'missing', message: payload.error });
        } else {
          setSummaryError({
            variant: 'error',
            message:
              (isApiErrorResponse(payload) && payload.error) ||
              `Summary request failed (HTTP ${response.status}). Please try again.`,
          });
        }
        return;
      }

      if (!isSummarizeSuccess(payload)) {
        setSummaryError({
          variant: 'error',
          message: 'Received an unexpected response from the summary server.',
        });
        return;
      }

      const summary = payload.summary;
      setGeminiConfigured(true);
      setSummariesByDocId((prev) => ({ ...prev, [docId]: summary }));
      void saveStoredSummary(summary).then((ok) => {
        if (!ok) {
          setUploadError(
            'Could not save this summary to browser storage. It will stay visible until you reload.'
          );
        }
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (reqSeq !== summarySeqRef.current) return;
      setSummaryError({
        variant: 'error',
        message: 'Network error while generating the summary. Please try again.',
      });
    } finally {
      if (reqSeq === summarySeqRef.current) {
        setIsSummarizing(false);
        setSummaryProgress(null);
      }
    }
  }, []);

  const handleCloseSummary = useCallback(() => {
    summaryAbortRef.current?.abort();
    summarySeqRef.current += 1;
    setIsSummarizing(false);
    setSummaryProgress(null);
    setSummaryError(null);
    setSummaryModalDocId(null);
  }, []);

  const handleJumpToSummaryPage = useCallback((docId: string, page: number) => {
    setActiveDocId(docId);
    setViewerPage(page);
    setActiveTab('viewer');
    setSummaryModalDocId(null);
    setSummaryError(null);
  }, []);

  const handleToggleSearchDoc = useCallback((docId: string) => {
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  }, []);

  const handleSelectAllSearchDocs = useCallback(() => {
    setSelectedDocIds((prev) => {
      const allIds = recordsRef.current.map((r) => r.meta.id);
      if (prev.size === allIds.length) return new Set();
      return new Set(allIds);
    });
  }, []);

  const handleRunOcrDocument = useCallback(
    async (docId: string) => {
      if (ocrDocIdRef.current) return;
      const target = recordsRef.current.find((r) => r.meta.id === docId);
      if (!target) return;

      const controller = new AbortController();
      ocrAbortRef.current = controller;
      ocrDocIdRef.current = docId;
      setOcrDocId(docId);
      setOcrStatusText('Starting text recognition…');
      setUploadError(null);
      try {
        const { updatedMeta, updatedGeometry } = await runOcrOnPdfRecord(target, {
          onProgress: (p) => setOcrStatusText(p.status),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        commitRecords((prev) =>
          prev.map((rec) =>
            rec.meta.id === docId
              ? { ...rec, meta: updatedMeta, geometryCache: updatedGeometry }
              : rec
          )
        );
        // Invalidate stale cached summaries & comparison diffs derived from pre-OCR text
        void deleteStoredSummary(docId);
        setSummariesByDocId((prev) => {
          if (!(docId in prev)) return prev;
          const copy = { ...prev };
          delete copy[docId];
          return copy;
        });
        setComparisonDiffByPair((prev) => {
          const staleKeys = Object.keys(prev).filter(
            (k) => prev[k].leftDocumentId === docId || prev[k].rightDocumentId === docId
          );
          if (staleKeys.length === 0) return prev;
          const copy = { ...prev };
          for (const k of staleKeys) delete copy[k];
          return copy;
        });
        void updateStoredDocumentMeta(updatedMeta).then((ok) => {
          if (!ok) {
            setUploadError(
              'OCR finished, but local browser storage could not persist the updated text.'
            );
          }
        });
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setUploadError(
            err instanceof Error ? err.message : 'Text recognition failed for this document.'
          );
        }
      } finally {
        if (ocrAbortRef.current === controller) {
          ocrAbortRef.current = null;
        }
        ocrDocIdRef.current = null;
        setOcrDocId(null);
        setOcrStatusText(null);
      }
    },
    [commitRecords]
  );

  const bookmarkedMatchKeys = useMemo(
    () => new Set(bookmarks.map((b) => getBookmarkKey(b.match))),
    [bookmarks]
  );

  const handleToggleBookmark = useCallback(
    (match: SearchMatch) => {
      const key = getBookmarkKey(match);
      setBookmarks((prev) => {
        const existing = prev.find((b) => getBookmarkKey(b.match) === key);
        if (existing) {
          void deleteStoredBookmark(existing.id);
          return prev.filter((b) => b.id !== existing.id);
        }
        const created: BookmarkedPassage = {
          id: makeId('bm'),
          query: submittedQuery || query,
          savedAt: Date.now(),
          match,
        };
        void saveStoredBookmark(created);
        return [created, ...prev];
      });
    },
    [submittedQuery, query]
  );

  const handleOpenBookmark = useCallback((bookmark: BookmarkedPassage) => {
    const liveRecords = recordsRef.current;
    const byId = liveRecords.find((r) => r.meta.id === bookmark.match.fileId);
    const sameNameMatches = liveRecords.filter((r) => r.meta.name === bookmark.match.fileName);
    const target = byId ?? (sameNameMatches.length === 1 ? sameNameMatches[0] : undefined);
    if (!target) {
      setUploadError(
        `"${bookmark.match.fileName}" is no longer loaded. Upload it again to open page ${bookmark.match.pageNumber}.`
      );
      setSidebarOpen(false);
      return;
    }
    setActiveDocId(target.meta.id);
    setViewerPage(Math.max(1, Math.min(target.meta.pageCount, bookmark.match.pageNumber)));
    setViewerExactPhrase(bookmark.match.matchedPhrase || undefined);
    setViewerHighlightQuery(bookmark.match.matchedPhrase || bookmark.query);
    setActiveTab('viewer');
    setSidebarOpen(false);
  }, []);

  const handleUpdateBookmark = useCallback(
    (id: string, patch: { note?: string; tags?: string[] }) => {
      setBookmarks((prev) =>
        prev.map((bm) => {
          if (bm.id !== id) return bm;
          const updated: BookmarkedPassage = {
            ...bm,
            note: patch.note,
            tags: patch.tags,
          };
          void saveStoredBookmark(updated);
          return updated;
        })
      );
    },
    []
  );

  const handleRemoveBookmark = useCallback((id: string) => {
    void deleteStoredBookmark(id);
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const handleClearBookmarks = useCallback(() => {
    void clearStoredBookmarks();
    setBookmarks([]);
  }, []);

  const handleExportBookmarksMarkdown = useCallback(() => {
    if (bookmarks.length === 0) return;
    const md = formatBookmarksAsMarkdown(bookmarks);
    triggerTextDownload(
      md,
      `foliolens-saved-passages-${new Date().toISOString().slice(0, 10)}.md`
    );
  }, [bookmarks]);

  const handlePrintBookmarks = useCallback(() => {
    if (bookmarks.length === 0) return;
    openPrintReport('FolioLens Saved Passages', buildBookmarksPrintHtml(bookmarks));
  }, [bookmarks]);

  const summarizedDocIds = useMemo(
    () => new Set(Object.keys(summariesByDocId)),
    [summariesByDocId]
  );

  const summaryModalDoc = useMemo(
    () => (summaryModalDocId ? documents.find((d) => d.id === summaryModalDocId) ?? null : null),
    [documents, summaryModalDocId]
  );

  const hasDocuments = records.length > 0;
  const showPersistentMissingNotice =
    geminiConfigured === false && !dismissedMissingNotice && !searchError;

  // Global keyboard shortcuts for fast review and navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (e.key === '?' && !isEditable) {
        e.preventDefault();
        setShortcutsOpen((open) => !open);
        return;
      }

      if (isEditable || summaryModalDocId || shortcutsOpen || sidebarOpen) return;

      if (e.key === '/') {
        const inputId =
          activeTab === 'compare' && compareMode === 'clauses'
            ? 'compare-search-input'
            : activeTab === 'compare' && compareMode === 'diff'
              ? 'compare-diff-focus'
              : activeTab === 'compare'
                ? 'compare-shared-highlight'
                : 'question-input';
        const el = document.getElementById(inputId);
        if (el) {
          e.preventDefault();
          el.focus();
        }
        return;
      }

      if (e.key === '1') {
        setActiveTab('search');
        return;
      }
      if (e.key === '2' && hasDocuments) {
        setActiveTab('viewer');
        return;
      }
      if (e.key === '3' && hasDocuments) {
        setActiveTab('compare');
        return;
      }

      if ((e.key === 'j' || e.key === 'k') && visibleMatches.length > 0) {
        e.preventDefault();
        const currIdx = visibleMatches.findIndex((m) => m.id === activeMatchId);
        const nextIdx =
          e.key === 'j'
            ? currIdx < 0
              ? 0
              : Math.min(visibleMatches.length - 1, currIdx + 1)
            : currIdx <= 0
              ? 0
              : currIdx - 1;
        const match = visibleMatches[nextIdx];
        if (match) {
          setActiveMatchId(match.id);
          setActiveDocId(match.fileId);
          setViewerPage(match.pageNumber);
          setViewerExactPhrase(match.matchedPhrase || undefined);
          setViewerHighlightQuery(match.matchedPhrase || submittedQuery || query);
        }
        return;
      }

      if ((e.key === '[' || e.key === ']') && hasDocuments) {
        const delta = e.key === ']' ? 1 : -1;
        if (activeTab === 'compare') {
          const leftDoc = recordsRef.current.find((r) => r.meta.id === compareLeftDocId) ?? recordsRef.current[0];
          const rightDoc =
            recordsRef.current.find((r) => r.meta.id === compareRightDocId) ??
            recordsRef.current[1] ??
            recordsRef.current[0];
          if (leftDoc) {
            setCompareLeftPage((p) => Math.max(1, Math.min(leftDoc.meta.pageCount, p + delta)));
          }
          if (compareSyncPages && rightDoc) {
            setCompareRightPage((p) => Math.max(1, Math.min(rightDoc.meta.pageCount, p + delta)));
          }
        } else {
          const doc = recordsRef.current.find((r) => r.meta.id === activeDocId) ?? recordsRef.current[0];
          if (doc) {
            setViewerPage((p) => Math.max(1, Math.min(doc.meta.pageCount, p + delta)));
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    compareMode,
    hasDocuments,
    visibleMatches,
    activeMatchId,
    submittedQuery,
    query,
    activeDocId,
    compareLeftDocId,
    compareRightDocId,
    compareSyncPages,
    summaryModalDocId,
    shortcutsOpen,
    sidebarOpen,
  ]);

  return (
    <div
      className="flex h-dvh flex-col overflow-hidden bg-canvas"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden multi-file PDF input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          if (picked.length > 0) {
            void ingestFiles(picked);
          }
          e.target.value = '';
        }}
      />

      <Header
        activeTab={activeTab}
        hasDocuments={hasDocuments}
        onSelectTab={setActiveTab}
        onToggleSidebar={() => setSidebarOpen(true)}
        onUploadClick={handleUploadClick}
        onLoadSamples={handleLoadSamples}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Drag-and-drop overlay */}
      {isDragging && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-blue-900/10 p-6 backdrop-blur-[1px]"
        >
          <div className="rounded-xl border-2 border-dashed border-blue-700 bg-white px-8 py-6 text-center shadow-lg">
            <Upload className="mx-auto h-7 w-7 text-blue-800" />
            <p className="mt-2 font-display text-base font-semibold text-slate-900">
              Drop PDF files to add them
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              Indexed locally in your browser
            </p>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          documents={documents}
          selectedDocIds={selectedDocIds}
          activeDocId={activeDocId}
          recentSearches={recentSearches}
          bookmarks={bookmarks}
          isLoadingFiles={isLoadingFiles}
          ocrDocId={ocrDocId}
          ocrStatusText={ocrStatusText}
          mobileOpen={sidebarOpen}
          hideDesktopRail={activeTab === 'compare'}
          onCloseMobile={() => setSidebarOpen(false)}
          onUploadClick={handleUploadClick}
          onLoadSamples={handleLoadSamples}
          onSelectDocument={(docId) => {
            if (activeTab === 'compare') {
              setCompareLeftDocId(docId);
              setCompareLeftPage(1);
              setCompareLeftExactPhrase(undefined);
            } else {
              setActiveDocId(docId);
              setViewerPage(1);
              if (window.innerWidth < 1024) {
                setActiveTab('viewer');
              }
            }
            setSidebarOpen(false);
          }}
          onToggleSearchDoc={handleToggleSearchDoc}
          onSelectAllSearchDocs={handleSelectAllSearchDocs}
          onSummarizeDocument={(docId) => handleOpenSummary(docId, false)}
          onRunOcrDocument={handleRunOcrDocument}
          onCancelOcr={cancelOcr}
          summarizingDocId={isSummarizing ? summaryModalDocId : null}
          summarizedDocIds={summarizedDocIds}
          onRemoveDocument={handleRemoveDocument}
          onReuseSearch={handleReuseSearch}
          onRemoveSearch={(id) =>
            setRecentSearches((prev) => prev.filter((item) => item.id !== id))
          }
          onClearHistory={() => setRecentSearches([])}
          onOpenBookmark={handleOpenBookmark}
          onUpdateBookmark={handleUpdateBookmark}
          onRemoveBookmark={handleRemoveBookmark}
          onClearBookmarks={handleClearBookmarks}
          onExportBookmarksMarkdown={handleExportBookmarksMarkdown}
          onPrintBookmarks={handlePrintBookmarks}
        />

        {/* Main workspace area */}
        <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {!hasDocuments ? (
            <div className="workspace-scroll flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-10 sm:px-8">
              <div className="w-full max-w-2xl space-y-5">
                {showPersistentMissingNotice && (
                  <ApiKeyNotice
                    variant="missing"
                    onDismiss={() => setDismissedMissingNotice(true)}
                  />
                )}
                {uploadError && (
                  <ApiKeyNotice
                    variant="error"
                    message={uploadError}
                    onDismiss={() => setUploadError(null)}
                  />
                )}

                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center sm:px-10 sm:py-16">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                    {isLoadingFiles ? (
                      <Loader2 className="h-6 w-6 animate-spin text-blue-800" aria-hidden="true" />
                    ) : (
                      <FileText className="h-6 w-6" aria-hidden="true" />
                    )}
                  </div>
                  <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance">
                    Ask plain-English questions across your PDFs
                  </h1>
                  <p className="mx-auto mt-3 max-w-lg text-[15px] leading-6 text-slate-600">
                    Upload one or more PDF files to extract ranked passages with exact page
                    numbers, context snippets, and match explanations. Open any match straight in
                    the built-in viewer or export results to CSV.
                  </p>
                  <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                    <button
                      type="button"
                      onClick={handleUploadClick}
                      disabled={isLoadingFiles}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-50 sm:w-auto"
                    >
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      <span>Upload PDF files</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadSamples}
                      disabled={isLoadingFiles}
                      className="inline-flex h-11 w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-50 sm:w-auto"
                    >
                      {isLoadingFiles ? 'Loading samples…' : 'Try sample PDFs'}
                    </button>
                  </div>
                  <p className="mt-5 text-xs text-slate-500">
                    Drag and drop works anywhere in this window. Text extraction stays in your browser.
                  </p>
                </div>
              </div>
            </div>
          ) : activeTab === 'compare' ? (
            <CompareView
              records={records}
              leftDocId={compareLeftDocId}
              rightDocId={compareRightDocId}
              leftPage={compareLeftPage}
              rightPage={compareRightPage}
              sharedHighlight={compareHighlight}
              leftExactPhrase={compareLeftExactPhrase}
              rightExactPhrase={compareRightExactPhrase}
              compareMode={compareMode}
              searchQuery={query}
              submittedQuery={submittedQuery}
              allMatches={allMatches}
              isSearching={isSearching}
              searchProgress={searchProgress}
              searchError={searchError}
              showMissingKeyNotice={showPersistentMissingNotice}
              hasSearched={hasSearched}
              suggestedQuestions={hasSampleDocs ? SUGGESTED_QUESTIONS : []}
              onLeftDocChange={(docId, page) => {
                setCompareLeftDocId(docId);
                setCompareLeftPage(page);
                setCompareLeftExactPhrase(undefined);
              }}
              onRightDocChange={(docId, page) => {
                setCompareRightDocId(docId);
                setCompareRightPage(page);
                setCompareRightExactPhrase(undefined);
              }}
              onLeftPageChange={setCompareLeftPage}
              onRightPageChange={setCompareRightPage}
              syncPages={compareSyncPages}
              onSyncPagesChange={setCompareSyncPages}
              onSharedHighlightChange={(val) => {
                setCompareHighlight(val);
                setCompareLeftExactPhrase(undefined);
                setCompareRightExactPhrase(undefined);
              }}
              onClearExactPhrase={(side) => {
                if (side === 'left') setCompareLeftExactPhrase(undefined);
                else setCompareRightExactPhrase(undefined);
              }}
              onSwap={handleCompareSwap}
              onCompareModeChange={setCompareMode}
              onOpenMatchInSide={handleOpenMatchInCompare}
              onSearchQueryChange={setQuery}
              onRunSearch={handleSearch}
              onCancelSearch={cancelSearch}
              onDismissSearchError={() => setSearchError(null)}
              onDismissMissingNotice={() => setDismissedMissingNotice(true)}
              onSummarizeDocument={(docId) => handleOpenSummary(docId, false)}
              onUploadClick={handleUploadClick}
              onLoadSamples={handleLoadSamples}
              comparisonDiff={activeComparisonDiff}
              isComparingDiff={isComparingDiff}
              compareProgress={compareProgress}
              compareError={compareError}
              onAnalyzeDiff={handleAnalyzeDiff}
              onCancelDiff={cancelDiff}
              onDismissDiffError={() => setCompareError(null)}
              onJumpToDiffQuote={handleJumpToDiffQuote}
            />
          ) : (
            <>
              {/* Left pane: Search composer + Results list */}
              <div
                className={`min-h-0 min-w-0 flex-1 flex-col lg:flex lg:w-[50%] lg:flex-none xl:w-[48%] ${
                  activeTab === 'search' ? 'flex' : 'hidden'
                }`}
              >
                {(uploadError || searchError || showPersistentMissingNotice) && (
                  <div className="space-y-2 border-b border-slate-200 bg-white px-4 pt-3 sm:px-6">
                    {uploadError && (
                      <ApiKeyNotice
                        variant="error"
                        message={uploadError}
                        onDismiss={() => setUploadError(null)}
                      />
                    )}
                    {searchError && (
                      <ApiKeyNotice
                        variant={searchError.variant}
                        message={searchError.message}
                        onDismiss={() => setSearchError(null)}
                      />
                    )}
                    {showPersistentMissingNotice && (
                      <ApiKeyNotice
                        variant="missing"
                        onDismiss={() => setDismissedMissingNotice(true)}
                      />
                    )}
                  </div>
                )}

                <SearchComposer
                  query={query}
                  pageRange={searchPageRange}
                  pageRangeError={parsedSearchPageRange.error}
                  maxPageCount={maxSelectedPageCount}
                  isSearching={isSearching}
                  hasDocuments={hasDocuments}
                  selectedCount={selectedDocIds.size}
                  totalDocuments={documents.length}
                  totalPages={selectedTotalPages}
                  suggestedQuestions={hasSampleDocs ? SUGGESTED_QUESTIONS : []}
                  onQueryChange={(val) => {
                    setQuery(val);
                    if (!val.trim() && !isSearching) {
                      setHasSearched(false);
                      setAllMatches([]);
                      setAnswer('');
                    }
                  }}
                  onPageRangeChange={setSearchPageRange}
                  onSubmit={handleSearch}
                />

                <ResultsList
                  query={submittedQuery || query}
                  draftQuery={query}
                  answer={answer}
                  allMatches={allMatches}
                  visibleMatches={visibleMatches}
                  instantLocalMatches={instantLocalMatches}
                  documents={documents}
                  activeMatchId={activeMatchId}
                  bookmarkedMatchKeys={bookmarkedMatchKeys}
                  sortMode={sortMode}
                  sortDirection={sortDirection}
                  minScore={minScore}
                  fileFilter={fileFilter}
                  termFilter={termFilter}
                  isSearching={isSearching}
                  searchProgress={searchProgress}
                  hasSearched={hasSearched}
                  truncatedInfo={truncatedInfo}
                  onSortModeChange={handleSortModeChange}
                  onToggleSortDirection={() =>
                    setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))
                  }
                  onMinScoreChange={setMinScore}
                  onFileFilterChange={setFileFilter}
                  onTermFilterChange={setTermFilter}
                  onResetFilters={handleResetFilters}
                  onOpenMatch={handleOpenMatch}
                  onOpenLocalMatch={handleOpenLocalMatch}
                  onToggleBookmark={handleToggleBookmark}
                  onCancelSearch={cancelSearch}
                  onExportCsv={handleExportCsv}
                  onExportMarkdown={handleExportSearchMarkdown}
                />
              </div>

              {/* Right pane: Live highlighted PDF viewer */}
              <div
                className={`min-h-0 min-w-0 flex-1 flex-col lg:flex ${
                  activeTab === 'viewer' ? 'flex' : 'hidden'
                }`}
              >
                <PdfViewer
                  records={records}
                  activeDocId={activeDocId}
                  pageNumber={viewerPage}
                  highlightQuery={viewerHighlightQuery}
                  exactPhrase={viewerExactPhrase}
                  isRunningOcr={ocrDocId === activeDocId && ocrDocId !== null}
                  ocrStatusText={ocrDocId === activeDocId ? ocrStatusText : null}
                  onNavigate={handleViewerNavigate}
                  onPageChange={setViewerPage}
                  onHighlightQueryChange={(val) => {
                    setViewerHighlightQuery(val);
                    setViewerExactPhrase(undefined);
                  }}
                  onSummarizeDocument={(docId) => handleOpenSummary(docId, false)}
                  onRunOcrDocument={handleRunOcrDocument}
                  onCloseMobile={() => setActiveTab('search')}
                />
              </div>
            </>
          )}
        </main>
      </div>

      <SummaryModal
        document={summaryModalDoc}
        summary={summaryModalDoc ? summariesByDocId[summaryModalDoc.id] ?? null : null}
        isLoading={isSummarizing}
        progress={summaryProgress}
        error={summaryError}
        onClose={handleCloseSummary}
        onRegenerate={(docId) => handleOpenSummary(docId, true)}
        onJumpToPage={handleJumpToSummaryPage}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  );
}
