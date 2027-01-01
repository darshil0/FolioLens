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
import {
  buildCanonicalIndexMap,
  estimateTokenCount,
  findVerbatimSpan,
  normalizeCanonical,
  verifyQuoteAgainstPages,
} from './textIntegrity.ts';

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
  return normalizeCanonical(text);
}

export function tokenizeQuery(query: string): string[] {
  const safeQuery = query.slice(0, 1000);
  const cleaned = normalizeCanonical(safeQuery)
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
    if (unique.length >= 32) break;
  }
  return unique.sort((a, b) => b.length - a.length);
}

/**
 * Builds a canonically normalized, single-space-collapsed view of `text`
 * alongside index maps back to the original string so phrases split across PDF
 * line breaks, hyphenation, ligatures, or smart quotes still match verbatim
 * while highlighting the exact original character offsets.
 */
export function buildNormalizedIndexMap(text: string): {
  normalized: string;
  toOriginal: number[];
} {
  return buildCanonicalIndexMap(text);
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
  // Guard against CSV spreadsheet formula injection including leading whitespace/control chars
  if (/^[\s]*[=+\-@|]/.test(str) || /^[\t\r\v\f]/.test(str)) {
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
    Number.isInteger(r.pageNumber) &&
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
        const cleanMatches = (item.matches as unknown[]).filter(isValidStoredMatch).slice(0, 12);
        return {
          id: item.id as string,
          query: (item.query as string).trim().slice(0, 500),
          timestamp: item.timestamp as number,
          docNames: (item.docNames as unknown[])
            .filter((n): n is string => typeof n === 'string')
            .slice(0, 20),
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
      .slice(0, 12);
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
  const cappedEntry: SearchHistoryEntry = {
    ...entry,
    matches: entry.matches.slice(0, 12),
    matchCount: Math.min(entry.matchCount, 12),
  };
  const deduped = existing.filter(
    (item) => item.query.trim().toLowerCase() !== normalizedQuery
  );
  return [cappedEntry, ...deduped].slice(0, Math.max(1, maxItems));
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
 * highest-signal pages are prioritized. When a short or vague query has zero
 * keyword overlap, pages are sampled evenly (keeping opening and closing pages)
 * so the end of a document is never silently dropped.
 */
export function selectRelevantPagesForContext(
  documents: Array<Pick<PdfDocumentMeta, 'id' | 'name' | 'pageCount' | 'pages'>>,
  query: string,
  maxTotalChars = 180_000,
  maxCharsPerPage = 12_000,
  maxTotalTokens = Math.ceil(maxTotalChars / 3.5)
): SelectedContextResult {
  const totalPages = documents.reduce((sum, doc) => sum + doc.pages.length, 0);
  const terms = tokenizeQuery(query);
  let clippedAnyPage = false;

  const rawCandidates = documents.flatMap((doc) =>
    doc.pages.map((page) => {
      if (page.text.length > maxCharsPerPage) {
        clippedAnyPage = true;
      }
      const clipped = page.text.slice(0, maxCharsPerPage);
      const lower = clipped.toLowerCase();
      const termCounts = terms.map((term) => countOccurrencesCapped(lower, term, 6));
      return {
        docId: doc.id,
        docName: doc.name,
        docPageCount: doc.pageCount,
        pageNumber: page.pageNumber,
        text: clipped,
        estTokens: estimateTokenCount(clipped),
        termCounts,
        score: 0,
      };
    })
  );

  // IDF-weighted scoring (BM25-lite saturation) so rare domain terms outrank boilerplate
  const docCount = Math.max(1, rawCandidates.length);
  const docFreq = terms.map((_, idx) => {
    let df = 0;
    for (const c of rawCandidates) {
      if (c.termCounts[idx] > 0) df += 1;
    }
    return df;
  });

  const candidates = rawCandidates.map((c) => {
    let score = 0;
    for (let i = 0; i < terms.length; i += 1) {
      const tf = c.termCounts[i];
      if (tf <= 0) continue;
      const idf = Math.log(1 + (docCount - docFreq[i] + 0.5) / (docFreq[i] + 0.5));
      const tfSat = tf / (tf + 1.2);
      const lengthBoost = terms[i].length >= 5 ? 1.25 : 1.0;
      score += idf * tfSat * lengthBoost;
    }
    return {
      docId: c.docId,
      docName: c.docName,
      docPageCount: c.docPageCount,
      pageNumber: c.pageNumber,
      text: c.text,
      estTokens: c.estTokens,
      score,
    };
  });

  const totalCharsAll = candidates.reduce((sum, c) => sum + c.text.length, 0);
  const totalTokensAll = candidates.reduce((sum, c) => sum + c.estTokens, 0);
  let chosen = candidates;
  let truncated = clippedAnyPage;

  if (totalCharsAll > maxTotalChars || totalTokensAll > maxTotalTokens) {
    truncated = true;
    const readable = candidates.filter((c) => c.text.trim().length > 0);
    const maxScore = readable.reduce((max, c) => Math.max(max, c.score), 0);
    const picked: typeof candidates = [];
    let usedChars = 0;
    let usedTokens = 0;

    const fitsBudget = (item: (typeof candidates)[number], count: number) =>
      (usedChars + item.text.length <= maxTotalChars && usedTokens + item.estTokens <= maxTotalTokens) ||
      count === 0;

    if (maxScore === 0 && readable.length > 0) {
      // Vague/broad query with no lexical overlap: sample evenly across readable pages
      const pickedIndices = new Set<number>();
      const tryPick = (idx: number) => {
        if (idx < 0 || idx >= readable.length || pickedIndices.has(idx)) return;
        const item = readable[idx];
        if (fitsBudget(item, pickedIndices.size)) {
          pickedIndices.add(idx);
          picked.push(item);
          usedChars += item.text.length;
          usedTokens += item.estTokens;
        }
      };

      tryPick(0);
      if (readable.length > 1) tryPick(readable.length - 1);

      const interior = readable.length - 2;
      if (interior > 0 && usedChars < maxTotalChars && usedTokens < maxTotalTokens) {
        const avgChars = Math.max(1, totalCharsAll / readable.length);
        const avgTokens = Math.max(1, totalTokensAll / readable.length);
        const estSlots = Math.max(
          1,
          Math.min(
            Math.floor((maxTotalChars - usedChars) / avgChars),
            Math.floor((maxTotalTokens - usedTokens) / avgTokens)
          )
        );
        const step = Math.max(1, interior / estSlots);
        for (let k = 0; k < estSlots && usedChars < maxTotalChars && usedTokens < maxTotalTokens; k += 1) {
          const idx = 1 + Math.min(interior - 1, Math.floor((k + 0.5) * step));
          tryPick(idx);
        }
        for (let i = 1; i < readable.length - 1 && usedChars < maxTotalChars && usedTokens < maxTotalTokens; i += 1) {
          tryPick(i);
        }
      }
    } else {
      const ranked = [...readable].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.pageNumber - b.pageNumber;
      });
      for (const item of ranked) {
        if (fitsBudget(item, picked.length)) {
          picked.push(item);
          usedChars += item.text.length;
          usedTokens += item.estTokens;
        }
        if (usedChars >= maxTotalChars || usedTokens >= maxTotalTokens) break;
      }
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

export interface AllowedValidationDoc {
  id: string;
  name: string;
  pageCount: number;
  /** When supplied, snippets and matchedPhrase are verified verbatim against actual page text. */
  pages?: PdfPageText[];
}

export function validateSearchResponsePayload(
  raw: unknown,
  allowedDocs: AllowedValidationDoc[]
): SearchMatch[] {
  if (!Array.isArray(raw)) return [];
  const docById = new Map(allowedDocs.map((d) => [d.id, d]));

  // Only allow fallback lookup by filename when that filename is unambiguous across uploaded docs
  const nameCounts = new Map<string, number>();
  for (const d of allowedDocs) {
    const key = d.name.toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }
  const uniqueDocByName = new Map<string, AllowedValidationDoc>();
  for (const d of allowedDocs) {
    const key = d.name.toLowerCase();
    if (nameCounts.get(key) === 1) {
      uniqueDocByName.set(key, d);
    }
  }

  const results: SearchMatch[] = [];
  raw.forEach((item, index) => {
    if (typeof item !== 'object' || item === null) return;
    const record = item as Record<string, unknown>;
    const rawFileId = typeof record.fileId === 'string' ? record.fileId.trim() : '';
    const rawFileName = typeof record.fileName === 'string' ? record.fileName.trim() : '';
    const doc =
      docById.get(rawFileId) ??
      (rawFileName ? uniqueDocByName.get(rawFileName.toLowerCase()) : undefined) ??
      (!rawFileId && !rawFileName && allowedDocs.length === 1 ? allowedDocs[0] : undefined);
    if (!doc) return;

    const rawPage = Number(record.pageNumber);
    const maxPage = Math.max(1, doc.pageCount);
    // Reject invalid or out-of-range page numbers instead of silently clamping to the wrong page.
    if (!Number.isInteger(rawPage) || rawPage < 1 || rawPage > maxPage) {
      // If we have actual page texts, allow repairing only when the snippet matches uniquely on another page
      if (!doc.pages || doc.pages.length === 0) return;
    }

    let pageNumber = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= maxPage ? rawPage : null;

    const rawScore = Number(record.relevanceScore);
    const relevanceScore = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 50;

    let snippet = typeof record.snippet === 'string' ? record.snippet.trim().slice(0, 800) : '';
    const reason = typeof record.reason === 'string' ? record.reason.trim().slice(0, 450) : '';
    let matchedPhrase =
      typeof record.matchedPhrase === 'string'
        ? record.matchedPhrase.trim().slice(0, 180)
        : '';

    if (!snippet && !matchedPhrase) return;
    if (!snippet) snippet = matchedPhrase;

    // Enforce verbatim guarantee whenever page text is supplied
    if (doc.pages && doc.pages.length > 0) {
      const verifiedSnippet = verifyQuoteAgainstPages(doc.pages, pageNumber, snippet);
      if (verifiedSnippet.verified && verifiedSnippet.pageNumber !== null) {
        pageNumber = verifiedSnippet.pageNumber;
        snippet = verifiedSnippet.text.slice(0, 800);
      } else {
        // Fallback: try verifying matchedPhrase strictly if snippet had minor framing noise
        const verifiedPhrase = verifyQuoteAgainstPages(doc.pages, pageNumber, matchedPhrase);
        if (verifiedPhrase.verified && verifiedPhrase.pageNumber !== null) {
          pageNumber = verifiedPhrase.pageNumber;
          matchedPhrase = verifiedPhrase.text.slice(0, 180);
          snippet = verifiedPhrase.text.slice(0, 800);
        } else {
          // Drop non-verbatim / fabricated model output completely
          return;
        }
      }

      // Ensure matchedPhrase is actually verbatim on the verified page too
      const pageObj = doc.pages.find((p) => p.pageNumber === pageNumber);
      if (pageObj && matchedPhrase) {
        const phraseSpan = findVerbatimSpan(pageObj.text, matchedPhrase);
        if (phraseSpan) {
          matchedPhrase = phraseSpan.text.trim().slice(0, 180);
        } else {
          // Clear unverified highlight phrase rather than highlighting wrong text
          matchedPhrase = '';
        }
      }
    } else if (pageNumber === null) {
      return;
    }

    if (pageNumber === null) return;

    results.push({
      id: `${doc.id}-p${pageNumber}-${index}-${relevanceScore}`,
      fileId: doc.id,
      fileName: doc.name,
      pageNumber,
      relevanceScore,
      snippet,
      matchedPhrase,
      reason: reason || 'Directly relevant to your question.',
    });
  });

  return results;
}

/**
 * Remaps inline 1-based citation markers like `[1]` or `[1, 3]` after matches
 * have been validated and re-sorted, dropping any dangling citation numbers and
 * deduplicating adjacent duplicate markers like `[1][1]`.
 */
export function remapAnswerCitations(
  answer: string,
  origToNew1Based: Map<number, number>
): string {
  if (!answer.trim()) return '';
  const remapped = answer
    .replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_full, group: string) => {
      const mapped = group
        .split(',')
        .map((n) => origToNew1Based.get(Number(n.trim())))
        .filter((n): n is number => n !== undefined && n >= 1);
      const unique = Array.from(new Set(mapped));
      if (unique.length === 0) return '';
      return unique.map((n) => `[${n}]`).join('');
    })
    .replace(/(?:\[\d+\])+/g, (cluster) => {
      const nums = Array.from(cluster.matchAll(/\[(\d+)\]/g), (m) => m[1]);
      return Array.from(new Set(nums))
        .map((n) => `[${n}]`)
        .join('');
    })
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return remapped;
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
