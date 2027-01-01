import type { PdfDocumentMeta, SearchMatch } from '../types';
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
