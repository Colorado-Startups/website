// Seat applications (lane L19). Unpaid volunteer seats (decision 67)
// take applications at /get-involved/apply/?role=<id>. site/worker/routes/apply.ts
// validates with ApplicationSchema, and the page renders the same ids, so the
// two cannot drift. data/team/positions.yaml repeats each seat's courses in its
// `apply` block; site/test/unit/l19/ fails if the two disagree.
//
// Badge and LinkedIn links are stored as text. No Worker ever fetches,
// unfurls or previews one (BRIEF hard constraint 12): parsing is the only
// thing done with them. LINK_HOSTS limits where they may point.

import * as z from "zod";

export const APPLY_ROLE_IDS = [
  "linkedin-network-captain",
  "slack-community-lead",
  "community-organizer",
  "photon-mountain-connector",
  "fluxon-ridge-connector",
  "plasma-prairie-connector",
  "neuron-basin-connector",
  "graviton-upland-connector",
  "therma-mesa-connector",
  "zeolite-plateau-connector",
  "boulder-host",
  "denver-host",
  "golden-host",
  "downtown-springs-host",
  "north-springs-host",
  "south-springs-host",
  "fort-collins-host",
  "loveland-host",
  "windsor-host",
  "aurora-host",
  "glendale-host",
  "centennial-host",
  "lone-tree-host",
  "bayfield-host",
  "durango-host",
  "fruita-host",
  "grand-junction-host",
  "events-maintainer",
  "investors-maintainer",
  "perks-maintainer",
  "resources-maintainer",
  "startups-maintainer",
  "website-maintainer",
] as const;
export type ApplyRoleId = (typeof APPLY_ROLE_IDS)[number];

// LinkedIn Learning (Microsoft + LinkedIn), Hugging Face, and Microsoft Learn
// courses an applicant completes, read from their course pages on 2026-12-10.
export const COURSE_IDS = [
  "linkedin-microsoft-genai",
  "huggingface-mcp-unit-1",
  "github-contribute-open-source",
  "github-mcp-server",
] as const;
export type CourseId = (typeof COURSE_IDS)[number];

export const COURSE_TITLES: Readonly<Record<CourseId, string>> = {
  "linkedin-microsoft-genai": "Career Essentials in Generative AI by Microsoft and LinkedIn",
  "huggingface-mcp-unit-1": "Hugging Face MCP Course: Unit 1 (Fundamentals)",
  "github-contribute-open-source": "Contribute to an open-source project on GitHub",
  "github-mcp-server": "Introduction to MCP Server",
};

export const COURSE_URLS: Readonly<Record<CourseId, string>> = {
  "linkedin-microsoft-genai": "https://www.linkedin.com/learning/paths/career-essentials-in-generative-ai-by-microsoft-and-linkedin",
  "huggingface-mcp-unit-1": "https://huggingface.co/learn/mcp-course/unit1/introduction",
  "github-contribute-open-source": "https://learn.microsoft.com/en-us/training/modules/contribute-open-source/",
  "github-mcp-server": "https://learn.microsoft.com/en-us/training/modules/mcp-server/",
};

export const COURSE_PROVIDERS: Readonly<Record<CourseId, string>> = {
  "linkedin-microsoft-genai": "LinkedIn Learning",
  "huggingface-mcp-unit-1": "Hugging Face",
  "github-contribute-open-source": "Microsoft Learn",
  "github-mcp-server": "Microsoft Learn",
};

/** The course's own page on LinkedIn Learning, Hugging Face, or Microsoft Learn. The site links to it; nothing fetches it. */
export function courseUrl(id: CourseId): string {
  return COURSE_URLS[id];
}

// Every applicant takes all four free, zero-coding courses (no seat adds extra courses).
export const CORE_COURSES = [
  "linkedin-microsoft-genai",
  "huggingface-mcp-unit-1",
  "github-contribute-open-source",
  "github-mcp-server",
] as const satisfies readonly CourseId[];

export const REQUIRED_COURSES: Readonly<Record<ApplyRoleId, readonly CourseId[]>> = {
  "linkedin-network-captain": CORE_COURSES,
  "slack-community-lead": CORE_COURSES,
  "community-organizer": CORE_COURSES,
  "photon-mountain-connector": CORE_COURSES,
  "fluxon-ridge-connector": CORE_COURSES,
  "plasma-prairie-connector": CORE_COURSES,
  "neuron-basin-connector": CORE_COURSES,
  "graviton-upland-connector": CORE_COURSES,
  "therma-mesa-connector": CORE_COURSES,
  "zeolite-plateau-connector": CORE_COURSES,
  "boulder-host": CORE_COURSES,
  "denver-host": CORE_COURSES,
  "golden-host": CORE_COURSES,
  "downtown-springs-host": CORE_COURSES,
  "north-springs-host": CORE_COURSES,
  "south-springs-host": CORE_COURSES,
  "fort-collins-host": CORE_COURSES,
  "loveland-host": CORE_COURSES,
  "windsor-host": CORE_COURSES,
  "aurora-host": CORE_COURSES,
  "glendale-host": CORE_COURSES,
  "centennial-host": CORE_COURSES,
  "lone-tree-host": CORE_COURSES,
  "bayfield-host": CORE_COURSES,
  "durango-host": CORE_COURSES,
  "grand-junction-host": CORE_COURSES,
  "fruita-host": CORE_COURSES,
  "events-maintainer": CORE_COURSES,
  "investors-maintainer": CORE_COURSES,
  "perks-maintainer": CORE_COURSES,
  "resources-maintainer": CORE_COURSES,
  "startups-maintainer": CORE_COURSES,
  "website-maintainer": CORE_COURSES,
};

// Caps applied after trimming. `why` is the one long answer the form asks for.
export const APPLY_LIMITS = {
  name: 120,
  email: 254,
  basedIn: 80,
  link: 300,
  why: 1500,
  anythingElse: 1000,
} as const;

/**
 * A web address as typed, with https:// in front when it has no scheme
 * ("linkedin.com/in/name"). An empty value, or one with any scheme, comes back
 * as it was, so a wrong scheme still fails the caller's own check.
 */
export function withHttps(raw: string): string {
  const value = raw.trim();
  return value === "" || /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
}

export interface WebLinkOptions {
  /** The longest link accepted: the trimmed value, scheme included, and the normalized href. */
  max: number;
  /** Put https:// in front of a link typed with no scheme ("linkedin.com/in/name", #138). */
  addScheme?: boolean;
  /** Accept http: as well as https:. */
  allowHttp?: boolean;
  /** Accept a link with an explicit port. */
  allowPort?: boolean;
  /** Accept whitespace inside the link. URL() percent-encodes it in a path. */
  allowWhitespace?: boolean;
}

/**
 * A web link as pasted or typed, or null. It must parse, use https (or http
 * when allowed), carry no user or password, and have a dotted host. Returns
 * the normalized href, so a stored link is always what URL() produced.
 * Nothing here touches the network. Every option defaults to the strict side.
 */
export function parseWebLink(raw: string, opts: WebLinkOptions): string | null {
  const value = opts.addScheme ? withHttps(raw) : raw.trim();
  if (value.length === 0 || value.length > opts.max) return null;
  if (!opts.allowWhitespace && /\s/.test(value)) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && !(opts.allowHttp && parsed.protocol === "http:")) return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname.includes(".") || parsed.hostname.endsWith(".")) return null;
  if (!opts.allowPort && parsed.port !== "") return null;
  const href = parsed.href;
  return href.length <= opts.max ? href : null;
}

/**
 * An applicant's https link, or null: parseWebLink at its strictest, with
 * https:// added to a link typed without it. No port and no whitespace.
 */
export function parseHttpsLink(raw: string): string | null {
  return parseWebLink(raw, { max: APPLY_LIMITS.link, addScheme: true });
}

/**
 * The only hosts an applicant's links may point at. Paul opens every link by
 * hand, so an open https rule would let anyone send him to any site.
 *
 * - badge: exact hosts only. LinkedIn Learning serves certificate verification
 *   pages on www.linkedin.com and linkedin.com (/learning/certificates/<id>);
 *   Hugging Face serves certificates on huggingface.co; Microsoft Learn serves
 *   achievements on learn.microsoft.com.
 * - linkedin: the host itself or any subdomain of it (www., regional ones).
 */
export const LINK_HOSTS = {
  badge: ["www.linkedin.com", "linkedin.com", "huggingface.co", "learn.microsoft.com"],
  linkedin: ["linkedin.com"],
} as const;

function hostIn(href: string, exact: readonly string[], subdomains: boolean): boolean {
  const host = new URL(href).hostname;
  return exact.some((h) => host === h || (subdomains && host.endsWith(`.${h}`)));
}

/** A badge verification link on a LINK_HOSTS.badge host, normalized, or null. */
export function parseBadgeLink(raw: string): string | null {
  const href = parseHttpsLink(raw);
  if (!href || !hostIn(href, LINK_HOSTS.badge, false)) return null;
  return new URL(href).pathname.length > 1 ? href : null;
}

/** A LinkedIn profile link on linkedin.com or a subdomain, with a path, normalized, or null. */
export function parseLinkedInLink(raw: string): string | null {
  const href = parseHttpsLink(raw);
  if (!href || !hostIn(href, LINK_HOSTS.linkedin, true)) return null;
  return new URL(href).pathname.length > 1 ? href : null;
}

const linkWith = (parse: (raw: string) => string | null, what: string) =>
  z
    .string()
    .max(APPLY_LIMITS.link)
    .refine((v) => parse(v) === v, { message: `${what}, normalized` });
const badgeLink = linkWith(parseBadgeLink, "a LinkedIn Learning, Hugging Face, or Microsoft Learn verification link");
const linkedInLink = linkWith(parseLinkedInLink, "a LinkedIn link");

export const ApplicationSchema = z
  .object({
    role: z.enum(APPLY_ROLE_IDS),
    name: z.string().min(1).max(APPLY_LIMITS.name),
    email: z.email().max(APPLY_LIMITS.email),
    based_in: z.string().min(1).max(APPLY_LIMITS.basedIn),
    linkedin: linkedInLink.nullable(),
    why: z.string().min(1).max(APPLY_LIMITS.why),
    // One verification link per course the seat requires, keyed by course id.
    badges: z.partialRecord(z.enum(COURSE_IDS), badgeLink),
    anything_else: z.string().max(APPLY_LIMITS.anythingElse).nullable(),
    // The applicant agreed that Colorado Startups contacts them about this seat only.
    consent: z.literal(true),
  })
  .superRefine((a, ctx) => {
    const want = REQUIRED_COURSES[a.role];
    const have = Object.keys(a.badges);
    const exact = have.length === want.length && want.every((id) => typeof a.badges[id] === "string");
    if (!exact) {
      ctx.addIssue({ code: "custom", path: ["badges"], message: `needs exactly ${want.join(", ")}` });
    }
  });
export type Application = z.infer<typeof ApplicationSchema>;
