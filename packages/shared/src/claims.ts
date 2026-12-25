// Unified profile claiming & simple Steward Certification contracts shared
// across all 6 Colorado Startups directories and leaderboards:
//   startuper, startup, investor, mentor, sponsor, economic-development.
//
// URLs are validated syntactically as text only. The server never fetches,
// unfurls, or previews user-supplied URLs.

import * as z from "zod";

import { SlugSchema } from "./resource";

export const CLAIM_DIRECTORY_TYPES = [
  "startuper",
  "startup",
  "investor",
  "mentor",
  "sponsor",
  "economic-development",
] as const;
export type ClaimDirectoryType = (typeof CLAIM_DIRECTORY_TYPES)[number];

export const CLAIM_ENTITY_KINDS = ["organization", "individual"] as const;
export type ClaimEntityKind = (typeof CLAIM_ENTITY_KINDS)[number];

export const CLAIM_STATUSES = [
  "pending",
  "verified",
  "disputed",
  "rejected",
  "revoked",
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CLAIM_VERIFICATION_METHODS = [
  "self_verified",
  "domain_match",
  "manual_review",
  "dispute_review",
] as const;
export type ClaimVerificationMethod = (typeof CLAIM_VERIFICATION_METHODS)[number];

export const CLAIM_CERT_VERSION = "2026-12-24";

export interface CertQuestionOption {
  readonly id: string;
  readonly label: string;
}

export interface CertQuestionDef {
  readonly id:
    | "authority_truth"
    | "no_cold_pitches"
    | "clean_ratings"
    | "nonpartisan_501c3"
    | "privacy_rights";
  readonly pillar: string;
  readonly prompt: string;
  readonly options: readonly CertQuestionOption[];
  readonly correctOptionId: string;
  readonly explanation: string;
}

export const CLAIM_CERT_QUESTIONS: readonly CertQuestionDef[] = [
  {
    id: "authority_truth",
    pillar: "Authority & First-Party Truth",
    prompt: "Who is allowed to claim a profile on Colorado Startups?",
    options: [
      { id: "a", label: "Anyone who wants to promote an affiliate link or pitch a company they do not represent." },
      { id: "b", label: "An authorized representative of the organization, or the individual claiming their own personal profile, using accurate first-party facts." },
      { id: "c", label: "Any third-party data broker scraping profiles from social networks." },
    ],
    correctOptionId: "b",
    explanation: "Only an authorized representative or the individual themselves may claim a profile, and every public fact must be accurate and first-party verifiable.",
  },
  {
    id: "no_cold_pitches",
    pillar: "Zero Cold Pitches & Zero Scraping",
    prompt: "How may you use claimed profiles and the Startupers Directory?",
    options: [
      { id: "a", label: "Export member names and LinkedIn links to run automated cold sales outreach." },
      { id: "b", label: "For founders-first community connection only, with zero cold pitching, contact scraping, or spam." },
      { id: "c", label: "Post sales promotions in every regional Slack channel every day." },
    ],
    correctOptionId: "b",
    explanation: "Colorado Startups keeps a founders-first community: zero cold pitching, zero scraping, and zero spam.",
  },
  {
    id: "clean_ratings",
    pillar: "Clean Ratings & No Investment Offers",
    prompt: "Which rule applies to leaderboard ratings, proof submissions, and community channels?",
    options: [
      { id: "a", label: "Never share open investment offers in community channels, and keep Karma ratings and March-April proof submissions honest with no astroturfing." },
      { id: "b", label: "Create multiple email accounts to boost your own Karma rating." },
      { id: "c", label: "Post open fundraising rounds across community Slack threads." },
    ],
    correctOptionId: "a",
    explanation: "Investment solicitations stay out of community channels, and Karma ratings and proof figures must be honest and unmanipulated.",
  },
  {
    id: "nonpartisan_501c3",
    pillar: "Nonpartisan 501(c)(3) Neutrality",
    prompt: "Why are political campaign endorsements disallowed on claimed profiles?",
    options: [
      { id: "a", label: "Colorado Startups is fiscally sponsored by a 501(c)(3), so all profiles and boards remain nonpartisan." },
      { id: "b", label: "Only local city council endorsements are allowed." },
      { id: "c", label: "Political endorsements are encouraged during election years." },
    ],
    correctOptionId: "a",
    explanation: "Because Colorado Startups is fiscally sponsored by a 501(c)(3), profiles must remain strictly nonpartisan.",
  },
  {
    id: "privacy_rights",
    pillar: "Privacy & Removal Rights",
    prompt: "How are member privacy and opt-in directory listings handled?",
    options: [
      { id: "a", label: "All Slack, Meetup, and Luma contacts are auto-published with their email addresses." },
      { id: "b", label: "Never expose private contact or financial data; directory listings are opt-in with zero exposed emails, and members can edit, unclaim, export, or delete at any time." },
      { id: "c", label: "Once a profile is claimed, the owner can never remove it or change visibility." },
    ],
    correctOptionId: "b",
    explanation: "Directory visibility is opt-in and never exposes raw emails. Members keep full control to edit, unclaim, export, or delete.",
  },
] as const;

export interface PublicCertQuestion {
  readonly id: CertQuestionDef["id"];
  readonly pillar: string;
  readonly prompt: string;
  readonly options: readonly CertQuestionOption[];
}

export function publicCertQuestions(): readonly PublicCertQuestion[] {
  return CLAIM_CERT_QUESTIONS.map(({ id, pillar, prompt, options }) => ({
    id,
    pillar,
    prompt,
    options,
  }));
}

export function gradeStewardCertification(answers: Readonly<Record<string, string>>): {
  score: number;
  total: number;
  passed: boolean;
  missed: readonly CertQuestionDef["id"][];
} {
  const missed: CertQuestionDef["id"][] = [];
  let score = 0;
  for (const q of CLAIM_CERT_QUESTIONS) {
    if (answers[q.id] === q.correctOptionId) {
      score += 1;
    } else {
      missed.push(q.id);
    }
  }
  const total = CLAIM_CERT_QUESTIONS.length;
  return { score, total, passed: score === total, missed };
}

export const CONSUMER_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "fastmail.com",
  "hey.com",
  "zoho.com",
  "mail.com",
  "gmx.com",
]);

const MULTI_PART_TLDS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "co.jp",
  "co.nz",
  "com.br",
  "co.in",
  "co.za",
  "colorado.gov",
  "co.us",
  "state.co.us",
  "k12.co.us",
]);

const SHARED_GOV_ROOTS = new Set(["colorado.gov", "co.us"]);

const SHARED_TENANT_SUFFIXES = [
  ".edu",
  ".github.io",
  ".substack.com",
  ".notion.site",
] as const;

function isSharedTenantHost(host: string): boolean {
  return SHARED_TENANT_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

function isRootDomainHost(host: string): boolean {
  const key = domainKeyForHost(host);
  return key !== null && host === key;
}

function normalizeHost(rawHost: string): string {
  let host = rawHost.trim().toLowerCase();
  while (host.endsWith(".")) host = host.slice(0, -1);
  if (host.startsWith("www.")) host = host.slice(4);
  return host;
}

/**
 * Computes a conservative registrable domain key (eTLD+1) for org-email
 * verification. Keeps state subdomains like `sbdc.colorado.gov` distinct from
 * generic `colorado.gov` so one state agency email cannot auto-claim another.
 */
export function domainKeyForHost(rawHost: string): string | null {
  const host = normalizeHost(rawHost);
  if (!host || !host.includes(".") || /[\s\u0000-\u001f\u007f]/.test(host)) return null;
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const lastTwo = labels.slice(-2).join(".");
  if (MULTI_PART_TLDS.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join(".");
  }
  return lastTwo;
}

export function emailDomainFor(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return null;
  return normalizeHost(email.slice(at + 1));
}

export function isConsumerEmailDomain(email: string): boolean {
  const domain = emailDomainFor(email);
  if (!domain) return true;
  if (CONSUMER_EMAIL_DOMAINS.has(domain)) return true;
  const key = domainKeyForHost(domain);
  return key !== null && CONSUMER_EMAIL_DOMAINS.has(key);
}

/**
 * True when a verified member email uses a non-consumer corporate/org domain
 * matching the listed entity's official website domain.
 */
export function matchesOrgEmailDomain(memberEmail: string, entityWebsiteUrl: string | null | undefined): boolean {
  if (!entityWebsiteUrl) return false;
  const emailDomain = emailDomainFor(memberEmail);
  if (!emailDomain || isConsumerEmailDomain(memberEmail)) return false;

  let siteHost: string;
  let sitePathname: string;
  try {
    const parsed = new URL(entityWebsiteUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    siteHost = normalizeHost(parsed.hostname);
    sitePathname = parsed.pathname.replace(/\/+$/, "");
  } catch {
    return false;
  }

  // Never auto-verify shared academic/multi-tenant hosts, bare state roots, or
  // path-scoped program listings (for example colorado.edu/dcvf/ vs colorado.edu/catalyzecu/).
  if (SHARED_GOV_ROOTS.has(siteHost) || SHARED_GOV_ROOTS.has(emailDomain)) return false;
  if (isSharedTenantHost(siteHost) || isSharedTenantHost(emailDomain)) return false;
  if (sitePathname.length > 0) return false;

  // Exact normalized host equality always passes for non-shared root/subdomain sites.
  if (emailDomain === siteHost) return true;

  // Only allow root-domain fallback when the listed entity itself lives at the bare root
  // domain (excluding *.colorado.gov and *.co.us). Subdomain chapters like
  // coloradosprings.score.org vs denver.score.org must match exactly.
  const emailKey = domainKeyForHost(emailDomain);
  const siteKey = domainKeyForHost(siteHost);
  if (!emailKey || !siteKey || emailKey !== siteKey) return false;
  if (!isRootDomainHost(siteHost)) return false;
  if (siteKey.endsWith(".colorado.gov") || siteKey.endsWith(".co.us")) return false;
  return true;
}

const optionalHttpsText = z
  .string()
  .trim()
  .max(300)
  .refine(
    (v) => {
      if (!v) return true;
      if (/[\s\u0000-\u001f\u007f]/.test(v)) return false;
      try {
        const parsed = new URL(v);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "Must be a valid http(s) URL" },
  )
  .optional()
  .nullable();

const optionalLinkedInText = z
  .string()
  .trim()
  .max(300)
  .refine(
    (v) => {
      if (!v) return true;
      if (/[\s\u0000-\u001f\u007f]/.test(v)) return false;
      try {
        const parsed = new URL(v);
        if (parsed.protocol !== "https:") return false;
        const h = parsed.hostname.toLowerCase();
        return (h === "linkedin.com" || h.endsWith(".linkedin.com")) && parsed.pathname.length > 1;
      } catch {
        return false;
      }
    },
    { message: "Must be a valid https://linkedin.com profile URL" },
  )
  .optional()
  .nullable();

export const CertSubmitSchema = z.object({
  cert_version: z.literal(CLAIM_CERT_VERSION),
  answers: z.record(z.string(), z.string().min(1).max(16)),
  attested: z.literal(true),
});
export type CertSubmitInput = z.infer<typeof CertSubmitSchema>;

export const ClaimCreateSchema = z.object({
  directory_type: z.enum(CLAIM_DIRECTORY_TYPES),
  entity_kind: z.enum(CLAIM_ENTITY_KINDS),
  target_id: SlugSchema.optional().nullable(),
  display_name: z.string().trim().min(1).max(160),
  website_url: optionalHttpsText,
  linkedin_url: optionalLinkedInText,
  role_title: z.string().trim().min(1).max(120),
  attested: z.literal(true),
  dispute_reason: z.string().trim().max(500).optional().nullable(),
});
export type ClaimCreateInput = z.infer<typeof ClaimCreateSchema>;

export const ClaimPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("unclaim"),
    claim_id: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.literal("request_edit"),
    claim_id: z.string().trim().min(1).max(80),
    payload: z
      .object({
        display_name: z.string().trim().min(1).max(160).optional(),
        website_url: optionalHttpsText,
        linkedin_url: optionalLinkedInText,
        description: z.string().trim().max(220).optional(),
        hq_city: z.string().trim().max(80).optional(),
        note: z.string().trim().max(500).optional(),
      })
      .refine((p) => Object.values(p).some((v) => v !== undefined && v !== null && v !== ""), {
        message: "At least one edit field is required",
      }),
  }),
]);
export type ClaimPatchInput = z.infer<typeof ClaimPatchSchema>;
