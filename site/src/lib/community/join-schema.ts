// Shared validation schema, choices, and text-only URL normalizers for the
// unified "Join Colorado Startups Community" quest form (Board #13 Card C2).
// Used by JoinCommunityForm.astro (frontmatter only; never bundled into browser
// JS so up-front JS stays well under 75 KB gz), worker/routes/community-join.ts,
// and unit tests.
//
// URLs (LinkedIn and company website) are validated syntactically and stored
// as text only. Nothing fetches, unfurls, or previews user-supplied URLs.

import { APPLY_LIMITS, parseLinkedInLink, REGION_IDS } from "@cs/shared";
import * as z from "zod";

import { DESCRIBES_CHOICES, LINKEDIN_PATTERN } from "../../components/join/fields";
import { singleLine } from "../../../worker/lib/validate";

export { DESCRIBES_CHOICES, LINKEDIN_PATTERN };

export const COMMUNITY_JOIN_ENDPOINT = "/api/community/join";

export const COMMUNITY_JOIN_LIMITS = {
  name: APPLY_LIMITS.name,
  email: APPLY_LIMITS.email,
  link: APPLY_LIMITS.link,
  country: 70,
  region: 80,
  sourceChannel: 64,
  sourceDetail: 120,
  minPassword: 10,
  maxPassword: 256,
} as const;

export const PLACE_TYPE_CHOICES = [
  ["colorado", "Colorado"],
  ["us_state", "Other US State"],
  ["international", "International"],
] as const;

export type PlaceTypeId = (typeof PLACE_TYPE_CHOICES)[number][0];

// Exact names and core cities from data/regions/*.yaml in canonical order 1-7,
// plus Elsewhere in Colorado.
export const COLORADO_REGION_CHOICES = [
  ["photon-mountain", "Photon Mountain (Boulder, Golden, Arvada, Denver)"],
  ["space-peak", "Space Peak (Colorado Springs, Fountain)"],
  ["fusion-canyon", "Fusion Canyon (Fort Collins, Loveland, Windsor, Greeley)"],
  ["genome-basin", "Genome Basin (Aurora, Glendale, Cherry Hills Village)"],
  ["aero-plateau", "Aero Plateau (Centennial, Lone Tree, Greenwood Village)"],
  ["therma-caldera", "Therma Caldera (Durango, Bayfield, Ignacio, Southwest CO)"],
  ["helios-mesa", "Helios Mesa (Grand Junction, Fruita, Palisade, Western Slope)"],
  ["elsewhere-co", "Elsewhere in Colorado"],
] as const;

export const COLORADO_REGION_IDS = [...REGION_IDS, "elsewhere-co"] as const;
export type ColoradoRegionId = (typeof COLORADO_REGION_IDS)[number];

// All US states (excluding CO, which lives under Place = Colorado) plus DC.
export const US_STATE_CHOICES = [
  ["AL", "Alabama"],
  ["AK", "Alaska"],
  ["AZ", "Arizona"],
  ["AR", "Arkansas"],
  ["CA", "California"],
  ["CT", "Connecticut"],
  ["DE", "Delaware"],
  ["DC", "District of Columbia"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["HI", "Hawaii"],
  ["ID", "Idaho"],
  ["IL", "Illinois"],
  ["IN", "Indiana"],
  ["IA", "Iowa"],
  ["KS", "Kansas"],
  ["KY", "Kentucky"],
  ["LA", "Louisiana"],
  ["ME", "Maine"],
  ["MD", "Maryland"],
  ["MA", "Massachusetts"],
  ["MI", "Michigan"],
  ["MN", "Minnesota"],
  ["MS", "Mississippi"],
  ["MO", "Missouri"],
  ["MT", "Montana"],
  ["NE", "Nebraska"],
  ["NV", "Nevada"],
  ["NH", "New Hampshire"],
  ["NJ", "New Jersey"],
  ["NM", "New Mexico"],
  ["NY", "New York"],
  ["NC", "North Carolina"],
  ["ND", "North Dakota"],
  ["OH", "Ohio"],
  ["OK", "Oklahoma"],
  ["OR", "Oregon"],
  ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"],
  ["SC", "South Carolina"],
  ["SD", "South Dakota"],
  ["TN", "Tennessee"],
  ["TX", "Texas"],
  ["UT", "Utah"],
  ["VT", "Vermont"],
  ["VA", "Virginia"],
  ["WA", "Washington"],
  ["WV", "West Virginia"],
  ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
] as const;

const PLACE_TYPE_IDS = PLACE_TYPE_CHOICES.map(([id]) => id) as unknown as [PlaceTypeId, ...PlaceTypeId[]];
const US_STATE_CODES = US_STATE_CHOICES.map(([code]) => code) as unknown as [
  (typeof US_STATE_CHOICES)[number][0],
  ...(typeof US_STATE_CHOICES)[number][0][],
];
const ROLE_IDS = DESCRIBES_CHOICES.map(([id]) => id) as unknown as [
  (typeof DESCRIBES_CHOICES)[number][0],
  ...(typeof DESCRIBES_CHOICES)[number][0][],
];

const HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

/**
 * Text-only normalizer for LinkedIn profile links.
 * Accepts linkedin.com or subdomains with a non-empty path, adding https://
 * when omitted. Never fetches or unfurls the URL.
 */
export function normalizeLinkedInUrl(raw: string): string | null {
  const cleaned = singleLine(raw);
  if (!cleaned || cleaned.length > COMMUNITY_JOIN_LIMITS.link) return null;
  return parseLinkedInLink(cleaned);
}

/**
 * Text-only normalizer for company websites.
 * Accepts http/https URLs (or bare domains, prepending https://) with a valid
 * dotted hostname and no embedded credentials. Never fetches or unfurls the URL.
 */
export function normalizeWebsiteUrl(raw: string): string | null {
  const cleaned = singleLine(raw);
  if (!cleaned || cleaned.length > COMMUNITY_JOIN_LIMITS.link) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(cleaned) ? cleaned : `https://${cleaned}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname || !HOSTNAME_RE.test(parsed.hostname)) return null;
  const normalized = parsed.toString();
  return normalized.length <= COMMUNITY_JOIN_LIMITS.link ? normalized : null;
}

export interface PlaceInput {
  place_type?: string | null;
  colorado_region?: string | null;
  us_state?: string | null;
  country?: string | null;
  region?: string | null;
}

/**
 * Maps structured place fields to a single canonical region string for D1
 * `community_members.region` (max 80 chars).
 */
export function resolveCanonicalRegion(input: PlaceInput): string | null {
  if (input.place_type === "colorado") {
    const val = input.colorado_region ? singleLine(input.colorado_region) : "";
    return (COLORADO_REGION_IDS as readonly string[]).includes(val) ? val : null;
  }
  if (input.place_type === "us_state") {
    const code = input.us_state ? singleLine(input.us_state).toUpperCase() : "";
    return (US_STATE_CODES as readonly string[]).includes(code) ? `us:${code}` : null;
  }
  if (input.place_type === "international") {
    const country = input.country ? singleLine(input.country) : "";
    return country ? `intl:${country}`.slice(0, COMMUNITY_JOIN_LIMITS.region) : null;
  }
  if (input.region) {
    const raw = singleLine(input.region);
    return raw ? raw.slice(0, COMMUNITY_JOIN_LIMITS.region) : null;
  }
  return null;
}

const optionalTrimmed = (max: number) => z.string().max(max).optional();

const baseCommunityJoinObject = z.object({
  email: z.string().min(1).max(COMMUNITY_JOIN_LIMITS.email),
  first_name: z.string().min(1).max(COMMUNITY_JOIN_LIMITS.name),
  last_name: optionalTrimmed(COMMUNITY_JOIN_LIMITS.name),
  linkedin_url: optionalTrimmed(COMMUNITY_JOIN_LIMITS.link),
  company: optionalTrimmed(COMMUNITY_JOIN_LIMITS.name),
  website_url: optionalTrimmed(COMMUNITY_JOIN_LIMITS.link),
  place_type: z.enum(PLACE_TYPE_IDS).optional(),
  colorado_region: z.enum(COLORADO_REGION_IDS).optional(),
  us_state: z.enum(US_STATE_CODES).optional(),
  country: optionalTrimmed(COMMUNITY_JOIN_LIMITS.country),
  region: optionalTrimmed(COMMUNITY_JOIN_LIMITS.region),
  role: z.enum(ROLE_IDS).optional(),
  password: optionalTrimmed(COMMUNITY_JOIN_LIMITS.maxPassword),
  source_channel: optionalTrimmed(COMMUNITY_JOIN_LIMITS.sourceChannel),
  source_detail: optionalTrimmed(COMMUNITY_JOIN_LIMITS.sourceDetail),
  newsletter_opt_in: z.boolean().optional(),
  join_slack: z.boolean().optional(),
  consent_code_of_conduct: z.literal(true),
  consent_terms: z.literal(true),
  consent_privacy: z.literal(true),
  turnstileToken: z.string().min(1).max(4096).optional(),
  turnstile_token: z.string().min(1).max(4096).optional(),
  "cf-turnstile-response": z.string().min(1).max(4096).optional(),
});

function refineCommunityJoin(
  data: z.infer<typeof baseCommunityJoinObject>,
  ctx: z.RefinementCtx,
): void {
  const firstName = singleLine(data.first_name);
  if (!firstName) {
    ctx.addIssue({ code: "custom", path: ["first_name"], message: "First name is required." });
  }

  const linkedinRaw = data.linkedin_url ? singleLine(data.linkedin_url) : "";
  if (data.join_slack === true) {
    if (!linkedinRaw || !normalizeLinkedInUrl(linkedinRaw)) {
      ctx.addIssue({
        code: "custom",
        path: ["linkedin_url"],
        message: "Enter a valid linkedin.com profile link to join the Slack.",
      });
    }
  } else if (linkedinRaw && !normalizeLinkedInUrl(linkedinRaw)) {
    ctx.addIssue({
      code: "custom",
      path: ["linkedin_url"],
      message: "Enter a valid linkedin.com profile link or leave blank.",
    });
  }

  const websiteRaw = data.website_url ? singleLine(data.website_url) : "";
  if (websiteRaw && !normalizeWebsiteUrl(websiteRaw)) {
    ctx.addIssue({
      code: "custom",
      path: ["website_url"],
      message: "Enter a valid http(s) website URL or leave blank.",
    });
  }

  if (data.place_type === "colorado" && !data.colorado_region) {
    ctx.addIssue({
      code: "custom",
      path: ["colorado_region"],
      message: "Choose a Colorado region.",
    });
  } else if (data.place_type === "us_state" && !data.us_state) {
    ctx.addIssue({
      code: "custom",
      path: ["us_state"],
      message: "Choose a US state.",
    });
  } else if (data.place_type === "international") {
    const country = data.country ? singleLine(data.country) : "";
    if (!country) {
      ctx.addIssue({
        code: "custom",
        path: ["country"],
        message: "Enter your country or city.",
      });
    }
  }

  if (data.password && data.password.length > 0 && data.password.length < COMMUNITY_JOIN_LIMITS.minPassword) {
    ctx.addIssue({
      code: "custom",
      path: ["password"],
      message: `Password must be at least ${COMMUNITY_JOIN_LIMITS.minPassword} characters.`,
    });
  }
}

/** Shared payload schema used by POST /api/community/join (backward compatible with minimal API callers). */
export const CommunityJoinPayloadSchema = baseCommunityJoinObject.superRefine(refineCommunityJoin);
export type CommunityJoinPayload = z.infer<typeof CommunityJoinPayloadSchema>;

/** Stricter Hero quest form schema requiring last name, place type, and role. */
export const HeroCommunityJoinSchema = baseCommunityJoinObject
  .extend({
    last_name: z.string().min(1).max(COMMUNITY_JOIN_LIMITS.name),
    place_type: z.enum(PLACE_TYPE_IDS),
    role: z.enum(ROLE_IDS),
  })
  .superRefine((data, ctx) => {
    if (!singleLine(data.last_name)) {
      ctx.addIssue({ code: "custom", path: ["last_name"], message: "Last name is required." });
    }
    refineCommunityJoin(data, ctx);
  });
export type HeroCommunityJoinPayload = z.infer<typeof HeroCommunityJoinSchema>;

function isTruthyCheckbox(raw: FormDataEntryValue | null): boolean {
  if (typeof raw !== "string") return false;
  const v = raw.trim().toLowerCase();
  return v === "on" || v === "true" || v === "1" || v === "yes";
}

function optionalField(form: FormData, name: string): string | undefined {
  const v = form.get(name);
  if (typeof v !== "string") return undefined;
  const cleaned = v.trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Converts HTML FormData (for no-JS POST fallback) into the JSON shape
 * validated by CommunityJoinPayloadSchema.
 */
export function parseCommunityJoinFormData(form: FormData) {
  const passwordRaw = form.get("password");
  const password =
    typeof passwordRaw === "string" && passwordRaw.length > 0 ? passwordRaw : undefined;

  const candidate = {
    email: optionalField(form, "email") ?? "",
    first_name: optionalField(form, "first_name") ?? "",
    last_name: optionalField(form, "last_name"),
    linkedin_url: optionalField(form, "linkedin_url"),
    company: optionalField(form, "company"),
    website_url: optionalField(form, "website_url"),
    place_type: optionalField(form, "place_type"),
    colorado_region: optionalField(form, "colorado_region"),
    us_state: optionalField(form, "us_state"),
    country: optionalField(form, "country"),
    region: optionalField(form, "region"),
    role: optionalField(form, "role"),
    password,
    source_channel: optionalField(form, "source_channel"),
    source_detail: optionalField(form, "source_detail"),
    newsletter_opt_in: isTruthyCheckbox(form.get("newsletter_opt_in")),
    join_slack: isTruthyCheckbox(form.get("join_slack")),
    consent_code_of_conduct: isTruthyCheckbox(form.get("consent_code_of_conduct")),
    consent_terms: isTruthyCheckbox(form.get("consent_terms")),
    consent_privacy: isTruthyCheckbox(form.get("consent_privacy")),
    "cf-turnstile-response": optionalField(form, "cf-turnstile-response"),
  };

  return CommunityJoinPayloadSchema.safeParse(candidate);
}
