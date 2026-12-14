// SPDX-License-Identifier: Apache-2.0
// Deterministic copy tightener and structured brief builder that preserve every number and URL.

import {
  AI_TELL_PHRASES,
  ROLE_LIMITS,
  URL_TOKEN_PREFIX,
  WORDY_PHRASES,
  auditCopy,
  escapeRegex,
  maskUrls,
} from "./audit.ts";
import type { CopyBrief, CopyBriefInput, CopyRole, CopyTightenResult } from "./types.ts";

const THROAT_CLEARERS: readonly RegExp[] = [
  /^\s*in today's fast-paced(?:\s+(?:world|market|landscape|ecosystem|environment|era|industry|space|economy|sector|climate|age|scene)|(?:\s+(?!we\b|you\b|they\b|our\b|their\b|it\b|founders\b|startups\b|teams\b|companies\b|people\b|users\b)[a-z-]+){1,3}\s+(?:world|market|landscape|ecosystem|environment|era|industry|space|economy|sector|climate|age|scene))(?:\s+(?:of|for|in)(?:\s+[a-z-]+){1,3})?,\s+/i,
  /^\s*in today's fast-paced(?:\s+(?:world|market|landscape|ecosystem|environment|era|industry|space|economy|sector|climate|age|scene)|(?:\s+(?!we\b|you\b|they\b|our\b|their\b|it\b|founders\b|startups\b|teams\b|companies\b|people\b|users\b)[a-z-]+){1,3}\s+(?:world|market|landscape|ecosystem|environment|era|industry|space|economy|sector|climate|age|scene))\s+of(?:\s+(?!we\b|you\b|they\b|our\b|their\b|it\b|founders\b|startups\b|teams\b|companies\b|people\b|users\b)[a-z-]+){1,4}(?=\s+(?:we|you|they|our|their|it|founders|startups|teams|companies|people|users)\b)\s+/i,
  /^\s*in today's fast-paced(?:\s+(?:world|market|landscape|ecosystem|environment|era|industry|space|economy|sector|climate|age|scene)|(?:\s+(?!we\b|you\b|they\b|our\b|their\b|it\b|founders\b|startups\b|teams\b|companies\b|people\b|users\b)[a-z-]+){1,3}\s+(?:world|market|landscape|ecosystem|environment|era|industry|space|economy|sector|climate|age|scene))\s+/i,
  /^\s*in today's fast-paced(?:\s+(?!we\b|you\b|they\b|our\b|their\b|it\b|founders\b|startups\b|teams\b|companies\b|people\b|users\b)[a-z-]+){1,3},\s+/i,
  /^\s*in today's fast-paced\s+/i,
  /^\s*welcome to our\s+/i,
  /^\s*it(?:'s| is) worth noting that\s+/i,
  /^\s*at its core,?\s+/i,
  /^\s*moreover,?\s+/i,
  /^\s*furthermore,?\s+/i,
];

const SIMPLE_TELL_SWAPS: readonly { readonly rx: RegExp; readonly replacement: string; readonly label: string }[] = [
  { rx: /\butilize\b/gi, replacement: "use", label: "utilize -> use" },
  { rx: /\bleverage\b/gi, replacement: "use", label: "leverage -> use" },
  { rx: /\bempower\b/gi, replacement: "help", label: "empower -> help" },
  { rx: /\bdelve into\b/gi, replacement: "explore", label: "delve into -> explore" },
  { rx: /\bseamlessly\b/gi, replacement: "smoothly", label: "seamlessly -> smoothly" },
  { rx: /\bseamless\b/gi, replacement: "smooth", label: "seamless -> smooth" },
  { rx: /\belevate\b/gi, replacement: "improve", label: "elevate -> improve" },
  { rx: /\bunlock\b/gi, replacement: "open", label: "unlock -> open" },
  { rx: /\brobust\b/gi, replacement: "solid", label: "robust -> solid" },
  { rx: /\bfoster\b/gi, replacement: "build", label: "foster -> build" },
];

function extractNumericTokens(text: string): string[] {
  const matches = text.match(/[$#]?\d+(?:[.,]\d+)*(?:%|k|m|b|\+)?/gi);
  return matches ? [...new Set(matches)] : [];
}

function preserveCase(source: string, replacement: string): string {
  if (source.length > 0 && source[0] === source[0]?.toUpperCase() && source[0] !== source[0]?.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/** Tightens draft copy by removing dashes, throat-clearing openers, and filler phrases while keeping facts and URLs intact. */
export function tightenCopy(text: string, role: CopyRole = "section"): CopyTightenResult {
  const beforeAudit = auditCopy(text, role);
  const inputNumbers = extractNumericTokens(text);
  const changes: string[] = [];

  const { masked, restore } = maskUrls(text.trim());
  let current = masked;

  if (/\u2014/.test(current)) {
    current = current.replace(/\s*\u2014\s*/g, ", ");
    changes.push("Replaced em dashes with commas");
  }
  if (/ \u2013 /.test(current)) {
    current = current.replace(/ \u2013 /g, ": ");
    changes.push("Replaced spaced en dashes with colons");
  }

  for (const opener of THROAT_CLEARERS) {
    const next = current.replace(opener, "");
    if (next !== current) {
      current = next.startsWith(URL_TOKEN_PREFIX) ? next : next.charAt(0).toUpperCase() + next.slice(1);
      changes.push("Removed filler opener");
    }
  }

  for (const rule of WORDY_PHRASES) {
    const rx = new RegExp(`\\b${escapeRegex(rule.phrase)}\\b`, "gi");
    const next = current.replace(rx, (m) => preserveCase(m, rule.replacement));
    if (next !== current) {
      current = next;
      changes.push(`${rule.phrase} -> ${rule.replacement}`);
    }
  }

  for (const swap of SIMPLE_TELL_SWAPS) {
    const next = current.replace(swap.rx, (m) => preserveCase(m, swap.replacement));
    if (next !== current) {
      current = next;
      changes.push(swap.label);
    }
  }

  current = restore(
    current
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.;!?])/g, "$1"),
  ).trim();

  const afterNumberSet = new Set(extractNumericTokens(current));
  const preservedNumbers = inputNumbers.filter((n) => afterNumberSet.has(n));
  const afterAudit = auditCopy(current, role);
  return {
    original: text,
    tightened: current,
    changes,
    beforeAudit,
    afterAudit,
    preservedNumbers,
  };
}

/** Builds a concrete, visual-first copy brief for a page element or section before drafting. */
export function buildCopyBrief(input: CopyBriefInput): CopyBrief {
  const limit = ROLE_LIMITS[input.role];
  const factsChecklist = input.facts.map((f) => f.trim()).filter(Boolean);
  const proofLine = input.proofLine?.trim() ? input.proofLine.trim() : null;

  const lines: string[] = [
    `${input.pageTitle}: ${input.singleMove}`,
    `For ${input.audience}.`,
  ];
  if (factsChecklist.length > 0) {
    lines.push(factsChecklist.slice(0, 3).join(". ") + ".");
  }
  if (proofLine) {
    lines.push(proofLine.endsWith(".") ? proofLine : `${proofLine}.`);
  }

  return {
    pageTitle: input.pageTitle.trim(),
    role: input.role,
    audience: input.audience.trim(),
    singleMove: input.singleMove.trim(),
    maxWords: limit.maxWords,
    ...(limit.maxChars !== undefined ? { maxChars: limit.maxChars } : {}),
    factsChecklist,
    proofLine,
    rules: [
      `Keep total length under ${limit.maxWords} words${limit.maxChars ? ` (${limit.maxChars} chars)` : ""}.`,
      "State one concrete idea per sentence under 25 words.",
      "Lead with a chart, table, map, or interactive demo instead of intro paragraphs.",
      "Keep every verified number, source link, and date intact.",
      "Use zero em dashes and zero spaced en dashes.",
    ],
    avoidWords: AI_TELL_PHRASES.slice(0, 12),
    template: lines.join(" "),
  };
}
