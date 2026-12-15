// Sponsor Leaderboard contracts: listed community sponsors, editions and nominations.
// Public records use ranges and sourced facts. Rolling private sponsorship totals
// stay private in D1 except where attested and consented for verification.

import * as z from "zod";

import { REGION_IDS } from "./regions";
import { SlugSchema } from "./resource";

export const SPONSOR_TYPES = [
  "service-provider",
  "civic-nonprofit",
  "economic-development",
  "industry-association",
  "corporate-partner",
  "legal-firm",
  "accounting-firm",
  "cloud-platform",
] as const;
export type SponsorType = (typeof SPONSOR_TYPES)[number];

export const SPONSOR_SUPPORT_TYPES = [
  "event-backing",
  "founder-perks",
  "mentorship",
  "program-grants",
  "venue-hosting",
  "ecosystem-ops",
] as const;
export type SponsorSupportType = (typeof SPONSOR_SUPPORT_TYPES)[number];

const url = z.url({ protocol: /^https?$/ });

export const SponsorEntrySchema = z.object({
  id: SlugSchema,
  name: z.string().min(1).max(120),
  website: url,
  hq_city: z.string().min(1).max(60),
  region: z.enum([...REGION_IDS, "elsewhere"]).optional(),
  sponsor_type: z.enum(SPONSOR_TYPES),
  support_types: z.array(z.enum(SPONSOR_SUPPORT_TYPES)).min(1),
  address: z.string().min(1).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  geo_source: url.optional(),
  description: z.string().min(1).max(220),
  sources: z.array(url).min(1),
});
export type SponsorEntry = z.infer<typeof SponsorEntrySchema>;

export const SponsorEditionEntrySchema = z.object({
  sponsor: SlugSchema,
  name: z.string().min(1).max(120).optional(),
  group: z.string().min(1).max(80).optional(),
  // Verified editions only. Honoree directory editions stay unranked.
  rank: z.number().int().positive().optional(),
});
export type SponsorEditionEntry = z.infer<typeof SponsorEditionEntrySchema>;

export const SponsorEditionSchema = z
  .object({
    id: SlugSchema,
    title: z.string().min(1).max(120),
    kind: z.enum(["honorees", "verified"]),
    published: z.iso.date(),
    summary: z.string().max(400),
    method: z.string().max(1200),
    entries: z.array(SponsorEditionEntrySchema).min(1),
  })
  .refine((e) => e.kind === "verified" || e.entries.every((x) => x.rank === undefined), {
    message: "honoree editions are unranked",
    path: ["entries"],
  });
export type SponsorEdition = z.infer<typeof SponsorEditionSchema>;

export const OpenSponsorSchema = SponsorEntrySchema.extend({
  groups: z.array(z.string()),
  region: z.enum([...REGION_IDS, "elsewhere"]),
  placement: z.enum(["inside", "surrounding", "statewide", "elsewhere"]).optional(),
  distance_km: z.number().nonnegative().optional(),
});
export type OpenSponsor = z.infer<typeof OpenSponsorSchema>;

// Rolling private community sponsor dollar intake. Figures stay in D1 only
// until verified for publication.
export const SponsorNominationSchema = z.object({
  sponsor_name: z.string().min(1).max(160),
  website: url.max(2048),
  hq_city: z.string().min(1).max(80),
  hq_county: z.string().min(1).max(60),
  sponsor_type: z.enum(SPONSOR_TYPES),
  base_year: z.number().int().min(2000).max(2100),
  past_year_sponsored_usd: z.number().nonnegative(),
  in_kind_value_usd: z.number().nonnegative().optional(),
  programs_backed_count: z.number().int().nonnegative().optional(),
  contact_name: z.string().min(1).max(120),
  contact_email: z.email(),
  colorado_only_attestation: z.literal(true),
  consent_to_publish: z.literal(true),
  attestation: z.literal(true),
});
export type SponsorNomination = z.infer<typeof SponsorNominationSchema>;
