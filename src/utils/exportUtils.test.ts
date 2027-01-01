import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBookmarksPrintHtml,
  buildSummaryPrintHtml,
  escapeHtml,
  formatBookmarksAsMarkdown,
  formatComparisonAsMarkdown,
  formatSearchResultsAsMarkdown,
  formatSummaryAsMarkdown,
  slugifyFilename,
} from './exportUtils.ts';
import { parseAnswerSegments, remapAnswerCitations } from './searchUtils.ts';

test('remapAnswerCitations remaps sorted citation numbers, strips invalid refs, and deduplicates clusters', () => {
  const map = new Map<number, number>([
    [1, 2],
    [3, 1],
    [4, 1],
  ]);
  const remapped = remapAnswerCitations(
    'Data is deleted in 30 days [3][4] and encrypted with AES-256 [1, 2].',
    map
  );
  assert.equal(remapped, 'Data is deleted in 30 days [1] and encrypted with AES-256 [2].');
  assert.equal(remapAnswerCitations('No valid cite [9].', map), 'No valid cite.');
});

test('parseAnswerSegments splits plain text and bracketed citations cleanly', () => {
  const segs = parseAnswerSegments('Retention is 30 days [1] and backups purge in 90 [2].');
  assert.deepEqual(segs, [
    { type: 'text', value: 'Retention is 30 days ' },
    { type: 'citation', index: 1 },
    { type: 'text', value: ' and backups purge in 90 ' },
    { type: 'citation', index: 2 },
    { type: 'text', value: '.' },
  ]);
});

test('formatSummaryAsMarkdown and buildSummaryPrintHtml escape unsafe HTML', () => {
  const summary = {
    documentId: 'doc-1',
    documentName: 'Acme <Policy>.pdf',
    overview: 'Covers data & retention.',
    keyTakeaways: [{ text: 'Purged in 30 days.', pageNumber: 3 }],
    keyFiguresAndDates: [],
    actionItemsAndRisks: [{ text: 'Notify <script>alert(1)</script>', pageNumber: null }],
    pagesAnalyzed: 5,
    totalPages: 5,
    truncated: false,
    generatedAt: Date.UTC(2026, 11, 29),
    model: 'gemini-helium',
  };

  const md = formatSummaryAsMarkdown(summary);
  assert.match(md, /# Executive Summary: Acme \\<Policy\\>\.pdf/);
  assert.match(md, /\\<script\\>alert\(1\)\\<\\\/script\\>|\\<script\\>alert\(1\)\\<\/script\\>/);
  assert.match(md, /\*\(p\. 3\)\*/);

  const html = buildSummaryPrintHtml(summary);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.equal(escapeHtml('<b>"x"&\'y\'</b>'), '&lt;b&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/b&gt;');
});

test('formatBookmarksAsMarkdown and slugifyFilename work reliably', () => {
  const bm = [
    {
      id: 'bm-1',
      query: 'breach deadline',
      savedAt: Date.now(),
      note: 'Check with counsel',
      tags: ['Legal', 'SLA'],
      match: {
        id: 'm1',
        fileId: 'd1',
        fileName: 'Security_Policy.pdf',
        pageNumber: 4,
        relevanceScore: 95,
        snippet: 'Notify within 72 hours.',
        matchedPhrase: 'within 72 hours',
        reason: 'States the breach notification SLA.',
      },
    },
  ];
  const md = formatBookmarksAsMarkdown(bm);
  assert.match(md, /Security\\_Policy\.pdf \(p\. 4\)/);
  assert.match(md, /> Notify within 72 hours\./);
  assert.match(md, /\*\*Tags:\*\* Legal, SLA/);
  assert.ok(buildBookmarksPrintHtml(bm).includes('Legal, SLA'));
  assert.equal(slugifyFilename('Acme Security Policy 2026.PDF'), 'acme-security-policy-2026');
});

test('formatSearchResultsAsMarkdown and formatComparisonAsMarkdown include direct answer and diffs', () => {
  const searchMd = formatSearchResultsAsMarkdown('retention', 'Retained for 30 days [1].', [
    {
      id: 'm1',
      fileId: 'd1',
      fileName: 'Policy.pdf',
      pageNumber: 2,
      relevanceScore: 92,
      snippet: 'Data is retained for 30 days.',
      matchedPhrase: 'retained for 30 days',
      reason: 'States retention period.',
    },
  ]);
  assert.match(searchMd, /## Direct Answer/);
  assert.match(searchMd, /Retained for 30 days \[1\]\./);
  assert.match(searchMd, /### \[1\] Policy\.pdf \(p\. 2\)/);

  const compMd = formatComparisonAsMarkdown({
    leftDocumentId: 'l1',
    leftDocumentName: 'A.pdf',
    rightDocumentId: 'r1',
    rightDocumentName: 'B.pdf',
    focusQuery: 'SLA',
    overview: 'One major conflict found.',
    findings: [
      {
        id: 'f1',
        topic: 'Notification window',
        severity: 'conflict',
        explanation: 'A uses 24 hours; B uses 72 hours.',
        leftQuote: '# Injected heading\nNotify in 24 hours.',
        leftPage: 2,
        rightQuote: 'Notify in 72 hours.',
        rightPage: 4,
      },
    ],
    missingFromLeft: ['Subprocessor list'],
    missingFromRight: [],
    leftPagesAnalyzed: 3,
    leftTotalPages: 3,
    rightPagesAnalyzed: 4,
    rightTotalPages: 4,
    truncated: false,
    generatedAt: Date.UTC(2027, 0, 1),
    model: 'gemini-helium',
  });
  assert.match(compMd, /\[CONFLICT\] Notification window/);
  assert.match(compMd, /Missing from A\.pdf/);
  assert.match(compMd, /> \\# Injected heading/);
});
