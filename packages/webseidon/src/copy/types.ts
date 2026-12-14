// SPDX-License-Identifier: Apache-2.0
// Types for the Webseidon human-copy writing, editing, and audit engine.

export type CopyRole = "hero" | "subhead" | "cta" | "card" | "caption" | "section" | "meta";

export type CopyIssueSeverity = "error" | "warn";

export type CopyIssueRule =
  | "empty"
  | "em-dash"
  | "spaced-en-dash"
  | "ai-tell"
  | "wordy-phrase"
  | "sentence-length"
  | "avg-sentence-length"
  | "role-word-budget"
  | "role-char-budget"
  | "passive-voice"
  | "rule-of-three";

export interface CopyAuditIssue {
  readonly rule: CopyIssueRule;
  readonly severity: CopyIssueSeverity;
  readonly message: string;
  readonly match?: string;
}

export interface CopyAuditReport {
  readonly role: CopyRole;
  readonly words: number;
  readonly chars: number;
  readonly sentences: number;
  readonly avgSentenceWords: number;
  readonly maxSentenceWords: number;
  readonly humanScore: number;
  readonly passed: boolean;
  readonly issues: readonly CopyAuditIssue[];
}

export interface CopyTightenResult {
  readonly original: string;
  readonly tightened: string;
  readonly changes: readonly string[];
  readonly beforeAudit: CopyAuditReport;
  readonly afterAudit: CopyAuditReport;
  readonly preservedNumbers: readonly string[];
}

export interface CopyBriefInput {
  readonly pageTitle: string;
  readonly role: CopyRole;
  readonly audience: string;
  readonly singleMove: string;
  readonly facts: readonly string[];
  readonly proofLine?: string;
}

export interface CopyBrief {
  readonly pageTitle: string;
  readonly role: CopyRole;
  readonly audience: string;
  readonly singleMove: string;
  readonly maxWords: number;
  readonly maxChars?: number;
  readonly factsChecklist: readonly string[];
  readonly proofLine: string | null;
  readonly rules: readonly string[];
  readonly avoidWords: readonly string[];
  readonly template: string;
}
