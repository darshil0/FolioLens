/**
 * Canonical text normalization, verbatim substring verification, and prompt
 * boundary sanitization helpers shared by the browser and server.
 */

const LIGATURE_MAP: Record<string, string> = {
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'ft',
  '\uFB06': 'st',
  '\u0152': 'oe',
  '\u0153': 'oe',
  '\u00C6': 'ae',
  '\u00E6': 'ae',
};

const CHAR_FOLD_MAP: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u2032': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u201F': '"',
  '\u2033': '"',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
  '\u00A0': ' ',
  '\u2007': ' ',
  '\u202F': ' ',
  '\u2009': ' ',
  '\u200A': ' ',
};

const IGNORED_ZERO_WIDTH_RE = /[\u00AD\u200B\u200C\u200D\u2060\uFEFF]/;
const HYPHEN_CHAR_SET = new Set(['-', '\u2010', '\u2011', '\u00AD']);
const LETTER_RE = /[\p{L}]/u;

export interface NormalizedIndexMap {
  normalized: string;
  /** Original character index in the raw input for each char in `normalized`. */
  toOriginal: number[];
}

/**
 * Maps a single character into its canonical lowercase search form, expanding
 * common PDF ligatures and folding typographic quotes/dashes/non-breaking spaces.
 */
function foldChar(ch: string): string {
  if (IGNORED_ZERO_WIDTH_RE.test(ch)) return '';
  const lig = LIGATURE_MAP[ch];
  if (lig) return lig;
  const mapped = CHAR_FOLD_MAP[ch];
  if (mapped) return mapped;
  // Normalize individual character via NFKC only for non-ASCII chars for speed
  const code = ch.charCodeAt(0);
  if (code > 127) {
    const nfkc = ch.normalize('NFKC');
    let out = '';
    for (const c of nfkc) {
      if (IGNORED_ZERO_WIDTH_RE.test(c)) continue;
      out += LIGATURE_MAP[c] ?? CHAR_FOLD_MAP[c] ?? c.toLowerCase();
    }
    return out;
  }
  return ch.toLowerCase();
}

/**
 * Builds a canonically normalized, single-space-collapsed view of `text` with
 * an offset map back to the original string. Handles:
 * - Unicode NFKC & PDF ligatures (`fi`, `fl`, `ffi`, `ffl`, `ff`, `ae`, `oe`)
 * - Smart quotes, primes, and en/em/non-breaking dashes
 * - Soft hyphens and zero-width characters
 * - End-of-line hyphenation (`termina-\ntion` -> `termination`)
 * - Collapsed whitespace / line breaks
 */
export function buildCanonicalIndexMap(text: string): NormalizedIndexMap {
  const chars: string[] = [];
  const toOriginal: number[] = [];
  let lastWasSpace = true;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    // Drop soft hyphens and zero-width chars completely
    if (IGNORED_ZERO_WIDTH_RE.test(ch)) {
      i += 1;
      continue;
    }

    // Handle hyphenated line breaks inside words: "termina-\n  tion" -> "termination"
    if (HYPHEN_CHAR_SET.has(ch) && i > 0 && LETTER_RE.test(text[i - 1])) {
      let j = i + 1;
      let sawLineBreak = false;
      while (j < text.length && (text[j] === ' ' || text[j] === '\t' || text[j] === '\r' || text[j] === '\n')) {
        if (text[j] === '\n' || text[j] === '\r') sawLineBreak = true;
        j += 1;
      }
      if (sawLineBreak && j < text.length && LETTER_RE.test(text[j])) {
        i = j;
        continue;
      }
    }

    const folded = foldChar(ch);
    for (let k = 0; k < folded.length; k += 1) {
      const fc = folded[k];
      if (/\s/.test(fc)) {
        if (!lastWasSpace) {
          chars.push(' ');
          toOriginal.push(i);
          lastWasSpace = true;
        }
      } else {
        chars.push(fc);
        toOriginal.push(i);
        lastWasSpace = false;
      }
    }

    i += 1;
  }

  if (chars.length > 0 && chars[chars.length - 1] === ' ') {
    chars.pop();
    toOriginal.pop();
  }

  return { normalized: chars.join(''), toOriginal };
}

export function normalizeCanonical(text: string): string {
  if (!text) return '';
  return buildCanonicalIndexMap(text).normalized;
}

export interface VerbatimSpan {
  start: number;
  end: number;
  /** Exact substring extracted directly from the original page text. */
  text: string;
}

/**
 * Finds `candidate` verbatim inside `pageText` after canonical PDF text
 * normalization. Returns the original character span and exact source slice,
 * or `null` if the candidate is not an actual substring.
 */
export function findVerbatimSpan(pageText: string, candidate: string): VerbatimSpan | null {
  const normCandidate = normalizeCanonical(candidate);
  if (!pageText || normCandidate.length < 2) return null;

  const { normalized, toOriginal } = buildCanonicalIndexMap(pageText);
  if (!normalized) return null;

  const idx = normalized.indexOf(normCandidate);
  if (idx === -1) return null;

  const origStart = toOriginal[idx];
  const origEndIdx = toOriginal[idx + normCandidate.length - 1];
  if (origStart === undefined || origEndIdx === undefined) return null;

  // Guard against splitting a surrogate pair or trailing combining mark
  let end = origEndIdx + 1;
  while (end < pageText.length && IGNORED_ZERO_WIDTH_RE.test(pageText[end])) {
    end += 1;
  }

  if (end <= origStart) return null;
  return {
    start: origStart,
    end,
    text: pageText.slice(origStart, end),
  };
}

/**
 * Strips leading/trailing quotation marks or ellipsis that LLMs occasionally
 * wrap around otherwise-verbatim quotes.
 */
export function stripOuterQuoteArtifacts(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:\u2026|\.{3})\s*/, '')
    .replace(/\s*(?:\u2026|\.{3})$/, '')
    .replace(/^["'\u201C\u201D\u2018\u2019]+/, '')
    .replace(/["'\u201C\u201D\u2018\u2019]+$/, '')
    .trim();
}

export interface VerifiedQuoteResult {
  verified: boolean;
  pageNumber: number | null;
  /** Original verbatim text sliced from the PDF page when verified. */
  text: string;
  /** True when the quote was found on a different page than claimed. */
  pageRepaired: boolean;
}

/**
 * Verifies that `quote` appears verbatim in `claimedPage`, or — if absent from
 * `claimedPage` — checks other pages of the same document. Repairs `pageNumber`
 * only when the quote appears on a single unambiguous page.
 */
export function verifyQuoteAgainstPages(
  pages: Array<{ pageNumber: number; text: string }>,
  claimedPage: number | null,
  quote: string
): VerifiedQuoteResult {
  const trimmed = quote.trim();
  if (!trimmed) {
    return { verified: false, pageNumber: null, text: '', pageRepaired: false };
  }

  const candidates = [trimmed];
  const stripped = stripOuterQuoteArtifacts(trimmed);
  if (stripped && stripped !== trimmed && stripped.length >= 6) {
    candidates.push(stripped);
  }

  // 1. Check the claimed page first (strict match)
  if (claimedPage !== null && claimedPage >= 1) {
    const claimed = pages.find((p) => p.pageNumber === claimedPage);
    if (claimed) {
      for (const cand of candidates) {
        const span = findVerbatimSpan(claimed.text, cand);
        if (span) {
          return {
            verified: true,
            pageNumber: claimed.pageNumber,
            text: span.text.trim(),
            pageRepaired: false,
          };
        }
      }
    }
  }

  // 2. Fall back to checking whether the verbatim quote uniquely lives on another page
  const matchesOnOtherPages: Array<{ pageNumber: number; text: string }> = [];
  for (const page of pages) {
    if (page.pageNumber === claimedPage) continue;
    for (const cand of candidates) {
      const span = findVerbatimSpan(page.text, cand);
      if (span) {
        matchesOnOtherPages.push({ pageNumber: page.pageNumber, text: span.text.trim() });
        break;
      }
    }
    if (matchesOnOtherPages.length > 1) break;
  }

  if (matchesOnOtherPages.length === 1) {
    return {
      verified: true,
      pageNumber: matchesOnOtherPages[0].pageNumber,
      text: matchesOnOtherPages[0].text,
      pageRepaired: true,
    };
  }

  return { verified: false, pageNumber: null, text: '', pageRepaired: false };
}

/**
 * Sanitizes untrusted attribute values (document IDs, filenames) before
 * placing them inside XML-like prompt delimiters.
 */
export function sanitizePromptAttr(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/[<>"'`=\\|]+/g, ' ')
    .replace(/(?:===|---)+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Escapes any accidental occurrence of the randomized delimiter tag inside
 * untrusted PDF text so a document cannot close its own data boundary.
 */
export function neutralizeDelimiterTag(text: string, tagName: string): string {
  if (!text || !tagName) return text;
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(escaped, 'gi'), (m) => m.split('').join('\u200B'));
}

const CJK_OR_WIDE_RE = /[\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/;
const SYMBOL_OR_PUNCT_RE = /[0-9`~!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;

/**
 * Estimates model token count conservatively from raw text.
 * Accounts for dense scripts (CJK/Hangul/Kana) and numeric/tabular punctuation
 * which consume significantly more tokens per character than English prose.
 */
export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  let score = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch <= ' ' && (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r')) {
      score += 0.12;
    } else if (CJK_OR_WIDE_RE.test(ch)) {
      score += 1.1;
    } else if (ch.charCodeAt(0) > 127) {
      score += 0.55;
    } else if (SYMBOL_OR_PUNCT_RE.test(ch)) {
      score += 0.45;
    } else {
      score += 0.28;
    }
  }
  return Math.max(1, Math.ceil(score));
}

