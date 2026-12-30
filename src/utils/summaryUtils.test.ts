import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSummaryAsText,
  selectPagesForSummary,
  validateDocumentSummaryPayload,
} from './summaryUtils';

test('selectPagesForSummary includes all readable pages when within budget', () => {
  const pages = [
    { pageNumber: 1, text: 'Intro page content' },
    { pageNumber: 2, text: '   ' },
    { pageNumber: 3, text: 'Closing terms' },
  ];
  const selected = selectPagesForSummary(pages, 1000, 500);
  assert.equal(selected.truncated, false);
  assert.equal(selected.pagesAnalyzed, 2);
  assert.equal(selected.totalPages, 3);
  assert.deepEqual(
    selected.pages.map((p) => p.pageNumber),
    [1, 3]
  );
});

test('selectPagesForSummary keeps first and last pages when truncated', () => {
  const pages = Array.from({ length: 6 }, (_, i) => ({
    pageNumber: i + 1,
    text: `Page ${i + 1} `.repeat(40),
  }));
  const selected = selectPagesForSummary(pages, 700, 500);
  assert.equal(selected.truncated, true);
  assert.ok(selected.pages.some((p) => p.pageNumber === 1));
  assert.ok(selected.pages.some((p) => p.pageNumber === 6));
  assert.equal(selected.totalPages, 6);
});

test('validateDocumentSummaryPayload clamps page numbers and filters empty entries', () => {
  const summary = validateDocumentSummaryPayload(
    {
      overview: '  A concise policy summary.  ',
      keyTakeaways: [
        { text: 'Data encrypted with AES-256.', pageNumber: 2 },
        { text: 'Clamped page ref.', pageNumber: 99 },
        { text: '   ', pageNumber: 1 },
        'String fallback item',
      ],
      keyFiguresAndDates: [{ text: '72-hour breach notice.', pageNumber: 4 }],
      actionItemsAndRisks: [{ text: 'Review subprocessor list annually.', pageNumber: null }],
    },
    {
      documentId: 'doc-1',
      documentName: 'Policy.pdf',
      pageCount: 5,
      pagesAnalyzed: 5,
      totalPages: 5,
      truncated: false,
      model: 'gemini-helium',
    }
  );

  assert.equal(summary.overview, 'A concise policy summary.');
  assert.equal(summary.keyTakeaways.length, 3);
  assert.equal(summary.keyTakeaways[0].pageNumber, 2);
  assert.equal(summary.keyTakeaways[1].pageNumber, 5);
  assert.equal(summary.keyTakeaways[2].pageNumber, null);
  assert.equal(summary.keyFiguresAndDates[0].pageNumber, 4);
  assert.equal(summary.actionItemsAndRisks[0].pageNumber, null);
});

test('formatSummaryAsText outputs clean readable text with page references', () => {
  const text = formatSummaryAsText({
    documentId: 'doc-1',
    documentName: 'Policy.pdf',
    overview: 'Covers privacy and security commitments.',
    keyTakeaways: [{ text: 'AES-256 encryption at rest.', pageNumber: 2 }],
    keyFiguresAndDates: [{ text: '30 days deletion window.', pageNumber: 3 }],
    actionItemsAndRisks: [],
    pagesAnalyzed: 5,
    totalPages: 5,
    truncated: false,
    generatedAt: 1000,
    model: 'gemini-helium',
  });

  assert.ok(text.includes('Executive Summary: Policy.pdf'));
  assert.ok(text.includes('- AES-256 encryption at rest. (p. 2)'));
  assert.ok(text.includes('- 30 days deletion window. (p. 3)'));
  assert.ok(!text.includes('Obligations, Risks'));
});
