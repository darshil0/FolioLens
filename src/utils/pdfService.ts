import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfDocumentMeta, PdfPageText, ViewerOccurrence } from '../types';
import {
  buildNormalizedIndexMap,
  findHighlightRanges,
  normalizeForSearch,
  tokenizeQuery,
} from './searchUtils';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB safety cap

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
  proxy: PDFDocumentProxy;
  geometryCache: Map<number, PageTextGeometry>;
  destroy: () => Promise<void>;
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
  const data = new Uint8Array(rawBuffer.slice(0));

  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
  });

  let proxy: PDFDocumentProxy;
  try {
    proxy = await loadingTask.promise;
  } catch (err) {
    const name =
      err && typeof err === 'object' && 'name' in err
        ? String((err as { name: unknown }).name)
        : '';
    if (name === 'PasswordException') {
      throw new Error(`"${file.name}" is password-protected and cannot be opened.`);
    }
    throw new Error(`"${file.name}" could not be read as a valid PDF.`);
  }

  const pageCount = proxy.numPages;
  const pages: PdfPageText[] = [];
  const geometryCache = new Map<number, PageTextGeometry>();

  try {
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await proxy.getPage(pageNumber);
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
        const x = tx[4];
        const baselineY = tx[5];
        const top = baselineY - fontHeight * 0.88;
        const width = Math.max(0, item.width * (viewport.scale || 1));
        const height = Math.max(fontHeight * 1.12, 4);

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
            xRatio: viewport.width > 0 ? Math.max(0, Math.min(1, x / viewport.width)) : 0,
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

      const fullText = parts.join('');
      pages.push({ pageNumber, text: fullText });
      geometryCache.set(pageNumber, { fullText, boxes, spans });

      if (typeof page.cleanup === 'function') {
        page.cleanup();
      }
    }
  } catch (err) {
    await loadingTask.destroy().catch(() => {});
    throw err;
  }

  const id = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    meta: {
      id,
      name: file.name,
      sizeBytes: file.size,
      pageCount,
      addedAt: Date.now(),
      pages,
    },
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
