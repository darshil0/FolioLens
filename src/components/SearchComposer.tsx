import { FormEvent } from 'react';
import { Loader2, Search } from 'lucide-react';

interface SearchComposerProps {
  query: string;
  pageRange: string;
  pageRangeError: string | null;
  maxPageCount: number;
  isSearching: boolean;
  hasDocuments: boolean;
  selectedCount: number;
  totalDocuments: number;
  totalPages: number;
  suggestedQuestions: string[];
  onQueryChange: (value: string) => void;
  onPageRangeChange: (value: string) => void;
  onSubmit: (overrideQuery?: string) => void;
}

export function SearchComposer({
  query,
  pageRange,
  pageRangeError,
  maxPageCount,
  isSearching,
  hasDocuments,
  selectedCount,
  totalDocuments,
  totalPages,
  suggestedQuestions,
  onQueryChange,
  onPageRangeChange,
  onSubmit,
}: SearchComposerProps) {
  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    onSubmit();
  }

  const scopeLabel =
    totalDocuments > 1 && selectedCount < totalDocuments
      ? `${selectedCount} of ${totalDocuments} PDFs`
      : `${selectedCount} ${selectedCount === 1 ? 'PDF' : 'PDFs'}`;

  return (
    <div className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
      <form onSubmit={handleFormSubmit} className="space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <label htmlFor="question-input" className="sr-only">
              Ask a plain-English question about your PDFs
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="question-input"
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={
                !hasDocuments
                  ? 'Upload a PDF first, then ask a question in plain English…'
                  : selectedCount === 0
                    ? 'Select at least one PDF in the sidebar to search…'
                    : `Ask a question across ${scopeLabel} (${totalPages} pages)…`
              }
              disabled={!hasDocuments || isSearching}
              maxLength={500}
              className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50/50 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>
          <button
            type="submit"
            disabled={
              !hasDocuments ||
              isSearching ||
              selectedCount === 0 ||
              query.trim().length === 0 ||
              Boolean(pageRangeError)
            }
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 whitespace-nowrap shrink-0"
          >
            {isSearching ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Searching…</span>
              </>
            ) : (
              <span>Find passages</span>
            )}
          </button>
        </div>

        {hasDocuments && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              {suggestedQuestions.length > 0 && (
                <>
                  <span className="text-slate-500 shrink-0">Try asking:</span>
                  {suggestedQuestions.map((question) => (
                    <button
                      key={question}
                      type="button"
                      disabled={isSearching || selectedCount === 0 || Boolean(pageRangeError)}
                      onClick={() => {
                        onQueryChange(question);
                        onSubmit(question);
                      }}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-900 disabled:opacity-50"
                    >
                      {question}
                    </button>
                  ))}
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="search-page-range" className="text-slate-500 whitespace-nowrap">
                Pages
              </label>
              <input
                id="search-page-range"
                type="text"
                value={pageRange}
                onChange={(e) => onPageRangeChange(e.target.value)}
                placeholder={`All (1–${Math.max(1, maxPageCount)})`}
                disabled={isSearching}
                aria-invalid={Boolean(pageRangeError)}
                data-testid="search-page-range-input"
                className={`h-7 w-28 rounded-md border px-2 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:outline-none ${
                  pageRangeError
                    ? 'border-red-400 bg-red-50 focus:border-red-500'
                    : 'border-slate-200 bg-slate-50 focus:border-blue-700 focus:bg-white'
                }`}
              />
            </div>
          </div>
        )}

        {pageRangeError && (
          <p role="alert" className="text-xs text-red-700" data-testid="search-page-range-error">
            {pageRangeError}
          </p>
        )}
      </form>
    </div>
  );
}
