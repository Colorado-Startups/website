// Investor contracts: listed investors, investor editions and nominations.
// Public records use ranges and sourced facts. Nomination figures stay private
// except where the nominator has attested and consented to publication.

import * as z from "zod";

import { REGION_IDS } from "./regions";
import { SlugSchema } from "./resource";

export const INVESTOR_TYPES = [
  "vc",
  "angel-group",
  "growth-equity",
  "accelerator",
  "micro-vc",
  "corporate-vc",
  "impact-fund",
  "family-office",
] as const;
export type InvestorType = (typeof INVESTOR_TYPES)[number];

export const INVESTOR_STAGES = ["pre-seed", "seed", "series-a", "series-b", "growth-late"] as const;
export type InvestorStage = (typeof INVESTOR_STAGES)[number];

export const CHECK_SIZES = ["under-500k", "500k-1m", "1m-3m", "3m-15m", "15m-50m", "over-50m"] as const;
export type CheckSize = (typeof CHECK_SIZES)[number];

export const AUM_RANGES = ["under-50m", "50m-100m", "100m-250m", "250m-500m", "500m-1b", "over-1b"] as const;
export type AumRange = (typeof AUM_RANGES)[number];

export const CO_DEPLOYED_RANGES = ["under-1m", "1m-5m", "5m-20m", "20m-100m", "over-100m"] as const;
export type ColoradoDeployedRange = (typeof CO_DEPLOYED_RANGES)[number];

const url = z.url({ protocol: /^https?$/ });

// An investor Colorado Startups lists. Every public fact carries a source CS
// gathered itself. `colorado_portfolio` names public portfolio companies by
// their site slugs when they are listed, or by plain names when they are not.
export const InvestorSchema = z.object({
  id: SlugSchema,
  name: z.string().min(1).max(120),
  website: url,
  hq_city: z.string().min(1).max(60),
  region: z.enum([...REGION_IDS, "elsewhere"]).optional(),
  other_cities: z.array(z.string().min(1).max(80)).optional(),
  founded_year: z.number().int().min(1950).max(2100).optional(),
  investor_type: z.enum(INVESTOR_TYPES),
  stages: z.array(z.enum(INVESTOR_STAGES)).min(1),
  check_size: z.enum(CHECK_SIZES).optional(),
  aum_range: z.enum(AUM_RANGES).optional(),
  sectors: z.array(z.string().min(1).max(60)).min(1),
  colorado_portfolio: z.array(z.string().min(1).max(160)).optional(),
  address: z.string().min(1).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  geo_source: url.optional(),
  description: z.string().min(1).max(220),
  sources: z.array(url).min(1),
});
export type Investor = z.infer<typeof InvestorSchema>;

export const InvestorEditionEntrySchema = z.object({
  investor: SlugSchema,
  // Directory editions repeat the display name; ranked editions can join it
  // from the investor record instead.
  name: z.string().min(1).max(120).optional(),
  group: z.string().min(1).max(80).optional(),
  // Verified editions only. Honoree editions are unranked.
  rank: z.number().int().positive().optional(),
  colorado_deployed_range: z.enum(CO_DEPLOYED_RANGES).optional(),
});
export type InvestorEditionEntry = z.infer<typeof InvestorEditionEntrySchema>;

export const InvestorEditionSchema = z
  .object({
    id: SlugSchema,
    title: z.string().min(1).max(120),
    kind: z.enum(["honorees", "verified"]),
    published: z.iso.date(),
    summary: z.string().max(400),
    method: z.string().max(1200),
    entries: z.array(InvestorEditionEntrySchema).min(1),
  })
  .refine((e) => e.kind === "verified" || e.entries.every((x) => x.rank === undefined), {
    message: "honoree editions are unranked",
    path: ["entries"],
  });
export type InvestorEdition = z.infer<typeof InvestorEditionSchema>;

// What the investor nomination form posts. Dollar figures are exact private
// inputs used for verification; public display uses ranges only.
export const InvestorNominationSchema = z.object({
  firm_name: z.string().min(1).max(160),
  website: url.max(2048),
  hq_city: z.string().min(1).max(80),
  hq_county: z.string().min(1).max(60),
  investor_type: z.enum(INVESTOR_TYPES),
  base_year: z.number().int().min(2000).max(2100),
  colorado_deployed_3yr_usd: z.number().nonnegative(),
  past_year_invested_usd: z.number().nonnegative().optional(),
  colorado_deals_3yr_count: z.number().int().nonnegative(),
  total_aum_usd: z.number().nonnegative().optional(),
  contact_name: z.string().min(1).max(120),
  contact_email: z.email(),
  colorado_only_attestation: z.literal(true),
  consent_to_publish: z.literal(true),
  attestation: z.literal(true),
});
export type InvestorNomination = z.infer<typeof InvestorNominationSchema>;
