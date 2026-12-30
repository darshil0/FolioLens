import { useEffect } from 'react';
import { AlignLeft, Clock, FileText, Trash2, Upload, X } from 'lucide-react';
import type { PdfDocumentMeta, SearchHistoryEntry } from '../types';
import { formatFileSize } from '../utils/searchUtils';

interface SidebarProps {
  documents: PdfDocumentMeta[];
  activeDocId: string | null;
  recentSearches: SearchHistoryEntry[];
  isLoadingFiles: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onUploadClick: () => void;
  onLoadSamples: () => void;
  onSelectDocument: (docId: string) => void;
  onSummarizeDocument: (docId: string) => void;
  onRemoveDocument: (docId: string) => void;
  summarizingDocId?: string | null;
  summarizedDocIds?: Set<string>;
  onReuseSearch: (entry: SearchHistoryEntry) => void;
  onRemoveSearch: (id: string) => void;
  onClearHistory: () => void;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function Sidebar({
  documents,
  activeDocId,
  recentSearches,
  isLoadingFiles,
  mobileOpen,
  onCloseMobile,
  onUploadClick,
  onLoadSamples,
  onSelectDocument,
  onSummarizeDocument,
  onRemoveDocument,
  summarizingDocId,
  summarizedDocIds,
  onReuseSearch,
  onRemoveSearch,
  onClearHistory,
}: SidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const content = (
    <aside
      aria-label="Documents and recent searches"
      className="flex h-full w-full flex-col border-r border-slate-200 bg-white lg:w-[272px] lg:shrink-0"
    >
      {/* Mobile drawer header */}
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 lg:hidden">
        <span className="font-display text-base font-semibold text-slate-900">
          Files &amp; History
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close files drawer"
          className="rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="workspace-scroll flex-1 overflow-y-auto px-4 py-5 space-y-7">
        {/* Documents section */}
        <section aria-labelledby="sidebar-docs-heading">
          <div className="flex items-center justify-between">
            <h2
              id="sidebar-docs-heading"
              className="text-sm font-semibold text-slate-900"
            >
              Documents
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {documents.length}
            </span>
          </div>

          <div className="mt-3 space-y-1.5">
            {documents.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3.5 text-center">
                <p className="text-xs leading-5 text-slate-600">
                  No PDFs added yet. Upload files or load two sample documents.
                </p>
                <div className="mt-3 flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={onUploadClick}
                    disabled={isLoadingFiles}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    Choose PDFs
                  </button>
                  <button
                    type="button"
                    onClick={onLoadSamples}
                    disabled={isLoadingFiles}
                    className="inline-flex h-8 w-full items-center justify-center rounded-md px-3 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-50 disabled:opacity-50"
                  >
                    {isLoadingFiles ? 'Indexing…' : 'Load sample PDFs'}
                  </button>
                </div>
              </div>
            ) : (
              documents.map((doc) => {
                const isActive = doc.id === activeDocId;
                const isSummarizingThis = summarizingDocId === doc.id;
                const hasSummary = summarizedDocIds?.has(doc.id) ?? false;
                return (
                  <div
                    key={doc.id}
                    className={`group rounded-lg border px-2.5 py-2 transition-colors ${
                      isActive
                        ? 'border-blue-200 bg-blue-50/70'
                        : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectDocument(doc.id)}
                        className="flex min-w-0 flex-1 items-start gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
                      >
                        <FileText
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            isActive ? 'text-blue-800' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block truncate text-[13px] font-medium leading-4 ${
                              isActive ? 'text-blue-950' : 'text-slate-800'
                            }`}
                            title={doc.name}
                          >
                            {doc.name}
                          </span>
                          <span className="mt-1 block font-mono text-[11px] tabular-nums text-slate-500">
                            {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'} ·{' '}
                            {formatFileSize(doc.sizeBytes)}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveDocument(doc.id)}
                        aria-label={`Remove ${doc.name}`}
                        className="shrink-0 rounded p-1 text-slate-400 opacity-70 transition-colors hover:bg-slate-200/70 hover:text-red-700 group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="mt-1.5 pl-6">
                      <button
                        type="button"
                        onClick={() => onSummarizeDocument(doc.id)}
                        aria-label={`Executive summary for ${doc.name}`}
                        data-testid="sidebar-summary-btn"
                        className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-blue-800 transition-colors hover:text-blue-950 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                      >
                        <AlignLeft className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {isSummarizingThis
                            ? 'Summarizing…'
                            : hasSummary
                              ? 'View summary'
                              : 'Summary'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {documents.length > 0 && (
            <button
              type="button"
              onClick={onUploadClick}
              disabled={isLoadingFiles}
              className="mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Add more PDFs
            </button>
          )}
        </section>

        <hr className="border-slate-200/80" />

        {/* Recent searches section */}
        <section aria-labelledby="sidebar-history-heading">
          <div className="flex items-center justify-between">
            <h2
              id="sidebar-history-heading"
              className="text-sm font-semibold text-slate-900"
            >
              Recent searches
            </h2>
            {recentSearches.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
              >
                Clear
              </button>
            )}
          </div>

          {recentSearches.length === 0 ? (
            <p className="mt-2.5 text-xs leading-5 text-slate-500">
              Your recent questions will appear here so you can rerun or review them quickly.
            </p>
          ) : (
            <ul className="mt-2.5 space-y-1">
              {recentSearches.map((entry) => (
                <li
                  key={entry.id}
                  className="group flex items-start gap-1.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-slate-50"
                >
                  <button
                    type="button"
                    onClick={() => onReuseSearch(entry)}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
                  >
                    <Clock
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[13px] font-medium leading-4 text-slate-800">
                        {entry.query}
                      </span>
                      <span className="mt-1 block font-mono text-[11px] tabular-nums text-slate-500">
                        {entry.matchCount} {entry.matchCount === 1 ? 'match' : 'matches'} ·{' '}
                        {formatRelativeTime(entry.timestamp)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveSearch(entry.id)}
                    aria-label={`Remove search "${entry.query}"`}
                    className="shrink-0 rounded p-1 text-slate-400 opacity-70 transition-opacity hover:bg-slate-200/70 hover:text-slate-800 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop rail */}
      <div className="hidden h-full lg:block">{content}</div>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full w-full max-w-[300px] shadow-xl">
            {content}
          </div>
        </div>
      )}
    </>
  );
}
