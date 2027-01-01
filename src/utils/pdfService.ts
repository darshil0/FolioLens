import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  PdfDocumentMeta,
  PdfPageText,
  PersistedOcrWordBox,
  ViewerOccurrence,
} from '../types';
import {
  buildNormalizedIndexMap,
  findHighlightRanges,
  normalizeForSearch,
  tokenizeQuery,
} from './searchUtils';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB safety cap
const MAX_PAGES_PER_DOC = 2000;
const SCANNED_PAGE_CHAR_THRESHOLD = 25;
const OCR_WORKER_IDLE_MS = 60_000;

type TesseractWorker = Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>;

let sharedOcrWorkerPromise: Promise<TesseractWorker> | null = null;
let sharedOcrIdleTimer: ReturnType<typeof setTimeout> | null = null;
let activeOcrUsers = 0;

function clearOcrIdleTimer(): void {
  if (sharedOcrIdleTimer !== null) {
    clearTimeout(sharedOcrIdleTimer);
    sharedOcrIdleTimer = null;
  }
}

async function acquireOcrWorker(): Promise<TesseractWorker> {
  clearOcrIdleTimer();
  activeOcrUsers += 1;
  if (!sharedOcrWorkerPromise) {
    sharedOcrWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('eng');
    })();
  }
  try {
    return await sharedOcrWorkerPromise;
  } catch (err) {
    sharedOcrWorkerPromise = null;
    activeOcrUsers = Math.max(0, activeOcrUsers - 1);
    throw err;
  }
}

export async function disposeOcrWorker(): Promise<void> {
  clearOcrIdleTimer();
  const pending = sharedOcrWorkerPromise;
  sharedOcrWorkerPromise = null;
  if (!pending) return;
  try {
    const worker = await pending;
    await worker.terminate().catch(() => {});
  } catch {
    // Worker failed during creation; nothing left to terminate
  }
}

function releaseOcrWorker(terminateImmediately: boolean): void {
  activeOcrUsers = Math.max(0, activeOcrUsers - 1);
  if (terminateImmediately) {
    void disposeOcrWorker();
    return;
  }
  if (activeOcrUsers === 0 && sharedOcrWorkerPromise) {
    clearOcrIdleTimer();
    sharedOcrIdleTimer = setTimeout(() => {
      sharedOcrIdleTimer = null;
      if (activeOcrUsers === 0) {
        void disposeOcrWorker();
      }
    }, OCR_WORKER_IDLE_MS);
  }
}

export interface NormalizedTextBox {
  str: string;
  /** Font style hint inferred from pdfjs fontName for proportional width estimation */
  bold: boolean;
  /** Left position as fraction of unscaled page width (0..1) */
  xRatio: number;
  /** Top position as fraction of unscaled page height (0..1) */
  yRatio: number;
  /** Width as fraction of unscaled page width (0..1) */
  wRatio: number;
  /** Height as fraction of unscaled page height (0..1) */
  hRatio: number;
}

export interface PageTextGeometry {
  fullText: string;
  boxes: NormalizedTextBox[];
  /** Parallel char offsets in fullText for each box */
  spans: Array<{ start: number; end: number; boxIndex: number }>;
}

export interface HighlightRect {
  id: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  exact: boolean;
  matchGroup: number;
}

export interface LoadedPdfRecord {
  meta: PdfDocumentMeta;
  rawBytes: ArrayBuffer;
  proxy: PDFDocumentProxy;
  geometryCache: Map<number, PageTextGeometry>;
  destroy: () => Promise<void>;
}

function buildGeometryFromOcrBoxes(wordBoxes: PersistedOcrWordBox[]): PageTextGeometry {
  const boxes: NormalizedTextBox[] = [];
  const spans: Array<{ start: number; end: number; boxIndex: number }> = [];
  const parts: string[] = [];
  let cursor = 0;

  for (const w of wordBoxes) {
    const str = w.str;
    if (!str) continue;
    if (parts.length > 0) {
      parts.push(' ');
      cursor += 1;
    }
    const boxIndex = boxes.length;
    boxes.push({
      str,
      bold: false,
      xRatio: Math.max(0, Math.min(1, w.xRatio)),
      yRatio: Math.max(0, Math.min(1, w.yRatio)),
      wRatio: Math.max(0, Math.min(1, w.wRatio)),
      hRatio: Math.max(0, Math.min(1, w.hRatio)),
    });
    spans.push({ start: cursor, end: cursor + str.length, boxIndex });
    parts.push(str);
    cursor += str.length;
  }

  return {
    fullText: parts.join(''),
    boxes,
    spans,
  };
}

export async function loadAndIndexPdf(file: File): Promise<LoadedPdfRecord> {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) {
    throw new Error(`"${file.name}" is not a PDF file.`);
  }
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty.`);
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`"${file.name}" exceeds the 50 MB upload limit.`);
  }

  const rawBuffer = await file.arrayBuffer();
  return loadPdfFromArrayBuffer(rawBuffer, {
    name: file.name,
    sizeBytes: file.size,
  });
}

export async function loadPdfFromArrayBuffer(
  rawBuffer: ArrayBuffer,
  options: {
    id?: string;
    name: string;
    sizeBytes: number;
    addedAt?: number;
    ocrPagesOverride?: PdfPageText[];
    ocrWordBoxesByPage?: Record<number, PersistedOcrWordBox[]>;
    ocrCompleted?: boolean;
  }
): Promise<LoadedPdfRecord> {
  const storedBytes = rawBuffer.slice(0);
  const data = new Uint8Array(rawBuffer.slice(0));

  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
  });

  let proxy: PDFDocumentProxy;
  try {
    proxy = await loadingTask.promise;
  } catch (err) {
    await loadingTask.destroy().catch(() => {});
    const name =
      err && typeof err === 'object' && 'name' in err
        ? String((err as { name: unknown }).name)
        : '';
    if (name === 'PasswordException') {
      throw new Error(`"${options.name}" is password-protected and cannot be opened.`);
    }
    throw new Error(`"${options.name}" could not be read as a valid PDF.`);
  }

  const pageCount = proxy.numPages;
  if (pageCount > MAX_PAGES_PER_DOC) {
    await loadingTask.destroy().catch(() => {});
    throw new Error(
      `"${options.name}" has ${pageCount} pages, which exceeds the ${MAX_PAGES_PER_DOC}-page limit.`
    );
  }

  const pages: PdfPageText[] = [];
  const scannedPages: number[] = [];
  const geometryCache = new Map<number, PageTextGeometry>();
  const overrideByPage = new Map<number, string>(
    (options.ocrPagesOverride ?? []).map((p) => [p.pageNumber, p.text])
  );
  const savedOcrBoxes = options.ocrWordBoxesByPage ?? {};

  try {
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await proxy.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const textContent = await page.getTextContent();
        const styles = (textContent.styles ?? {}) as Record<
          string,
          { fontFamily?: string } | undefined
        >;

        const boxes: NormalizedTextBox[] = [];
        const spans: Array<{ start: number; end: number; boxIndex: number }> = [];
        const parts: string[] = [];
        let cursor = 0;
        let prevY: number | null = null;

        for (const item of textContent.items) {
          if (!('str' in item) || typeof item.str !== 'string') continue;
          const str = item.str;
          if (!str.length && !item.hasEOL) continue;

          const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
          const fontHeight =
            Math.hypot(tx[2], tx[3]) ||
            Math.hypot(tx[0], tx[1]) ||
            Math.abs(item.height) ||
            10;
          const baselineX = tx[4];
          const baselineY = tx[5];
          const scale = viewport.scale || 1;
          const rawAdvance = Math.max(0, item.width * scale);

          // Compute rotated-aware bounding box using the transformed basis vectors
          const isRotated = Math.abs(tx[1]) > 0.05;
          let left: number;
          let top: number;
          let width: number;
          let height: number;

          if (isRotated) {
            const advanceLen = Math.hypot(tx[0], tx[1]) || 1;
            const advX = (tx[0] / advanceLen) * rawAdvance;
            const advY = (tx[1] / advanceLen) * rawAdvance;
            const upLen = Math.hypot(tx[2], tx[3]) || 1;
            const ascX = -(tx[2] / upLen) * fontHeight * 0.88;
            const ascY = -(tx[3] / upLen) * fontHeight * 0.88;
            const descX = (tx[2] / upLen) * fontHeight * 0.24;
            const descY = (tx[3] / upLen) * fontHeight * 0.24;

            const xs = [
              baselineX + ascX,
              baselineX + descX,
              baselineX + advX + ascX,
              baselineX + advX + descX,
            ];
            const ys = [
              baselineY + ascY,
              baselineY + descY,
              baselineY + advY + ascY,
              baselineY + advY + descY,
            ];
            left = Math.min(...xs);
            top = Math.min(...ys);
            width = Math.max(4, Math.max(...xs) - left);
            height = Math.max(4, Math.max(...ys) - top);
          } else {
            left = baselineX;
            top = baselineY - fontHeight * 0.88;
            width = rawAdvance;
            height = Math.max(fontHeight * 1.12, 4);
          }

          const fontKey = 'fontName' in item && typeof item.fontName === 'string' ? item.fontName : '';
          const fontFamily = styles[fontKey]?.fontFamily ?? '';
          const bold = /bold|black|heavy|semibold/i.test(`${fontKey} ${fontFamily}`);

          if (parts.length > 0) {
            const yDiff = prevY !== null ? Math.abs(baselineY - prevY) : 0;
            const needsBreak = yDiff > fontHeight * 0.55;
            const prevPart = parts[parts.length - 1];
            const sep = needsBreak ? '\n' : prevPart.endsWith(' ') || str.startsWith(' ') ? '' : ' ';
            if (sep) {
              parts.push(sep);
              cursor += sep.length;
            }
          }

          if (str.length > 0) {
            const boxIndex = boxes.length;
            boxes.push({
              str,
              bold,
              xRatio: viewport.width > 0 ? Math.max(0, Math.min(1, left / viewport.width)) : 0,
              yRatio: viewport.height > 0 ? Math.max(0, Math.min(1, top / viewport.height)) : 0,
              wRatio: viewport.width > 0 ? Math.max(0, Math.min(1, width / viewport.width)) : 0,
              hRatio: viewport.height > 0 ? Math.max(0, Math.min(1, height / viewport.height)) : 0,
            });
            spans.push({ start: cursor, end: cursor + str.length, boxIndex });
            parts.push(str);
            cursor += str.length;
          }

          if (item.hasEOL) {
            parts.push('\n');
            cursor += 1;
          }
          prevY = baselineY;
        }

        const extractedText = parts.join('');
        const overrideText = overrideByPage.get(pageNumber);
        const persistedBoxes = savedOcrBoxes[pageNumber];
        const useOverride =
          Boolean(options.ocrCompleted) &&
          overrideText !== undefined &&
          overrideText.replace(/\s+/g, '').length > extractedText.replace(/\s+/g, '').length;

        if (useOverride && Array.isArray(persistedBoxes) && persistedBoxes.length > 0) {
          const ocrGeometry = buildGeometryFromOcrBoxes(persistedBoxes);
          const finalText = ocrGeometry.fullText || overrideText!;
          pages.push({ pageNumber, text: finalText });
          geometryCache.set(pageNumber, ocrGeometry);
        } else {
          const finalText = useOverride ? overrideText! : extractedText;
          pages.push({ pageNumber, text: finalText });
          geometryCache.set(pageNumber, { fullText: finalText, boxes, spans });
        }

        const pageTextForScanCheck = pages[pages.length - 1].text;
        if (
          !options.ocrCompleted &&
          pageTextForScanCheck.replace(/\s+/g, '').length < SCANNED_PAGE_CHAR_THRESHOLD
        ) {
          scannedPages.push(pageNumber);
        }
      } finally {
        if (typeof page.cleanup === 'function') {
          page.cleanup();
        }
      }
    }
  } catch (err) {
    await loadingTask.destroy().catch(() => {});
    throw err;
  }

  const id = options.id || `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    meta: {
      id,
      name: options.name,
      sizeBytes: options.sizeBytes,
      pageCount,
      addedAt: options.addedAt ?? Date.now(),
      pages,
      scannedPages,
      ocrCompleted: Boolean(options.ocrCompleted),
      ocrWordBoxesByPage: Object.keys(savedOcrBoxes).length > 0 ? savedOcrBoxes : undefined,
    },
    rawBytes: storedBytes,
    proxy,
    geometryCache,
    destroy: async () => {
      try {
        await loadingTask.destroy();
      } catch {
        // Ignore teardown errors on already-destroyed workers
      }
    },
  };
}

export interface OcrProgress {
  currentPage: number;
  index: number;
  total: number;
  status: string;
}

/**
 * Runs client-side OCR via lazily loaded tesseract.js on the specified pages
 * (or all detected scanned pages). Extracts both searchable text and persisted
 * word-level normalized highlight geometry so highlights survive refresh.
 */
export async function runOcrOnPdfRecord(
  record: LoadedPdfRecord,
  options?: {
    pages?: number[];
    onProgress?: (progress: OcrProgress) => void;
    signal?: AbortSignal;
  }
): Promise<{ updatedMeta: PdfDocumentMeta; updatedGeometry: Map<number, PageTextGeometry> }> {
  const targetPages =
    options?.pages && options.pages.length > 0
      ? options.pages
      : record.meta.scannedPages && record.meta.scannedPages.length > 0
        ? record.meta.scannedPages
        : record.meta.pages.map((p) => p.pageNumber);

  const uniquePages = Array.from(new Set(targetPages))
    .filter((p) => Number.isInteger(p) && p >= 1 && p <= record.meta.pageCount)
    .sort((a, b) => a - b);

  if (uniquePages.length === 0) {
    return {
      updatedMeta: { ...record.meta, scannedPages: [], ocrCompleted: true },
      updatedGeometry: new Map(record.geometryCache),
    };
  }

  options?.onProgress?.({
    currentPage: uniquePages[0],
    index: 0,
    total: uniquePages.length,
    status: 'Loading text recognition engine…',
  });

  const worker = await acquireOcrWorker();

  const updatedPages = record.meta.pages.map((p) => ({ ...p }));
  const updatedGeometry = new Map(record.geometryCache);
  const updatedOcrBoxes: Record<number, PersistedOcrWordBox[]> = {
    ...(record.meta.ocrWordBoxesByPage ?? {}),
  };
  let workerBroken = false;

  try {
    for (let i = 0; i < uniquePages.length; i += 1) {
      if (options?.signal?.aborted) {
        workerBroken = true;
        throw new DOMException('OCR cancelled', 'AbortError');
      }

      const pageNumber = uniquePages[i];
      options?.onProgress?.({
        currentPage: pageNumber,
        index: i + 1,
        total: uniquePages.length,
        status: `Reading scanned page ${pageNumber} (${i + 1} of ${uniquePages.length})…`,
      });

      const pdfPage = await record.proxy.getPage(pageNumber);
      const canvas = document.createElement('canvas');
      try {
        const viewport = pdfPage.getViewport({ scale: 2 });
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        await pdfPage.render({
          canvasContext: ctx,
          canvas,
          viewport,
        }).promise;

        if (options?.signal?.aborted) {
          throw new DOMException('OCR cancelled', 'AbortError');
        }

        const result = await worker.recognize(canvas);
        const rawText = (result.data.text ?? '').trim();
        const boxes: NormalizedTextBox[] = [];
        const persistedBoxes: PersistedOcrWordBox[] = [];
        const spans: Array<{ start: number; end: number; boxIndex: number }> = [];
        const parts: string[] = [];
        let cursor = 0;

        const ocrWords =
          (
            result.data as unknown as {
              words?: Array<{
                text: string;
                bbox: { x0: number; y0: number; x1: number; y1: number };
              }>;
            }
          ).words ?? [];

        if (ocrWords.length > 0 && canvas.width > 0 && canvas.height > 0) {
          for (const w of ocrWords) {
            const str = (w.text ?? '').trim();
            if (!str) continue;
            if (parts.length > 0) {
              parts.push(' ');
              cursor += 1;
            }
            const x = Math.max(0, Math.min(1, w.bbox.x0 / canvas.width));
            const y = Math.max(0, Math.min(1, w.bbox.y0 / canvas.height));
            const width = Math.max(0, Math.min(1, (w.bbox.x1 - w.bbox.x0) / canvas.width));
            const height = Math.max(0, Math.min(1, (w.bbox.y1 - w.bbox.y0) / canvas.height));
            const boxIndex = boxes.length;
            boxes.push({
              str,
              bold: false,
              xRatio: x,
              yRatio: y,
              wRatio: width,
              hRatio: height,
            });
            persistedBoxes.push({
              str,
              xRatio: Number(x.toFixed(4)),
              yRatio: Number(y.toFixed(4)),
              wRatio: Number(width.toFixed(4)),
              hRatio: Number(height.toFixed(4)),
            });
            spans.push({ start: cursor, end: cursor + str.length, boxIndex });
            parts.push(str);
            cursor += str.length;
          }
        }

        const finalText = parts.length > 0 ? parts.join('') : rawText;
        const pageIdx = updatedPages.findIndex((p) => p.pageNumber === pageNumber);
        if (pageIdx !== -1 && finalText.length > 0) {
          updatedPages[pageIdx] = { pageNumber, text: finalText };
          updatedGeometry.set(pageNumber, { fullText: finalText, boxes, spans });
          if (persistedBoxes.length > 0) {
            updatedOcrBoxes[pageNumber] = persistedBoxes;
          }
        }
      } finally {
        // Release GPU/canvas backing store and pdfjs page resources promptly
        canvas.width = 0;
        canvas.height = 0;
        if (typeof pdfPage.cleanup === 'function') {
          pdfPage.cleanup();
        }
      }
    }
  } catch (err) {
    workerBroken = true;
    throw err;
  } finally {
    releaseOcrWorker(workerBroken || Boolean(options?.signal?.aborted));
  }

  return {
    updatedMeta: {
      ...record.meta,
      pages: updatedPages,
      scannedPages: [],
      ocrCompleted: true,
      ocrWordBoxesByPage: Object.keys(updatedOcrBoxes).length > 0 ? updatedOcrBoxes : undefined,
    },
    updatedGeometry,
  };
}

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx !== undefined) return cachedMeasureCtx;
  if (typeof document === 'undefined') {
    cachedMeasureCtx = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  cachedMeasureCtx = canvas.getContext('2d');
  return cachedMeasureCtx;
}

function approximateCharWeight(ch: string): number {
  if (ch === ' ') return 0.28;
  if ("iljI.,:;'!|".includes(ch)) return 0.26;
  if ('ftr()-[]/'.includes(ch)) return 0.34;
  if ('mwMW@%&'.includes(ch)) return 0.85;
  if (ch >= 'A' && ch <= 'Z') return 0.68;
  return 0.54;
}

function measureSliceFraction(
  fullStr: string,
  start: number,
  end: number,
  bold: boolean
): [number, number] {
  if (fullStr.length === 0) return [0, 1];
  const ctx = getMeasureContext();
  if (ctx) {
    ctx.font = bold
      ? 'bold 100px Helvetica, Arial, sans-serif'
      : '100px Helvetica, Arial, sans-serif';
    const total = ctx.measureText(fullStr).width;
    if (total > 0) {
      const startW = start > 0 ? ctx.measureText(fullStr.slice(0, start)).width : 0;
      const endW = end < fullStr.length ? ctx.measureText(fullStr.slice(0, end)).width : total;
      return [Math.max(0, startW / total), Math.min(1, endW / total)];
    }
  }
  let totalWeight = 0;
  let startWeight = 0;
  let endWeight = 0;
  for (let i = 0; i < fullStr.length; i += 1) {
    const w = approximateCharWeight(fullStr[i]);
    if (i < start) startWeight += w;
    if (i < end) endWeight += w;
    totalWeight += w;
  }
  if (totalWeight <= 0) return [start / fullStr.length, end / fullStr.length];
  return [startWeight / totalWeight, endWeight / totalWeight];
}

/**
 * Computes percentage-based highlight rectangles for a page in O(n) time without
 * touching the DOM or re-rendering the PDF canvas. When an exact phrase is found
 * (including across line breaks), highlights only that exact passage cleanly.
 */
export function computePageHighlightRects(
  geometry: PageTextGeometry | undefined,
  highlightQuery: string,
  exactPhrase?: string
): HighlightRect[] {
  if (!geometry || (!highlightQuery.trim() && !exactPhrase?.trim())) {
    return [];
  }

  const { fullText, boxes, spans } = geometry;
  const trimmedQuery = highlightQuery.trim();
  const terms = trimmedQuery.length >= 2 ? tokenizeQuery(trimmedQuery) : [];
  const phraseCandidate =
    exactPhrase?.trim() || (trimmedQuery.includes(' ') ? trimmedQuery : undefined);

  const ranges = findHighlightRanges(fullText, terms, phraseCandidate, {
    exactOnlyIfFound: Boolean(exactPhrase?.trim()),
    wordBoundaries: true,
  });
  if (ranges.length === 0) return [];

  const rects: HighlightRect[] = [];

  for (let groupIdx = 0; groupIdx < ranges.length; groupIdx += 1) {
    const range = ranges[groupIdx];
    for (let s = 0; s < spans.length; s += 1) {
      const span = spans[s];
      if (span.end <= range.start) continue;
      if (span.start >= range.end) break;

      const box = boxes[span.boxIndex];
      const len = Math.max(1, box.str.length);
      const localStart = Math.max(0, range.start - span.start);
      const localEnd = Math.min(len, range.end - span.start);
      const [startFrac, endFrac] = measureSliceFraction(box.str, localStart, localEnd, box.bold);

      const leftPct = (box.xRatio + box.wRatio * startFrac) * 100;
      const widthPct = Math.max(0.45, box.wRatio * (endFrac - startFrac) * 100);
      const topPct = box.yRatio * 100;
      const heightPct = Math.max(1.0, box.hRatio * 100);

      rects.push({
        id: `hl-${groupIdx}-${s}`,
        leftPct,
        topPct,
        widthPct,
        heightPct,
        exact: range.exact,
        matchGroup: groupIdx,
      });
    }
  }

  return rects;
}

export function findAllViewerOccurrences(
  docs: PdfDocumentMeta[],
  rawQuery: string,
  maxOccurrences = 120
): ViewerOccurrence[] {
  const normQuery = normalizeForSearch(rawQuery);
  if (normQuery.length < 2) return [];

  const occurrences: ViewerOccurrence[] = [];
  for (const doc of docs) {
    for (const page of doc.pages) {
      const { normalized, toOriginal } = buildNormalizedIndexMap(page.text);
      let idx = normalized.indexOf(normQuery);
      let matchIndexOnPage = 0;

      while (idx !== -1 && occurrences.length < maxOccurrences) {
        const origStart = toOriginal[idx] ?? 0;
        const origEnd = (toOriginal[idx + normQuery.length - 1] ?? origStart) + 1;
        const start = Math.max(0, origStart - 36);
        const end = Math.min(page.text.length, origEnd + 48);
        const previewRaw = page.text.slice(start, end).replace(/\s+/g, ' ').trim();
        const preview = `${start > 0 ? '…' : ''}${previewRaw}${end < page.text.length ? '…' : ''}`;

        occurrences.push({
          id: `${doc.id}-p${page.pageNumber}-${matchIndexOnPage}`,
          fileId: doc.id,
          fileName: doc.name,
          pageNumber: page.pageNumber,
          matchIndexOnPage,
          preview,
          matchedText: page.text.slice(origStart, origEnd),
        });
        matchIndexOnPage += 1;
        idx = normalized.indexOf(normQuery, idx + Math.max(1, normQuery.length));
      }

      if (occurrences.length >= maxOccurrences) return occurrences;
    }
  }
  return occurrences;
}
