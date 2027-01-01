import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addRecentSearch,
  buildMatchLabel,
  filterMatches,
  findFlexiblePhraseRanges,
  findHighlightRanges,
  findInstantLocalMatches,
  formatFileSize,
  matchesToCsv,
  parseRecentSearches,
  sanitizeCsvCell,
  selectRelevantPagesForContext,
  sortMatches,
  splitTextByRanges,
  tokenizeQuery,
  validateSearchResponsePayload,
} from './searchUtils';
import type { SearchMatch } from '../types';

const sampleMatches: SearchMatch[] = [
  {
    id: 'm1',
    fileId: 'doc-a',
    fileName: 'Alpha.pdf',
    pageNumber: 5,
    relevanceScore: 72,
    snippet: 'Customer data is retained for 30 days after account termination.',
    matchedPhrase: 'retained for 30 days',
    reason: 'States the post-termination retention window.',
  },
  {
    id: 'm2',
    fileId: 'doc-a',
    fileName: 'Alpha.pdf',
    pageNumber: 2,
    relevanceScore: 95,
    snippet: 'All backups containing personal data are permanently purged within 90 days.',
    matchedPhrase: 'permanently purged within 90 days',
    reason: 'Directly defines permanent backup deletion timelines.',
  },
  {
    id: 'm3',
    fileId: 'doc-b',
    fileName: 'Beta.pdf',
    pageNumber: 1,
    relevanceScore: 48,
    snippet: 'Standard notices are sent via email.',
    matchedPhrase: 'sent via email',
    reason: 'Tangential reference to customer communication.',
  },
];

test('tokenizeQuery removes stop words and deduplicates by descending length', () => {
  const tokens = tokenizeQuery('What are the data retention and deletion retention rules?');
  assert.deepEqual(tokens, ['retention', 'deletion', 'rules', 'data']);
});

test('findFlexiblePhraseRanges matches phrases split across PDF line breaks', () => {
  const text = 'Records are permanently\ndeleted   within 30\ncalendar days.';
  const ranges = findFlexiblePhraseRanges(text, 'permanently deleted within 30 calendar days');
  assert.equal(ranges.length, 1);
  assert.equal(
    text.slice(ranges[0].start, ranges[0].end),
    'permanently\ndeleted   within 30\ncalendar days'
  );
});

test('findHighlightRanges merges overlapping ranges, supports exactOnlyIfFound, and respects wordBoundaries', () => {
  const text = 'Customer data is retained for 30 days after update and termination.';
  const merged = findHighlightRanges(text, ['retained', 'days'], 'retained for 30 days');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].exact, true);
  assert.equal(text.slice(merged[0].start, merged[0].end), 'retained for 30 days');

  const exactOnly = findHighlightRanges(text, ['update', 'customer'], 'retained for 30 days', {
    exactOnlyIfFound: true,
  });
  assert.equal(exactOnly.length, 1);
  assert.equal(text.slice(exactOnly[0].start, exactOnly[0].end), 'retained for 30 days');

  // "data" should match standalone word "data" but NOT inside "update"
  const bounded = findHighlightRanges('update your data today', ['data'], undefined, {
    wordBoundaries: true,
  });
  assert.equal(bounded.length, 1);
  assert.equal('update your data today'.slice(bounded[0].start, bounded[0].end), 'data');
});

test('splitTextByRanges splits text accurately with zero lost characters', () => {
  const text = 'Alpha beta gamma delta';
  const ranges = findHighlightRanges(text, ['beta', 'delta']);
  const segments = splitTextByRanges(text, ranges);
  assert.equal(segments.map((s) => s.text).join(''), text);
  assert.equal(segments.filter((s) => s.highlighted).length, 2);
});

test('sortMatches sorts by relevance and by page number deterministically', () => {
  const byRelDesc = sortMatches(sampleMatches, 'relevance', 'desc');
  assert.deepEqual(byRelDesc.map((m) => m.id), ['m2', 'm1', 'm3']);

  const byPageAsc = sortMatches(sampleMatches, 'page', 'asc');
  assert.deepEqual(byPageAsc.map((m) => m.id), ['m2', 'm1', 'm3']);

  const byPageDesc = sortMatches(sampleMatches, 'page', 'desc');
  assert.deepEqual(byPageDesc.map((m) => m.id), ['m3', 'm1', 'm2']);
});

test('filterMatches filters by score, file, and whitespace-normalized inline term', () => {
  assert.equal(filterMatches(sampleMatches, 70, 'all').length, 2);
  assert.equal(filterMatches(sampleMatches, 0, 'doc-b').length, 1);
  assert.equal(filterMatches(sampleMatches, 0, 'all', 'permanently   purged').length, 1);
  assert.equal(buildMatchLabel(90), 'Strong');
  assert.equal(buildMatchLabel(65), 'Good');
  assert.equal(buildMatchLabel(40), 'Partial');
});

test('sanitizeCsvCell neutralizes spreadsheet formulas including leading whitespace', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('  =SUM(A1:A2)'), "'  =SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(sanitizeCsvCell('Hello, "world"'), '"Hello, ""world"""');
  assert.equal(sanitizeCsvCell('-5% change'), "'-5% change");
});

test('matchesToCsv outputs header row and all match rows safely', () => {
  const csv = matchesToCsv(sampleMatches, 'retention policy');
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[0].includes('Context Snippet'));
  assert.ok(lines[1].includes('Alpha.pdf'));
  assert.ok(!lines[0].includes('Direct Answer'));

  const withAnswer = matchesToCsv(sampleMatches, 'retention policy', {
    directAnswer: '=30 days after termination.',
  });
  const answerLines = withAnswer.trim().split('\r\n');
  assert.ok(answerLines[0].includes('Direct Answer'));
  assert.ok(answerLines[1].includes("'=30 days after termination."));
});

test('findInstantLocalMatches finds exact phrase and keyword matches across line breaks', () => {
  const docs = [
    {
      id: 'd1',
      name: 'Handbook.pdf',
      pages: [
        { pageNumber: 1, text: 'Welcome to the company guide.' },
        { pageNumber: 2, text: 'Employees receive 20 paid\nvacation days every year.' },
      ],
    },
  ];
  const hits = findInstantLocalMatches(docs, 'vacation days');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].pageNumber, 2);
  assert.ok(hits[0].hitCount >= 2);
  assert.match(hits[0].preview, /paid vacation days/);
});

test('parseRecentSearches sanitizes corrupted match items and addRecentSearch deduplicates', () => {
  assert.deepEqual(parseRecentSearches('not-json'), []);

  const rawCorrupted = JSON.stringify([
    {
      id: 'bad-matches',
      query: 'test query',
      timestamp: 100,
      docNames: ['Alpha.pdf', 123],
      matchCount: 2,
      matches: [
        sampleMatches[0],
        { id: 'broken', snippet: null },
      ],
    },
  ]);
  const parsed = parseRecentSearches(rawCorrupted);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].matches.length, 1);
  assert.equal(parsed[0].matchCount, 1);
  assert.deepEqual(parsed[0].docNames, ['Alpha.pdf']);

  const initial = [
    {
      id: 'h1',
      query: 'Data retention',
      timestamp: 1,
      docNames: ['Alpha.pdf'],
      matchCount: 2,
      topScore: 95,
      matches: sampleMatches.slice(0, 2),
    },
  ];
  const updated = addRecentSearch(initial, {
    id: 'h2',
    query: 'data retention',
    timestamp: 2,
    docNames: ['Alpha.pdf'],
    matchCount: 3,
    topScore: 98,
    matches: sampleMatches,
  });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].id, 'h2');
});

test('selectRelevantPagesForContext prioritizes matching pages when budget is exceeded', () => {
  const docs = [
    {
      id: 'd1',
      name: 'Big.pdf',
      pageCount: 3,
      pages: [
        { pageNumber: 1, text: 'General introduction '.repeat(20) },
        { pageNumber: 2, text: 'Data retention deletion backup schedule '.repeat(20) },
        { pageNumber: 3, text: 'Miscellaneous appendix notes '.repeat(20) },
      ],
    },
  ];
  const selected = selectRelevantPagesForContext(docs, 'retention deletion', 850, 1000);
  assert.equal(selected.truncated, true);
  assert.equal(selected.documents[0].pages[0].pageNumber, 2);
});

test('validateSearchResponsePayload clamps page numbers and drops invalid docs', () => {
  const docs = [{ id: 'doc-1', name: 'Policy.pdf', pageCount: 4 }];
  const parsed = validateSearchResponsePayload(
    [
      {
        fileId: 'doc-1',
        fileName: 'Policy.pdf',
        pageNumber: 99,
        relevanceScore: 140,
        snippet: 'Exact quote here.',
        matchedPhrase: 'Exact quote',
        reason: 'Matches directly.',
      },
      {
        fileId: 'unknown',
        fileName: 'Missing.pdf',
        pageNumber: 1,
        relevanceScore: 80,
        snippet: 'Should be ignored.',
        reason: 'Unknown file.',
      },
    ],
    docs
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].pageNumber, 4);
  assert.equal(parsed[0].relevanceScore, 100);
});

test('formatFileSize formats bytes cleanly without 1024.0 KB rounding glitch', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(1024 * 1024 - 10), '1.0 MB');
  assert.equal(formatFileSize(3 * 1024 * 1024), '3.0 MB');
});
