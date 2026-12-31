// Leaderboard contracts: a listed company, revenue ranges, editions and nominations.

import * as z from "zod";

import { REGION_IDS } from "./regions";
import { SlugSchema } from "./resource";

// A company CS lists. Every fact carries a source URL CS gathered itself
// (company site, press). Crunchbase data never enters these records; the
// content gate blocks it in data/leaderboard/**.
export const CompanySchema = z.object({
  id: SlugSchema,
  name: z.string().min(1).max(120),
  website: z.url({ protocol: /^https?$/ }),
  hq_city: z.string().min(1).max(60),
  corridor: z.enum([...REGION_IDS, "elsewhere"]).optional(),
  founded_year: z.number().int().min(1950).max(2100).optional(),
  sector: z.string().min(1).max(60),
  // Optional public context, additive for existing records.
  stage: z.string().min(1).max(60).optional(),
  funding_range: z.string().min(1).max(60).optional(),
  address: z.string().min(1).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  geo_source: z.url({ protocol: /^https?$/ }).optional(),
  description: z.string().min(1).max(220),
  sources: z.array(z.url()).min(1),
});
export type Company = z.infer<typeof CompanySchema>;

/** SmartAsset Denver single-adult comfortable-living salary (50/30/20 rule). */
export const DENVER_COMFORTABLE_LIVING_USD = 108_992;
/** Verified Startup Leaderboard cash-comp bar: 2x Denver comfortable living, rounded. */
export const CASH_COMP_THRESHOLD_USD = 220_000;
/** Minimum employees paid over CASH_COMP_THRESHOLD_USD required to qualify. */
export const MIN_HIGH_COMP_EMPLOYEES = 1;
/** Peer tier cut between "startup" (< 50 FTE) and "growth" (>= 50 FTE). */
export const GROWTH_TIER_MIN_FTE = 50;

// Public high-compensation employee display is a range, never an exact count.
export const HIGH_COMP_RANGES = [
  "1-4",
  "5-14",
  "15-49",
  "50-149",
  "150-plus",
] as const;

// Public revenue display is a range, never an exact figure (kept for backwards compatibility).
export const REVENUE_RANGES = [
  "under-1m",
  "1m-5m",
  "5m-20m",
  "20m-100m",
  "over-100m",
] as const;

export const EditionEntrySchema = z.object({
  company: SlugSchema,
  group: z.string().min(1).max(60),
  // Verified editions only. Honoree editions are unranked.
  rank: z.number().int().positive().optional(),
  tier: z.enum(["startup", "growth"]).optional(),
  high_comp_range: z.enum(HIGH_COMP_RANGES).optional(),
  growth_pct: z.number().optional(),
  revenue_range: z.enum(REVENUE_RANGES).optional(),
  funding_growth_pct: z.number().optional(),
  funding_range: z.string().min(1).max(60).optional(),
  track: z.enum(["cash-comp", "revenue", "funding", "fan-favorite"]).optional(),
});

export const EditionSchema = z
  .object({
    id: SlugSchema,
    title: z.string().min(1).max(120),
    kind: z.enum(["honorees", "verified"]),
    published: z.iso.date(),
    summary: z.string().max(400),
    method: z.string().max(1200),
    entries: z.array(EditionEntrySchema).min(1),
  })
  .refine((e) => e.kind === "verified" || e.entries.every((x) => x.rank === undefined), {
    message: "honoree editions are unranked",
    path: ["entries"],
  });
export type Edition = z.infer<typeof EditionSchema>;

// What the nomination form posts. Past-year high-compensation headcount and
// total FTE (plus any legacy revenue, funding, and cost figures on older rows)
// are private: they stay in D1 for verification and ranking only, never go to
// investment sourcing, and appear publicly as ranges only.
export const NominationSchema = z.object({
  legal_name: z.string().min(1).max(160),
  website: z.url({ protocol: /^https?$/ }).max(2048),
  // The nominator types the city; the form fills in the county from it when
  // the city sits in one county (#147). Rows stored before 2026-11-02 have
  // hq_county and a `founded` date, and no hq_city or founded_year.
  hq_city: z.string().min(1).max(80),
  hq_county: z.string().min(1).max(60),
  // CompanySchema's bounds, so a nomination's year fits a listed company's.
  founded_year: z.number().int().min(1950).max(2100),
  private_independent_for_profit: z.literal(true),
  reporting_year: z.number().int().min(2000).max(2100),
  high_comp_employees_over_220k: z.number().int().nonnegative(),
  past_year_revenue_usd: z.number().nonnegative().optional(),
  past_year_funding_usd: z.number().nonnegative().optional(),
  past_year_costs_usd: z.number().nonnegative().optional(),
  funding_verification_url: z.url({ protocol: /^https?$/ }).max(2048).optional(),
  fte_headcount: z.number().int().nonnegative(),
  sector: z.string().min(1).max(60),
  contact_name: z.string().min(1).max(120),
  contact_email: z.email(),
  consent_to_publish: z.literal(true),
  attestation: z.literal(true),
});
export type Nomination = z.infer<typeof NominationSchema>;
