import type {
  BookmarkedPassage,
  DocumentComparisonDiff,
  DocumentSummary,
  SearchMatch,
  SummaryItem,
} from '../types';

/**
 * Escapes untrusted PDF filenames, quotes, snippets, or user notes so they
 * cannot inject Markdown headings, links, inline HTML, tables, or code spans.
 */
export function escapeMarkdownInline(value: string): string {
  return value
    .replace(/\r?\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/([`*_[\]<>|~])/g, '\\$1')
    .trim();
}

function formatMarkdownBlockquote(value: string): string {
  const safeLines = value
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/\\/g, '\\\\')
        .replace(/([`*_[\]<>|~])/g, '\\$1')
        .replace(/^#+\s/, (m) => `\\${m}`)
    );
  return safeLines.map((line) => `> ${line}`).join('\n');
}

function formatSummaryItemsMarkdown(heading: string, items: SummaryItem[]): string[] {
  if (items.length === 0) return [];
  const lines = ['', `## ${heading}`, ''];
  for (const item of items) {
    const cite = item.pageNumber ? ` *(p. ${item.pageNumber})*` : '';
    lines.push(`- ${escapeMarkdownInline(item.text)}${cite}`);
  }
  return lines;
}

export function formatSummaryAsMarkdown(summary: DocumentSummary): string {
  const dateStr = new Date(summary.generatedAt).toISOString().slice(0, 10);
  const lines = [
    `# Executive Summary: ${escapeMarkdownInline(summary.documentName)}`,
    '',
    `- **Pages analyzed:** ${summary.pagesAnalyzed} of ${summary.totalPages}`,
    `- **Generated:** ${dateStr}`,
  ];
  if (summary.truncated) {
    lines.push('- **Note:** Representative pages sampled across the document to fit prompt limits.');
  }
  lines.push(
    '',
    '## Overview',
    '',
    escapeMarkdownInline(summary.overview),
    ...formatSummaryItemsMarkdown('Key Takeaways', summary.keyTakeaways),
    ...formatSummaryItemsMarkdown('Key Dates, Limits & Figures', summary.keyFiguresAndDates),
    ...formatSummaryItemsMarkdown('Obligations, Risks & Action Items', summary.actionItemsAndRisks),
    ''
  );
  return lines.join('\n');
}

export function formatBookmarksAsMarkdown(
  bookmarks: BookmarkedPassage[],
  title = 'FolioLens Saved Passages'
): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const lines = [
    `# ${escapeMarkdownInline(title)}`,
    '',
    `*Exported ${dateStr} · ${bookmarks.length} saved ${bookmarks.length === 1 ? 'passage' : 'passages'}*`,
    '',
  ];

  bookmarks.forEach((bm, idx) => {
    lines.push(
      `## ${idx + 1}. ${escapeMarkdownInline(bm.match.fileName)} (p. ${bm.match.pageNumber})`,
      '',
      `**Relevance:** ${Math.round(bm.match.relevanceScore)}%  `,
      `**Question:** ${escapeMarkdownInline(bm.query || 'General review')}`,
      '',
      formatMarkdownBlockquote(bm.match.snippet),
      '',
      `**Why it matches:** ${escapeMarkdownInline(bm.match.reason)}`
    );
    if (bm.tags && bm.tags.length > 0) {
      lines.push('', `**Tags:** ${bm.tags.map(escapeMarkdownInline).join(', ')}`);
    }
    if (bm.note && bm.note.trim()) {
      lines.push('', `**Note:** ${escapeMarkdownInline(bm.note.trim())}`);
    }
    lines.push('');
  });

  return lines.join('\n');
}

export function formatSearchResultsAsMarkdown(
  query: string,
  answer: string,
  matches: SearchMatch[]
): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const lines = [
    `# Search Results: ${escapeMarkdownInline(query || 'Document Search')}`,
    '',
    `*Exported ${dateStr} · ${matches.length} ${matches.length === 1 ? 'passage' : 'passages'}*`,
  ];

  if (answer.trim()) {
    // Keep genuine numeric citation markers [n] legible while escaping Markdown syntax.
    const safeAnswer = escapeMarkdownInline(answer.trim()).replace(
      /\\\[(\d+)\\\]/g,
      '[$1]'
    );
    lines.push('', '## Direct Answer', '', safeAnswer);
  }

  if (matches.length > 0) {
    lines.push('', '## Cited Passages', '');
    matches.forEach((m, idx) => {
      lines.push(
        `### [${idx + 1}] ${escapeMarkdownInline(m.fileName)} (p. ${m.pageNumber}) — ${Math.round(m.relevanceScore)}% match`,
        '',
        formatMarkdownBlockquote(m.snippet),
        '',
        `**Why it matches:** ${escapeMarkdownInline(m.reason)}`,
        ''
      );
    });
  }

  return `${lines.join('\n').trim()}\n`;
}

export function formatComparisonAsMarkdown(diff: DocumentComparisonDiff): string {
  const dateStr = new Date(diff.generatedAt).toISOString().slice(0, 10);
  const leftName = escapeMarkdownInline(diff.leftDocumentName);
  const rightName = escapeMarkdownInline(diff.rightDocumentName);
  const lines = [
    `# Document Comparison: ${leftName} vs. ${rightName}`,
    '',
    `- **Generated:** ${dateStr}`,
    `- **Left pages analyzed:** ${diff.leftPagesAnalyzed} of ${diff.leftTotalPages}`,
    `- **Right pages analyzed:** ${diff.rightPagesAnalyzed} of ${diff.rightTotalPages}`,
  ];
  if (diff.focusQuery.trim()) {
    lines.push(`- **Focus:** ${escapeMarkdownInline(diff.focusQuery.trim())}`);
  }
  if (diff.truncated) {
    lines.push('- **Note:** Representative pages sampled from one or both documents.');
  }

  lines.push('', '## Overview', '', escapeMarkdownInline(diff.overview));

  if (diff.findings.length > 0) {
    lines.push('', '## Clause Findings', '');
    for (const item of diff.findings) {
      const label =
        item.severity === 'conflict'
          ? 'CONFLICT'
          : item.severity === 'difference'
          ? 'DIFFERENCE'
          : 'ALIGNED';
      lines.push(
        `### [${label}] ${escapeMarkdownInline(item.topic)}`,
        '',
        escapeMarkdownInline(item.explanation),
        ''
      );
      if (item.leftQuote || item.leftPage) {
        lines.push(`**${leftName}${item.leftPage ? ` (p. ${item.leftPage})` : ''}:**`);
        if (item.leftQuote) {
          lines.push('', formatMarkdownBlockquote(item.leftQuote), '');
        } else {
          lines.push('Not stated.', '');
        }
      }
      if (item.rightQuote || item.rightPage) {
        lines.push(`**${rightName}${item.rightPage ? ` (p. ${item.rightPage})` : ''}:**`);
        if (item.rightQuote) {
          lines.push('', formatMarkdownBlockquote(item.rightQuote), '');
        } else {
          lines.push('Not stated.', '');
        }
      }
    }
  }

  if (diff.missingFromLeft.length > 0) {
    lines.push(`## Missing from ${leftName}`, '');
    for (const item of diff.missingFromLeft) lines.push(`- ${escapeMarkdownInline(item)}`);
    lines.push('');
  }

  if (diff.missingFromRight.length > 0) {
    lines.push(`## Missing from ${rightName}`, '');
    for (const item of diff.missingFromRight) lines.push(`- ${escapeMarkdownInline(item)}`);
    lines.push('');
  }

  return `${lines.join('\n').trim()}\n`;
}

export function formatResearchReportMarkdown(
  summaries: DocumentSummary[],
  bookmarks: BookmarkedPassage[]
): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const sections = [
    '# FolioLens Research Report',
    '',
    `*Generated ${dateStr} · ${summaries.length} ${summaries.length === 1 ? 'summary' : 'summaries'} · ${bookmarks.length} saved ${bookmarks.length === 1 ? 'passage' : 'passages'}*`,
  ];

  if (summaries.length > 0) {
    sections.push('', '---', '');
    for (const s of summaries) {
      sections.push(formatSummaryAsMarkdown(s).trim(), '');
    }
  }

  if (bookmarks.length > 0) {
    sections.push('---', '', formatBookmarksAsMarkdown(bookmarks, 'Saved Passages').trim(), '');
  }

  return `${sections.join('\n').trim()}\n`;
}

export function slugifyFilename(name: string): string {
  return name
    .replace(/\.pdf$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'document';
}

export function triggerTextDownload(content: string, filename: string, mimeType = 'text/markdown;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Opens a clean print-formatted view of a Markdown-equivalent HTML report via the
 * browser print dialog ("Save as PDF"), avoiding external PDF generation issues.
 */
export function openPrintReport(title: string, htmlBody: string): void {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';

  const srcdoc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
<title>${escapeHtml(title)}</title>
<style>
  @page { margin: 18mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; line-height: 1.55; max-width: 720px; margin: 0 auto; font-size: 13px; }
  h1 { font-size: 20px; margin: 0 0 6px; letter-spacing: -0.01em; }
  h2 { font-size: 14px; margin: 20px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #e2e8f0; color: #0f172a; }
  h3 { font-size: 13px; margin: 14px 0 4px; color: #1e3a8a; }
  p { margin: 6px 0; color: #334155; }
  ul { margin: 6px 0; padding-left: 18px; }
  li { margin: 4px 0; color: #334155; }
  blockquote { margin: 6px 0; padding: 6px 12px; border-left: 3px solid #94a3b8; background: #f8fafc; color: #0f172a; }
  .meta { font-size: 11px; color: #64748b; margin-bottom: 14px; }
  .cite { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: #1e40af; }
  .card { margin: 12px 0; padding-bottom: 10px; border-bottom: 1px solid #e2e8f0; break-inside: avoid; }
</style>
</head>
<body>${htmlBody}</body>
</html>`;

  const removeIframe = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      removeIframe();
      return;
    }
    const fallbackTimer = window.setTimeout(removeIframe, 60_000);
    win.addEventListener(
      'afterprint',
      () => {
        window.clearTimeout(fallbackTimer);
        window.setTimeout(removeIframe, 300);
      },
      { once: true }
    );
    try {
      win.focus();
      win.print();
    } catch {
      window.clearTimeout(fallbackTimer);
      removeIframe();
    }
  };

  iframe.srcdoc = srcdoc;
  document.body.appendChild(iframe);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildSummaryPrintHtml(summary: DocumentSummary): string {
  const dateStr = new Date(summary.generatedAt).toLocaleDateString();
  const renderList = (title: string, items: SummaryItem[]) => {
    if (items.length === 0) return '';
    const lis = items
      .map(
        (item) =>
          `<li>${escapeHtml(item.text)}${
            item.pageNumber ? ` <span class="cite">(p. ${item.pageNumber})</span>` : ''
          }</li>`
      )
      .join('');
    return `<h2>${escapeHtml(title)}</h2><ul>${lis}</ul>`;
  };

  return `
    <h1>${escapeHtml(summary.documentName)}</h1>
    <div class="meta">Executive summary · ${summary.pagesAnalyzed} of ${summary.totalPages} pages · ${escapeHtml(dateStr)}</div>
    ${summary.truncated ? '<p class="meta">Representative pages sampled across the document.</p>' : ''}
    <h2>Overview</h2>
    <p>${escapeHtml(summary.overview)}</p>
    ${renderList('Key Takeaways', summary.keyTakeaways)}
    ${renderList('Key Dates, Limits & Figures', summary.keyFiguresAndDates)}
    ${renderList('Obligations, Risks & Action Items', summary.actionItemsAndRisks)}
  `;
}

export function buildBookmarksPrintHtml(bookmarks: BookmarkedPassage[]): string {
  const dateStr = new Date().toLocaleDateString();
  const items = bookmarks
    .map(
      (bm, idx) => `
      <div class="card">
        <h3>${idx + 1}. ${escapeHtml(bm.match.fileName)} <span class="cite">p. ${bm.match.pageNumber} · ${Math.round(bm.match.relevanceScore)}%</span></h3>
        <div class="meta">Question: ${escapeHtml(bm.query || 'General review')}</div>
        <blockquote>${escapeHtml(bm.match.snippet)}</blockquote>
        <p><strong>Why it matches:</strong> ${escapeHtml(bm.match.reason)}</p>
        ${bm.tags && bm.tags.length > 0 ? `<p class="meta"><strong>Tags:</strong> ${escapeHtml(bm.tags.join(', '))}</p>` : ''}
        ${bm.note?.trim() ? `<p><strong>Note:</strong> ${escapeHtml(bm.note.trim())}</p>` : ''}
      </div>`
    )
    .join('');

  return `
    <h1>FolioLens Saved Passages</h1>
    <div class="meta">${bookmarks.length} saved ${bookmarks.length === 1 ? 'passage' : 'passages'} · Exported ${escapeHtml(dateStr)}</div>
    ${items}
  `;
}
