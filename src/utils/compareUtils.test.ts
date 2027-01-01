import assert from 'node:assert/strict';
import test from 'node:test';
import {
  comparisonToCsv,
  countTotalOccurrencesInDoc,
  findMatchingPagesForTerm,
  findSharedTermsBetweenMatches,
  partitionMatchesByDocs,
  selectPagesForComparison,
  validateComparisonDiffPayload,
} from './compareUtils.ts';
import type { PdfDocumentMeta, SearchMatch } from '../types.ts';

const SAMPLE_MATCHES: SearchMatch[] = [
  {
    id: 'm1',
    fileId: 'doc-a',
    fileName: 'Acme.pdf',
    pageNumber: 3,
    relevanceScore: 88,
    snippet: 'Customer data is retained for 30 days after termination.',
    matchedPhrase: 'retained for 30 days',
    reason: 'States the retention window.',
  },
  {
    id: 'm2',
    fileId: 'doc-b',
    fileName: 'Northwind.pdf',
    pageNumber: 4,
    relevanceScore: 91,
    snippet: 'Upon termination, data is permanently purged within 30 days.',
    matchedPhrase: 'permanently purged within 30 days',
    reason: 'Defines termination purge policy.',
  },
  {
    id: 'm3',
    fileId: 'doc-a',
    fileName: 'Acme.pdf',
    pageNumber: 1,
    relevanceScore: 95,
    snippet: 'All backups are encrypted with AES-256.',
    matchedPhrase: 'encrypted with AES-256',
    reason: 'Describes backup encryption.',
  },
  {
    id: 'm4',
    fileId: 'doc-c',
    fileName: 'Other.pdf',
    pageNumber: 2,
    relevanceScore: 70,
    snippet: 'Unrelated third document.',
    matchedPhrase: 'third document',
    reason: 'Should be excluded.',
  },
];

test('partitionMatchesByDocs groups and sorts matches for each selected document', () => {
  const { leftMatches, rightMatches } = partitionMatchesByDocs(SAMPLE_MATCHES, 'doc-a', 'doc-b');
  assert.deepEqual(
    leftMatches.map((m) => m.id),
    ['m3', 'm1']
  );
  assert.deepEqual(
    rightMatches.map((m) => m.id),
    ['m2']
  );
});

test('findSharedTermsBetweenMatches returns overlapping meaningful keywords', () => {
  const { leftMatches, rightMatches } = partitionMatchesByDocs(SAMPLE_MATCHES, 'doc-a', 'doc-b');
  const shared = findSharedTermsBetweenMatches(leftMatches, rightMatches);
  assert.ok(shared.includes('termination'));
  assert.ok(shared.includes('days'));
  assert.ok(!shared.includes('aes-256'));
});

test('findMatchingPagesForTerm matches phrases across line breaks with counts', () => {
  const doc: PdfDocumentMeta = {
    id: 'doc-a',
    name: 'Acme.pdf',
    sizeBytes: 1200,
    pageCount: 2,
    addedAt: 0,
    pages: [
      { pageNumber: 1, text: 'General overview page with no matches.' },
      {
        pageNumber: 2,
        text: 'Customer breach\nnotification must happen within 72 hours. Breach\nnotification is mandatory.',
      },
    ],
  };

  const hits = findMatchingPagesForTerm(doc, 'breach notification');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].pageNumber, 2);
  assert.equal(hits[0].count, 2);
  assert.match(hits[0].preview, /72 hours/);
});

test('comparisonToCsv outputs Left and Right sides safely with formula escaping', () => {
  const { leftMatches, rightMatches } = partitionMatchesByDocs(SAMPLE_MATCHES, 'doc-a', 'doc-b');
  const csv = comparisonToCsv('Acme.pdf', 'Northwind.pdf', leftMatches, rightMatches, '=SUM(A1)');
  assert.match(csv, /Side,Question,Document,Page/);
  assert.match(csv, /Left,'=SUM\(A1\),Acme\.pdf,1,95/);
  assert.match(csv, /Right,'=SUM\(A1\),Northwind\.pdf,4,91/);
});

test('countTotalOccurrencesInDoc counts all pages beyond the 8-page jump-strip cap', () => {
  const doc: PdfDocumentMeta = {
    id: 'long-doc',
    name: 'Long.pdf',
    sizeBytes: 5000,
    pageCount: 12,
    addedAt: 0,
    pages: Array.from({ length: 12 }, (_, i) => ({
      pageNumber: i + 1,
      text: 'SLA notice required.',
    })),
  };
  assert.equal(findMatchingPagesForTerm(doc, 'SLA notice', 8).length, 8);
  assert.equal(countTotalOccurrencesInDoc(doc, 'SLA notice'), 12);
});

test('selectPagesForComparison samples evenly and validateComparisonDiffPayload rejects out-of-range pages and verifies quotes verbatim', () => {
  const pages = Array.from({ length: 10 }, (_, i) => ({
    pageNumber: i + 1,
    text: `Page ${i + 1} `.repeat(80),
  }));
  const budget = selectPagesForComparison(pages, pages, 4000, 1000);
  assert.equal(budget.truncated, true);
  assert.ok(budget.leftPages.length < 10);
  assert.equal(budget.leftPages[0].pageNumber, 1);
  assert.equal(budget.leftPages[budget.leftPages.length - 1].pageNumber, 10);

  const clipped = selectPagesForComparison(
    [{ pageNumber: 1, text: 'x'.repeat(200) }],
    [{ pageNumber: 1, text: 'short' }],
    5000,
    50
  );
  assert.equal(clipped.truncated, true);

  const leftPages = [
    { pageNumber: 1, text: 'Both parties use AES-256 encryption.' },
    { pageNumber: 3, text: 'Breach notification is within 24 hours.' },
  ];
  const rightPages = [
    { pageNumber: 1, text: 'Both parties use AES-256 encryption.' },
    { pageNumber: 2, text: 'Breach notification is within 72 hours.' },
  ];

  const validated = validateComparisonDiffPayload(
    {
      overview: 'Two notification windows conflict.',
      findings: [
        {
          topic: 'Encryption',
          severity: 'aligned',
          explanation: 'Both use AES-256.',
          leftQuote: 'Both parties use AES-256 encryption.',
          leftPage: 1,
          rightQuote: 'Fabricated quote not present.',
          rightPage: 1,
        },
        {
          topic: 'Breach SLA',
          severity: 'conflict',
          explanation: '24h vs 72h.',
          leftQuote: 'Breach notification is within 24 hours.',
          leftPage: 99,
          rightQuote: '',
          rightPage: 0,
        },
        {
          topic: 'Liability',
          severity: 'difference',
          explanation: 'Unverified page ref.',
          leftQuote: '',
          leftPage: 99,
          rightQuote: '',
          rightPage: 4,
        },
      ],
      missingFromLeft: ['Subprocessor notice'],
      missingFromRight: [],
    },
    {
      leftDocumentId: 'l1',
      leftDocumentName: 'Left.pdf',
      leftPageCount: 5,
      leftPages,
      rightDocumentId: 'r1',
      rightDocumentName: 'Right.pdf',
      rightPageCount: 4,
      rightPages,
      focusQuery: 'retention',
      leftPagesAnalyzed: 2,
      leftTotalPages: 5,
      rightPagesAnalyzed: 2,
      rightTotalPages: 4,
      truncated: true,
      model: 'gemini-helium',
    }
  );
  assert.equal(validated.findings[0].severity, 'conflict');
  // Unique verbatim quote repaired from invalid 99 to page 3
  assert.equal(validated.findings[0].leftPage, 3);
  assert.equal(validated.findings[0].rightPage, null);
  // Difference with empty quote and out-of-range page stays null (not clamped to 5)
  assert.equal(validated.findings[1].leftPage, null);
  assert.equal(validated.findings[1].rightPage, null);
  // Fabricated rightQuote on aligned finding is cleared
  assert.equal(validated.findings[2].rightQuote, '');
  assert.equal(validated.findings[2].rightPage, null);
  assert.deepEqual(validated.missingFromLeft, ['Subprocessor notice']);
});
