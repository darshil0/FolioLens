import { type FormEvent, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpRight,
  Columns2,
  Download,
  FileSearch,
  GitCompareArrows,
  Link2,
  Loader2,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { LoadedPdfRecord } from '../utils/pdfService';
import type {
  ComparisonDiffSeverity,
  DocumentComparisonDiff,
  ProgressState,
  SearchMatch,
} from '../types';
import {
  comparisonToCsv,
  countTotalOccurrencesInDoc,
  findMatchingPagesForTerm,
  findSharedTermsBetweenMatches,
  partitionMatchesByDocs,
} from '../utils/compareUtils';
import { buildMatchLabel, tokenizeQuery } from '../utils/searchUtils';
import { formatComparisonAsMarkdown, slugifyFilename, triggerTextDownload } from '../utils/exportUtils';
import { parsePageRange } from '../utils/pageRangeUtils';
import { ApiKeyNotice } from './ApiKeyNotice';
import { PdfViewer } from './PdfViewer';
import { HighlightedText } from './HighlightedText';
import { ProgressBanner } from './ProgressBanner';

export type CompareMode = 'pdfs' | 'clauses' | 'diff';

interface CompareViewProps {
  records: LoadedPdfRecord[];
  leftDocId: string | null;
  rightDocId: string | null;
  leftPage: number;
  rightPage: number;
  sharedHighlight: string;
  leftExactPhrase?: string;
  rightExactPhrase?: string;
  compareMode: CompareMode;
  searchQuery: string;
  submittedQuery: string;
  allMatches: SearchMatch[];
  isSearching: boolean;
  searchProgress?: ProgressState | null;
  searchError?: { variant: 'missing' | 'error'; message: string } | null;
  showMissingKeyNotice?: boolean;
  hasSearched: boolean;
  suggestedQuestions: string[];
  onLeftDocChange: (docId: string, page: number) => void;
  onRightDocChange: (docId: string, page: number) => void;
  onLeftPageChange: (page: number) => void;
  onRightPageChange: (page: number) => void;
  syncPages: boolean;
  onSyncPagesChange: (sync: boolean) => void;
  onSharedHighlightChange: (value: string) => void;
  onClearExactPhrase: (side: 'left' | 'right') => void;
  onSwap: () => void;
  onCompareModeChange: (mode: CompareMode) => void;
  onOpenMatchInSide: (side: 'left' | 'right', match: SearchMatch) => void;
  onSearchQueryChange: (value: string) => void;
  onRunSearch: (overrideQuery?: string) => void;
  onCancelSearch?: () => void;
  onDismissSearchError?: () => void;
  onDismissMissingNotice?: () => void;
  onSummarizeDocument: (docId: string) => void;
  onUploadClick: () => void;
  onLoadSamples: () => void;
  comparisonDiff: DocumentComparisonDiff | null;
  isComparingDiff: boolean;
  compareProgress?: ProgressState | null;
  compareError?: { variant: 'missing' | 'error'; message: string } | null;
  onAnalyzeDiff: (options: {
    focusQuery: string;
    leftPages: number[] | null;
    rightPages: number[] | null;
  }) => void;
  onCancelDiff: () => void;
  onDismissDiffError: () => void;
  onJumpToDiffQuote: (side: 'left' | 'right', page: number, quote: string) => void;
}

function strengthTextColor(score: number): string {
  if (score >= 80) return 'text-emerald-700';
  if (score >= 60) return 'text-blue-700';
  return 'text-amber-700';
}

export function CompareView({
  records,
  leftDocId,
  rightDocId,
  leftPage,
  rightPage,
  sharedHighlight,
  leftExactPhrase,
  rightExactPhrase,
  compareMode,
  searchQuery,
  submittedQuery,
  allMatches,
  isSearching,
  searchProgress,
  searchError,
  showMissingKeyNotice,
  hasSearched,
  suggestedQuestions,
  onLeftDocChange,
  onRightDocChange,
  onLeftPageChange,
  onRightPageChange,
  syncPages,
  onSyncPagesChange,
  onSharedHighlightChange,
  onClearExactPhrase,
  onSwap,
  onCompareModeChange,
  onOpenMatchInSide,
  onSearchQueryChange,
  onRunSearch,
  onCancelSearch,
  onDismissSearchError,
  onDismissMissingNotice,
  onSummarizeDocument,
  onUploadClick,
  onLoadSamples,
  comparisonDiff,
  isComparingDiff,
  compareProgress,
  compareError,
  onAnalyzeDiff,
  onCancelDiff,
  onDismissDiffError,
  onJumpToDiffQuote,
}: CompareViewProps) {
  const [mobileSide, setMobileSide] = useState<'left' | 'right'>('left');
  const [diffFocus, setDiffFocus] = useState('');
  const [leftRangeInput, setLeftRangeInput] = useState('');
  const [rightRangeInput, setRightRangeInput] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | ComparisonDiffSeverity>('all');

  const leftRecord = useMemo(
    () => records.find((r) => r.meta.id === leftDocId) ?? records[0] ?? null,
    [records, leftDocId]
  );

  const rightRecord = useMemo(
    () =>
      records.find((r) => r.meta.id === rightDocId) ??
      records[1] ??
      records[0] ??
      null,
    [records, rightDocId]
  );

  useEffect(() => {
    setSeverityFilter('all');
  }, [leftRecord?.meta.id, rightRecord?.meta.id]);

  const parsedLeftRange = useMemo(
    () => parsePageRange(leftRangeInput, leftRecord?.meta.pageCount ?? 1),
    [leftRangeInput, leftRecord?.meta.pageCount]
  );
  const parsedRightRange = useMemo(
    () => parsePageRange(rightRangeInput, rightRecord?.meta.pageCount ?? 1),
    [rightRangeInput, rightRecord?.meta.pageCount]
  );

  const filteredFindings = useMemo(() => {
    if (!comparisonDiff) return [];
    if (severityFilter === 'all') return comparisonDiff.findings;
    return comparisonDiff.findings.filter((f) => f.severity === severityFilter);
  }, [comparisonDiff, severityFilter]);

  const conflictCount = useMemo(
    () => comparisonDiff?.findings.filter((f) => f.severity === 'conflict').length ?? 0,
    [comparisonDiff]
  );
  const differenceCount = useMemo(
    () => comparisonDiff?.findings.filter((f) => f.severity === 'difference').length ?? 0,
    [comparisonDiff]
  );
  const alignedCount = useMemo(
    () => comparisonDiff?.findings.filter((f) => f.severity === 'aligned').length ?? 0,
    [comparisonDiff]
  );

  const { leftMatches, rightMatches } = useMemo(
    () =>
      partitionMatchesByDocs(
        allMatches,
        leftRecord?.meta.id ?? null,
        rightRecord?.meta.id ?? null
      ),
    [allMatches, leftRecord?.meta.id, rightRecord?.meta.id]
  );

  const sharedTerms = useMemo(
    () => findSharedTermsBetweenMatches(leftMatches, rightMatches, 6),
    [leftMatches, rightMatches]
  );

  const deferredSharedHighlight = useDeferredValue(sharedHighlight);

  const leftLocalHits = useMemo(
    () => findMatchingPagesForTerm(leftRecord?.meta ?? null, deferredSharedHighlight),
    [leftRecord?.meta, deferredSharedHighlight]
  );

  const rightLocalHits = useMemo(
    () => findMatchingPagesForTerm(rightRecord?.meta ?? null, deferredSharedHighlight),
    [rightRecord?.meta, deferredSharedHighlight]
  );

  const leftHitTotal = useMemo(
    () => countTotalOccurrencesInDoc(leftRecord?.meta ?? null, deferredSharedHighlight),
    [leftRecord?.meta, deferredSharedHighlight]
  );
  const rightHitTotal = useMemo(
    () => countTotalOccurrencesInDoc(rightRecord?.meta ?? null, deferredSharedHighlight),
    [rightRecord?.meta, deferredSharedHighlight]
  );

  const highlightTerms = useMemo(() => {
    const queryTerms = tokenizeQuery(submittedQuery || searchQuery);
    const sharedTokens = tokenizeQuery(sharedHighlight);
    return Array.from(new Set([...sharedTokens, ...queryTerms]));
  }, [submittedQuery, searchQuery, sharedHighlight]);

  const handleLeftPageChangeSynced = (nextPage: number) => {
    const delta = nextPage - leftPage;
    onLeftPageChange(nextPage);
    if (syncPages && rightRecord && delta !== 0) {
      const target = Math.max(1, Math.min(rightRecord.meta.pageCount, rightPage + delta));
      onRightPageChange(target);
    }
  };

  const handleRightPageChangeSynced = (nextPage: number) => {
    const delta = nextPage - rightPage;
    onRightPageChange(nextPage);
    if (syncPages && leftRecord && delta !== 0) {
      const target = Math.max(1, Math.min(leftRecord.meta.pageCount, leftPage + delta));
      onLeftPageChange(target);
    }
  };

  const handleExportComparisonCsv = () => {
    if (leftMatches.length === 0 && rightMatches.length === 0) return;
    const csv = `\uFEFF${comparisonToCsv(
      leftRecord?.meta.name ?? '',
      rightRecord?.meta.name ?? '',
      leftMatches,
      rightMatches,
      submittedQuery || searchQuery
    )}`;
    triggerTextDownload(
      csv,
      `foliolens-compare-${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8;'
    );
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    onRunSearch();
  };

  const totalSideMatches = leftMatches.length + rightMatches.length;
  const hasSharedQuery = sharedHighlight.trim().length >= 2;
  const showLocalJumpStrip =
    compareMode === 'pdfs' && hasSharedQuery && (leftLocalHits.length > 0 || rightLocalHits.length > 0);

  if (records.length === 0) {
    return (
      <section
        aria-label="Compare documents"
        className="flex flex-1 flex-col items-center justify-center p-6 text-center"
      >
        <Columns2 className="h-8 w-8 text-slate-400" aria-hidden="true" />
        <h2 className="mt-3 font-display text-lg font-semibold text-slate-900">
          Upload PDFs to compare side by side
        </h2>
        <p className="mt-1.5 max-w-md text-sm text-slate-600">
          Add two PDF documents (or load the built-in samples) to inspect clauses, shared terms,
          and search results simultaneously.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onUploadClick}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-800 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-900"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload PDFs
          </button>
          <button
            type="button"
            onClick={onLoadSamples}
            className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50"
          >
            Try sample PDFs
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Side-by-side document comparison"
      data-testid="compare-view"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-canvas"
    >
      {/* Top comparison toolbar */}
      <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Mode toggle */}
          <div className="flex max-w-full items-center gap-1 rounded-lg bg-slate-100 p-0.5 sm:shrink-0">
            <button
              type="button"
              onClick={() => onCompareModeChange('pdfs')}
              aria-pressed={compareMode === 'pdfs'}
              aria-label="Side-by-side PDFs"
              data-testid="compare-mode-pdfs"
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:flex-none sm:px-2.5 ${
                compareMode === 'pdfs'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">PDFs</span>
              <span className="hidden sm:inline">Side-by-side PDFs</span>
            </button>
            <button
              type="button"
              onClick={() => onCompareModeChange('clauses')}
              aria-pressed={compareMode === 'clauses'}
              aria-label="Clauses and results"
              data-testid="compare-mode-clauses"
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:flex-none sm:px-2.5 ${
                compareMode === 'clauses'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSearch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                <span className="sm:hidden">Clauses</span>
                <span className="hidden sm:inline">Clauses &amp; results</span>
                {totalSideMatches > 0 && (
                  <span className="ml-1 font-mono tabular-nums text-slate-500">
                    ({totalSideMatches})
                  </span>
                )}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onCompareModeChange('diff')}
              aria-pressed={compareMode === 'diff'}
              aria-label="Conflicts and diffs"
              data-testid="compare-mode-diff"
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:flex-none sm:px-2.5 ${
                compareMode === 'diff'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                <span className="sm:hidden">Diffs</span>
                <span className="hidden sm:inline">Conflicts &amp; diffs</span>
                {comparisonDiff && conflictCount > 0 && (
                  <span className="ml-1 font-mono tabular-nums text-red-700">
                    ({conflictCount})
                  </span>
                )}
              </span>
            </button>
          </div>

          {/* Shared highlight across both PDFs */}
          <div className="relative flex min-w-[200px] flex-1 max-w-md items-center">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="compare-shared-highlight" className="sr-only">
              Highlight term or clause across both PDFs
            </label>
            <input
              id="compare-shared-highlight"
              type="text"
              value={sharedHighlight}
              onChange={(e) => onSharedHighlightChange(e.target.value)}
              placeholder="Highlight term in both PDFs…"
              data-testid="compare-shared-highlight-input"
              className="h-8 w-full rounded-md border border-slate-300 bg-slate-50/70 pl-8 pr-28 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
            <div className="absolute right-1.5 flex items-center gap-1.5">
              {hasSharedQuery && (
                <span
                  data-testid="compare-hit-counts"
                  className="font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap"
                >
                  L:{leftHitTotal} · R:{rightHitTotal}
                </span>
              )}
              {sharedHighlight && (
                <button
                  type="button"
                  onClick={() => onSharedHighlightChange('')}
                  aria-label="Clear shared highlight"
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-800"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Compare controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {compareMode === 'pdfs' && (
              <button
                type="button"
                onClick={() => onSyncPagesChange(!syncPages)}
                aria-pressed={syncPages}
                data-testid="compare-sync-pages-btn"
                title="Step page numbers together in both PDFs"
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 ${
                  syncPages
                    ? 'border-blue-300 bg-blue-50 text-blue-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sync pages</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setLeftRangeInput(rightRangeInput);
                setRightRangeInput(leftRangeInput);
                onSwap();
              }}
              aria-label="Swap left and right PDFs"
              data-testid="compare-swap-btn"
              title="Swap left and right documents"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Swap</span>
            </button>
          </div>
        </div>

        {/* Single-document helpful note */}
        {records.length === 1 && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
            <span>Only one PDF is loaded. Compare two pages side by side, or add a second PDF.</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onUploadClick}
                className="font-medium text-blue-800 hover:underline"
              >
                Upload another PDF
              </button>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <button
                type="button"
                onClick={onLoadSamples}
                className="font-medium text-blue-800 hover:underline"
              >
                Load sample PDFs
              </button>
            </div>
          </div>
        )}

        {/* Quick page jump strip for shared highlight matches */}
        {showLocalJumpStrip && (
          <div
            className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 pt-2 text-[11px]"
            data-testid="compare-jump-strip"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-slate-500">Left:</span>
              {leftLocalHits.length === 0 ? (
                <span className="text-slate-400">No matches</span>
              ) : (
                leftLocalHits.map((hit) => (
                  <button
                    key={`l-${hit.pageNumber}`}
                    type="button"
                    onClick={() => {
                      onClearExactPhrase('left');
                      onLeftPageChange(hit.pageNumber);
                      setMobileSide('left');
                    }}
                    className={`rounded px-1.5 py-0.5 font-mono tabular-nums transition-colors ${
                      hit.pageNumber === leftPage
                        ? 'bg-blue-100 text-blue-900 font-semibold'
                        : 'text-blue-800 hover:bg-blue-50'
                    }`}
                  >
                    p. {hit.pageNumber}
                    {hit.count > 1 ? ` (${hit.count})` : ''}
                  </button>
                ))
              )}
            </div>
            <span className="hidden h-3 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-slate-500">Right:</span>
              {rightLocalHits.length === 0 ? (
                <span className="text-slate-400">No matches</span>
              ) : (
                rightLocalHits.map((hit) => (
                  <button
                    key={`r-${hit.pageNumber}`}
                    type="button"
                    onClick={() => {
                      onClearExactPhrase('right');
                      onRightPageChange(hit.pageNumber);
                      setMobileSide('right');
                    }}
                    className={`rounded px-1.5 py-0.5 font-mono tabular-nums transition-colors ${
                      hit.pageNumber === rightPage
                        ? 'bg-blue-100 text-blue-900 font-semibold'
                        : 'text-blue-800 hover:bg-blue-50'
                    }`}
                  >
                    p. {hit.pageNumber}
                    {hit.count > 1 ? ` (${hit.count})` : ''}
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* Mobile pane switcher in PDF mode */}
        {compareMode === 'pdfs' && (
          <div className="mt-2 flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileSide('left')}
              className={`flex-1 truncate rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mobileSide === 'left' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Left: {leftRecord?.meta.name}
            </button>
            <button
              type="button"
              onClick={() => setMobileSide('right')}
              className={`flex-1 truncate rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mobileSide === 'right' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Right: {rightRecord?.meta.name}
            </button>
          </div>
        )}
      </div>

      {/* Main Compare Body */}
      {compareMode === 'pdfs' ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
          <div
            className={`min-h-0 min-w-0 flex-col lg:flex ${
              mobileSide === 'left' ? 'flex' : 'hidden'
            }`}
          >
            <PdfViewer
              records={records}
              activeDocId={leftRecord?.meta.id ?? null}
              pageNumber={leftPage}
              highlightQuery={sharedHighlight}
              exactPhrase={leftExactPhrase}
              onNavigate={onLeftDocChange}
              onPageChange={handleLeftPageChangeSynced}
              onHighlightQueryChange={onSharedHighlightChange}
              onSummarizeDocument={onSummarizeDocument}
              idPrefix="compare-left"
              scopeToActiveDoc
              hideLeftBorder
              viewerLabel={`Left PDF viewer: ${leftRecord?.meta.name ?? ''}`}
            />
          </div>
          <div
            className={`min-h-0 min-w-0 flex-col border-t border-slate-200 lg:flex lg:border-t-0 ${
              mobileSide === 'right' ? 'flex' : 'hidden'
            }`}
          >
            <PdfViewer
              records={records}
              activeDocId={rightRecord?.meta.id ?? null}
              pageNumber={rightPage}
              highlightQuery={sharedHighlight}
              exactPhrase={rightExactPhrase}
              onNavigate={onRightDocChange}
              onPageChange={handleRightPageChangeSynced}
              onHighlightQueryChange={onSharedHighlightChange}
              onSummarizeDocument={onSummarizeDocument}
              idPrefix="compare-right"
              scopeToActiveDoc
              viewerLabel={`Right PDF viewer: ${rightRecord?.meta.name ?? ''}`}
            />
          </div>
        </div>
      ) : compareMode === 'diff' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
            {compareError && (
              <div className="mb-3">
                <ApiKeyNotice
                  variant={compareError.variant}
                  message={compareError.message}
                  onDismiss={onDismissDiffError}
                />
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (parsedLeftRange.error || parsedRightRange.error) return;
                onAnalyzeDiff({
                  focusQuery: diffFocus.trim(),
                  leftPages: parsedLeftRange.pages,
                  rightPages: parsedRightRange.pages,
                });
              }}
              className="space-y-2.5"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <label htmlFor="compare-diff-focus" className="sr-only">
                    Optional focus topic for conflict and diff analysis
                  </label>
                  <input
                    id="compare-diff-focus"
                    type="text"
                    value={diffFocus}
                    onChange={(e) => setDiffFocus(e.target.value)}
                    placeholder="Optional focus (e.g. retention, liability, termination)…"
                    disabled={isComparingDiff}
                    maxLength={500}
                    className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50/50 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:opacity-60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={
                    isComparingDiff ||
                    !leftRecord ||
                    !rightRecord ||
                    Boolean(parsedLeftRange.error) ||
                    Boolean(parsedRightRange.error)
                  }
                  data-testid="compare-analyze-diff-btn"
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
                >
                  {isComparingDiff ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Analyzing…
                    </>
                  ) : (
                    'Analyze differences'
                  )}
                </button>
                <button
                  type="button"
                  disabled={!comparisonDiff}
                  onClick={() => {
                    if (!comparisonDiff) return;
                    const md = formatComparisonAsMarkdown(comparisonDiff);
                    triggerTextDownload(
                      md,
                      `foliolens-diff-${slugifyFilename(comparisonDiff.leftDocumentName)}-vs-${slugifyFilename(comparisonDiff.rightDocumentName)}.md`
                    );
                  }}
                  data-testid="compare-export-diff-md-btn"
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Markdown
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="compare-left-range" className="text-slate-500 whitespace-nowrap">
                    Left pages
                  </label>
                  <input
                    id="compare-left-range"
                    type="text"
                    value={leftRangeInput}
                    onChange={(e) => setLeftRangeInput(e.target.value)}
                    placeholder={`All (1–${leftRecord?.meta.pageCount ?? 1})`}
                    disabled={isComparingDiff}
                    className={`h-7 w-24 rounded-md border px-2 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:outline-none ${
                      parsedLeftRange.error
                        ? 'border-red-400 bg-red-50'
                        : 'border-slate-200 bg-slate-50 focus:border-blue-700 focus:bg-white'
                    }`}
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label htmlFor="compare-right-range" className="text-slate-500 whitespace-nowrap">
                    Right pages
                  </label>
                  <input
                    id="compare-right-range"
                    type="text"
                    value={rightRangeInput}
                    onChange={(e) => setRightRangeInput(e.target.value)}
                    placeholder={`All (1–${rightRecord?.meta.pageCount ?? 1})`}
                    disabled={isComparingDiff}
                    className={`h-7 w-24 rounded-md border px-2 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:outline-none ${
                      parsedRightRange.error
                        ? 'border-red-400 bg-red-50'
                        : 'border-slate-200 bg-slate-50 focus:border-blue-700 focus:bg-white'
                    }`}
                  />
                </div>
                {(parsedLeftRange.error || parsedRightRange.error) ? (
                  <span role="alert" className="text-red-700">
                    {parsedLeftRange.error || parsedRightRange.error}
                  </span>
                ) : (parsedLeftRange.note || parsedRightRange.note) ? (
                  <span className="text-amber-800">
                    {parsedLeftRange.note || parsedRightRange.note}
                  </span>
                ) : null}
              </div>
            </form>

            {isComparingDiff && compareProgress && (
              <div className="mt-3">
                <ProgressBanner
                  stage={compareProgress.stage}
                  detail={compareProgress.detail}
                  startedAt={compareProgress.startedAt}
                  onCancel={onCancelDiff}
                />
              </div>
            )}
          </div>

          <div className="workspace-scroll flex-1 overflow-y-auto p-4 sm:p-6">
            {isComparingDiff ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="h-3.5 w-36 rounded bg-slate-200/80" />
                    <div className="mt-3 h-4 w-full rounded bg-slate-100" />
                    <div className="mt-2 h-4 w-4/5 rounded bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : !comparisonDiff ? (
              <div className="mx-auto flex max-w-lg flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
                <GitCompareArrows className="h-8 w-8 text-slate-400" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  Detect conflicts and differing clauses
                </h3>
                <p className="mt-1.5 text-sm leading-6 text-slate-600 break-words">
                  Compare <span className="font-medium text-slate-800 break-all sm:break-normal">{leftRecord?.meta.name}</span>{' '}
                  against <span className="font-medium text-slate-800 break-all sm:break-normal">{rightRecord?.meta.name}</span>{' '}
                  to surface contradictions, material differences, and missing provisions with clickable page links.
                </p>
              </div>
            ) : (
              <div className="mx-auto max-w-5xl space-y-4" data-testid="compare-diff-results">
                <article className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-xs font-semibold text-slate-900">
                      Comparison overview
                    </h3>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      L: {comparisonDiff.leftPagesAnalyzed}/{comparisonDiff.leftTotalPages} pp. · R:{' '}
                      {comparisonDiff.rightPagesAnalyzed}/{comparisonDiff.rightTotalPages} pp.
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-slate-800">{comparisonDiff.overview}</p>
                  {comparisonDiff.truncated && (
                    <p className="mt-2 text-[11px] text-slate-500">
                      Representative pages were sampled across one or both documents. Use the page range inputs above to target specific chapters.
                    </p>
                  )}
                </article>

                {/* Severity filter bar */}
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {(
                    [
                      { id: 'all', label: `All (${comparisonDiff.findings.length})`, cls: 'text-slate-900' },
                      { id: 'conflict', label: `Conflicts (${conflictCount})`, cls: 'text-red-700' },
                      { id: 'difference', label: `Differences (${differenceCount})`, cls: 'text-amber-700' },
                      { id: 'aligned', label: `Aligned (${alignedCount})`, cls: 'text-emerald-700' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSeverityFilter(opt.id)}
                      aria-pressed={severityFilter === opt.id}
                      className={`border-b-2 pb-1 font-medium transition-colors ${
                        severityFilter === opt.id
                          ? `border-blue-800 ${opt.cls}`
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-3">
                  {filteredFindings.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                      No findings match this filter.
                    </div>
                  ) : (
                    filteredFindings.map((finding) => {
                      const sevColor =
                        finding.severity === 'conflict'
                          ? 'text-red-700'
                          : finding.severity === 'difference'
                            ? 'text-amber-700'
                            : 'text-emerald-700';
                      const sevLabel =
                        finding.severity === 'conflict'
                          ? 'Conflict'
                          : finding.severity === 'difference'
                            ? 'Difference'
                            : 'Aligned';

                      return (
                        <article
                          key={finding.id}
                          className="rounded-lg border border-slate-200 bg-white p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="font-display text-sm font-semibold text-slate-900">
                              {finding.topic}
                            </h4>
                            <span className={`font-mono text-[11px] font-semibold uppercase tracking-wide ${sevColor}`}>
                              {sevLabel}
                            </span>
                          </div>
                          <p className="mt-1.5 text-[13.5px] leading-6 text-slate-700">
                            {finding.explanation}
                          </p>
                          <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 md:grid-cols-2">
                            <div className="rounded-md bg-slate-50 p-3">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="min-w-0 truncate font-medium text-slate-700">
                                  {comparisonDiff.leftDocumentName}
                                </span>
                                {finding.leftPage && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onJumpToDiffQuote('left', finding.leftPage!, finding.leftQuote)
                                    }
                                    className="inline-flex shrink-0 items-center gap-0.5 font-mono text-blue-800 hover:underline"
                                  >
                                    p. {finding.leftPage}
                                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                              <p className="mt-1.5 text-xs leading-5 text-slate-800">
                                {finding.leftQuote ? `“${finding.leftQuote}”` : 'Not stated in this document.'}
                              </p>
                            </div>
                            <div className="rounded-md bg-slate-50 p-3">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="min-w-0 truncate font-medium text-slate-700">
                                  {comparisonDiff.rightDocumentName}
                                </span>
                                {finding.rightPage && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onJumpToDiffQuote('right', finding.rightPage!, finding.rightQuote)
                                    }
                                    className="inline-flex shrink-0 items-center gap-0.5 font-mono text-blue-800 hover:underline"
                                  >
                                    p. {finding.rightPage}
                                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                              <p className="mt-1.5 text-xs leading-5 text-slate-800">
                                {finding.rightQuote ? `“${finding.rightQuote}”` : 'Not stated in this document.'}
                              </p>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>

                {(comparisonDiff.missingFromLeft.length > 0 || comparisonDiff.missingFromRight.length > 0) && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <h4 className="font-display text-xs font-semibold text-slate-900">
                        Missing from {comparisonDiff.leftDocumentName}
                      </h4>
                      {comparisonDiff.missingFromLeft.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-500">No notable omissions detected.</p>
                      ) : (
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-700">
                          {comparisonDiff.missingFromLeft.map((item, i) => (
                            <li key={`ml-${i}`}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <h4 className="font-display text-xs font-semibold text-slate-900">
                        Missing from {comparisonDiff.rightDocumentName}
                      </h4>
                      {comparisonDiff.missingFromRight.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-500">No notable omissions detected.</p>
                      ) : (
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-700">
                          {comparisonDiff.missingFromRight.map((item, i) => (
                            <li key={`mr-${i}`}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Quick search bar inside Clauses & results mode */}
          <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
            {(searchError || showMissingKeyNotice) && (
              <div className="mb-3 space-y-2">
                {searchError && (
                  <ApiKeyNotice
                    variant={searchError.variant}
                    message={searchError.message}
                    onDismiss={onDismissSearchError}
                  />
                )}
                {showMissingKeyNotice && (
                  <ApiKeyNotice
                    variant="missing"
                    onDismiss={onDismissMissingNotice}
                  />
                )}
              </div>
            )}
            <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <label htmlFor="compare-search-input" className="sr-only">
                  Ask a question to compare matching passages across both PDFs
                </label>
                <input
                  id="compare-search-input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchQueryChange(e.target.value)}
                  placeholder="Ask a question to compare clauses across both PDFs…"
                  disabled={isSearching}
                  maxLength={500}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50/50 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:opacity-60"
                />
              </div>
              <button
                type="submit"
                disabled={isSearching || searchQuery.trim().length === 0}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
              >
                {isSearching ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Comparing…
                  </>
                ) : (
                  'Compare passages'
                )}
              </button>
              <button
                type="button"
                onClick={handleExportComparisonCsv}
                disabled={totalSideMatches === 0}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export CSV
              </button>
            </form>

            {suggestedQuestions.length > 0 && !hasSearched && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-500">Try:</span>
                {suggestedQuestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={isSearching}
                    onClick={() => {
                      onSearchQueryChange(q);
                      onRunSearch(q);
                    }}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-900"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            {/* Shared terms summary strip */}
            {hasSearched && !isSearching && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                <span className="font-mono tabular-nums">
                  Left: <strong className="text-slate-900">{leftMatches.length}</strong> · Right:{' '}
                  <strong className="text-slate-900">{rightMatches.length}</strong>
                </span>
                {sharedTerms.length > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span>Shared terms:</span>
                      {sharedTerms.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => onSharedHighlightChange(term)}
                          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-800 transition-colors hover:bg-blue-100 hover:text-blue-900"
                        >
                          {term}
                        </button>
                      ))}
                    </span>
                  </>
                )}
              </div>
            )}
            {isSearching && searchProgress && (
              <div className="mt-3">
                <ProgressBanner
                  stage={searchProgress.stage}
                  detail={searchProgress.detail}
                  startedAt={searchProgress.startedAt}
                  onCancel={onCancelSearch}
                />
              </div>
            )}
          </div>

          {/* Two side-by-side clause columns */}
          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200 overflow-hidden md:grid-cols-2 md:divide-x md:divide-y-0">
            {[
              {
                side: 'left' as const,
                label: 'Left document',
                record: leftRecord,
                matches: leftMatches,
                localHits: leftLocalHits,
                onChangeDoc: onLeftDocChange,
              },
              {
                side: 'right' as const,
                label: 'Right document',
                record: rightRecord,
                matches: rightMatches,
                localHits: rightLocalHits,
                onChangeDoc: onRightDocChange,
              },
            ].map((col) => (
              <div key={col.side} className="flex min-h-0 flex-col bg-canvas">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
                  <label htmlFor={`compare-col-${col.side}`} className="sr-only">
                    {col.label}
                  </label>
                  <select
                    id={`compare-col-${col.side}`}
                    value={col.record?.meta.id ?? ''}
                    onChange={(e) => col.onChangeDoc(e.target.value, 1)}
                    className="h-8 min-w-0 flex-1 truncate rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-blue-700 focus:outline-none"
                  >
                    {records.map((rec) => (
                      <option key={rec.meta.id} value={rec.meta.id}>
                        {rec.meta.name}
                      </option>
                    ))}
                  </select>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                    {hasSearched
                      ? `${col.matches.length} ${col.matches.length === 1 ? 'match' : 'matches'}`
                      : hasSharedQuery
                        ? `${col.localHits.reduce((s, h) => s + h.count, 0)} hits`
                        : `${col.record?.meta.pageCount ?? 0} pp.`}
                  </span>
                </div>

                <div className="workspace-scroll flex-1 overflow-y-auto p-4 space-y-3">
                  {isSearching ? (
                    [0, 1].map((i) => (
                      <div key={i} className="rounded-lg border border-slate-200 bg-white p-4">
                        <div className="h-3.5 w-28 rounded bg-slate-200/80" />
                        <div className="mt-3 h-4 w-full rounded bg-slate-100" />
                        <div className="mt-2 h-4 w-4/5 rounded bg-slate-100" />
                      </div>
                    ))
                  ) : hasSearched ? (
                    col.matches.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                        No matching passages found in{' '}
                        <span className="font-medium text-slate-700">{col.record?.meta.name}</span>{' '}
                        for this question.
                      </div>
                    ) : (
                      col.matches.map((match) => (
                        <article
                          key={match.id}
                          data-testid={`compare-${col.side}-match-card`}
                          className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono tabular-nums text-slate-700">
                              p. {match.pageNumber} ·{' '}
                              <span className={`font-medium ${strengthTextColor(match.relevanceScore)}`}>
                                {Math.round(match.relevanceScore)}% {buildMatchLabel(match.relevanceScore)}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenMatchInSide(col.side, match)}
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-50"
                            >
                              View p. {match.pageNumber}
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                          <blockquote className="mt-2 text-[13.5px] leading-6 text-slate-900">
                            “
                            <HighlightedText
                              text={match.snippet}
                              terms={highlightTerms}
                              exactPhrase={match.matchedPhrase}
                            />
                            ”
                          </blockquote>
                          <p className="mt-2 border-t border-slate-100 pt-2 text-xs leading-5 text-slate-600">
                            <span className="font-medium text-slate-800">Why it matches:</span>{' '}
                            {match.reason}
                          </p>
                        </article>
                      ))
                    )
                  ) : hasSharedQuery ? (
                    col.localHits.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                        No occurrences of “{sharedHighlight.trim()}” found in{' '}
                        <span className="font-medium text-slate-700">{col.record?.meta.name}</span>.
                      </div>
                    ) : (
                      col.localHits.map((hit) => (
                        <article
                          key={`${col.side}-hit-${hit.pageNumber}`}
                          className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono tabular-nums text-slate-700">
                              p. {hit.pageNumber} · {hit.count}{' '}
                              {hit.count === 1 ? 'occurrence' : 'occurrences'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                onClearExactPhrase(col.side);
                                if (col.side === 'left') onLeftPageChange(hit.pageNumber);
                                else onRightPageChange(hit.pageNumber);
                                onCompareModeChange('pdfs');
                                setMobileSide(col.side);
                              }}
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-50"
                            >
                              Inspect page
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                          <p className="mt-2 text-[13px] leading-5 text-slate-800">
                            <HighlightedText
                              text={hit.preview}
                              terms={tokenizeQuery(sharedHighlight)}
                              exactPhrase={sharedHighlight.trim()}
                            />
                          </p>
                        </article>
                      ))
                    )
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs leading-5 text-slate-500">
                      Ask a question above or type a clause keyword in the highlight bar to compare
                      excerpts from{' '}
                      <span className="font-medium text-slate-700">{col.record?.meta.name}</span>.
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
