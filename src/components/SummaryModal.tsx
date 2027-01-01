import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Printer, RefreshCw, X } from 'lucide-react';
import type { DocumentSummary, PdfDocumentMeta, ProgressState, SummaryItem } from '../types';
import { formatFileSize } from '../utils/searchUtils';
import { formatSummaryAsText } from '../utils/summaryUtils';
import {
  buildSummaryPrintHtml,
  formatSummaryAsMarkdown,
  openPrintReport,
  slugifyFilename,
  triggerTextDownload,
} from '../utils/exportUtils';
import { ApiKeyNotice } from './ApiKeyNotice';
import { ProgressBanner } from './ProgressBanner';

interface SummaryModalProps {
  document: PdfDocumentMeta | null;
  summary: DocumentSummary | null;
  isLoading: boolean;
  progress: ProgressState | null;
  error: { variant: 'missing' | 'error'; message: string } | null;
  onClose: () => void;
  onRegenerate: (docId: string) => void;
  onJumpToPage: (docId: string, pageNumber: number) => void;
}

interface SummarySectionProps {
  title: string;
  items: SummaryItem[];
  documentId: string;
  onJumpToPage: (docId: string, pageNumber: number) => void;
}

function SummarySection({ title, items, documentId, onJumpToPage }: SummarySectionProps) {
  if (items.length === 0) return null;

  return (
    <section className="space-y-2.5">
      <h3 className="font-display text-sm font-semibold text-slate-900">{title}</h3>
      <ul className="space-y-2">
        {items.map((item, idx) => (
          <li
            key={`${title}-${idx}`}
            className="flex items-start justify-between gap-3 text-sm leading-6 text-slate-700"
          >
            <span className="flex min-w-0 flex-1 items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400"
              />
              <span>{item.text}</span>
            </span>
            {item.pageNumber !== null && (
              <button
                type="button"
                onClick={() => onJumpToPage(documentId, item.pageNumber!)}
                aria-label={`Open page ${item.pageNumber} in PDF viewer`}
                className="mt-0.5 shrink-0 font-mono text-xs font-medium tabular-nums text-blue-800 transition-colors hover:text-blue-950 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
              >
                p. {item.pageNumber}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SummaryModal({
  document: doc,
  summary,
  isLoading,
  progress,
  error,
  onClose,
  onRegenerate,
  onJumpToPage,
}: SummaryModalProps) {
  const [copied, setCopied] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setCopied(false);
  }, [doc?.id, summary?.generatedAt]);

  useEffect(() => {
    if (!doc) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = dialogRef.current;
    const getFocusable = () =>
      panel
        ? Array.from(
            panel.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )
          )
        : [];
    const focusables = getFocusable();
    if (focusables.length > 0) {
      focusables[0].focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        const items = getFocusable();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [doc, onClose]);

  if (!doc) return null;

  const handleCopy = async () => {
    if (!summary) return;
    const text = formatSummaryAsText(summary);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const handleExportMarkdown = () => {
    if (!summary) return;
    const md = formatSummaryAsMarkdown(summary);
    triggerTextDownload(md, `${slugifyFilename(summary.documentName)}-summary.md`);
  };

  const handlePrintPdf = () => {
    if (!summary) return;
    openPrintReport(`Summary - ${summary.documentName}`, buildSummaryPrintHtml(summary));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="summary-modal-title"
      data-testid="summary-modal"
    >
      <div
        className="fixed inset-0 bg-slate-900/45"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={dialogRef}
        className="relative z-10 flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2
              id="summary-modal-title"
              className="truncate font-display text-lg font-semibold tracking-tight text-slate-900"
              title={doc.name}
            >
              {doc.name}
            </h2>
            <p className="mt-1 font-mono text-xs tabular-nums text-slate-500">
              Executive summary · {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'} ·{' '}
              {formatFileSize(doc.sizeBytes)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close executive summary"
            className="shrink-0 rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="workspace-scroll flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {isLoading ? (
            <div className="space-y-5" aria-busy="true" aria-live="polite">
              {progress && (
                <ProgressBanner
                  stage={progress.stage}
                  detail={progress.detail}
                  startedAt={progress.startedAt}
                  onCancel={onClose}
                />
              )}
              <div className="space-y-2.5">
                <div className="h-3.5 w-24 rounded bg-slate-200/80" />
                <div className="h-3.5 w-full rounded bg-slate-100" />
                <div className="h-3.5 w-11/12 rounded bg-slate-100" />
                <div className="h-3.5 w-4/5 rounded bg-slate-100" />
              </div>
              <hr className="border-slate-200/70" />
              <div className="space-y-3">
                <div className="h-3.5 w-32 rounded bg-slate-200/80" />
                <div className="h-3.5 w-full rounded bg-slate-100" />
                <div className="h-3.5 w-10/12 rounded bg-slate-100" />
                <div className="h-3.5 w-9/12 rounded bg-slate-100" />
              </div>
            </div>
          ) : error ? (
            <div className="space-y-4">
              <ApiKeyNotice variant={error.variant} message={error.message} />
              <button
                type="button"
                onClick={() => onRegenerate(doc.id)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </button>
            </div>
          ) : summary ? (
            <div className="space-y-5">
              {summary.truncated && (
                <p className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-900">
                  Summarized {summary.pagesAnalyzed} representative pages out of{' '}
                  {summary.totalPages} total pages to stay within the request size limit.
                </p>
              )}

              <section className="space-y-2">
                <h3 className="font-display text-sm font-semibold text-slate-900">Overview</h3>
                <p className="text-[15px] leading-6 text-slate-700">{summary.overview}</p>
              </section>

              {summary.keyTakeaways.length > 0 && (
                <>
                  <hr className="border-slate-200/80" />
                  <SummarySection
                    title="Key takeaways"
                    items={summary.keyTakeaways}
                    documentId={doc.id}
                    onJumpToPage={onJumpToPage}
                  />
                </>
              )}

              {summary.keyFiguresAndDates.length > 0 && (
                <>
                  <hr className="border-slate-200/80" />
                  <SummarySection
                    title="Key dates, limits & figures"
                    items={summary.keyFiguresAndDates}
                    documentId={doc.id}
                    onJumpToPage={onJumpToPage}
                  />
                </>
              )}

              {summary.actionItemsAndRisks.length > 0 && (
                <>
                  <hr className="border-slate-200/80" />
                  <SummarySection
                    title="Obligations, risks & action items"
                    items={summary.actionItemsAndRisks}
                    documentId={doc.id}
                    onJumpToPage={onJumpToPage}
                  />
                </>
              )}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!summary || isLoading}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              disabled={!summary || isLoading}
              aria-label="Export summary as Markdown"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Markdown
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={!summary || isLoading}
              aria-label="Print summary or save as PDF"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => onRegenerate(doc.id)}
              disabled={isLoading}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Regenerate
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-md bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
