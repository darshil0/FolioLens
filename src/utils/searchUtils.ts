import type {
  HighlightRange,
  PdfDocumentMeta,
  PdfPageText,
  SearchHistoryEntry,
  SearchMatch,
  SortDirection,
  SortMode,
  TextSegment,
} from '../types';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'did', 'do',
  'does', 'for', 'from', 'how', 'if', 'in', 'into', 'is', 'it', 'its', 'may',
  'me', 'might', 'must', 'of', 'on', 'or', 'our', 'should', 'tell', 'than',
  'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this',
  'to', 'us', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who',
  'why', 'will', 'with', 'would', 'you', 'your', 'about', 'all', 'any', 'have',
  'has', 'had', 'find', 'show', 'give', 'explain', 'list', 'please',
]);

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

export function normalizeForSearch(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function tokenizeQuery(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]+/gu, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^['-]+|['-]+$/g, ''))
    .filter((t) => t.length >= 2);

  const meaningful = cleaned.filter((t) => !STOP_WORDS.has(t));
  const chosen = meaningful.length > 0 ? meaningful : cleaned;

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const token of chosen) {
    if (!seen.has(token)) {
      seen.add(token);
      unique.push(token);
    }
  }
  return unique.sort((a, b) => b.length - a.length);
}

/**
 * Builds a lowercased, single-space-collapsed view of `text` alongside index maps
 * back to the original string so phrases split across PDF line breaks still match
 * verbatim while highlighting the exact original character offsets.
 */
export function buildNormalizedIndexMap(text: string): {
  normalized: string;
  toOriginal: number[];
} {
  const chars: string[] = [];
  const toOriginal: number[] = [];
  let lastWasSpace = true;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (!lastWasSpace) {
        chars.push(' ');
        toOriginal.push(i);
        lastWasSpace = true;
      }
    } else {
      chars.push(ch.toLowerCase());
      toOriginal.push(i);
      lastWasSpace = false;
    }
  }

  if (chars.length > 0 && chars[chars.length - 1] === ' ') {
    chars.pop();
    toOriginal.pop();
  }

  return { normalized: chars.join(''), toOriginal };
}

export function findFlexiblePhraseRanges(
  text: string,
  phrase: string,
  maxMatches = 200
): HighlightRange[] {
  const normPhrase = normalizeForSearch(phrase);
  if (!text || normPhrase.length < 2) return [];

  const { normalized, toOriginal } = buildNormalizedIndexMap(text);
  if (!normalized) return [];

  const ranges: HighlightRange[] = [];
  let idx = normalized.indexOf(normPhrase);
  while (idx !== -1 && ranges.length < maxMatches) {
    const endNorm = idx + normPhrase.length - 1;
    const origStart = toOriginal[idx];
    const origEnd = toOriginal[endNorm] + 1;
    if (origStart !== undefined && origEnd !== undefined && origEnd > origStart) {
      ranges.push({ start: origStart, end: origEnd, exact: true });
    }
    idx = normalized.indexOf(normPhrase, idx + Math.max(1, normPhrase.length));
  }
  return ranges;
}

function hasWordBoundaries(text: string, start: number, end: number): boolean {
  const before = start > 0 ? text[start - 1] : '';
  const after = end < text.length ? text[end] : '';
  const leftOk = !before || !WORD_CHAR_RE.test(before);
  const rightOk = !after || !WORD_CHAR_RE.test(after);
  return leftOk && rightOk;
}

export function findHighlightRanges(
  text: string,
  terms: string[],
  exactPhrase?: string,
  options?: { exactOnlyIfFound?: boolean; wordBoundaries?: boolean }
): HighlightRange[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const raw: HighlightRange[] = [];
  const exactOnlyIfFound = options?.exactOnlyIfFound ?? false;
  const wordBoundaries = options?.wordBoundaries ?? false;

  const phrase = exactPhrase?.trim();
  if (phrase && phrase.length >= 2) {
    const exactRanges = findFlexiblePhraseRanges(text, phrase, 200);
    if (exactRanges.length > 0) {
      raw.push(...exactRanges);
      if (exactOnlyIfFound) {
        return mergeHighlightRanges(raw);
      }
    }
  }

  for (const rawTerm of terms) {
    const term = rawTerm.trim().toLowerCase();
    if (term.length < 2) continue;
    let idx = lower.indexOf(term);
    let safety = 0;
    while (idx !== -1 && safety < 250) {
      const end = idx + term.length;
      if (!wordBoundaries || hasWordBoundaries(lower, idx, end) || term.length >= 6) {
        raw.push({ start: idx, end, exact: false });
      }
      idx = lower.indexOf(term, idx + Math.max(1, term.length));
      safety += 1;
    }
  }

  return mergeHighlightRanges(raw);
}

function mergeHighlightRanges(raw: HighlightRange[]): HighlightRange[] {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) =>
    a.start !== b.start ? a.start - b.start : b.end - a.end
  );
  const merged: HighlightRange[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const prev = merged[merged.length - 1];
    if (current.start <= prev.end) {
      prev.end = Math.max(prev.end, current.end);
      prev.exact = prev.exact || current.exact;
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}

export function splitTextByRanges(text: string, ranges: HighlightRange[]): TextSegment[] {
  if (!text) return [];
  if (ranges.length === 0) return [{ text, highlighted: false, exact: false }];

  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const range of ranges) {
    const start = Math.max(0, Math.min(range.start, text.length));
    const end = Math.max(start, Math.min(range.end, text.length));
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), highlighted: false, exact: false });
    }
    if (end > start) {
      segments.push({ text: text.slice(start, end), highlighted: true, exact: range.exact });
    }
    cursor = Math.max(cursor, end);
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false, exact: false });
  }
  return segments;
}

export function buildMatchLabel(score: number): 'Strong' | 'Good' | 'Partial' {
  if (score >= 80) return 'Strong';
  if (score >= 60) return 'Good';
  return 'Partial';
}

export function sortMatches(
  matches: SearchMatch[],
  mode: SortMode,
  direction: SortDirection
): SearchMatch[] {
  const dir = direction === 'asc' ? 1 : -1;
  return [...matches].sort((a, b) => {
    if (mode === 'relevance') {
      if (a.relevanceScore !== b.relevanceScore) {
        return (a.relevanceScore - b.relevanceScore) * dir;
      }
      const nameCmp = a.fileName.localeCompare(b.fileName);
      if (nameCmp !== 0) return nameCmp;
      if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
      return a.id.localeCompare(b.id);
    }

    const nameCmp = a.fileName.localeCompare(b.fileName);
    if (nameCmp !== 0) return nameCmp * dir;
    if (a.pageNumber !== b.pageNumber) {
      return (a.pageNumber - b.pageNumber) * dir;
    }
    if (b.relevanceScore !== a.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    return a.id.localeCompare(b.id);
  });
}

export function filterMatches(
  matches: SearchMatch[],
  minScore: number,
  fileFilter: string,
  termFilter?: string
): SearchMatch[] {
  const needle = normalizeForSearch(termFilter ?? '');
  return matches.filter((m) => {
    if (m.relevanceScore < minScore) return false;
    if (fileFilter !== 'all' && m.fileId !== fileFilter) return false;
    if (needle.length > 0) {
      const hay = normalizeForSearch(`${m.fileName} ${m.snippet} ${m.matchedPhrase} ${m.reason}`);
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

export function sanitizeCsvCell(value: string | number): string {
  let str = String(value ?? '');
  // Guard against CSV spreadsheet formula injection including leading whitespace
  if (/^[ \t\r\n]*[=+\-@]/.test(str) || /^[\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function matchesToCsv(
  matches: SearchMatch[],
  query: string,
  options?: { directAnswer?: string }
): string {
  const directAnswer = options?.directAnswer?.trim() ?? '';
  const includeAnswer = directAnswer.length > 0;
  const headers = [
    'Question',
    ...(includeAnswer ? ['Direct Answer'] : []),
    'Document',
    'Page',
    'Relevance (%)',
    'Match Strength',
    'Matched Phrase',
    'Context Snippet',
    'Why It Matches',
  ];

  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const m of matches) {
    lines.push(
      [
        query,
        ...(includeAnswer ? [directAnswer] : []),
        m.fileName,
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
  return `${lines.join('\r\n')}\r\n`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1023.95) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function isValidStoredMatch(raw: unknown): raw is SearchMatch {
  if (typeof raw !== 'object' || raw === null) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.fileId === 'string' &&
    typeof r.fileName === 'string' &&
    typeof r.pageNumber === 'number' &&
    Number.isFinite(r.pageNumber) &&
    r.pageNumber >= 1 &&
    typeof r.relevanceScore === 'number' &&
    Number.isFinite(r.relevanceScore) &&
    typeof r.snippet === 'string' &&
    typeof r.matchedPhrase === 'string' &&
    typeof r.reason === 'string'
  );
}

export function parseRecentSearches(raw: string | null): SearchHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          typeof item === 'object' &&
          item !== null &&
          typeof item.id === 'string' &&
          typeof item.query === 'string' &&
          item.query.trim().length > 0 &&
          typeof item.timestamp === 'number' &&
          Number.isFinite(item.timestamp) &&
          Array.isArray(item.docNames) &&
          typeof item.matchCount === 'number' &&
          Array.isArray(item.matches)
      )
      .map((item) => {
        const cleanMatches = (item.matches as unknown[]).filter(isValidStoredMatch);
        return {
          id: item.id as string,
          query: (item.query as string).trim().slice(0, 500),
          timestamp: item.timestamp as number,
          docNames: (item.docNames as unknown[]).filter((n): n is string => typeof n === 'string'),
          matchCount: cleanMatches.length,
          topScore:
            cleanMatches.length > 0
              ? Math.max(...cleanMatches.map((m) => m.relevanceScore))
              : null,
          ...(typeof item.answer === 'string' && item.answer.trim()
            ? { answer: item.answer.trim().slice(0, 2000) }
            : {}),
          matches: cleanMatches,
        };
      })
      .slice(0, 15);
  } catch {
    return [];
  }
}

export function addRecentSearch(
  existing: SearchHistoryEntry[],
  entry: SearchHistoryEntry,
  maxItems = 12
): SearchHistoryEntry[] {
  const normalizedQuery = entry.query.trim().toLowerCase();
  const deduped = existing.filter(
    (item) => item.query.trim().toLowerCase() !== normalizedQuery
  );
  return [entry, ...deduped].slice(0, Math.max(1, maxItems));
}

export interface SelectedContextResult {
  documents: Array<{
    id: string;
    name: string;
    pageCount: number;
    pages: PdfPageText[];
  }>;
  pagesAnalyzed: number;
  totalPages: number;
  truncated: boolean;
}

function countOccurrencesCapped(haystack: string, needle: string, cap = 6): number {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1 && count < cap) {
    count += 1;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

/**
 * Selects pages to include in the Gemini prompt while respecting a safe character
 * budget. When all uploaded pages fit, every single page is included verbatim.
 * For very large document sets, pages are scored by query term overlap and the
 * highest-signal pages are prioritized while preserving original page numbers.
 */
export function selectRelevantPagesForContext(
  documents: Array<Pick<PdfDocumentMeta, 'id' | 'name' | 'pageCount' | 'pages'>>,
  query: string,
  maxTotalChars = 180_000,
  maxCharsPerPage = 12_000
): SelectedContextResult {
  const totalPages = documents.reduce((sum, doc) => sum + doc.pages.length, 0);
  const terms = tokenizeQuery(query);

  const candidates = documents.flatMap((doc) =>
    doc.pages.map((page) => {
      const clipped = page.text.slice(0, maxCharsPerPage);
      const lower = clipped.toLowerCase();
      let score = 0;
      for (const term of terms) {
        const count = countOccurrencesCapped(lower, term, 6);
        if (count > 0) {
          score += count * (term.length >= 5 ? 2 : 1);
        }
      }
      return {
        docId: doc.id,
        docName: doc.name,
        docPageCount: doc.pageCount,
        pageNumber: page.pageNumber,
        text: clipped,
        score,
      };
    })
  );

  const totalCharsAll = candidates.reduce((sum, c) => sum + c.text.length, 0);
  let chosen = candidates;
  let truncated = false;

  if (totalCharsAll > maxTotalChars) {
    truncated = true;
    const ranked = [...candidates].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.pageNumber - b.pageNumber;
    });
    const picked: typeof candidates = [];
    let used = 0;
    for (const item of ranked) {
      if (item.text.trim().length === 0) continue;
      if (used + item.text.length <= maxTotalChars || picked.length === 0) {
        picked.push(item);
        used += item.text.length;
      }
      if (used >= maxTotalChars) break;
    }
    chosen = picked.sort((a, b) =>
      a.docId === b.docId
        ? a.pageNumber - b.pageNumber
        : a.docName.localeCompare(b.docName)
    );
  }

  const byDoc = new Map<string, { id: string; name: string; pageCount: number; pages: PdfPageText[] }>();
  for (const item of chosen) {
    let bucket = byDoc.get(item.docId);
    if (!bucket) {
      bucket = {
        id: item.docId,
        name: item.docName,
        pageCount: item.docPageCount,
        pages: [],
      };
      byDoc.set(item.docId, bucket);
    }
    bucket.pages.push({ pageNumber: item.pageNumber, text: item.text });
  }

  return {
    documents: Array.from(byDoc.values()),
    pagesAnalyzed: chosen.length,
    totalPages,
    truncated,
  };
}

export function validateSearchResponsePayload(
  raw: unknown,
  allowedDocs: Array<{ id: string; name: string; pageCount: number }>
): SearchMatch[] {
  if (!Array.isArray(raw)) return [];
  const docById = new Map(allowedDocs.map((d) => [d.id, d]));
  const docByName = new Map(allowedDocs.map((d) => [d.name.toLowerCase(), d]));

  const results: SearchMatch[] = [];
  raw.forEach((item, index) => {
    if (typeof item !== 'object' || item === null) return;
    const record = item as Record<string, unknown>;
    const rawFileId = typeof record.fileId === 'string' ? record.fileId.trim() : '';
    const rawFileName = typeof record.fileName === 'string' ? record.fileName.trim() : '';
    const doc =
      docById.get(rawFileId) ??
      docByName.get(rawFileName.toLowerCase()) ??
      (!rawFileId && !rawFileName && allowedDocs.length === 1 ? allowedDocs[0] : undefined);
    if (!doc) return;

    const rawPage = Number(record.pageNumber);
    const maxPage = Math.max(1, doc.pageCount);
    const pageNumber = Number.isFinite(rawPage)
      ? Math.max(1, Math.min(maxPage, Math.round(rawPage)))
      : 1;

    const rawScore = Number(record.relevanceScore);
    const relevanceScore = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 50;

    const snippet = typeof record.snippet === 'string' ? record.snippet.trim().slice(0, 800) : '';
    const reason = typeof record.reason === 'string' ? record.reason.trim().slice(0, 450) : '';
    const matchedPhrase =
      typeof record.matchedPhrase === 'string'
        ? record.matchedPhrase.trim().slice(0, 180)
        : '';

    if (!snippet && !reason) return;

    results.push({
      id: `${doc.id}-p${pageNumber}-${index}-${relevanceScore}`,
      fileId: doc.id,
      fileName: doc.name,
      pageNumber,
      relevanceScore,
      snippet: snippet || matchedPhrase,
      matchedPhrase,
      reason: reason || 'Directly relevant to your question.',
    });
  });

  return results;
}

/**
 * Remaps inline 1-based citation markers like `[1]` or `[1, 3]` after matches
 * have been validated and re-sorted, dropping any dangling citation numbers.
 */
export function remapAnswerCitations(
  answer: string,
  origToNew1Based: Map<number, number>
): string {
  if (!answer.trim()) return '';
  return answer
    .replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_full, group: string) => {
      const remapped = group
        .split(',')
        .map((n) => origToNew1Based.get(Number(n.trim())))
        .filter((n): n is number => n !== undefined && n >= 1);
      const unique = Array.from(new Set(remapped));
      if (unique.length === 0) return '';
      return unique.map((n) => `[${n}]`).join('');
    })
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export type AnswerSegment =
  | { type: 'text'; value: string }
  | { type: 'citation'; index: number };

export function parseAnswerSegments(answer: string): AnswerSegment[] {
  if (!answer) return [];
  const segments: AnswerSegment[] = [];
  const re = /\[(\d+)\]/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(answer)) !== null) {
    if (match.index > cursor) {
      segments.push({ type: 'text', value: answer.slice(cursor, match.index) });
    }
    const num = Number.parseInt(match[1], 10);
    if (Number.isFinite(num) && num >= 1) {
      segments.push({ type: 'citation', index: num });
    } else {
      segments.push({ type: 'text', value: match[0] });
    }
    cursor = match.index + match[0].length;
  }

  if (cursor < answer.length) {
    segments.push({ type: 'text', value: answer.slice(cursor) });
  }
  return segments;
}

export interface InstantLocalMatch {
  id: string;
  fileId: string;
  fileName: string;
  pageNumber: number;
  hitCount: number;
  matchedTerm: string;
  preview: string;
}

/**
 * Fast client-side keyword search preview over uploaded PDF text.
 * Runs synchronously without calling any server or AI model.
 */
export function findInstantLocalMatches(
  documents: Array<Pick<PdfDocumentMeta, 'id' | 'name' | 'pages'>>,
  rawQuery: string,
  maxTotal = 8
): InstantLocalMatch[] {
  const normalizedPhrase = normalizeForSearch(rawQuery);
  if (normalizedPhrase.length < 2) return [];

  const tokens = tokenizeQuery(rawQuery);
  if (tokens.length === 0) return [];

  const scored: Array<{ match: InstantLocalMatch; score: number }> = [];

  for (const doc of documents) {
    for (const page of doc.pages) {
      if (!page.text) continue;
      const { normalized, toOriginal } = buildNormalizedIndexMap(page.text);
      if (!normalized) continue;

      let score = 0;
      let hitCount = 0;
      let bestStart = -1;
      let bestEnd = -1;
      let matchedTerm = '';

      const phraseIdx = normalized.indexOf(normalizedPhrase);
      if (phraseIdx !== -1 && tokens.length > 1) {
        score += 100;
        hitCount += 1;
        bestStart = toOriginal[phraseIdx] ?? 0;
        bestEnd = (toOriginal[phraseIdx + normalizedPhrase.length - 1] ?? bestStart) + 1;
        matchedTerm = normalizedPhrase;
      }

      for (const token of tokens) {
        let count = 0;
        let idx = normalized.indexOf(token);
        while (idx !== -1 && count < 10) {
          if (bestStart === -1) {
            bestStart = toOriginal[idx] ?? 0;
            bestEnd = (toOriginal[idx + token.length - 1] ?? bestStart) + 1;
            matchedTerm = token;
          }
          count += 1;
          idx = normalized.indexOf(token, idx + Math.max(1, token.length));
        }
        if (count > 0) {
          hitCount += count;
          score += 12 + count * 3 + Math.min(token.length, 8);
        }
      }

      if (hitCount > 0 && bestStart >= 0) {
        const start = Math.max(0, bestStart - 56);
        const end = Math.min(page.text.length, bestEnd + 112);
        const rawSnippet = page.text.slice(start, end).replace(/\s+/g, ' ').trim();
        const preview = `${start > 0 ? '…' : ''}${rawSnippet}${end < page.text.length ? '…' : ''}`;
        scored.push({
          score,
          match: {
            id: `local-${doc.id}-p${page.pageNumber}`,
            fileId: doc.id,
            fileName: doc.name,
            pageNumber: page.pageNumber,
            hitCount,
            matchedTerm,
            preview,
          },
        });
      }
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.match.fileName !== b.match.fileName) return a.match.fileName.localeCompare(b.match.fileName);
      return a.match.pageNumber - b.match.pageNumber;
    })
    .slice(0, maxTotal)
    .map((entry) => entry.match);
}
