import { FormEvent } from 'react';
import { Loader2, Search } from 'lucide-react';

interface SearchComposerProps {
  query: string;
  isSearching: boolean;
  hasDocuments: boolean;
  selectedCount: number;
  totalDocuments: number;
  totalPages: number;
  suggestedQuestions: string[];
  onQueryChange: (value: string) => void;
  onSubmit: (overrideQuery?: string) => void;
}

export function SearchComposer({
  query,
  isSearching,
  hasDocuments,
  selectedCount,
  totalDocuments,
  totalPages,
  suggestedQuestions,
  onQueryChange,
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
              !hasDocuments || isSearching || selectedCount === 0 || query.trim().length === 0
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

        {hasDocuments && suggestedQuestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
            <span className="text-slate-500 shrink-0">Try asking:</span>
            {suggestedQuestions.map((question) => (
              <button
                key={question}
                type="button"
                disabled={isSearching || selectedCount === 0}
                onClick={() => {
                  onQueryChange(question);
                  onSubmit(question);
                }}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-900 disabled:opacity-50"
              >
                {question}
              </button>
            ))}
          </div>
        )}
      </form>
    </div>
  );
}
