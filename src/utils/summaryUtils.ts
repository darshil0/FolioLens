import type { DocumentSummary, PdfPageText, SummaryItem } from '../types';

export interface SelectedSummaryPages {
  pages: PdfPageText[];
  pagesAnalyzed: number;
  totalPages: number;
  truncated: boolean;
}

/**
 * Selects pages for summarization within a safe character budget. When every
 * page fits, all pages are included verbatim. For very large documents, pages
 * are sampled evenly across the document (always keeping the first and last
 * readable pages) so the executive summary covers the whole file.
 */
export function selectPagesForSummary(
  pages: PdfPageText[],
  maxTotalChars = 140_000,
  maxCharsPerPage = 10_000
): SelectedSummaryPages {
  const readable = pages
    .map((p) => ({ pageNumber: p.pageNumber, text: p.text.slice(0, maxCharsPerPage) }))
    .filter((p) => p.text.trim().length > 0);

  const totalPages = pages.length;
  const totalChars = readable.reduce((sum, p) => sum + p.text.length, 0);

  if (totalChars <= maxTotalChars) {
    return {
      pages: readable,
      pagesAnalyzed: readable.length,
      totalPages,
      truncated: false,
    };
  }

  // Spread selections evenly across the document while prioritizing start & end
  const pickedIndices = new Set<number>();
  let used = 0;

  const tryPick = (index: number): boolean => {
    if (index < 0 || index >= readable.length || pickedIndices.has(index)) return false;
    const len = readable[index].text.length;
    if (used + len <= maxTotalChars || pickedIndices.size === 0) {
      pickedIndices.add(index);
      used += len;
      return true;
    }
    return false;
  };

  tryPick(0);
  if (readable.length > 1) tryPick(readable.length - 1);

  const interiorCount = readable.length - 2;
  if (interiorCount > 0 && used < maxTotalChars) {
    const avgChars = Math.max(1, totalChars / readable.length);
    const estSlots = Math.max(1, Math.floor((maxTotalChars - used) / avgChars));
    const step = Math.max(1, interiorCount / estSlots);

    for (let k = 0; k < estSlots && used < maxTotalChars; k += 1) {
      const idx = 1 + Math.min(interiorCount - 1, Math.floor((k + 0.5) * step));
      tryPick(idx);
    }

    for (let i = 1; i < readable.length - 1 && used < maxTotalChars; i += 1) {
      tryPick(i);
    }
  }

  const chosen = Array.from(pickedIndices)
    .sort((a, b) => a - b)
    .map((i) => readable[i]);

  return {
    pages: chosen,
    pagesAnalyzed: chosen.length,
    totalPages,
    truncated: true,
  };
}

function normalizeSummaryItems(
  raw: unknown,
  maxPage: number,
  maxItems: number
): SummaryItem[] {
  if (!Array.isArray(raw)) return [];
  const items: SummaryItem[] = [];

  for (const entry of raw) {
    if (items.length >= maxItems) break;
    if (typeof entry === 'string') {
      const text = entry.trim().slice(0, 420);
      if (text) items.push({ text, pageNumber: null });
      continue;
    }
    if (typeof entry !== 'object' || entry === null) continue;
    const rec = entry as Record<string, unknown>;
    const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 420) : '';
    if (!text) continue;

    let pageNumber: number | null = null;
    if (rec.pageNumber !== null && rec.pageNumber !== undefined && rec.pageNumber !== '') {
      const parsed = Number(rec.pageNumber);
      if (Number.isFinite(parsed) && parsed >= 1) {
        pageNumber = Math.max(1, Math.min(maxPage, Math.round(parsed)));
      }
    }
    items.push({ text, pageNumber });
  }
  return items;
}

export function validateDocumentSummaryPayload(
  raw: unknown,
  meta: {
    documentId: string;
    documentName: string;
    pageCount: number;
    pagesAnalyzed: number;
    totalPages: number;
    truncated: boolean;
    model: string;
  }
): DocumentSummary {
  const maxPage = Math.max(1, meta.pageCount);
  const rec = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const overview =
    typeof rec.overview === 'string' ? rec.overview.trim().slice(0, 1200) : '';

  return {
    documentId: meta.documentId,
    documentName: meta.documentName,
    overview: overview || 'Summary could not be extracted from this document.',
    keyTakeaways: normalizeSummaryItems(rec.keyTakeaways, maxPage, 7),
    keyFiguresAndDates: normalizeSummaryItems(rec.keyFiguresAndDates, maxPage, 6),
    actionItemsAndRisks: normalizeSummaryItems(rec.actionItemsAndRisks, maxPage, 5),
    pagesAnalyzed: meta.pagesAnalyzed,
    totalPages: meta.totalPages,
    truncated: meta.truncated,
    generatedAt: Date.now(),
    model: meta.model,
  };
}

function formatItemList(title: string, items: SummaryItem[]): string[] {
  if (items.length === 0) return [];
  const lines = ['', title];
  for (const item of items) {
    const pageSuffix = item.pageNumber ? ` (p. ${item.pageNumber})` : '';
    lines.push(`- ${item.text}${pageSuffix}`);
  }
  return lines;
}

export function formatSummaryAsText(summary: DocumentSummary): string {
  const lines = [
    `Executive Summary: ${summary.documentName}`,
    `Pages analyzed: ${summary.pagesAnalyzed} of ${summary.totalPages}`,
    '',
    'Overview',
    summary.overview,
    ...formatItemList('Key Takeaways', summary.keyTakeaways),
    ...formatItemList('Key Dates, Limits & Figures', summary.keyFiguresAndDates),
    ...formatItemList('Obligations, Risks & Action Items', summary.actionItemsAndRisks),
  ];
  return lines.join('\n').trim();
}
