import assert from 'node:assert/strict';
import test from 'node:test';
import {
  comparisonToCsv,
  findMatchingPagesForTerm,
  findSharedTermsBetweenMatches,
  partitionMatchesByDocs,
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
