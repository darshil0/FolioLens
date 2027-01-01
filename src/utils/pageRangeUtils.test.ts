import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterDocumentPagesByRange,
  formatPageRangeSummary,
  parsePageRange,
  parseTagsInput,
} from './pageRangeUtils.ts';

test('parsePageRange handles empty, single pages, ranges, duplicates, and clamping', () => {
  assert.deepEqual(parsePageRange('', 10), { pages: null, error: null });
  assert.deepEqual(parsePageRange('1-3, 5, 2, 9-20', 10), {
    pages: [1, 2, 3, 5, 9, 10],
    error: null,
  });
  assert.ok(parsePageRange('0', 10).error);
  assert.ok(parsePageRange('7-3', 10).error);
  assert.ok(parsePageRange('15', 10).error);
  assert.ok(parsePageRange('abc', 10).error);
});

test('filterDocumentPagesByRange keeps only requested pages', () => {
  const doc = {
    pageCount: 4,
    pages: [
      { pageNumber: 1, text: 'one' },
      { pageNumber: 2, text: 'two' },
      { pageNumber: 3, text: 'three' },
      { pageNumber: 4, text: 'four' },
    ],
  };
  const filtered = filterDocumentPagesByRange(doc, [2, 4]);
  assert.deepEqual(
    filtered.pages.map((p) => p.pageNumber),
    [2, 4]
  );
  assert.equal(filterDocumentPagesByRange(doc, null).pages.length, 4);
});

test('formatPageRangeSummary compacts contiguous runs cleanly', () => {
  assert.equal(formatPageRangeSummary(null, 5), 'All 5 pages');
  assert.equal(formatPageRangeSummary([1, 2, 3, 5, 8, 9], 10), '6 pages (1–3, 5, 8–9)');
  assert.equal(formatPageRangeSummary([4], 10), '1 page (4)');
});

test('parseTagsInput deduplicates case-insensitively and caps count', () => {
  assert.deepEqual(
    parseTagsInput('Legal, risk, legal,  Deadline  , , '),
    ['Legal', 'risk', 'Deadline']
  );
  assert.equal(parseTagsInput('a,b,c,d,e,f,g,h,i,j').length, 8);
});
