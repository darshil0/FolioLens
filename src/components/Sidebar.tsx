import { useEffect, useMemo, useState } from 'react';
import {
  AlignLeft,
  Bookmark,
  Clock,
  Download,
  FileText,
  Pencil,
  Printer,
  ScanText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BookmarkedPassage, PdfDocumentMeta, SearchHistoryEntry } from '../types';
import { formatFileSize } from '../utils/searchUtils';
import { parseTagsInput } from '../utils/pageRangeUtils';

interface SidebarProps {
  documents: PdfDocumentMeta[];
  selectedDocIds: Set<string>;
  activeDocId: string | null;
  recentSearches: SearchHistoryEntry[];
  bookmarks: BookmarkedPassage[];
  isLoadingFiles: boolean;
  ocrDocId: string | null;
  ocrStatusText: string | null;
  mobileOpen: boolean;
  hideDesktopRail?: boolean;
  onCloseMobile: () => void;
  onUploadClick: () => void;
  onLoadSamples: () => void;
  onSelectDocument: (docId: string) => void;
  onToggleSearchDoc: (docId: string) => void;
  onSelectAllSearchDocs: () => void;
  onSummarizeDocument: (docId: string) => void;
  onRunOcrDocument: (docId: string) => void;
  onCancelOcr?: () => void;
  onRemoveDocument: (docId: string) => void;
  summarizingDocId?: string | null;
  summarizedDocIds?: Set<string>;
  onReuseSearch: (entry: SearchHistoryEntry) => void;
  onRemoveSearch: (id: string) => void;
  onClearHistory: () => void;
  onOpenBookmark: (bookmark: BookmarkedPassage) => void;
  onUpdateBookmark: (id: string, patch: { note?: string; tags?: string[] }) => void;
  onRemoveBookmark: (id: string) => void;
  onClearBookmarks: () => void;
  onExportBookmarksMarkdown: () => void;
  onPrintBookmarks: () => void;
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
  selectedDocIds,
  activeDocId,
  recentSearches,
  bookmarks,
  isLoadingFiles,
  ocrDocId,
  ocrStatusText,
  mobileOpen,
  hideDesktopRail = false,
  onCloseMobile,
  onUploadClick,
  onLoadSamples,
  onSelectDocument,
  onToggleSearchDoc,
  onSelectAllSearchDocs,
  onSummarizeDocument,
  onRunOcrDocument,
  onCancelOcr,
  onRemoveDocument,
  summarizingDocId,
  summarizedDocIds,
  onReuseSearch,
  onRemoveSearch,
  onClearHistory,
  onOpenBookmark,
  onUpdateBookmark,
  onRemoveBookmark,
  onClearBookmarks,
  onExportBookmarksMarkdown,
  onPrintBookmarks,
}: SidebarProps) {
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [tagFilter, setTagFilter] = useState('all');

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const availableTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const bm of bookmarks) {
      for (const tag of bm.tags ?? []) {
        const key = tag.toLowerCase();
        if (!map.has(key)) map.set(key, tag);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [bookmarks]);

  const visibleBookmarks = useMemo(() => {
    if (tagFilter === 'all') return bookmarks;
    const needle = tagFilter.toLowerCase();
    return bookmarks.filter((bm) => (bm.tags ?? []).some((t) => t.toLowerCase() === needle));
  }, [bookmarks, tagFilter]);

  useEffect(() => {
    if (tagFilter !== 'all' && !availableTags.some((t) => t.toLowerCase() === tagFilter.toLowerCase())) {
      setTagFilter('all');
    }
  }, [availableTags, tagFilter]);

  const startEditingBookmark = (bm: BookmarkedPassage) => {
    setEditingBookmarkId(bm.id);
    setDraftNote(bm.note ?? '');
    setDraftTags((bm.tags ?? []).join(', '));
  };

  const saveBookmarkEdit = (id: string) => {
    const cleanedNote = draftNote.trim().slice(0, 500);
    const cleanedTags = parseTagsInput(draftTags);
    onUpdateBookmark(id, {
      note: cleanedNote || undefined,
      tags: cleanedTags.length > 0 ? cleanedTags : undefined,
    });
    setEditingBookmarkId(null);
  };

  const allSelected = documents.length > 0 && selectedDocIds.size === documents.length;

  const content = (
    <aside
      aria-label="Documents, saved passages, and recent searches"
      className="flex h-full w-full flex-col border-r border-slate-200 bg-white lg:w-[280px] lg:shrink-0"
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

      <div className="workspace-scroll flex-1 overflow-y-auto px-4 py-5 space-y-6">
        {/* Documents section */}
        <section aria-labelledby="sidebar-docs-heading">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="sidebar-docs-heading"
              className="text-sm font-semibold text-slate-900"
            >
              Documents
            </h2>
            <div className="flex items-center gap-2">
              {documents.length > 1 && !allSelected && (
                <button
                  type="button"
                  onClick={onSelectAllSearchDocs}
                  className="text-xs font-medium text-blue-800 hover:underline rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                >
                  Select all
                </button>
              )}
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {documents.length > 1
                  ? `${selectedDocIds.size}/${documents.length}`
                  : documents.length}
              </span>
            </div>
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
                const isChecked = selectedDocIds.has(doc.id);
                const isSummarizingThis = summarizingDocId === doc.id;
                const hasSummary = summarizedDocIds?.has(doc.id) ?? false;
                const scannedCount = doc.scannedPages?.length ?? 0;
                const isOcrRunning = ocrDocId === doc.id;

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
                      {documents.length > 1 && (
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => onToggleSearchDoc(doc.id)}
                          aria-label={`Include ${doc.name} in search`}
                          data-testid="sidebar-doc-checkbox"
                          className="mt-1 h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-300 accent-blue-800"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectDocument(doc.id)}
                        className="flex min-w-0 flex-1 items-start gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
                      >
                        {documents.length === 1 && (
                          <FileText
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              isActive ? 'text-blue-800' : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                        )}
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

                    <div className={`mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 ${documents.length > 1 ? 'pl-5' : 'pl-6'}`}>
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

                      {(scannedCount > 0 || isOcrRunning) && (
                        <span className="inline-flex max-w-full items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onRunOcrDocument(doc.id)}
                            disabled={Boolean(ocrDocId)}
                            aria-label={`Run text recognition on ${doc.name}`}
                            title={isOcrRunning && ocrStatusText ? ocrStatusText : undefined}
                            data-testid="sidebar-ocr-btn"
                            className="inline-flex max-w-full items-center gap-1 rounded-sm text-xs font-medium text-amber-800 transition-colors hover:text-amber-950 hover:underline disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                          >
                            <ScanText className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {isOcrRunning
                                ? ocrStatusText || 'Running OCR…'
                                : `Run OCR (${scannedCount})`}
                            </span>
                          </button>
                          {isOcrRunning && onCancelOcr && (
                            <button
                              type="button"
                              onClick={onCancelOcr}
                              aria-label={`Cancel text recognition on ${doc.name}`}
                              data-testid="sidebar-ocr-cancel-btn"
                              className="shrink-0 rounded-sm text-[11px] font-medium text-slate-600 underline hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                            >
                              Cancel
                            </button>
                          )}
                        </span>
                      )}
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

        {/* Saved passages / bookmarks section */}
        <section aria-labelledby="sidebar-bookmarks-heading">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="sidebar-bookmarks-heading"
              className="text-sm font-semibold text-slate-900"
            >
              Saved passages
            </h2>
            {bookmarks.length > 0 ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onExportBookmarksMarkdown}
                  title="Export saved passages as Markdown"
                  aria-label="Export saved passages as Markdown"
                  className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onPrintBookmarks}
                  title="Print or save as PDF"
                  aria-label="Print saved passages as PDF"
                  className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onClearBookmarks}
                  className="ml-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
                >
                  Clear
                </button>
              </div>
            ) : (
              <span className="font-mono text-xs tabular-nums text-slate-400">0</span>
            )}
          </div>

          {bookmarks.length === 0 ? (
            <p className="mt-2 text-xs leading-5 text-slate-500">
              Bookmark passages from results to keep citations handy, add notes or tags, and export a report.
            </p>
          ) : (
            <div className="mt-2.5 space-y-2">
              {availableTags.length > 0 && (
                <div className="flex items-center gap-2">
                  <label htmlFor="sidebar-bookmark-tag-filter" className="text-[11px] text-slate-500 shrink-0">
                    Tag
                  </label>
                  <select
                    id="sidebar-bookmark-tag-filter"
                    value={tagFilter}
                    onChange={(e) => setTagFilter(e.target.value)}
                    data-testid="sidebar-bookmark-tag-filter"
                    className="h-7 min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800 focus:border-blue-700 focus:bg-white focus:outline-none"
                  >
                    <option value="all">All tags ({bookmarks.length})</option>
                    {availableTags.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <ul className="space-y-1.5" data-testid="sidebar-bookmarks-list">
                {visibleBookmarks.map((bm) => {
                  const isEditing = editingBookmarkId === bm.id;
                  return (
                    <li
                      key={bm.id}
                      data-testid="sidebar-bookmark-item"
                      className="group rounded-lg px-2 py-1.5 transition-colors hover:bg-slate-50"
                    >
                      <div className="flex items-start gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenBookmark(bm)}
                          className="flex min-w-0 flex-1 items-start gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
                        >
                          <Bookmark
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-800"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-[12px] leading-4 text-slate-800">
                              “{bm.match.snippet}”
                            </span>
                            <span className="mt-1 flex items-center gap-1 font-mono text-[11px] tabular-nums text-slate-500">
                              <span className="min-w-0 truncate" title={bm.match.fileName}>
                                {bm.match.fileName}
                              </span>
                              <span className="shrink-0 whitespace-nowrap">
                                · p. {bm.match.pageNumber}
                              </span>
                            </span>
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center">
                          <button
                            type="button"
                            onClick={() => (isEditing ? setEditingBookmarkId(null) : startEditingBookmark(bm))}
                            aria-label="Edit note and tags"
                            title="Edit note and tags"
                            data-testid="bookmark-edit-btn"
                            className="rounded p-1 text-slate-400 opacity-70 transition-opacity hover:bg-slate-200/70 hover:text-slate-900 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveBookmark(bm.id)}
                            aria-label="Remove saved passage"
                            className="rounded p-1 text-slate-400 opacity-70 transition-opacity hover:bg-slate-200/70 hover:text-slate-800 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {!isEditing && (bm.note?.trim() || (bm.tags && bm.tags.length > 0)) && (
                        <div className="mt-1 space-y-0.5 pl-5 text-[11px] leading-4">
                          {bm.note?.trim() && (
                            <p className="text-slate-600 line-clamp-2" data-testid="bookmark-note-text">
                              {bm.note.trim()}
                            </p>
                          )}
                          {bm.tags && bm.tags.length > 0 && (
                            <p className="font-mono text-[10.5px] text-blue-800/90" data-testid="bookmark-tags-text">
                              {bm.tags.map((t) => `#${t}`).join('  ')}
                            </p>
                          )}
                        </div>
                      )}

                      {isEditing && (
                        <form
                          className="mt-2 space-y-1.5 pl-5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            saveBookmarkEdit(bm.id);
                          }}
                        >
                          <label className="sr-only" htmlFor={`bm-note-${bm.id}`}>
                            Note
                          </label>
                          <textarea
                            id={`bm-note-${bm.id}`}
                            rows={2}
                            value={draftNote}
                            onChange={(e) => setDraftNote(e.target.value)}
                            placeholder="Add a note…"
                            maxLength={500}
                            data-testid="bookmark-note-input"
                            className="w-full resize-none rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                          />
                          <label className="sr-only" htmlFor={`bm-tags-${bm.id}`}>
                            Tags (comma-separated)
                          </label>
                          <input
                            id={`bm-tags-${bm.id}`}
                            type="text"
                            value={draftTags}
                            onChange={(e) => setDraftTags(e.target.value)}
                            placeholder="Tags (comma-separated)"
                            maxLength={160}
                            data-testid="bookmark-tags-input"
                            className="h-7 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() => setEditingBookmarkId(null)}
                              className="rounded px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              data-testid="bookmark-save-btn"
                              className="rounded bg-blue-800 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-blue-900"
                            >
                              Save
                            </button>
                          </div>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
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
      {!hideDesktopRail && <div className="hidden h-full lg:block">{content}</div>}

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35"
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
