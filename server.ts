import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  remapAnswerCitations,
  selectRelevantPagesForContext,
  validateSearchResponsePayload,
} from './src/utils/searchUtils.ts';
import {
  selectPagesForSummary,
  validateDocumentSummaryPayload,
} from './src/utils/summaryUtils.ts';
import {
  selectPagesForComparison,
  validateComparisonDiffPayload,
} from './src/utils/compareUtils.ts';
import type { CompareApiRequest, SearchApiRequest, SummarizeApiRequest } from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-helium';
const MAX_QUERY_LENGTH = 500;
const MAX_DOCUMENTS = 20;
const MAX_PAGES_PER_DOC = 2000;
const MAX_RESULTS_DEFAULT = 12;

function sanitizePromptAttr(value: string): string {
  return value.replace(/[\r\n"=]+/g, ' ').trim();
}

function getApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractErrorDetails(err: unknown): { status: number; message: string; raw: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  const numericStatus =
    typeof err === 'object' && err !== null && 'status' in err && Number.isFinite(Number((err as { status: unknown }).status))
      ? Number((err as { status: unknown }).status)
      : 500;

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('unauthenticated') ||
    numericStatus === 401
  ) {
    return { status: 401, message: 'API_KEY_INVALID', raw };
  }
  if (lower.includes('permission_denied') || numericStatus === 403) {
    return { status: 403, message: 'PERMISSION_DENIED', raw };
  }
  if (lower.includes('resource_exhausted') || numericStatus === 429) {
    return { status: 429, message: 'RESOURCE_EXHAUSTED', raw };
  }
  if (lower.includes('not_found') || numericStatus === 404) {
    return { status: 404, message: 'NOT_FOUND', raw };
  }
  return { status: numericStatus, message: raw, raw };
}

function isRetryable(status: number, raw: string): boolean {
  if (status === 500 || status === 502 || status === 503 || status === 504) return true;
  if (status === 429 && !raw.toLowerCase().includes('quota')) return true;
  return false;
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const details = extractErrorDetails(err);
      if (attempt >= maxRetries || !isRetryable(details.status, details.raw)) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      attempt += 1;
    }
  }
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    answer: {
      type: 'string',
      description:
        'A concise 2 to 4 sentence direct answer synthesized strictly from the passages below. Cite supporting passages inline using 1-based bracketed numbers like [1] or [2] that correspond to the order of items in matches. If no passages answer the question, state that clearly.',
    },
    matches: {
      type: 'array',
      description: 'Most relevant passages found across the provided PDF pages, ranked highest relevance first.',
      items: {
        type: 'object',
        properties: {
          fileId: { type: 'string', description: 'Exact id of the source document as provided in the prompt.' },
          fileName: { type: 'string', description: 'Exact file name of the source document.' },
          pageNumber: { type: 'integer', description: 'Exact 1-indexed page number where the passage appears.' },
          relevanceScore: {
            type: 'integer',
            description: 'Integer score from 0 to 100 estimating how directly this passage answers the question.',
          },
          matchedPhrase: {
            type: 'string',
            description: 'A short exact verbatim phrase (3 to 12 words) copied character-for-character from the page text to highlight in the PDF viewer.',
          },
          snippet: {
            type: 'string',
            description: 'A concise verbatim context snippet (1 to 3 sentences, max 420 characters) copied directly from that page.',
          },
          reason: {
            type: 'string',
            description: 'A clear, plain-English 1-sentence explanation of why this passage matches the question.',
          },
        },
        required: ['fileId', 'fileName', 'pageNumber', 'relevanceScore', 'matchedPhrase', 'snippet', 'reason'],
      },
    },
  },
  required: ['answer', 'matches'],
};

const SUMMARY_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    text: {
      type: 'string',
      description: 'A crisp, plain-English single sentence or bullet item grounded strictly in the document.',
    },
    pageNumber: {
      type: 'integer',
      description: 'Exact 1-indexed page number where this fact appears, or 0 if it applies broadly across the document.',
    },
  },
  required: ['text', 'pageNumber'],
};

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    overview: {
      type: 'string',
      description: 'A clear 2 to 4 sentence executive overview covering the document purpose, scope, and core conclusion.',
    },
    keyTakeaways: {
      type: 'array',
      description: 'Up to 6 most important findings, policies, or decisions from the document.',
      items: SUMMARY_ITEM_SCHEMA,
    },
    keyFiguresAndDates: {
      type: 'array',
      description: 'Up to 6 concrete dates, deadlines, dollar amounts, percentages, limits, or retention periods. Return empty array if none appear.',
      items: SUMMARY_ITEM_SCHEMA,
    },
    actionItemsAndRisks: {
      type: 'array',
      description: 'Up to 5 key obligations, risks, exclusions, renewal rules, or recommended follow-up actions. Return empty array if none appear.',
      items: SUMMARY_ITEM_SCHEMA,
    },
  },
  required: ['overview', 'keyTakeaways', 'keyFiguresAndDates', 'actionItemsAndRisks'],
};

const COMPARE_SCHEMA = {
  type: 'object',
  properties: {
    overview: {
      type: 'string',
      description: 'A crisp 2 to 4 sentence summary of how the two documents compare and where the biggest conflicts or differences lie.',
    },
    findings: {
      type: 'array',
      description: 'Up to 12 substantive clause comparisons ordered with conflicts first, then differences, then aligned clauses.',
      items: {
        type: 'object',
        properties: {
          topic: {
            type: 'string',
            description: 'Short clause or topic label (2 to 6 words), e.g. Data retention period.',
          },
          severity: {
            type: 'string',
            enum: ['conflict', 'difference', 'aligned'],
            description: 'conflict when clauses directly contradict; difference when terms vary materially or one narrows the other; aligned when both substantially agree.',
          },
          explanation: {
            type: 'string',
            description: 'Clear 1 to 2 sentence explanation of the conflict, difference, or alignment.',
          },
          leftQuote: {
            type: 'string',
            description: 'Short verbatim quote (1 to 2 sentences) from the left document, or empty string if absent.',
          },
          leftPage: {
            type: 'integer',
            description: 'Exact 1-indexed page number in the left document, or 0 if not present.',
          },
          rightQuote: {
            type: 'string',
            description: 'Short verbatim quote (1 to 2 sentences) from the right document, or empty string if absent.',
          },
          rightPage: {
            type: 'integer',
            description: 'Exact 1-indexed page number in the right document, or 0 if not present.',
          },
        },
        required: ['topic', 'severity', 'explanation', 'leftQuote', 'leftPage', 'rightQuote', 'rightPage'],
      },
    },
    missingFromLeft: {
      type: 'array',
      description: 'Up to 6 notable topics, protections, or clauses present in the right document but absent from the left document.',
      items: { type: 'string' },
    },
    missingFromRight: {
      type: 'array',
      description: 'Up to 6 notable topics, protections, or clauses present in the left document but absent from the right document.',
      items: { type: 'string' },
    },
  },
  required: ['overview', 'findings', 'missingFromLeft', 'missingFromRight'],
};

function parseJsonObject<T>(rawText: string): T {
  try {
    return JSON.parse(rawText) as T;
  } catch {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        return JSON.parse(jsonMatch[0]) as T;
      } catch {
        throw new Error('Model returned malformed JSON response.');
      }
    }
    throw new Error('Model returned non-JSON response.');
  }
}

function sendGeminiError(res: express.Response, err: unknown, fallbackMessage: string): void {
  const details = extractErrorDetails(err);
  if (details.message === 'API_KEY_INVALID' || details.message === 'PERMISSION_DENIED') {
    res.status(details.status).json({
      code: 'INVALID_API_KEY',
      error:
        'The Gemini API key could not be authorized. Please check your key in Settings > Secrets and try again.',
    });
    return;
  }
  if (details.message === 'RESOURCE_EXHAUSTED') {
    res.status(429).json({
      code: 'RATE_LIMITED',
      error:
        'Gemini API quota or rate limit reached. Wait a moment or check your billing quota in Settings > Secrets.',
    });
    return;
  }
  if (details.message === 'NOT_FOUND') {
    res.status(502).json({
      code: 'MODEL_ERROR',
      error: 'The configured Gemini model was not found. Please verify server model settings.',
    });
    return;
  }
  res.status(502).json({
    code: 'MODEL_ERROR',
    error: fallbackMessage,
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object') {
      const e = err as { type?: string; status?: number };
      if (e.type === 'entity.too.large' || e.status === 413) {
        res.status(413).json({
          code: 'PAYLOAD_TOO_LARGE',
          error: 'The uploaded PDF text is too large to send in one search request. Try searching fewer documents.',
        });
        return;
      }
      if (e.type === 'entity.parse.failed' || e.status === 400) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          error: 'Invalid JSON payload sent to the search endpoint.',
        });
        return;
      }
    }
    next(err);
  });

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      geminiConfigured: getApiKey() !== null,
      model: MODEL_NAME,
    });
  });

  app.post('/api/search', async (req, res) => {
    const apiKey = getApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error:
          'Gemini API key is not configured. Open Settings > Secrets to set GEMINI_API_KEY, then retry your question. You can still browse PDFs and use instant keyword highlight inside the viewer.',
      });
      return;
    }

    const body = req.body as Partial<SearchApiRequest> | undefined;
    const query = typeof body?.query === 'string' ? body.query.trim() : '';
    const documents = Array.isArray(body?.documents) ? body.documents : [];
    const parsedMax = Number(body?.maxResults);
    const maxResults = Math.max(
      1,
      Math.min(20, Number.isFinite(parsedMax) ? Math.round(parsedMax) : MAX_RESULTS_DEFAULT)
    );

    if (!query || query.length > MAX_QUERY_LENGTH) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: `Please enter a question between 1 and ${MAX_QUERY_LENGTH} characters.`,
      });
      return;
    }

    if (documents.length === 0 || documents.length > MAX_DOCUMENTS) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: `Please upload between 1 and ${MAX_DOCUMENTS} PDF documents before searching.`,
      });
      return;
    }

    const sanitizedDocs = documents
      .filter((doc) => doc && typeof doc.id === 'string' && typeof doc.name === 'string' && Array.isArray(doc.pages))
      .map((doc) => {
        const cleanPages = doc.pages
          .slice(0, MAX_PAGES_PER_DOC)
          .filter((p) => p && Number.isFinite(Number(p.pageNumber)) && typeof p.text === 'string')
          .map((p) => ({
            pageNumber: Math.max(1, Math.min(MAX_PAGES_PER_DOC, Math.round(Number(p.pageNumber)))),
            text: p.text,
          }));
        return {
          id: sanitizePromptAttr(doc.id.slice(0, 120)),
          name: sanitizePromptAttr(doc.name.slice(0, 200)),
          displayName: doc.name.slice(0, 200),
          pageCount: Math.max(
            1,
            Math.min(MAX_PAGES_PER_DOC, Math.round(Number(doc.pageCount) || cleanPages.length || 1))
          ),
          pages: cleanPages,
        };
      })
      .filter((doc) => doc.id.length > 0 && doc.name.length > 0);

    if (sanitizedDocs.length === 0 || sanitizedDocs.every((d) => d.pages.every((p) => !p.text.trim()))) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'No readable text was extracted from these PDFs. Try uploading a text-based PDF.',
      });
      return;
    }

    const context = selectRelevantPagesForContext(sanitizedDocs, query);
    const formattedDocs = context.documents
      .map((doc) => {
        const pageBlocks = doc.pages
          .filter((p) => p.text.trim().length > 0)
          .map((p) => `--- PAGE ${p.pageNumber} ---\n${p.text}`)
          .join('\n\n');
        return `=== DOCUMENT id="${doc.id}" name="${doc.name}" totalPages=${doc.pageCount} ===\n${pageBlocks}`;
      })
      .join('\n\n');

    const prompt = [
      `User question: ${query}`,
      `Return a concise direct answer (2 to 4 sentences) with inline bracketed citations like [1] or [2] referencing the matches array below (1-indexed), plus up to ${maxResults} distinct, most relevant passages found inside the documents below.`,
      'Include strong, moderate, and weaker partial matches when relevant so the user can filter by score, but assign honest calibrated relevanceScore integers (0-100):',
      '- 80 to 100: directly answers the question with specific facts, rules, or numbers.',
      '- 60 to 79: closely related context or partial answer.',
      '- 35 to 59: weaker or tangential supporting reference.',
      'Only cite passages that genuinely appear in the text below. Copy matchedPhrase and snippet verbatim from the exact page cited.',
      '',
      formattedDocs,
    ].join('\n');

    const systemInstruction =
      'You are a careful document research assistant. Your job is to synthesize a concise, accurate answer grounded strictly in uploaded PDF text using inline [1], [2] citations that match the 1-based order of your returned matches array. Never fabricate quotes, document names, or page numbers. Every matchedPhrase must be copied verbatim (character-for-character) from the referenced page so the PDF viewer can highlight it immediately.';

    try {
      const ai = createGeminiClient(apiKey);
      const interaction = await callWithRetry(() =>
        ai.interactions.create({
          model: MODEL_NAME,
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: RESPONSE_SCHEMA,
          },
          store: false,
        })
      );

      const rawText = interaction.output_text?.trim() || '{"answer":"","matches":[]}';
      const parsed = parseJsonObject<{ answer?: unknown; matches?: unknown[] }>(rawText);

      const rawMatches = Array.isArray(parsed.matches) ? parsed.matches : [];
      const allowedDocs = sanitizedDocs.map((d) => ({
        id: d.id,
        name: d.name,
        pageCount: d.pageCount,
      }));
      const displayNameById = new Map(sanitizedDocs.map((d) => [d.id, d.displayName]));

      // Track original 1-based index per validated match so citations stay exact after sorting
      const taggedMatches: Array<{ origIndex: number; match: ReturnType<typeof validateSearchResponsePayload>[number] }> = [];
      rawMatches.forEach((item, idx) => {
        const validated = validateSearchResponsePayload([item], allowedDocs);
        if (validated.length > 0) {
          const match = validated[0];
          taggedMatches.push({
            origIndex: idx + 1,
            match: {
              ...match,
              fileName: displayNameById.get(match.fileId) ?? match.fileName,
              id: `${match.fileId}-p${match.pageNumber}-${idx}-${match.relevanceScore}`,
            },
          });
        }
      });

      taggedMatches.sort((a, b) => b.match.relevanceScore - a.match.relevanceScore);
      const origToNew = new Map<number, number>();
      const sortedMatches = taggedMatches.map((entry, sortedIdx) => {
        origToNew.set(entry.origIndex, sortedIdx + 1);
        return entry.match;
      });

      const rawAnswer = typeof parsed.answer === 'string' ? parsed.answer.trim().slice(0, 1600) : '';
      const answer = remapAnswerCitations(rawAnswer, origToNew);

      res.json({
        query,
        answer,
        matches: sortedMatches,
        pagesAnalyzed: context.pagesAnalyzed,
        totalPages: context.totalPages,
        truncated: context.truncated,
        model: MODEL_NAME,
      });
    } catch (err) {
      sendGeminiError(res, err, 'Unable to analyze the PDFs right now. Please try again in a moment.');
    }
  });

  app.post('/api/summarize', async (req, res) => {
    const apiKey = getApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error:
          'Gemini API key is not configured. Open Settings > Secrets to set GEMINI_API_KEY, then retry generating the summary. You can still browse PDFs and use instant keyword highlight inside the viewer.',
      });
      return;
    }

    const body = req.body as Partial<SummarizeApiRequest> | undefined;
    const rawDoc = body?.document;
    if (!rawDoc || typeof rawDoc.id !== 'string' || typeof rawDoc.name !== 'string' || !Array.isArray(rawDoc.pages)) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'Please provide a valid PDF document to summarize.',
      });
      return;
    }

    const cleanPages = rawDoc.pages
      .slice(0, MAX_PAGES_PER_DOC)
      .filter((p) => p && Number.isFinite(Number(p.pageNumber)) && typeof p.text === 'string')
      .map((p) => ({
        pageNumber: Math.max(1, Math.min(MAX_PAGES_PER_DOC, Math.round(Number(p.pageNumber)))),
        text: p.text,
      }));

    const docId = sanitizePromptAttr(rawDoc.id.slice(0, 120));
    const docName = sanitizePromptAttr(rawDoc.name.slice(0, 200));
    const pageCount = Math.max(
      1,
      Math.min(MAX_PAGES_PER_DOC, Math.round(Number(rawDoc.pageCount) || cleanPages.length || 1))
    );

    if (!docId || !docName) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'Document metadata is incomplete or invalid.',
      });
      return;
    }

    if (cleanPages.every((p) => !p.text.trim())) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'No readable text was extracted from this PDF. Try uploading a text-based PDF.',
      });
      return;
    }

    const selected = selectPagesForSummary(cleanPages);
    const pageBlocks = selected.pages
      .map((p) => `--- PAGE ${p.pageNumber} ---\n${p.text}`)
      .join('\n\n');

    const prompt = [
      `Summarize the following PDF document for a busy reader who needs an accurate executive briefing.`,
      `=== DOCUMENT id="${docId}" name="${docName}" totalPages=${pageCount} ===`,
      selected.truncated
        ? `Note: Showing ${selected.pagesAnalyzed} representative pages out of ${pageCount} total pages.`
        : `Showing all ${selected.pagesAnalyzed} readable pages.`,
      '',
      pageBlocks,
    ].join('\n');

    const systemInstruction =
      'You are an executive document analyst. Produce a crisp, factual executive summary grounded strictly in the provided PDF text. Cite exact 1-indexed page numbers for specific bullets (or 0 if a point spans the entire document). Never invent facts, dates, amounts, or citations.';

    try {
      const ai = createGeminiClient(apiKey);
      const interaction = await callWithRetry(() =>
        ai.interactions.create({
          model: MODEL_NAME,
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: SUMMARY_SCHEMA,
          },
          store: false,
        })
      );

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = parseJsonObject<Record<string, unknown>>(rawText);

      const summary = validateDocumentSummaryPayload(parsed, {
        documentId: rawDoc.id.slice(0, 120),
        documentName: rawDoc.name.slice(0, 200),
        pageCount,
        pagesAnalyzed: selected.pagesAnalyzed,
        totalPages: Math.max(pageCount, selected.totalPages),
        truncated: selected.truncated,
        model: MODEL_NAME,
      });

      res.json({ summary });
    } catch (err) {
      sendGeminiError(res, err, 'Unable to generate the executive summary right now. Please try again in a moment.');
    }
  });

  app.post('/api/compare', async (req, res) => {
    const apiKey = getApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error:
          'Gemini API key is not configured. Open Settings > Secrets to set GEMINI_API_KEY, then retry conflict analysis. You can still compare PDFs side by side and run instant keyword highlights locally.',
      });
      return;
    }

    const body = req.body as Partial<CompareApiRequest> | undefined;
    const rawLeft = body?.leftDocument;
    const rawRight = body?.rightDocument;
    const focusQuery = typeof body?.focusQuery === 'string' ? body.focusQuery.trim().slice(0, MAX_QUERY_LENGTH) : '';

    const normalizeDoc = (rawDoc: CompareApiRequest['leftDocument'] | undefined) => {
      if (!rawDoc || typeof rawDoc.id !== 'string' || typeof rawDoc.name !== 'string' || !Array.isArray(rawDoc.pages)) {
        return null;
      }
      const cleanPages = rawDoc.pages
        .slice(0, MAX_PAGES_PER_DOC)
        .filter((p) => p && Number.isFinite(Number(p.pageNumber)) && typeof p.text === 'string')
        .map((p) => ({
          pageNumber: Math.max(1, Math.min(MAX_PAGES_PER_DOC, Math.round(Number(p.pageNumber)))),
          text: p.text,
        }));
      const id = sanitizePromptAttr(rawDoc.id.slice(0, 120));
      const promptName = sanitizePromptAttr(rawDoc.name.slice(0, 200));
      if (!id || !promptName) return null;
      const pageCount = Math.max(
        1,
        Math.min(MAX_PAGES_PER_DOC, Math.round(Number(rawDoc.pageCount) || cleanPages.length || 1))
      );
      return {
        rawId: rawDoc.id.slice(0, 120),
        displayName: rawDoc.name.slice(0, 200),
        id,
        promptName,
        pageCount,
        pages: cleanPages,
      };
    };

    const leftDoc = normalizeDoc(rawLeft);
    const rightDoc = normalizeDoc(rawRight);
    if (!leftDoc || !rightDoc) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'Please select two valid PDF documents to compare.',
      });
      return;
    }

    if (leftDoc.pages.every((p) => !p.text.trim()) || rightDoc.pages.every((p) => !p.text.trim())) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'Both selected PDFs must contain readable text. Run OCR on scanned pages first.',
      });
      return;
    }

    const budgeted = selectPagesForComparison(leftDoc.pages, rightDoc.pages);
    const leftBlock = budgeted.leftPages.map((p) => `--- LEFT PAGE ${p.pageNumber} ---\n${p.text}`).join('\n\n');
    const rightBlock = budgeted.rightPages.map((p) => `--- RIGHT PAGE ${p.pageNumber} ---\n${p.text}`).join('\n\n');

    const prompt = [
      'Compare the two PDF documents below and automatically identify key conflicting clauses, material differences, and aligned provisions.',
      focusQuery
        ? `Prioritize clauses and terms related to: ${focusQuery}`
        : 'Focus on the most substantive obligations, deadlines, thresholds, limits, scope definitions, risks, and exceptions.',
      budgeted.truncated
        ? 'Note: Representative pages were sampled from one or both documents to stay within prompt limits.'
        : 'All readable pages from the selected ranges are provided below.',
      '',
      `=== LEFT DOCUMENT id="${leftDoc.id}" name="${leftDoc.promptName}" totalPages=${leftDoc.pageCount} ===`,
      leftBlock,
      '',
      `=== RIGHT DOCUMENT id="${rightDoc.id}" name="${rightDoc.promptName}" totalPages=${rightDoc.pageCount} ===`,
      rightBlock,
    ].join('\n');

    const systemInstruction =
      'You are a meticulous document reviewer comparing two PDFs side by side. Flag direct contradictions as "conflict", meaningful variations as "difference", and substantially matching clauses as "aligned". Copy quotes verbatim from the provided pages and return exact 1-indexed page numbers (or 0 if absent from that document). Never fabricate clauses, numbers, or citations.';

    try {
      const ai = createGeminiClient(apiKey);
      const interaction = await callWithRetry(() =>
        ai.interactions.create({
          model: MODEL_NAME,
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: COMPARE_SCHEMA,
          },
          store: false,
        })
      );

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = parseJsonObject<Record<string, unknown>>(rawText);

      const comparison = validateComparisonDiffPayload(parsed, {
        leftDocumentId: leftDoc.rawId,
        leftDocumentName: leftDoc.displayName,
        leftPageCount: leftDoc.pageCount,
        rightDocumentId: rightDoc.rawId,
        rightDocumentName: rightDoc.displayName,
        rightPageCount: rightDoc.pageCount,
        focusQuery,
        leftPagesAnalyzed: budgeted.leftPagesAnalyzed,
        leftTotalPages: budgeted.leftTotalPages,
        rightPagesAnalyzed: budgeted.rightPagesAnalyzed,
        rightTotalPages: budgeted.rightTotalPages,
        truncated: budgeted.truncated,
        model: MODEL_NAME,
      });

      res.json({ comparison });
    } catch (err) {
      sendGeminiError(res, err, 'Unable to analyze clause differences right now. Please try again in a moment.');
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FolioLens server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
