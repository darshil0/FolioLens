import { useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Download,
  FileSearch,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  PdfDocumentMeta,
  SearchMatch,
  SortDirection,
  SortMode,
} from '../types';
import { buildMatchLabel, tokenizeQuery } from '../utils/searchUtils';
import { HighlightedText } from './HighlightedText';

interface ResultsListProps {
  query: string;
  allMatches: SearchMatch[];
  visibleMatches: SearchMatch[];
  documents: PdfDocumentMeta[];
  activeMatchId: string | null;
  sortMode: SortMode;
  sortDirection: SortDirection;
  minScore: number;
  fileFilter: string;
  termFilter: string;
  isSearching: boolean;
  hasSearched: boolean;
  truncatedInfo: { pagesAnalyzed: number; totalPages: number } | null;
  onSortModeChange: (mode: SortMode) => void;
  onToggleSortDirection: () => void;
  onMinScoreChange: (score: number) => void;
  onFileFilterChange: (fileId: string) => void;
  onTermFilterChange: (term: string) => void;
  onResetFilters: () => void;
  onOpenMatch: (match: SearchMatch) => void;
  onExportCsv: () => void;
}

function strengthTextColor(score: number): string {
  if (score >= 80) return 'text-emerald-700';
  if (score >= 60) return 'text-blue-700';
  return 'text-amber-700';
}

function strengthBarColor(score: number): string {
  if (score >= 80) return 'bg-emerald-600';
  if (score >= 60) return 'bg-blue-700';
  return 'bg-amber-600';
}

export function ResultsList({
  query,
  allMatches,
  visibleMatches,
  documents,
  activeMatchId,
  sortMode,
  sortDirection,
  minScore,
  fileFilter,
  termFilter,
  isSearching,
  hasSearched,
  truncatedInfo,
  onSortModeChange,
  onToggleSortDirection,
  onMinScoreChange,
  onFileFilterChange,
  onTermFilterChange,
  onResetFilters,
  onOpenMatch,
  onExportCsv,
}: ResultsListProps) {
  const highlightTerms = useMemo(() => {
    const queryTerms = tokenizeQuery(query);
    const filterTokens = tokenizeQuery(termFilter);
    const merged = [...filterTokens, ...queryTerms];
    return Array.from(new Set(merged));
  }, [query, termFilter]);

  const hasActiveFilters = minScore > 0 || fileFilter !== 'all' || termFilter.trim().length > 0;

  return (
    <section
      aria-label="Search results"
      className="flex min-h-0 flex-1 flex-col bg-[#F6F7F9]"
    >
      {/* Results toolbar (only shown once user has searched or has results) */}
      {(hasSearched || allMatches.length > 0) && !isSearching && (
        <div className="border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p
                role="status"
                aria-live="polite"
                className="font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap shrink-0"
              >
                <span className="font-medium text-slate-900">{visibleMatches.length}</span>
                {visibleMatches.length !== allMatches.length && ` of ${allMatches.length}`}{' '}
                {allMatches.length === 1 ? 'passage' : 'passages'}
              </p>

              <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />

              {/* Sort segmented control */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => onSortModeChange('relevance')}
                  aria-pressed={sortMode === 'relevance'}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    sortMode === 'relevance'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Relevance
                </button>
                <button
                  type="button"
                  onClick={() => onSortModeChange('page')}
                  aria-pressed={sortMode === 'page'}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    sortMode === 'page'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Page #
                </button>
                <button
                  type="button"
                  onClick={onToggleSortDirection}
                  aria-label={`Sort ${sortDirection === 'asc' ? 'descending' : 'ascending'}`}
                  title={`Currently sorting ${sortDirection === 'asc' ? 'ascending' : 'descending'}`}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
                >
                  {sortDirection === 'asc' ? (
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={onExportCsv}
              disabled={visibleMatches.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>

          {/* Filter row */}
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
            {/* Minimum relevance slider */}
            <label className="flex items-center gap-2 text-xs text-slate-600 shrink-0">
              <span className="whitespace-nowrap">Min match</span>
              <input
                type="range"
                min={0}
                max={90}
                step={5}
                value={minScore}
                onChange={(e) => onMinScoreChange(Number(e.target.value))}
                aria-label="Minimum relevance score"
                aria-valuetext={`${minScore}% minimum relevance`}
                className="h-1.5 w-20 cursor-pointer appearance-none rounded-full bg-slate-200 accent-blue-800"
              />
              <span className="w-7 font-mono text-xs tabular-nums font-medium text-slate-900">
                {minScore}%
              </span>
            </label>

            {documents.length > 1 && (
              <div className="flex items-center">
                <label htmlFor="result-file-filter" className="sr-only">
                  Filter by document
                </label>
                <select
                  id="result-file-filter"
                  value={fileFilter}
                  onChange={(e) => onFileFilterChange(e.target.value)}
                  className="h-8 max-w-[160px] truncate rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                >
                  <option value="all">All documents</option>
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="relative min-w-[140px] flex-1">
              <label htmlFor="result-term-filter" className="sr-only">
                Filter and highlight keyword in results
              </label>
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="result-term-filter"
                type="search"
                value={termFilter}
                onChange={(e) => onTermFilterChange(e.target.value)}
                placeholder="Filter & highlight…"
                className="h-8 w-full rounded-md border border-slate-300 bg-slate-50/70 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset
              </button>
            )}
          </div>

          {truncatedInfo && (
            <p className="mt-2 text-[11px] text-slate-500">
              Analyzed the {truncatedInfo.pagesAnalyzed} highest-signal pages out of{' '}
              {truncatedInfo.totalPages} total pages to fit the prompt window.
            </p>
          )}
        </div>
      )}

      {/* Results body */}
      <div className="workspace-scroll flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        {isSearching ? (
          <div className="space-y-3" aria-busy="true" aria-label="Searching documents">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="rounded-lg border border-slate-200 bg-white p-4 animate-pulse"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="h-3.5 w-48 rounded bg-slate-200" />
                  <div className="h-3.5 w-16 rounded bg-slate-200" />
                </div>
                <div className="mt-3 space-y-2">
                  <div className="h-4 w-full rounded bg-slate-100" />
                  <div className="h-4 w-5/6 rounded bg-slate-100" />
                </div>
                <div className="mt-3 h-3 w-3/4 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : !hasSearched && allMatches.length === 0 ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
            <FileSearch className="h-8 w-8 text-slate-400" aria-hidden="true" />
            <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
              Ready to search your PDFs
            </h3>
            <p className="mt-1.5 max-w-md text-sm leading-6 text-slate-600">
              Ask any question in plain English above to get back ranked passages, exact page
              numbers, highlighted snippets, and explanations of why each passage matches.
            </p>
          </div>
        ) : allMatches.length === 0 ? (
          <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
            <h3 className="font-display text-base font-semibold text-slate-900">
              No matching passages found
            </h3>
            <p className="mt-1.5 max-w-sm text-sm text-slate-600">
              Try rephrasing your question with broader terms or uploading another PDF document.
            </p>
          </div>
        ) : visibleMatches.length === 0 ? (
          <div className="flex h-full min-h-[200px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
            <h3 className="font-display text-base font-semibold text-slate-900">
              All {allMatches.length} matches are filtered out
            </h3>
            <p className="mt-1.5 max-w-sm text-sm text-slate-600">
              Lower the minimum match threshold or clear the keyword filter to see weaker matches.
            </p>
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset filters
            </button>
          </div>
        ) : (
          <div className="space-y-3" data-testid="results-list">
            {visibleMatches.map((match) => {
              const isSelected = match.id === activeMatchId;
              const label = buildMatchLabel(match.relevanceScore);

              return (
                <article
                  key={match.id}
                  data-testid="result-card"
                  className={`rounded-lg border bg-white p-4 transition-colors ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/35'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {/* Unboxed quiet metadata row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-slate-600">
                      <span
                        className="max-w-[240px] truncate font-medium text-slate-900"
                        title={match.fileName}
                      >
                        {match.fileName}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-slate-700">
                        p. {match.pageNumber}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span
                        className={`font-mono tabular-nums font-medium ${strengthTextColor(match.relevanceScore)}`}
                      >
                        {Math.round(match.relevanceScore)}% {label}
                      </span>
                    </div>

                    {/* Subtle inline strength bar */}
                    <div
                      className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 sm:block"
                      aria-hidden="true"
                    >
                      <div
                        className={`h-full rounded-full ${strengthBarColor(match.relevanceScore)}`}
                        style={{ width: `${Math.max(8, Math.min(100, match.relevanceScore))}%` }}
                      />
                    </div>
                  </div>

                  {/* Highlighted context snippet */}
                  <blockquote className="mt-2.5 text-[14px] leading-6 text-slate-900">
                    “
                    <HighlightedText
                      text={match.snippet}
                      terms={highlightTerms}
                      exactPhrase={match.matchedPhrase}
                    />
                    ”
                  </blockquote>

                  {/* Explanation + Open page action */}
                  <div className="mt-3 flex flex-col gap-2.5 border-t border-slate-100 pt-2.5 sm:flex-row sm:items-end sm:justify-between">
                    <p className="text-[13px] leading-5 text-slate-600">
                      <span className="font-medium text-slate-800">Why it matches:</span>{' '}
                      {match.reason}
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenMatch(match)}
                      aria-pressed={isSelected}
                      className="inline-flex h-8 shrink-0 items-center gap-1 self-start rounded-md px-2.5 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 sm:self-auto whitespace-nowrap"
                    >
                      <span>Open page {match.pageNumber}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
