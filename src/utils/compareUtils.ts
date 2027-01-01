import type {
  ComparisonDiffItem,
  ComparisonDiffSeverity,
  DocumentComparisonDiff,
  PdfDocumentMeta,
  PdfPageText,
  SearchMatch,
} from '../types';
import {
  buildMatchLabel,
  buildNormalizedIndexMap,
  normalizeForSearch,
  sanitizeCsvCell,
  tokenizeQuery,
} from './searchUtils.ts';

export interface PartitionedComparisonMatches {
  leftMatches: SearchMatch[];
  rightMatches: SearchMatch[];
}

export function partitionMatchesByDocs(
  matches: SearchMatch[],
  leftDocId: string | null,
  rightDocId: string | null
): PartitionedComparisonMatches {
  const sortByRelevance = (a: SearchMatch, b: SearchMatch) => {
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
    return a.id.localeCompare(b.id);
  };

  const leftMatches = leftDocId
    ? matches.filter((m) => m.fileId === leftDocId).sort(sortByRelevance)
    : [];
  const rightMatches = rightDocId
    ? matches.filter((m) => m.fileId === rightDocId).sort(sortByRelevance)
    : [];

  return { leftMatches, rightMatches };
}

export function findSharedTermsBetweenMatches(
  leftMatches: SearchMatch[],
  rightMatches: SearchMatch[],
  maxTerms = 6
): string[] {
  if (leftMatches.length === 0 || rightMatches.length === 0) return [];

  const leftText = leftMatches.map((m) => `${m.matchedPhrase} ${m.snippet}`).join(' ');
  const rightText = rightMatches.map((m) => `${m.matchedPhrase} ${m.snippet}`).join(' ');

  const leftTokens = tokenizeQuery(leftText);
  const rightTokens = new Set(tokenizeQuery(rightText));

  const shared: string[] = [];
  for (const token of leftTokens) {
    if (token.length < 4) continue;
    if (rightTokens.has(token)) {
      shared.push(token);
    }
    if (shared.length >= maxTerms) break;
  }
  return shared;
}

export interface LocalPageMatchSummary {
  pageNumber: number;
  count: number;
  preview: string;
}

export function findMatchingPagesForTerm(
  doc: PdfDocumentMeta | null,
  rawQuery: string,
  maxPages = 8
): LocalPageMatchSummary[] {
  if (!doc) return [];
  const needle = normalizeForSearch(rawQuery);
  if (needle.length < 2) return [];

  const hits: LocalPageMatchSummary[] = [];

  for (const page of doc.pages) {
    const { normalized, toOriginal } = buildNormalizedIndexMap(page.text);
    if (!normalized) continue;

    let count = 0;
    let firstOrigStart = -1;
    let firstOrigEnd = -1;
    let idx = normalized.indexOf(needle);

    while (idx !== -1 && count < 50) {
      if (count === 0) {
        firstOrigStart = toOriginal[idx] ?? 0;
        firstOrigEnd = (toOriginal[idx + needle.length - 1] ?? firstOrigStart) + 1;
      }
      count += 1;
      idx = normalized.indexOf(needle, idx + Math.max(1, needle.length));
    }

    if (count > 0) {
      const start = Math.max(0, firstOrigStart - 48);
      const end = Math.min(page.text.length, firstOrigEnd + 96);
      const rawPreview = page.text.slice(start, end).replace(/\s+/g, ' ').trim();
      const preview = `${start > 0 ? '…' : ''}${rawPreview}${end < page.text.length ? '…' : ''}`;
      hits.push({
        pageNumber: page.pageNumber,
        count,
        preview,
      });
    }

    if (hits.length >= maxPages) break;
  }

  return hits;
}

export function comparisonToCsv(
  leftDocName: string,
  rightDocName: string,
  leftMatches: SearchMatch[],
  rightMatches: SearchMatch[],
  query: string
): string {
  const headers = [
    'Side',
    'Question',
    'Document',
    'Page',
    'Relevance (%)',
    'Match Strength',
    'Matched Phrase',
    'Context Snippet',
    'Why It Matches',
  ];

  const rows: string[] = [headers.map(sanitizeCsvCell).join(',')];

  const appendSide = (side: string, docName: string, list: SearchMatch[]) => {
    for (const m of list) {
      rows.push(
        [
          side,
          query,
          docName || m.fileName,
          m.pageNumber,
          Math.round(m.relevanceScore),
          buildMatchLabel(m.relevanceScore),
          m.matchedPhrase,
          m.snippet,
          m.reason,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }
  };

  appendSide('Left', leftDocName, leftMatches);
  appendSide('Right', rightDocName, rightMatches);

  return `${rows.join('\r\n')}\r\n`;
}

export interface ComparisonBudgetResult {
  leftPages: PdfPageText[];
  rightPages: PdfPageText[];
  leftPagesAnalyzed: number;
  leftTotalPages: number;
  rightPagesAnalyzed: number;
  rightTotalPages: number;
  truncated: boolean;
}

function samplePagesEvenly(pages: PdfPageText[], maxChars: number, maxCharsPerPage: number): {
  pages: PdfPageText[];
  truncated: boolean;
} {
  const nonEmpty = pages
    .filter((p) => p.text.trim().length > 0)
    .map((p) => ({
      pageNumber: p.pageNumber,
      text: p.text.slice(0, maxCharsPerPage),
    }));

  const totalChars = nonEmpty.reduce((sum, p) => sum + p.text.length, 0);
  if (totalChars <= maxChars) {
    return { pages: nonEmpty, truncated: false };
  }

  const picked: PdfPageText[] = [];
  let used = 0;
  // Always prioritize opening and closing pages first, then spread across the middle.
  const orderedIndices: number[] = [];
  if (nonEmpty.length > 0) orderedIndices.push(0);
  if (nonEmpty.length > 1) orderedIndices.push(nonEmpty.length - 1);
  const step = Math.max(1, Math.floor(nonEmpty.length / 8));
  for (let i = 1; i < nonEmpty.length - 1; i += step) {
    orderedIndices.push(i);
  }
  for (let i = 1; i < nonEmpty.length - 1; i += 1) {
    if (!orderedIndices.includes(i)) orderedIndices.push(i);
  }

  for (const idx of orderedIndices) {
    const candidate = nonEmpty[idx];
    if (used + candidate.text.length <= maxChars || picked.length === 0) {
      picked.push(candidate);
      used += candidate.text.length;
    }
    if (used >= maxChars) break;
  }

  picked.sort((a, b) => a.pageNumber - b.pageNumber);
  return { pages: picked, truncated: true };
}

export function selectPagesForComparison(
  leftPages: PdfPageText[],
  rightPages: PdfPageText[],
  maxTotalChars = 160_000,
  maxCharsPerPage = 10_000
): ComparisonBudgetResult {
  const halfBudget = Math.floor(maxTotalChars / 2);
  const leftRes = samplePagesEvenly(leftPages, halfBudget, maxCharsPerPage);
  const rightRes = samplePagesEvenly(rightPages, halfBudget, maxCharsPerPage);

  return {
    leftPages: leftRes.pages,
    rightPages: rightRes.pages,
    leftPagesAnalyzed: leftRes.pages.length,
    leftTotalPages: leftPages.length,
    rightPagesAnalyzed: rightRes.pages.length,
    rightTotalPages: rightPages.length,
    truncated: leftRes.truncated || rightRes.truncated,
  };
}

function normalizePageRef(value: unknown, maxPage: number): number | null {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(1, Math.min(Math.max(1, maxPage), Math.round(num)));
}

function normalizeSeverity(value: unknown): ComparisonDiffSeverity {
  if (value === 'conflict' || value === 'difference' || value === 'aligned') {
    return value;
  }
  return 'difference';
}

function cleanStringList(raw: unknown, maxItems = 8, maxLen = 280): string[] {
  if (!Array.isArray(raw)) return [];
  const items: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim().slice(0, maxLen);
    if (trimmed) items.push(trimmed);
    if (items.length >= maxItems) break;
  }
  return items;
}

export interface ComparisonValidationMeta {
  leftDocumentId: string;
  leftDocumentName: string;
  leftPageCount: number;
  rightDocumentId: string;
  rightDocumentName: string;
  rightPageCount: number;
  focusQuery: string;
  leftPagesAnalyzed: number;
  leftTotalPages: number;
  rightPagesAnalyzed: number;
  rightTotalPages: number;
  truncated: boolean;
  model: string;
}

export function validateComparisonDiffPayload(
  raw: Record<string, unknown>,
  meta: ComparisonValidationMeta
): DocumentComparisonDiff {
  const overview =
    typeof raw.overview === 'string' && raw.overview.trim()
      ? raw.overview.trim().slice(0, 1200)
      : 'Comparison complete. Review the clause differences listed below.';

  const rawFindings = Array.isArray(raw.findings) ? raw.findings : [];
  const findings: ComparisonDiffItem[] = [];

  rawFindings.forEach((item, idx) => {
    if (typeof item !== 'object' || item === null) return;
    if (findings.length >= 16) return;
    const r = item as Record<string, unknown>;
    const topic = typeof r.topic === 'string' ? r.topic.trim().slice(0, 140) : '';
    const explanation = typeof r.explanation === 'string' ? r.explanation.trim().slice(0, 700) : '';
    if (!topic && !explanation) return;

    findings.push({
      id: `diff-${idx}-${normalizeSeverity(r.severity)}`,
      topic: topic || `Clause ${idx + 1}`,
      severity: normalizeSeverity(r.severity),
      explanation: explanation || 'Difference identified between the two documents.',
      leftQuote: typeof r.leftQuote === 'string' ? r.leftQuote.trim().slice(0, 500) : '',
      leftPage: normalizePageRef(r.leftPage, meta.leftPageCount),
      rightQuote: typeof r.rightQuote === 'string' ? r.rightQuote.trim().slice(0, 500) : '',
      rightPage: normalizePageRef(r.rightPage, meta.rightPageCount),
    });
  });

  // Sort conflicts first, then differences, then aligned clauses.
  const severityOrder: Record<ComparisonDiffSeverity, number> = {
    conflict: 0,
    difference: 1,
    aligned: 2,
  };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    leftDocumentId: meta.leftDocumentId,
    leftDocumentName: meta.leftDocumentName,
    rightDocumentId: meta.rightDocumentId,
    rightDocumentName: meta.rightDocumentName,
    focusQuery: meta.focusQuery,
    overview,
    findings,
    missingFromLeft: cleanStringList(raw.missingFromLeft),
    missingFromRight: cleanStringList(raw.missingFromRight),
    leftPagesAnalyzed: meta.leftPagesAnalyzed,
    leftTotalPages: meta.leftTotalPages,
    rightPagesAnalyzed: meta.rightPagesAnalyzed,
    rightTotalPages: meta.rightTotalPages,
    truncated: meta.truncated,
    generatedAt: Date.now(),
    model: meta.model,
  };
}
