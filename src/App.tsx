import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Loader2, Upload } from 'lucide-react';
import type {
  ApiHealthResponse,
  DocumentSummary,
  SearchApiErrorResponse,
  SearchApiSuccessResponse,
  SearchHistoryEntry,
  SearchMatch,
  SortDirection,
  SortMode,
  SummarizeApiSuccessResponse,
} from './types';
import {
  addRecentSearch,
  filterMatches,
  matchesToCsv,
  parseRecentSearches,
  sortMatches,
} from './utils/searchUtils';
import type { LoadedPdfRecord } from './utils/pdfService';
import { loadAndIndexPdf } from './utils/pdfService';
import { createSamplePdfFiles } from './utils/samplePdfs';
import { Header, type WorkspaceTab } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { SearchComposer } from './components/SearchComposer';
import { ResultsList } from './components/ResultsList';
import { PdfViewer } from './components/PdfViewer';
import { ApiKeyNotice } from './components/ApiKeyNotice';
import { SummaryModal } from './components/SummaryModal';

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

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const summarySeqRef = useRef(0);
  const recordsRef = useRef<LoadedPdfRecord[]>([]);
  const summariesRef = useRef<Record<string, DocumentSummary>>({});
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
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [allMatches, setAllMatches] = useState<SearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [truncatedInfo, setTruncatedInfo] = useState<{
    pagesAnalyzed: number;
    totalPages: number;
  } | null>(null);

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

  const [summariesByDocId, setSummariesByDocId] = useState<Record<string, DocumentSummary>>({});
  const [summaryModalDocId, setSummaryModalDocId] = useState<string | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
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
  }, []);

  useEffect(() => {
    summariesRef.current = summariesByDocId;
  }, [summariesByDocId]);

  // Clean up in-flight requests & pdfjs workers on unmount
  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      summaryAbortRef.current?.abort();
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
  const totalPages = useMemo(
    () => documents.reduce((sum, doc) => sum + doc.pageCount, 0),
    [documents]
  );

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
          commitRecords((prev) => [...prev, ...loaded]);
          setActiveDocId((prev) => prev ?? loaded[0].meta.id);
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
      commitRecords((prev) => [...prev, ...loaded]);
      setActiveDocId((prev) => prev ?? loaded[0]?.meta.id ?? null);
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
      const next = commitRecords((prev) => prev.filter((r) => r.meta.id !== docId));

      if (target) {
        target.destroy().catch(() => {});
      }

      setActiveDocId((curr) => (curr === docId ? next[0]?.meta.id ?? null : curr));
      setAllMatches((prev) => prev.filter((m) => m.fileId !== docId));
      setActiveMatchId((curr) =>
        curr && allMatches.find((m) => m.id === curr)?.fileId === docId ? null : curr
      );
      setFileFilter((curr) => (curr === docId ? 'all' : curr));
      setSummariesByDocId((prev) => {
        if (!(docId in prev)) return prev;
        const copy = { ...prev };
        delete copy[docId];
        return copy;
      });
      if (summaryModalDocId === docId) {
        summaryAbortRef.current?.abort();
        summarySeqRef.current += 1;
        setSummaryModalDocId(null);
        setIsSummarizing(false);
        setSummaryError(null);
      }

      if (next.length === 0) {
        setHasSearched(false);
        setSubmittedQuery('');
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
    [activeDocId, summaryModalDocId, allMatches, cancelSearch, commitRecords]
  );

  const handleSearch = useCallback(
    async (overrideQuery?: unknown) => {
      const q = (typeof overrideQuery === 'string' ? overrideQuery : query).trim();
      const liveRecords = recordsRef.current;
      if (!q || liveRecords.length === 0) return;

      // Cancel any previous in-flight request so stale results cannot overwrite
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const reqSeq = searchSeqRef.current + 1;
      searchSeqRef.current = reqSeq;

      setSearchError(null);
      setIsSearching(true);
      setHasSearched(true);
      setSubmittedQuery(q);
      setTruncatedInfo(null);
      setActiveMatchId(null);

      try {
        const response = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query: q,
            documents: liveRecords.map((r) => ({
              id: r.meta.id,
              name: r.meta.name,
              pageCount: r.meta.pageCount,
              pages: r.meta.pages,
            })),
            maxResults: 12,
          }),
        });

        const rawText = await response.text();
        let payload: SearchApiSuccessResponse | SearchApiErrorResponse | null = null;
        try {
          payload = JSON.parse(rawText) as SearchApiSuccessResponse | SearchApiErrorResponse;
        } catch {
          payload = null;
        }

        if (reqSeq !== searchSeqRef.current) return;

        if (!response.ok) {
          const errPayload = payload as SearchApiErrorResponse | null;
          if (errPayload?.code === 'MISSING_API_KEY') {
            setGeminiConfigured(false);
            setDismissedMissingNotice(false);
            setSearchError({
              variant: 'missing',
              message: errPayload.error,
            });
          } else {
            setSearchError({
              variant: 'error',
              message:
                errPayload?.error ||
                `Search request failed (HTTP ${response.status}). Please try again.`,
            });
          }
          setAllMatches([]);
          return;
        }

        if (!payload || !('matches' in payload) || !Array.isArray(payload.matches)) {
          setSearchError({
            variant: 'error',
            message: 'Received an unexpected response from the search server.',
          });
          setAllMatches([]);
          return;
        }

        const success = payload as SearchApiSuccessResponse;
        setGeminiConfigured(true);
        setAllMatches(success.matches);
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
          docNames: liveRecords.map((r) => r.meta.name),
          matchCount: success.matches.length,
          topScore:
            success.matches.length > 0
              ? Math.max(...success.matches.map((m) => m.relevanceScore))
              : null,
          matches: success.matches,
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
        }
      }
    },
    [query]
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

  const handleReuseSearch = useCallback(
    (entry: SearchHistoryEntry) => {
      cancelSearch();
      setQuery(entry.query);
      setSubmittedQuery(entry.query);
      setSidebarOpen(false);
      setActiveTab('search');
      setMinScore(0);
      setFileFilter('all');
      setTermFilter('');

      const liveRecords = recordsRef.current;
      const docByName = new Map(liveRecords.map((r) => [r.meta.name, r.meta]));
      const reusable = entry.matches
        .map((m) => {
          const live = docByName.get(m.fileName);
          if (!live) return null;
          return {
            ...m,
            fileId: live.id,
            pageNumber: Math.max(1, Math.min(live.pageCount, m.pageNumber)),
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
    const csv = `\uFEFF${matchesToCsv(visibleMatches, submittedQuery || query)}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `foliolens-matches-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [visibleMatches, submittedQuery, query]);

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

    try {
      const response = await fetch('/api/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          document: {
            id: target.meta.id,
            name: target.meta.name,
            pageCount: target.meta.pageCount,
            pages: target.meta.pages,
          },
        }),
      });

      const rawText = await response.text();
      let payload: SummarizeApiSuccessResponse | SearchApiErrorResponse | null = null;
      try {
        payload = JSON.parse(rawText) as SummarizeApiSuccessResponse | SearchApiErrorResponse;
      } catch {
        payload = null;
      }

      if (reqSeq !== summarySeqRef.current) return;

      if (!response.ok) {
        const errPayload = payload as SearchApiErrorResponse | null;
        if (errPayload?.code === 'MISSING_API_KEY') {
          setGeminiConfigured(false);
          setDismissedMissingNotice(false);
          setSummaryError({ variant: 'missing', message: errPayload.error });
        } else {
          setSummaryError({
            variant: 'error',
            message:
              errPayload?.error ||
              `Summary request failed (HTTP ${response.status}). Please try again.`,
          });
        }
        return;
      }

      if (!payload || !('summary' in payload) || !payload.summary) {
        setSummaryError({
          variant: 'error',
          message: 'Received an unexpected response from the summary server.',
        });
        return;
      }

      const summary: DocumentSummary = payload.summary;
      setGeminiConfigured(true);
      setSummariesByDocId((prev) => ({
        ...prev,
        [docId]: summary,
      }));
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
      }
    }
  }, []);

  const handleCloseSummary = useCallback(() => {
    summaryAbortRef.current?.abort();
    summarySeqRef.current += 1;
    setIsSummarizing(false);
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

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-[#F6F7F9]"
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
          activeDocId={activeDocId}
          recentSearches={recentSearches}
          isLoadingFiles={isLoadingFiles}
          mobileOpen={sidebarOpen}
          onCloseMobile={() => setSidebarOpen(false)}
          onUploadClick={handleUploadClick}
          onLoadSamples={handleLoadSamples}
          onSelectDocument={(docId) => {
            setActiveDocId(docId);
            setViewerPage(1);
            setSidebarOpen(false);
            if (window.innerWidth < 1024) {
              setActiveTab('viewer');
            }
          }}
          onSummarizeDocument={(docId) => handleOpenSummary(docId, false)}
          summarizingDocId={isSummarizing ? summaryModalDocId : null}
          summarizedDocIds={summarizedDocIds}
          onRemoveDocument={handleRemoveDocument}
          onReuseSearch={handleReuseSearch}
          onRemoveSearch={(id) =>
            setRecentSearches((prev) => prev.filter((item) => item.id !== id))
          }
          onClearHistory={() => setRecentSearches([])}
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
                  isSearching={isSearching}
                  hasDocuments={hasDocuments}
                  documentCount={documents.length}
                  totalPages={totalPages}
                  suggestedQuestions={hasSampleDocs ? SUGGESTED_QUESTIONS : []}
                  onQueryChange={setQuery}
                  onSubmit={handleSearch}
                />

                <ResultsList
                  query={submittedQuery || query}
                  allMatches={allMatches}
                  visibleMatches={visibleMatches}
                  documents={documents}
                  activeMatchId={activeMatchId}
                  sortMode={sortMode}
                  sortDirection={sortDirection}
                  minScore={minScore}
                  fileFilter={fileFilter}
                  termFilter={termFilter}
                  isSearching={isSearching}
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
                  onExportCsv={handleExportCsv}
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
                  onNavigate={handleViewerNavigate}
                  onPageChange={setViewerPage}
                  onHighlightQueryChange={(val) => {
                    setViewerHighlightQuery(val);
                    setViewerExactPhrase(undefined);
                  }}
                  onSummarizeDocument={(docId) => handleOpenSummary(docId, false)}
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
        error={summaryError}
        onClose={handleCloseSummary}
        onRegenerate={(docId) => handleOpenSummary(docId, true)}
        onJumpToPage={handleJumpToSummaryPage}
      />
    </div>
  );
}
