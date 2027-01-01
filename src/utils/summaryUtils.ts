import type { DocumentSummary, PdfPageText, SummaryItem } from '../types';
import { estimateTokenCount } from './textIntegrity.ts';

export interface SelectedSummaryPages {
  pages: PdfPageText[];
  pagesAnalyzed: number;
  totalPages: number;
  truncated: boolean;
}

/**
 * Selects pages for summarization within a safe character and approximate token
 * budget. When every page fits, all pages are included verbatim. For very large
 * documents, pages are sampled evenly across the document (always keeping the
 * first and last readable pages) so the executive summary covers the whole file.
 */
export function selectPagesForSummary(
  pages: PdfPageText[],
  maxTotalChars = 140_000,
  maxCharsPerPage = 10_000,
  maxTotalTokens = Math.ceil(maxTotalChars / 3.5)
): SelectedSummaryPages {
  let clippedAnyPage = false;
  const readable = pages
    .map((p) => {
      if (p.text.length > maxCharsPerPage) {
        clippedAnyPage = true;
      }
      const text = p.text.slice(0, maxCharsPerPage);
      return { pageNumber: p.pageNumber, text, estTokens: estimateTokenCount(text) };
    })
    .filter((p) => p.text.trim().length > 0);

  const totalPages = pages.length;
  const totalChars = readable.reduce((sum, p) => sum + p.text.length, 0);
  const totalTokens = readable.reduce((sum, p) => sum + p.estTokens, 0);

  if (totalChars <= maxTotalChars && totalTokens <= maxTotalTokens) {
    return {
      pages: readable.map(({ pageNumber, text }) => ({ pageNumber, text })),
      pagesAnalyzed: readable.length,
      totalPages,
      truncated: clippedAnyPage,
    };
  }

  // Spread selections evenly across the document while prioritizing start & end
  const pickedIndices = new Set<number>();
  let usedChars = 0;
  let usedTokens = 0;

  const tryPick = (index: number): boolean => {
    if (index < 0 || index >= readable.length || pickedIndices.has(index)) return false;
    const item = readable[index];
    if (
      (usedChars + item.text.length <= maxTotalChars && usedTokens + item.estTokens <= maxTotalTokens) ||
      pickedIndices.size === 0
    ) {
      pickedIndices.add(index);
      usedChars += item.text.length;
      usedTokens += item.estTokens;
      return true;
    }
    return false;
  };

  tryPick(0);
  if (readable.length > 1) tryPick(readable.length - 1);

  const interiorCount = readable.length - 2;
  if (interiorCount > 0 && usedChars < maxTotalChars && usedTokens < maxTotalTokens) {
    const avgChars = Math.max(1, totalChars / readable.length);
    const avgTokens = Math.max(1, totalTokens / readable.length);
    const estSlots = Math.max(
      1,
      Math.min(
        Math.floor((maxTotalChars - usedChars) / avgChars),
        Math.floor((maxTotalTokens - usedTokens) / avgTokens)
      )
    );
    const step = Math.max(1, interiorCount / estSlots);

    for (let k = 0; k < estSlots && usedChars < maxTotalChars && usedTokens < maxTotalTokens; k += 1) {
      const idx = 1 + Math.min(interiorCount - 1, Math.floor((k + 0.5) * step));
      tryPick(idx);
    }

    for (let i = 1; i < readable.length - 1 && usedChars < maxTotalChars && usedTokens < maxTotalTokens; i += 1) {
      tryPick(i);
    }
  }

  const chosen = Array.from(pickedIndices)
    .sort((a, b) => a - b)
    .map((i) => ({ pageNumber: readable[i].pageNumber, text: readable[i].text }));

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
  maxItems: number,
  allowedPageNumbers?: Set<number>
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
      // Do NOT silently clamp out-of-range page numbers to the last page; drop invalid refs.
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= maxPage) {
        if (!allowedPageNumbers || allowedPageNumbers.has(parsed)) {
          pageNumber = parsed;
        }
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
    allowedPageNumbers?: Set<number>;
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
    keyTakeaways: normalizeSummaryItems(rec.keyTakeaways, maxPage, 6, meta.allowedPageNumbers),
    keyFiguresAndDates: normalizeSummaryItems(rec.keyFiguresAndDates, maxPage, 6, meta.allowedPageNumbers),
    actionItemsAndRisks: normalizeSummaryItems(rec.actionItemsAndRisks, maxPage, 5, meta.allowedPageNumbers),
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
