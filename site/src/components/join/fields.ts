// Automated Slack onboarding form: field names, choices, consent wording,
// paths, parser and notice email. SlackJoinForm.astro renders these names and
// worker/routes/join.ts parses with them, so the two cannot drift. Pure and
// runtime-agnostic: it unit-tests in plain Node and runs in the Worker.
//
// Each choice has a short id, which the form posts and D1 stores;
// 0500_slack_join_requests.sql CHECKs the same ids, and
// test/worker/join.test.ts checks the two lists agree.
// 1300_slack_onboarding_consent.sql adds the three mandatory consent columns,
// consent_at, consent_version and invite_sent_at.
//
// The LinkedIn link is parsed and stored as text. Nothing here or in the route
// fetches, unfurls or previews it (BRIEF hard constraint 12).

import { APPLY_LIMITS, parseLinkedInLink } from "@cs/shared";
import * as z from "zod";

import { cleanLine } from "../apply/fields";

export const JOIN_FIELDS = {
  firstName: "first_name",
  lastName: "last_name",
  email: "email",
  linkedin: "linkedin",
  based: "based",
  city: "city",
  describes: "describes",
  heard: "heard",
  newsletter: "newsletter",
  consentCodeOfConduct: "consent_code_of_conduct",
  consentTerms: "consent_terms",
  consentPrivacy: "consent_privacy",
} as const;

export const JOIN_CONSENT_VERSION = "2026-12-21";

export const JOIN_CONSENT = {
  codeOfConduct: "I agree to follow the Colorado Startups Code of Conduct.",
  terms: "I agree to the Colorado Startups Terms of Use.",
  privacy: "I have read and agree to the Colorado Startups Privacy Policy.",
  newsletter: "Also subscribe me to the Startupers newsletter",
} as const;

export const JOIN_ENDPOINT = "/api/join";
export const JOIN_PATH = "/join/slack/";
export const JOIN_THANKS_PATH = "/join/slack/thanks/";

export const JOIN_LIMITS = {
  name: APPLY_LIMITS.name,
  email: APPLY_LIMITS.email,
  link: APPLY_LIMITS.link,
  city: 80,
} as const;

/** Where are you based? `colorado` makes the city required. */
export const BASED_CHOICES = [
  ["colorado", "Colorado"],
  ["connected", "Outside Colorado, but connected to the Colorado ecosystem"],
  ["other", "Other"],
] as const;

/** What best describes you? */
export const DESCRIBES_CHOICES = [
  ["founder", "Founder - Building a startup"],
  ["operator", "Operator - Employee at a startup"],
  ["investor-active", "Investor - Investing in startups"],
  ["service-provider", "Service Provider - Providing services to startups"],
  ["supporter", "Supporter - Supporting the startup ecosystem and community"],
  ["student", "Student - Learning about startups"],
  ["other", "Other"],
] as const;

/** Label lookup including legacy investor slugs for directory rendering. */
export const DESCRIBES_LABEL_MAP: Record<string, string> = {
  ...Object.fromEntries(DESCRIBES_CHOICES),
  "investor-interested": "Investor - Investing in startups",
  investor: "Investor - Investing in startups",
};

/** How did you hear about Colorado Startups? Optional. */
export const HEARD_CHOICES = [
  ["referral", "Word of mouth or referral"],
  ["linkedin", "LinkedIn"],
  ["event", "Event"],
  ["search", "Search"],
  ["other", "Other"],
] as const;

type Ids<T extends readonly (readonly [string, string])[]> = T[number][0];
export type BasedId = Ids<typeof BASED_CHOICES>;
export type DescribesId = Ids<typeof DESCRIBES_CHOICES>;
export type HeardId = Ids<typeof HEARD_CHOICES>;

const ids = <T extends readonly (readonly [string, string])[]>(choices: T) =>
  choices.map(([id]) => id) as unknown as [Ids<T>, ...Ids<T>[]];
const labelOf = (choices: readonly (readonly [string, string])[], id: string | null) =>
  choices.find(([c]) => c === id)?.[1] ?? "not given";

// The browser's check and the Worker's agree: the apply form's LinkedIn
// pattern (linkedin.com or a subdomain, https:// optional, with a path).
export { LINKEDIN_PATTERN } from "../apply/fields";

/** This tab's draft of the form, kept after a rejection (apply/client.ts helpers). */
export const JOIN_DRAFT = {
  key: "cs-join-slack-draft",
  // Never kept: the honeypot, the speed stamp, the Turnstile token, and the
  // consent/newsletter boxes, which a person ticks again on purpose.
  skip: new Set<string>([
    "website",
    "ts",
    "cf-turnstile-response",
    JOIN_FIELDS.newsletter,
    JOIN_FIELDS.consentCodeOfConduct,
    JOIN_FIELDS.consentTerms,
    JOIN_FIELDS.consentPrivacy,
  ]),
};

const linkedInLink = z
  .string()
  .max(JOIN_LIMITS.link)
  .refine((v) => parseLinkedInLink(v) === v, { message: "a LinkedIn link, normalized" });

export const JoinRequestSchema = z
  .object({
    first_name: z.string().min(1).max(JOIN_LIMITS.name),
    last_name: z.string().min(1).max(JOIN_LIMITS.name),
    email: z.email().max(JOIN_LIMITS.email),
    linkedin: linkedInLink,
    based: z.enum(ids(BASED_CHOICES)),
    city: z.string().max(JOIN_LIMITS.city).nullable(),
    describes: z.enum(ids(DESCRIBES_CHOICES)),
    heard: z.enum(ids(HEARD_CHOICES)).nullable(),
    newsletter: z.boolean(),
    consent_code_of_conduct: z.literal(true),
    consent_terms: z.literal(true),
    consent_privacy: z.literal(true),
  })
  .refine((r) => r.based !== "colorado" || (r.city !== null && r.city.length > 0), {
    path: ["city"],
    message: "a city or region, for someone based in Colorado",
  });

export type JoinRequest = z.infer<typeof JoinRequestSchema>;
export type JoinParse = { ok: true; data: JoinRequest } | { ok: false; fields: string[] };

function raw(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
}

const F = JOIN_FIELDS;

/**
 * Builds the JoinRequestSchema input from the posted form, then validates it.
 * On failure it returns the names of the failing fields, never their values,
 * so the route can log them without logging what a person typed.
 */
export function parseJoinForm(form: FormData, opts?: { emailOverride?: string }): JoinParse {
  const line = (name: string) => cleanLine(raw(form, name));
  const linkedin = line(F.linkedin);
  const city = line(F.city);
  const heard = line(F.heard);
  const emailValue = opts?.emailOverride !== undefined ? cleanLine(opts.emailOverride).toLowerCase() : line(F.email).toLowerCase();
  const candidate = {
    first_name: line(F.firstName),
    last_name: line(F.lastName),
    email: emailValue,
    // A link typed without https:// is normalized; one that fails the rule
    // stays as typed, so the schema rejects it instead of dropping it.
    linkedin: parseLinkedInLink(linkedin) ?? linkedin,
    based: line(F.based),
    city: city || null,
    describes: line(F.describes),
    heard: heard || null,
    newsletter: line(F.newsletter).length > 0,
    consent_code_of_conduct: line(F.consentCodeOfConduct).length > 0,
    consent_terms: line(F.consentTerms).length > 0,
    consent_privacy: line(F.consentPrivacy).length > 0,
  };
  const parsed = JoinRequestSchema.safeParse(candidate);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => String(issue.path[0] ?? "form"));
    return { ok: false, fields: [...new Set(fields)] };
  }
  // A city typed by someone outside Colorado is kept: it still helps Paul.
  return { ok: true, data: parsed.data };
}

/**
 * Where a rejected request goes back to: the form, with one `field`
 * parameter per answer to fix, in form order. Only JOIN_FIELDS names are
 * reflected, so nothing the visitor typed reaches the Location header.
 */
export function joinPathWithInvalidFields(fields: readonly string[]): string {
  const names = new Set(fields);
  const query = new URLSearchParams();
  for (const name of Object.values(F)) if (names.has(name)) query.append("field", name);
  const q = query.toString();
  return q ? `${JOIN_PATH}?${q}` : JOIN_PATH;
}

/**
 * The notice to Paul after automated Slack onboarding emails the rotating
 * invite link. Never includes SLACK_INVITE_URL.
 */
export function joinNoticeSubject(r: JoinRequest): string {
  return `Slack join invite sent: ${r.first_name} ${r.last_name}`;
}

export function joinNoticeBody(r: JoinRequest, rowId: number | null, consentAt = "unknown"): string {
  return [
    "A new member completed automated Slack onboarding and signed consent in D1.",
    "",
    `Name: ${r.first_name} ${r.last_name}`,
    `Email (invite sent here via Resend): ${r.email}`,
    `LinkedIn: ${r.linkedin}`,
    `Based: ${labelOf(BASED_CHOICES, r.based)}`,
    `City or region: ${r.city ?? "not given"}`,
    `Describes them: ${labelOf(DESCRIBES_CHOICES, r.describes)}`,
    `Heard about us: ${labelOf(HEARD_CHOICES, r.heard)}`,
    `Newsletter: ${r.newsletter ? "yes, opted in to Startupers" : "no"}`,
    `Consent: Code of Conduct, Terms and Privacy Policy (version ${JOIN_CONSENT_VERSION} at ${consentAt})`,
    `Row: slack_join_requests.id = ${rowId ?? "unknown"}`,
    "",
    "The site never opened the LinkedIn link. The rotating Slack invite link was emailed via Resend.",
  ].join("\n");
}
