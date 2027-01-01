import type { PdfDocumentMeta } from '../types';

export interface ParsedPageRange {
  /** Sorted unique 1-based physical page numbers, or null when input is empty (meaning all pages). */
  pages: number[] | null;
  error: string | null;
  /** Optional non-blocking notice (e.g., upper bound exceeded document length). */
  note?: string | null;
}

/**
 * Parses human-entered page ranges like "1-5, 8, 12-15" into sorted unique
 * 1-based physical page numbers bounded by `maxPage`. Returns `pages: null` when blank.
 */
export function parsePageRange(input: string, maxPage: number): ParsedPageRange {
  const trimmed = input.trim();
  if (!trimmed) return { pages: null, error: null, note: null };

  const safeMax = Math.max(1, Math.floor(maxPage));
  const parts = trimmed.split(/[\s,;]+/).filter(Boolean);
  const selected = new Set<number>();
  let cappedUpperBound = false;

  for (const part of parts) {
    if (/^-\d+$/.test(part) || /^-\d+-/.test(part)) {
      return { pages: null, error: 'Page numbers must be 1 or higher.' };
    }

    const rangeMatch = part.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1], 10);
      const end = Number.parseInt(rangeMatch[2], 10);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
        return { pages: null, error: `Range "${part}" is too large.` };
      }
      if (start < 1 || end < 1) {
        return { pages: null, error: 'Page numbers must start at 1.' };
      }
      if (start > end) {
        return { pages: null, error: `Range "${part}" should go from lower to higher page.` };
      }
      if (start > safeMax) {
        return {
          pages: null,
          error: `Page ${start} exceeds the ${safeMax}-page limit.`,
        };
      }
      if (end > safeMax) {
        cappedUpperBound = true;
      }
      const clampedEnd = Math.min(end, safeMax);
      for (let p = start; p <= clampedEnd; p += 1) {
        selected.add(p);
      }
      continue;
    }

    if (/^\d+$/.test(part)) {
      const pageNum = Number.parseInt(part, 10);
      if (!Number.isSafeInteger(pageNum)) {
        return { pages: null, error: `Page "${part}" is too large.` };
      }
      if (pageNum < 1) {
        return { pages: null, error: 'Page numbers must start at 1.' };
      }
      if (pageNum > safeMax) {
        return {
          pages: null,
          error: `Page ${pageNum} exceeds the ${safeMax}-page limit.`,
        };
      }
      selected.add(pageNum);
      continue;
    }

    return {
      pages: null,
      error: `Invalid page range "${part}". Use formats like 1-5, 8.`,
    };
  }

  if (selected.size === 0) {
    return { pages: null, error: 'Enter at least one valid page number.' };
  }

  return {
    pages: Array.from(selected).sort((a, b) => a - b),
    error: null,
    note: cappedUpperBound ? `Capped to the ${safeMax} available pages.` : null,
  };
}

export function filterDocumentPagesByRange<T extends Pick<PdfDocumentMeta, 'pages' | 'pageCount'>>(
  doc: T,
  rangePages: number[] | null
): T {
  if (!rangePages || rangePages.length === 0) return doc;
  const allowed = new Set(rangePages);
  const filtered = doc.pages.filter((p) => allowed.has(p.pageNumber));
  return {
    ...doc,
    pages: filtered,
  };
}

/**
 * Formats sorted 1-based page numbers back into compact ranges like "1–3, 5, 8–10".
 */
export function formatPageRangeSummary(pages: number[] | null, totalPages: number): string {
  if (!pages || pages.length === 0) {
    return `All ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`;
  }
  const sorted = Array.from(new Set(pages)).sort((a, b) => a - b);
  const segments: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    if (curr === prev + 1) {
      prev = curr;
      continue;
    }
    segments.push(start === prev ? `${start}` : `${start}–${prev}`);
    start = curr;
    prev = curr;
  }
  segments.push(start === prev ? `${start}` : `${start}–${prev}`);

  const label = sorted.length === 1 ? 'page' : 'pages';
  return `${sorted.length} ${label} (${segments.join(', ')})`;
}

export function parseTagsInput(raw: string): string[] {
  const parts = raw
    .split(',')
    .map((t) => t.trim().replace(/\s+/g, ' ').slice(0, 32))
    .filter(Boolean);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const tag of parts) {
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(tag);
    }
    if (unique.length >= 8) break;
  }
  return unique;
}
