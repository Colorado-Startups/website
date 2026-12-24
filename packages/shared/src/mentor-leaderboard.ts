// Mentor Leaderboard contracts: listed community mentor programs, editions and nominations.
// Public records use ranges and sourced facts. Rolling mentorship hours stay
// private in D1 except where attested and consented for verification.

import * as z from "zod";

import { REGION_IDS } from "./regions";
import { SlugSchema } from "./resource";

export const MENTOR_TYPES = [
  "individual-mentor",
  "mentor-network",
  "sbdc-office",
  "civic-nonprofit",
  "peer-network",
  "university-accelerator",
  "incubator-network",
  "accelerator-program",
  "fellowship-program",
  "mentor-program",
] as const;
export type MentorType = (typeof MENTOR_TYPES)[number];

export const MENTOR_FOCUS_AREAS = [
  "founder-coaching",
  "office-hours",
  "go-to-market",
  "fundraising-readiness",
  "product-strategy",
  "community-impact",
] as const;
export type MentorFocusArea = (typeof MENTOR_FOCUS_AREAS)[number];

const url = z.url({ protocol: /^https?$/ });

export const MentorEntrySchema = z.object({
  id: SlugSchema,
  name: z.string().min(1).max(120),
  website: url,
  hq_city: z.string().min(1).max(60),
  region: z.enum([...REGION_IDS, "elsewhere"]).optional(),
  mentor_type: z.enum(MENTOR_TYPES),
  focus_areas: z.array(z.enum(MENTOR_FOCUS_AREAS)).min(1),
  address: z.string().min(1).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  geo_source: url.optional(),
  description: z.string().min(1).max(220),
  sources: z.array(url).min(1),
});
export type MentorEntry = z.infer<typeof MentorEntrySchema>;

export const MentorEditionEntrySchema = z.object({
  mentor: SlugSchema,
  name: z.string().min(1).max(120).optional(),
  group: z.string().min(1).max(80).optional(),
  rank: z.number().int().positive().optional(),
});
export type MentorEditionEntry = z.infer<typeof MentorEditionEntrySchema>;

export const MentorEditionSchema = z
  .object({
    id: SlugSchema,
    title: z.string().min(1).max(120),
    kind: z.enum(["honorees", "verified"]),
    published: z.iso.date(),
    summary: z.string().max(400),
    method: z.string().max(1200),
    entries: z.array(MentorEditionEntrySchema).min(1),
  })
  .refine((e) => e.kind === "verified" || e.entries.every((x) => x.rank === undefined), {
    message: "honoree editions are unranked",
    path: ["entries"],
  });
export type MentorEdition = z.infer<typeof MentorEditionSchema>;

export const OpenMentorSchema = MentorEntrySchema.extend({
  groups: z.array(z.string()),
  region: z.enum([...REGION_IDS, "elsewhere"]),
  placement: z.enum(["inside", "surrounding", "statewide", "elsewhere"]).optional(),
  distance_km: z.number().nonnegative().optional(),
});
export type OpenMentor = z.infer<typeof OpenMentorSchema>;

// Rolling private mentor time-mentored intake. Hour logs stay in D1 only until
// verified for publication.
export const MentorNominationSchema = z.object({
  mentor_name: z.string().min(1).max(160),
  website: url.max(2048),
  hq_city: z.string().min(1).max(80),
  hq_county: z.string().min(1).max(60),
  mentor_type: z.enum(MENTOR_TYPES),
  base_year: z.number().int().min(2000).max(2100),
  past_year_mentored_hours: z.number().nonnegative(),
  founders_mentored_count: z.number().int().nonnegative().optional(),
  contact_name: z.string().min(1).max(120),
  contact_email: z.email(),
  colorado_only_attestation: z.literal(true),
  consent_to_publish: z.literal(true),
  attestation: z.literal(true),
});
export type MentorNomination = z.infer<typeof MentorNominationSchema>;
