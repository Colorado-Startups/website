// Economic Development & SBDC Leaderboard contracts: listed SBDC centers,
// state programs, regional EDDs, and municipal/county EDOs.
// Pillar 1: Past-Year Verified Capital & Grants Facilitated ($) + optional Businesses Assisted count.
// Pillar 2: 7-criterion World Impact Karma.

import * as z from "zod";

import { REGION_IDS } from "./regions";
import { SlugSchema } from "./resource";

export const ECON_DEV_ORG_TYPES = [
  "sbdc-office",
  "state-agency-program",
  "regional-edd",
  "municipal-county-edo",
  "regional-edo",
  "chamber-edc",
  "statewide-association",
] as const;
export type EconDevOrgType = (typeof ECON_DEV_ORG_TYPES)[number];

const url = z.url({ protocol: /^https?$/ });

export const EconDevEntrySchema = z.object({
  id: SlugSchema,
  name: z.string().min(1).max(160),
  website: url,
  hq_city: z.string().min(1).max(60),
  region: z.enum([...REGION_IDS, "elsewhere"]).optional(),
  org_type: z.enum(ECON_DEV_ORG_TYPES),
  focus_areas: z.array(z.string().min(1).max(60)).min(1),
  address: z.string().min(1).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  geo_source: url.optional(),
  description: z.string().min(1).max(220),
  sources: z.array(url).min(1),
});
export type EconDevEntry = z.infer<typeof EconDevEntrySchema>;

export const EconDevEditionEntrySchema = z.object({
  org: SlugSchema,
  name: z.string().min(1).max(160).optional(),
  group: z.string().min(1).max(80).optional(),
  rank: z.number().int().positive().optional(),
});
export type EconDevEditionEntry = z.infer<typeof EconDevEditionEntrySchema>;

export const EconDevEditionSchema = z
  .object({
    id: SlugSchema,
    title: z.string().min(1).max(120),
    kind: z.enum(["honorees", "verified"]),
    published: z.iso.date(),
    summary: z.string().max(400),
    method: z.string().max(1200),
    entries: z.array(EconDevEditionEntrySchema).min(1),
  })
  .refine((e) => e.kind === "verified" || e.entries.every((x) => x.rank === undefined), {
    message: "honoree editions are unranked",
    path: ["entries"],
  });
export type EconDevEdition = z.infer<typeof EconDevEditionSchema>;

export const OpenEconDevSchema = EconDevEntrySchema.extend({
  groups: z.array(z.string()),
  region: z.enum([...REGION_IDS, "elsewhere"]),
  placement: z.enum(["inside", "surrounding", "statewide", "elsewhere"]).optional(),
  distance_km: z.number().nonnegative().optional(),
});
export type OpenEconDev = z.infer<typeof OpenEconDevSchema>;

export const EconDevNominationSchema = z.object({
  org_name: z.string().min(1).max(160),
  website: url.max(2048),
  hq_city: z.string().min(1).max(80),
  hq_county: z.string().min(1).max(60),
  org_type: z.enum(ECON_DEV_ORG_TYPES),
  base_year: z.number().int().min(2000).max(2100),
  past_year_capital_facilitated_usd: z.number().nonnegative(),
  businesses_assisted_count: z.number().int().nonnegative().optional(),
  jobs_supported_count: z.number().int().nonnegative().optional(),
  contact_name: z.string().min(1).max(120),
  contact_email: z.email(),
  colorado_only_attestation: z.literal(true),
  consent_to_publish: z.literal(true),
  attestation: z.literal(true),
});
export type EconDevNomination = z.infer<typeof EconDevNominationSchema>;
