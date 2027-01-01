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

test('sanitizeCsvCell neutralizes spreadsheet formulas including leading whitespace and control chars', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('  =SUM(A1:A2)'), "'  =SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(sanitizeCsvCell('Hello, "world"'), '"Hello, ""world"""');
  assert.equal(sanitizeCsvCell('-5% change'), "'-5% change");
  assert.equal(sanitizeCsvCell('@HYPERLINK("http://x")'), '"\'@HYPERLINK(""http://x"")"');
  assert.equal(sanitizeCsvCell('|calc'), "'|calc");
  assert.equal(sanitizeCsvCell('\t=1+1'), "'\t=1+1");
  assert.equal(sanitizeCsvCell('\r=1+1'), "\"'\r=1+1\"");
  assert.equal(sanitizeCsvCell('\v=1+1'), "'\v=1+1");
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

test('findInstantLocalMatches finds phrases across line breaks, hyphenation, ligatures, and handles regex metacharacters safely', () => {
  const docs = [
    {
      id: 'd1',
      name: 'Handbook.pdf',
      pages: [
        { pageNumber: 1, text: 'Welcome to the ﬁnal guide with special fee ($100+ [USD]?).' },
        { pageNumber: 2, text: 'Employees receive 20 paid\nvaca-\ntion days every year.' },
      ],
    },
    {
      id: 'd2',
      name: 'Empty.pdf',
      pages: [{ pageNumber: 1, text: '   ' }],
    },
  ];
  const hits = findInstantLocalMatches(docs, 'vacation days');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].pageNumber, 2);
  assert.ok(hits[0].hitCount >= 1);

  const ligatureHits = findInstantLocalMatches(docs, 'final guide');
  assert.equal(ligatureHits.length, 1);
  assert.equal(ligatureHits[0].pageNumber, 1);

  const regexHits = findInstantLocalMatches(docs, '($100+ [USD]?)');
  assert.equal(regexHits.length, 1);
  assert.equal(regexHits[0].pageNumber, 1);

  assert.deepEqual(findInstantLocalMatches(docs, ''), []);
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

test('selectRelevantPagesForContext flags clipped pages and samples evenly on vague queries', () => {
  const clipped = selectRelevantPagesForContext(
    [{ id: 'c1', name: 'LongPage.pdf', pageCount: 1, pages: [{ pageNumber: 1, text: 'x'.repeat(200) }] }],
    'x',
    1000,
    50
  );
  assert.equal(clipped.truncated, true);

  const manyPages = [
    {
      id: 'm1',
      name: 'Manual.pdf',
      pageCount: 10,
      pages: Array.from({ length: 10 }, (_, i) => ({
        pageNumber: i + 1,
        text: `Chapter ${i + 1} content `.repeat(20),
      })),
    },
  ];
  const vague = selectRelevantPagesForContext(manyPages, 'zzzznomatch', 1200, 1000);
  assert.equal(vague.truncated, true);
  const pageNums = vague.documents[0].pages.map((p) => p.pageNumber);
  assert.ok(pageNums.includes(1));
  assert.ok(pageNums.includes(10));
});

test('validateSearchResponsePayload rejects out-of-range pages, verifies verbatim quotes, and disambiguates duplicate filenames', () => {
  // Without pages: out-of-range page must be discarded, NOT silently clamped to 4
  const metaOnlyDocs = [{ id: 'doc-1', name: 'Policy.pdf', pageCount: 4 }];
  const discarded = validateSearchResponsePayload(
    [
      {
        fileId: 'doc-1',
        fileName: 'Policy.pdf',
        pageNumber: 99,
        relevanceScore: 140,
        snippet: 'Exact quote here.',
        matchedPhrase: 'Exact quote',
        reason: 'Out of range.',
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
    metaOnlyDocs
  );
  assert.equal(discarded.length, 0);

  // With pages: verify verbatim, repair unique cross-page match, clear unverified matchedPhrase, drop hallucination
  const fullDocs = [
    {
      id: 'doc-1',
      name: 'Policy.pdf',
      pageCount: 3,
      pages: [
        { pageNumber: 1, text: 'General introduction.' },
        { pageNumber: 2, text: 'Customer data is retained for 30 days after termination.' },
        { pageNumber: 3, text: 'All backups purge within 90 days.' },
      ],
    },
    {
      id: 'doc-2',
      name: 'Policy.pdf', // duplicate filename!
      pageCount: 1,
      pages: [{ pageNumber: 1, text: 'Duplicate file body.' }],
    },
  ];

  const verified = validateSearchResponsePayload(
    [
      {
        fileId: 'doc-1',
        fileName: 'Policy.pdf',
        pageNumber: 2,
        relevanceScore: 140,
        snippet: 'Customer data is retained for 30 days after termination.',
        matchedPhrase: 'nonexistent highlight phrase',
        reason: 'Valid snippet with bad phrase.',
      },
      {
        fileId: 'doc-1',
        fileName: 'Policy.pdf',
        pageNumber: 99,
        relevanceScore: 88,
        snippet: 'All backups purge within 90 days.',
        matchedPhrase: 'purge within 90 days',
        reason: 'Unique cross-page repair.',
      },
      {
        fileId: 'doc-1',
        fileName: 'Policy.pdf',
        pageNumber: 1,
        relevanceScore: 95,
        snippet: 'Hallucinated sentence never in the PDF.',
        matchedPhrase: 'never in the PDF',
        reason: 'Should be dropped.',
      },
      {
        // Missing fileId with ambiguous duplicate filename -> must be dropped
        fileId: '',
        fileName: 'Policy.pdf',
        pageNumber: 1,
        relevanceScore: 90,
        snippet: 'Duplicate file body.',
        reason: 'Ambiguous filename.',
      },
    ],
    fullDocs
  );
  assert.equal(verified.length, 2);
  assert.equal(verified[0].pageNumber, 2);
  assert.equal(verified[0].relevanceScore, 100);
  assert.equal(verified[0].matchedPhrase, '');
  assert.equal(verified[1].pageNumber, 3);
  assert.equal(verified[1].matchedPhrase, 'purge within 90 days');
});

test('addRecentSearch caps history consistently at 12 entries', () => {
  let list: ReturnType<typeof parseRecentSearches> = [];
  for (let i = 0; i < 18; i += 1) {
    list = addRecentSearch(list, {
      id: `h-${i}`,
      query: `question ${i}`,
      timestamp: i,
      docNames: ['Doc.pdf'],
      matchCount: 0,
      topScore: null,
      matches: [],
    });
  }
  assert.equal(list.length, 12);
});

test('formatFileSize formats bytes cleanly without 1024.0 KB rounding glitch', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(1024 * 1024 - 10), '1.0 MB');
  assert.equal(formatFileSize(3 * 1024 * 1024), '3.0 MB');
});

test('selectRelevantPagesForContext ranks rare IDF terms above frequent boilerplate and enforces token budget', () => {
  const idfDocs = [
    {
      id: 'd-idf',
      name: 'Contract.pdf',
      pageCount: 4,
      pages: [
        { pageNumber: 1, text: 'agreement agreement agreement agreement agreement '.repeat(6) },
        { pageNumber: 2, text: 'agreement standard policy notes '.repeat(6) },
        { pageNumber: 3, text: 'agreement arbitration indemnification clause '.repeat(6) },
        { pageNumber: 4, text: 'agreement summary closing notes '.repeat(6) },
      ],
    },
  ];
  const ranked = selectRelevantPagesForContext(idfDocs, 'agreement indemnification', 300, 1000);
  assert.equal(ranked.truncated, true);
  assert.equal(ranked.documents[0].pages[0].pageNumber, 3);

  const cjkDocs = [
    {
      id: 'd-cjk',
      name: 'JP.pdf',
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: '契約条件および個人情報保護方針について'.repeat(6) },
        { pageNumber: 2, text: 'データ保持期間および削除手順について'.repeat(6) },
      ],
    },
  ];
  // Fits in chars (1000) but exceeds the tight token budget (120)
  const tokenCapped = selectRelevantPagesForContext(cjkDocs, '保持期間', 1000, 1000, 120);
  assert.equal(tokenCapped.truncated, true);
  assert.equal(tokenCapped.documents[0].pages.length, 1);
  assert.equal(tokenCapped.documents[0].pages[0].pageNumber, 2);
});

