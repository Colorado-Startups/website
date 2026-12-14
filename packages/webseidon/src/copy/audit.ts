// SPDX-License-Identifier: Apache-2.0
// Deterministic copy auditing for Webseidon: catches AI tells, dashes, bloat, and overshooting budgets.

import type { CopyAuditIssue, CopyAuditReport, CopyRole } from "./types.ts";

export interface RoleLimit {
  readonly maxWords: number;
  readonly maxChars?: number;
}

export const ROLE_LIMITS: Readonly<Record<CopyRole, RoleLimit>> = {
  hero: { maxWords: 10 },
  subhead: { maxWords: 22 },
  cta: { maxWords: 4 },
  card: { maxWords: 25 },
  caption: { maxWords: 18 },
  section: { maxWords: 80 },
  meta: { maxWords: 28, maxChars: 160 },
};

export const AI_TELL_PHRASES: readonly string[] = [
  "delve",
  "tapestry",
  "leverage",
  "synergy",
  "unlock",
  "elevate",
  "seamless",
  "seamlessly",
  "cutting-edge",
  "game-changing",
  "empower",
  "holistic",
  "robust",
  "next-gen",
  "supercharge",
  "revolutionize",
  "foster",
  "in today's fast-paced",
  "at its core",
  "it's worth noting",
  "it is worth noting",
  "furthermore",
  "moreover",
  "welcome to our",
  "discover how",
  "embark on",
  "reimagine",
  "transformative",
  "unparalleled",
  "testament to",
  "beacon of",
  "landscape of",
];

export const WORDY_PHRASES: readonly { readonly phrase: string; readonly replacement: string }[] = [
  { phrase: "in order to", replacement: "to" },
  { phrase: "utilize", replacement: "use" },
  { phrase: "a wide variety of", replacement: "many" },
  { phrase: "due to the fact that", replacement: "because" },
  { phrase: "at this point in time", replacement: "now" },
  { phrase: "for the purpose of", replacement: "for" },
  { phrase: "with regard to", replacement: "about" },
  { phrase: "is able to", replacement: "can" },
  { phrase: "in the event that", replacement: "if" },
  { phrase: "on a daily basis", replacement: "daily" },
];

const EM_DASH_RE = /\u2014/;
const SPACED_EN_DASH_RE = / \u2013 /;
const PASSIVE_CHAIN_RE = /\b(?:is|are|was|were|be|been|being)\s+[a-z]+ed\s+by\b/gi;
const RULE_OF_THREE_LIST_RE = /\b([a-z]{3,}),\s+([a-z]{3,}),\s+and\s+([a-z]{3,})\b/gi;

export function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const URL_TOKEN_PREFIX = "__WS_URL_";

export function maskUrls(text: string): { masked: string; restore: (input: string) => string } {
  const urls: string[] = [];
  const masked = text.replace(/https?:\/\/[^\s<>"`)\u2013\u2014]+/gi, (rawUrl) => {
    let end = rawUrl.length;
    while (end > 0 && ".,;:!?'".includes(rawUrl[end - 1]!)) end -= 1;
    const cleaned = rawUrl.slice(0, end);
    if (!cleaned) return rawUrl;
    const suffix = rawUrl.slice(cleaned.length);
    const token = `${URL_TOKEN_PREFIX}${urls.length}__`;
    urls.push(cleaned);
    return `${token}${suffix}`;
  });
  return {
    masked,
    restore: (input: string) => input.replace(/__WS_URL_(\d+)__/g, (_m, idx) => urls[Number(idx)] ?? ""),
  };
}

function scoreAuditIssues(issues: readonly CopyAuditIssue[]): number {
  let penalty = 0;
  for (const issue of issues) {
    penalty += issue.severity === "error" ? 18 : 6;
  }
  return Math.max(0, Math.min(100, 100 - penalty));
}

function splitWords(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function splitSentences(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  return cleaned
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => splitWords(s).length > 0);
}

function findWholePhrase(text: string, phrase: string): string | null {
  const rx = new RegExp(`\\b${escapeRegex(phrase)}\\b`, "i");
  const m = text.match(rx);
  return m ? m[0] : null;
}

/** Audits plain text copy against clarity, conciseness, dash, and AI-tell rules. */
export function auditCopy(text: string, role: CopyRole = "section"): CopyAuditReport {
  const normalized = text.trim();
  const issues: CopyAuditIssue[] = [];

  if (!normalized) {
    issues.push({ rule: "empty", severity: "error", message: "Copy cannot be empty." });
    return {
      role,
      words: 0,
      chars: 0,
      sentences: 0,
      avgSentenceWords: 0,
      maxSentenceWords: 0,
      humanScore: 0,
      passed: false,
      issues,
    };
  }

  const words = splitWords(normalized);
  const wordCount = words.length;
  const charCount = normalized.length;
  const sentences = splitSentences(normalized);
  const sentenceLengths = sentences.map((s) => splitWords(s).length);
  const maxSentenceWords = sentenceLengths.length > 0 ? Math.max(...sentenceLengths) : wordCount;
  const avgSentenceWords =
    sentenceLengths.length > 0
      ? Number((sentenceLengths.reduce((sum, n) => sum + n, 0) / sentenceLengths.length).toFixed(1))
      : wordCount;

  if (EM_DASH_RE.test(normalized)) {
    issues.push({ rule: "em-dash", severity: "error", message: "Remove em dashes; use a period, comma, or colon." });
  }
  if (SPACED_EN_DASH_RE.test(normalized)) {
    issues.push({
      rule: "spaced-en-dash",
      severity: "error",
      message: "Remove spaced en dashes; use a colon or separate sentence.",
    });
  }

  const { masked } = maskUrls(normalized);

  const seenTells = new Set<string>();
  for (const tell of AI_TELL_PHRASES) {
    const hit = findWholePhrase(masked, tell);
    if (hit && !seenTells.has(tell)) {
      seenTells.add(tell);
      issues.push({
        rule: "ai-tell",
        severity: "error",
        match: hit,
        message: `Replace AI/corporate phrase "${hit}" with plain specific words.`,
      });
    }
  }

  for (const item of WORDY_PHRASES) {
    const hit = findWholePhrase(masked, item.phrase);
    if (hit) {
      issues.push({
        rule: "wordy-phrase",
        severity: "warn",
        match: hit,
        message: `Shorten "${hit}" to "${item.replacement}".`,
      });
    }
  }

  if (maxSentenceWords > 30) {
    issues.push({
      rule: "sentence-length",
      severity: "error",
      message: `Longest sentence has ${maxSentenceWords} words (limit 30). Split into shorter sentences.`,
    });
  }
  if (avgSentenceWords > 22 && sentences.length > 1) {
    issues.push({
      rule: "avg-sentence-length",
      severity: "warn",
      message: `Average sentence length is ${avgSentenceWords} words; aim for under 20.`,
    });
  }

  const limit = ROLE_LIMITS[role];
  if (wordCount > limit.maxWords) {
    issues.push({
      rule: "role-word-budget",
      severity: "error",
      message: `${role} copy has ${wordCount} words (max ${limit.maxWords}).`,
    });
  }
  if (limit.maxChars !== undefined && charCount > limit.maxChars) {
    issues.push({
      rule: "role-char-budget",
      severity: "error",
      message: `${role} copy has ${charCount} chars (max ${limit.maxChars}).`,
    });
  }

  const passiveMatches = normalized.match(PASSIVE_CHAIN_RE);
  if (passiveMatches && passiveMatches.length > 0) {
    issues.push({
      rule: "passive-voice",
      severity: "warn",
      match: passiveMatches[0],
      message: `Prefer active verbs over passive phrasing ("${passiveMatches[0]}").`,
    });
  }

  const trioMatches = normalized.match(RULE_OF_THREE_LIST_RE);
  if (trioMatches && trioMatches.length >= 2) {
    issues.push({
      rule: "rule-of-three",
      severity: "warn",
      message: "Avoid repeated adjective/noun triads; keep one concrete detail per point.",
    });
  }

  const humanScore = scoreAuditIssues(issues);
  const hasErrors = issues.some((i) => i.severity === "error");

  return {
    role,
    words: wordCount,
    chars: charCount,
    sentences: sentences.length,
    avgSentenceWords,
    maxSentenceWords,
    humanScore,
    passed: !hasErrors,
    issues,
  };
}

function decodeBasicEntities(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&#39;", "'")
    .replace(/&#x0*27;/gi, "'")
    .replaceAll("&rsquo;", "'")
    .replaceAll("&lsquo;", "'")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&mdash;", "\u2014")
    .replace(/&#0*8212;/g, "\u2014")
    .replace(/&#x0*2014;/gi, "\u2014")
    .replaceAll("&ndash;", "\u2013")
    .replace(/&#0*8211;/g, "\u2013")
    .replace(/&#x0*2013;/gi, "\u2013")
    .replaceAll("&amp;", "&");
}

const NON_VISIBLE_OPEN_RX = /^<(title|script|style|noscript|template|code|pre|svg)(?=[\s/>])/i;

function stripNonVisibleHtml(html: string): string {
  let out = "";
  let pos = 0;
  while (pos < html.length) {
    const lt = html.indexOf("<", pos);
    if (lt === -1) {
      out += html.slice(pos);
      break;
    }
    out += html.slice(pos, lt);
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      out += " ";
      if (end === -1) break;
      pos = end + 3;
      continue;
    }
    const openMatch = NON_VISIBLE_OPEN_RX.exec(html.slice(lt, lt + 16));
    if (openMatch) {
      const tag = openMatch[1]!.toLowerCase();
      const gt = html.indexOf(">", lt + 1);
      out += " ";
      if (gt === -1) break;
      if (gt > lt && html[gt - 1] === "/" && tag !== "script" && tag !== "style") {
        pos = gt + 1;
        continue;
      }
      const closeRx = new RegExp(`</${tag}\\s*>`, "gi");
      closeRx.lastIndex = gt + 1;
      const closeMatch = closeRx.exec(html);
      if (!closeMatch) break;
      pos = closeMatch.index + closeMatch[0].length;
      continue;
    }
    out += "<";
    pos = lt + 1;
  }
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(out);
  return bodyMatch ? bodyMatch[1] : out;
}

const CTA_ATTR_RX =
  /(?:^|\s)(?:class\s*=\s*(?:"[^"]*\b(?:cta|btn|button)\b[^"]*"|'[^']*\b(?:cta|btn|button)\b[^']*'|\b(?:cta|btn|button)\b)|role\s*=\s*(?:"button"|'button'|\bbutton\b))/i;

function stripSimpleTags(rawInner: string): string {
  let out = "";
  let pos = 0;
  while (pos < rawInner.length) {
    const lt = rawInner.indexOf("<", pos);
    if (lt === -1) {
      out += rawInner.slice(pos);
      break;
    }
    out += rawInner.slice(pos, lt);
    const gt = rawInner.indexOf(">", lt + 1);
    if (gt === -1) {
      out += " ";
      break;
    }
    out += " ";
    pos = gt + 1;
  }
  return out;
}

function cleanInnerHtml(rawInner: string): string {
  return decodeBasicEntities(stripSimpleTags(rawInner))
    .replace(/\s+/g, " ")
    .trim();
}

function consumeElements(
  html: string,
  rx: RegExp,
  role: CopyRole,
  blocks: Array<{ readonly role: CopyRole; readonly text: string; readonly countTotals?: boolean }>,
  filter?: (attrs: string) => boolean,
  onInnerCta?: (innerHtml: string) => void,
): string {
  return html.replace(rx, (full, attrs: string, inner: string) => {
    if (filter && !filter(attrs)) return full;
    if (onInnerCta) onInnerCta(inner);
    const text = cleanInnerHtml(inner);
    if (text) blocks.push({ role, text, countTotals: true });
    return " ";
  });
}

/** Audits visible rendered HTML blocks (headings, paragraphs, lists, captions, CTAs, and leftover copy). */
export function auditHtmlCopy(html: string): CopyAuditReport {
  let remaining = stripNonVisibleHtml(html);
  const blocks: Array<{ readonly role: CopyRole; readonly text: string; readonly countTotals?: boolean }> = [];

  const auditNestedCtas = (innerHtml: string) => {
    let match: RegExpExecArray | null;
    const anchorRx = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    while ((match = anchorRx.exec(innerHtml)) !== null) {
      if (!CTA_ATTR_RX.test(match[1])) continue;
      const text = cleanInnerHtml(match[2]);
      if (text) blocks.push({ role: "cta", text, countTotals: false });
    }
    const btnRx = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
    while ((match = btnRx.exec(innerHtml)) !== null) {
      const text = cleanInnerHtml(match[2]);
      if (text) blocks.push({ role: "cta", text, countTotals: false });
    }
  };

  const containerRoles: ReadonlyArray<readonly [string, CopyRole]> = [
    ["figcaption", "caption"],
    ["li", "card"],
    ["h1", "hero"],
    ["h2", "subhead"],
    ["h3", "subhead"],
    ["h4", "subhead"],
    ["h5", "subhead"],
    ["h6", "subhead"],
    ["p", "section"],
  ];
  for (const [tag, role] of containerRoles) {
    const rx = new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, "gi");
    remaining = consumeElements(remaining, rx, role, blocks, undefined, auditNestedCtas);
  }

  remaining = consumeElements(remaining, /<a\b([^>]*)>([\s\S]*?)<\/a>/gi, "cta", blocks, (attrs) =>
    CTA_ATTR_RX.test(attrs),
  );
  remaining = consumeElements(remaining, /<button\b([^>]*)>([\s\S]*?)<\/button>/gi, "cta", blocks);

  const leftoverChunks = remaining
    .split(/<\/?(?:div|section|article|aside|header|footer|nav|main|label|td|th|dt|dd|option|br|hr)\b[^>]*>/gi)
    .map((chunk) => cleanInnerHtml(chunk))
    .filter(Boolean);
  for (const text of leftoverChunks) {
    blocks.push({ role: "section", text, countTotals: true });
  }

  if (blocks.length === 0) {
    return auditCopy("", "section");
  }

  const issues: CopyAuditIssue[] = [];

  let totalWords = 0;
  let totalChars = 0;
  let totalSentences = 0;
  let maxSentenceWords = 0;

  for (const block of blocks) {
    const report = auditCopy(block.text, block.role);
    if (block.countTotals !== false) {
      totalWords += report.words;
      totalChars += report.chars;
      totalSentences += report.sentences;
      if (report.maxSentenceWords > maxSentenceWords) maxSentenceWords = report.maxSentenceWords;
    }
    for (const issue of report.issues) {
      issues.push(issue);
    }
  }

  const dedupedIssues: CopyAuditIssue[] = [];
  const seenKeys = new Set<string>();
  for (const issue of issues) {
    const key = `${issue.rule}:${issue.match ?? issue.message}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      dedupedIssues.push(issue);
    }
  }

  const avgSentenceWords = totalSentences > 0 ? Number((totalWords / totalSentences).toFixed(1)) : 0;
  const humanScore = scoreAuditIssues(dedupedIssues);

  return {
    role: "section",
    words: totalWords,
    chars: totalChars,
    sentences: totalSentences,
    avgSentenceWords,
    maxSentenceWords,
    humanScore,
    passed: !dedupedIssues.some((i) => i.severity === "error"),
    issues: dedupedIssues,
  };
}
