import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileText,
  Maximize2,
  Minus,
  Plus,
  ScanText,
  Search,
  X,
} from 'lucide-react';
import type { LoadedPdfRecord } from '../utils/pdfService';
import {
  computePageHighlightRects,
  findAllViewerOccurrences,
} from '../utils/pdfService';
import type { PdfDocumentMeta } from '../types';

interface PdfViewerProps {
  records: LoadedPdfRecord[];
  activeDocId: string | null;
  pageNumber: number;
  highlightQuery: string;
  exactPhrase?: string;
  onNavigate: (docId: string, page: number) => void;
  onPageChange: (page: number) => void;
  onHighlightQueryChange: (value: string) => void;
  onSummarizeDocument?: (docId: string) => void;
  onRunOcrDocument?: (docId: string) => void;
  isRunningOcr?: boolean;
  ocrStatusText?: string | null;
  onCloseMobile?: () => void;
  idPrefix?: string;
  scopeToActiveDoc?: boolean;
  hideLeftBorder?: boolean;
  viewerLabel?: string;
}

export function PdfViewer({
  records,
  activeDocId,
  pageNumber,
  highlightQuery,
  exactPhrase,
  onNavigate,
  onPageChange,
  onHighlightQueryChange,
  onSummarizeDocument,
  onRunOcrDocument,
  isRunningOcr,
  ocrStatusText,
  onCloseMobile,
  idPrefix = 'viewer',
  scopeToActiveDoc = false,
  hideLeftBorder = false,
  viewerLabel = 'PDF viewer',
}: PdfViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pageFrameRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const pageHeightRef = useRef<number>(792);
  const cancelPageEditRef = useRef<boolean>(false);

  const [zoom, setZoom] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(600);
  const [pageSize, setPageSize] = useState<{ width: number; height: number }>({
    width: 612,
    height: 792,
  });
  const [pageInput, setPageInput] = useState<string>(String(pageNumber));
  const [activeOccurrenceIdx, setActiveOccurrenceIdx] = useState<number>(0);
  const [renderError, setRenderError] = useState<string | null>(null);

  const activeRecord = useMemo(
    () => records.find((r) => r.meta.id === activeDocId) ?? records[0] ?? null,
    [records, activeDocId]
  );

  const safePage = activeRecord
    ? Math.max(1, Math.min(activeRecord.meta.pageCount, pageNumber))
    : 1;

  const deferredHighlightQuery = useDeferredValue(highlightQuery);

  const allDocMetas: PdfDocumentMeta[] = useMemo(
    () => records.map((r) => r.meta),
    [records]
  );

  // Sync direct page number input field
  useEffect(() => {
    setPageInput(String(safePage));
  }, [safePage]);

  // Track viewer width smoothly for responsive Fit Width scaling
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth <= 0) return;
      const next = Math.max(280, Math.floor(el.clientWidth - 40));
      setContainerWidth(next);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fast client-side find across all uploaded PDFs (or scoped to this pane when comparing)
  const occurrences = useMemo(() => {
    if (!deferredHighlightQuery.trim()) return [];
    const targetMetas = scopeToActiveDoc && activeRecord ? [activeRecord.meta] : allDocMetas;
    return findAllViewerOccurrences(targetMetas, deferredHighlightQuery);
  }, [allDocMetas, activeRecord, scopeToActiveDoc, deferredHighlightQuery]);

  // Reset occurrence pointer when query changes
  useEffect(() => {
    setActiveOccurrenceIdx(0);
  }, [highlightQuery]);

  // Compute CSS highlight rectangles directly from cached text geometry (instant, zero canvas redraw!)
  const highlightRects = useMemo(() => {
    if (!activeRecord) return [];
    const geometry = activeRecord.geometryCache.get(safePage);
    return computePageHighlightRects(geometry, deferredHighlightQuery, exactPhrase);
  }, [activeRecord, safePage, deferredHighlightQuery, exactPhrase]);

  const activeOccurrence = occurrences[activeOccurrenceIdx] ?? null;
  const activeRectGroup = useMemo(() => {
    if (highlightRects.length === 0) return -1;
    if (
      !exactPhrase &&
      activeOccurrence &&
      activeOccurrence.fileId === activeRecord?.meta.id &&
      activeOccurrence.pageNumber === safePage
    ) {
      const targetGroup = activeOccurrence.matchIndexOnPage;
      if (highlightRects.some((r) => r.matchGroup === targetGroup)) {
        return targetGroup;
      }
    }
    const firstExact = highlightRects.find((r) => r.exact);
    if (firstExact) return firstExact.matchGroup;
    return highlightRects[0].matchGroup;
  }, [highlightRects, exactPhrase, activeOccurrence, activeRecord?.meta.id, safePage]);

  // Render PDF page onto canvas at crisp DPR scaling, cancelling stale tasks
  useEffect(() => {
    if (!activeRecord || !canvasRef.current) return;
    let cancelled = false;
    setRenderError(null);

    async function drawPage() {
      try {
        const pdfPage = await activeRecord!.proxy.getPage(safePage);
        if (cancelled) {
          if (typeof pdfPage.cleanup === 'function') pdfPage.cleanup();
          return;
        }

        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const fitScale = containerWidth / Math.max(1, baseViewport.width);
        const cssScale = Math.max(0.4, Math.min(2.6, fitScale * zoom));
        const dpr = Math.min(window.devicePixelRatio || 1, 2.25);

        const cssViewport = pdfPage.getViewport({ scale: cssScale });
        const renderViewport = pdfPage.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.ceil(renderViewport.width);
        canvas.height = Math.ceil(renderViewport.height);
        const nextHeight = Math.ceil(cssViewport.height);
        pageHeightRef.current = nextHeight;
        setPageSize({
          width: Math.ceil(cssViewport.width),
          height: nextHeight,
        });

        const task = pdfPage.render({
          canvasContext: ctx,
          canvas,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;
        renderTaskRef.current = null;
        if (typeof pdfPage.cleanup === 'function') {
          pdfPage.cleanup();
        }
      } catch (err) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name === 'RenderingCancelledException'
        ) {
          return;
        }
        if (!cancelled) {
          setRenderError('Could not render this PDF page.');
        }
      }
    }

    drawPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [activeRecord, safePage, zoom, containerWidth]);

  // Smoothly scroll the active highlight into view when opening a match, changing page, or stepping occurrences
  useEffect(() => {
    if (activeRectGroup < 0 || !containerRef.current || !pageFrameRef.current) return;
    const firstMatch = highlightRects.find((r) => r.matchGroup === activeRectGroup);
    if (!firstMatch) return;

    const container = containerRef.current;
    const targetTop = (firstMatch.topPct / 100) * pageHeightRef.current;
    const desiredScroll = Math.max(0, targetTop - container.clientHeight * 0.3);
    container.scrollTo({ top: desiredScroll, behavior: 'smooth' });
  }, [activeRecord?.meta.id, safePage, exactPhrase, activeRectGroup, activeOccurrenceIdx, highlightRects]);

  function commitPageInput() {
    if (!activeRecord) return;
    if (cancelPageEditRef.current) {
      cancelPageEditRef.current = false;
      setPageInput(String(safePage));
      return;
    }
    const parsed = Number.parseInt(pageInput, 10);
    if (!Number.isFinite(parsed)) {
      setPageInput(String(safePage));
      return;
    }
    const clamped = Math.max(1, Math.min(activeRecord.meta.pageCount, parsed));
    onPageChange(clamped);
    setPageInput(String(clamped));
  }

  function jumpToOccurrence(nextIndex: number) {
    if (occurrences.length === 0) return;
    const wrapped = ((nextIndex % occurrences.length) + occurrences.length) % occurrences.length;
    setActiveOccurrenceIdx(wrapped);
    const target = occurrences[wrapped];
    onNavigate(target.fileId, target.pageNumber);
  }

  if (!activeRecord) {
    return (
      <section
        aria-label="PDF viewer"
        className="flex h-full flex-col items-center justify-center border-l border-slate-200 bg-slate-100/70 p-6 text-center"
      >
        <FileText className="h-8 w-8 text-slate-400" aria-hidden="true" />
        <p className="mt-3 font-display text-sm font-semibold text-slate-800">
          No PDF selected
        </p>
        <p className="mt-1 max-w-xs text-xs leading-5 text-slate-500">
          Upload a PDF or load the sample documents to inspect pages and highlight matches here.
        </p>
      </section>
    );
  }

  const pageCount = activeRecord.meta.pageCount;

  return (
    <section
      aria-label={viewerLabel}
      data-viewer-id={idPrefix}
      className={`flex h-full min-h-0 flex-col bg-[#ECEFF3] ${
        hideLeftBorder ? '' : 'border-l border-slate-200'
      }`}
    >
      {/* Viewer toolbar */}
      <div className="shrink-0 space-y-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Back to search results"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <label htmlFor={`${idPrefix}-doc-select`} className="sr-only">
              Active PDF document
            </label>
            <select
              id={`${idPrefix}-doc-select`}
              value={activeRecord.meta.id}
              onChange={(e) => onNavigate(e.target.value, 1)}
              className="h-8 min-w-0 flex-1 truncate rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            >
              {records.map((rec) => (
                <option key={rec.meta.id} value={rec.meta.id}>
                  {rec.meta.name}
                </option>
              ))}
            </select>
            {onSummarizeDocument && (
              <button
                type="button"
                onClick={() => onSummarizeDocument(activeRecord.meta.id)}
                aria-label={`Executive summary for ${activeRecord.meta.name}`}
                data-testid="viewer-summary-btn"
                title="Generate executive summary"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
              >
                <AlignLeft className="h-3.5 w-3.5 text-blue-800" aria-hidden="true" />
                <span className="hidden sm:inline">Summary</span>
              </button>
            )}
          </div>

          {/* Page navigation */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onPageChange(Math.max(1, safePage - 1))}
              disabled={safePage <= 1}
              aria-label="Previous page"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-1 px-1 text-xs font-mono tabular-nums text-slate-600">
              <label htmlFor={`${idPrefix}-page-input`} className="sr-only">
                Page number
              </label>
              <input
                id={`${idPrefix}-page-input`}
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={commitPageInput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    cancelPageEditRef.current = true;
                    setPageInput(String(safePage));
                    e.currentTarget.blur();
                  }
                }}
                className="h-7 w-10 rounded border border-slate-300 bg-slate-50 text-center text-xs font-medium text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
              <span className="whitespace-nowrap">/ {pageCount}</span>
            </div>
            <button
              type="button"
              onClick={() => onPageChange(Math.min(pageCount, safePage + 1))}
              disabled={safePage >= pageCount}
              aria-label="Next page"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Fast in-viewer highlight & zoom bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex min-w-[160px] flex-1 items-center">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor={`${idPrefix}-find-input`} className="sr-only">
              Find and highlight text in PDF
            </label>
            <input
              id={`${idPrefix}-find-input`}
              type="text"
              value={highlightQuery}
              onChange={(e) => onHighlightQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  jumpToOccurrence(e.shiftKey ? activeOccurrenceIdx - 1 : activeOccurrenceIdx + 1);
                }
              }}
              placeholder="Find & highlight in PDF…"
              className="h-8 w-full rounded-md border border-slate-300 bg-slate-50/70 pl-8 pr-28 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
            <div className="absolute right-1.5 flex items-center gap-0.5">
              {highlightQuery.trim().length >= 2 && (
                <span className="mr-1 font-mono text-[11px] tabular-nums text-slate-500">
                  {occurrences.length > 0
                    ? `${Math.min(activeOccurrenceIdx + 1, occurrences.length)}/${occurrences.length}`
                    : '0/0'}
                </span>
              )}
              {occurrences.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => jumpToOccurrence(activeOccurrenceIdx - 1)}
                    aria-label="Previous highlight match"
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                  >
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToOccurrence(activeOccurrenceIdx + 1)}
                    aria-label="Next highlight match"
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                  >
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
              {highlightQuery && (
                <button
                  type="button"
                  onClick={() => onHighlightQueryChange('')}
                  aria-label="Clear highlight"
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-800"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="w-11 text-center font-mono text-[11px] tabular-nums text-slate-700">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              aria-label="Fit page width"
              title="Fit width"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Optional scanned-page OCR prompt bar */}
      {((activeRecord.meta.scannedPages?.length ?? 0) > 0 || isRunningOcr) && onRunOcrDocument && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950">
          <span className="flex items-center gap-1.5">
            <ScanText className="h-3.5 w-3.5 shrink-0 text-amber-800" aria-hidden="true" />
            <span>
              {isRunningOcr
                ? ocrStatusText || 'Running text recognition…'
                : `${activeRecord.meta.scannedPages!.length} scanned ${
                    activeRecord.meta.scannedPages!.length === 1 ? 'page has' : 'pages have'
                  } little selectable text.`}
            </span>
          </span>
          {!isRunningOcr && (
            <button
              type="button"
              onClick={() => onRunOcrDocument(activeRecord.meta.id)}
              className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
            >
              Run OCR
            </button>
          )}
        </div>
      )}

      {/* Rendered PDF page + fast CSS highlight overlay */}
      <div
        ref={containerRef}
        className="workspace-scroll flex-1 overflow-auto p-4 sm:p-5"
        data-testid="pdf-viewer-canvas-scroll"
      >
        {renderError ? (
          <div className="mx-auto max-w-sm rounded-lg border border-red-200 bg-red-50 p-4 text-center text-sm text-red-900">
            {renderError}
          </div>
        ) : (
          <div
            ref={pageFrameRef}
            className="relative mx-auto overflow-hidden rounded-sm border border-slate-300/80 bg-white shadow-sm"
            style={{ width: `${pageSize.width}px`, height: `${pageSize.height}px` }}
            data-testid="pdf-page-frame"
            data-page={safePage}
            data-highlight-count={highlightRects.length}
          >
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`Page ${safePage} of ${activeRecord.meta.name}`}
              className="block h-full w-full"
              data-testid="pdf-canvas"
            />
            {/* Hardware-accelerated highlight layer decoupled from canvas redraw */}
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              {highlightRects.map((rect) => (
                <div
                  key={rect.id}
                  data-testid="pdf-highlight-rect"
                  className={`pdf-highlight-box ${
                    rect.matchGroup === activeRectGroup || rect.exact
                      ? 'pdf-highlight-box-active'
                      : ''
                  }`}
                  style={{
                    left: `${rect.leftPct}%`,
                    top: `${rect.topPct}%`,
                    width: `${rect.widthPct}%`,
                    height: `${rect.heightPct}%`,
                  }}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Subtle status footer */}
      <div className="flex h-8 shrink-0 items-center justify-between border-t border-slate-200 bg-white px-4 text-[11px] font-mono tabular-nums text-slate-500">
        <span className="truncate pr-3">{activeRecord.meta.name}</span>
        <span className="shrink-0">
          {highlightRects.length > 0
            ? `${highlightRects.length} highlighted on p. ${safePage}`
            : `Page ${safePage} of ${pageCount}`}
        </span>
      </div>
    </section>
  );
}
