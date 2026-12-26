// Angel Investor Leaderboard contracts: publicly self-disclosed individual
// angel investors writing personal checks into Colorado startups.
// Pillar 1: Past-Year Verified Personal Capital Invested ($) + optional checks count.
// Pillar 2: 7-criterion World Impact Karma.

import * as z from "zod";

import { INVESTOR_STAGES } from "./investors";
import { REGION_IDS } from "./regions";
import { SlugSchema } from "./resource";

export const ANGEL_CHECK_SIZES = [
  "under-10k",
  "10k-25k",
  "25k-50k",
  "50k-100k",
  "100k-250k",
  "over-250k",
] as const;
export type AngelCheckSize = (typeof ANGEL_CHECK_SIZES)[number];

export const ANGEL_CO_DEPLOYED_RANGES = [
  "under-25k",
  "25k-100k",
  "100k-250k",
  "250k-1m",
  "over-1m",
] as const;
export type AngelColoradoDeployedRange = (typeof ANGEL_CO_DEPLOYED_RANGES)[number];

const url = z.url({ protocol: /^https?$/ });

const linkedinProfileUrl = z
  .url({ protocol: /^https$/ })
  .refine((raw) => {
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase().replace(/^www\./, "");
      if (u.protocol !== "https:" || u.username !== "" || u.password !== "") return false;
      if (host !== "linkedin.com") return false;
      if (u.search !== "" || u.hash !== "") return false;
      if (/%20|%40|\s/i.test(u.pathname)) return false;
      return /^\/in\/[^/?#\s]+\/?$/.test(u.pathname);
    } catch {
      return false;
    }
  }, "linkedin must be an https://www.linkedin.com/in/... profile URL");

export const AngelInvestorEntrySchema = z.object({
  id: SlugSchema,
  name: z.string().min(1).max(160),
  website: url,
  hq_city: z.string().min(1).max(60),
  region: z.enum([...REGION_IDS, "elsewhere"]).optional(),
  stages: z.array(z.enum(INVESTOR_STAGES)).min(1),
  check_size: z.enum(ANGEL_CHECK_SIZES).optional(),
  sectors: z.array(z.string().min(1).max(60)).min(1),
  role_headline: z.string().min(1).max(140).optional(),
  firm_affiliation: z.string().min(1).max(120).optional(),
  linkedin: linkedinProfileUrl.optional(),
  colorado_portfolio: z.array(z.string().min(1).max(160)).optional(),
  address: z.string().min(1).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  geo_source: url.optional(),
  description: z.string().min(1).max(220),
  sources: z.array(url).min(1),
});
export type AngelInvestorEntry = z.infer<typeof AngelInvestorEntrySchema>;

export const AngelInvestorEditionEntrySchema = z.object({
  angel: SlugSchema,
  name: z.string().min(1).max(160).optional(),
  group: z.string().min(1).max(80).optional(),
  rank: z.number().int().positive().optional(),
  colorado_deployed_range: z.enum(ANGEL_CO_DEPLOYED_RANGES).optional(),
});
export type AngelInvestorEditionEntry = z.infer<typeof AngelInvestorEditionEntrySchema>;

export const AngelInvestorEditionSchema = z
  .object({
    id: SlugSchema,
    title: z.string().min(1).max(120),
    kind: z.enum(["honorees", "verified"]),
    published: z.iso.date(),
    summary: z.string().max(400),
    method: z.string().max(1200),
    entries: z.array(AngelInvestorEditionEntrySchema).min(1),
  })
  .refine((e) => e.kind === "verified" || e.entries.every((x) => x.rank === undefined), {
    message: "honoree editions are unranked",
    path: ["entries"],
  });
export type AngelInvestorEdition = z.infer<typeof AngelInvestorEditionSchema>;

export const OpenAngelInvestorSchema = AngelInvestorEntrySchema.extend({
  groups: z.array(z.string()),
  region: z.enum([...REGION_IDS, "elsewhere"]),
  placement: z.enum(["inside", "surrounding", "statewide", "elsewhere"]).optional(),
  distance_km: z.number().nonnegative().optional(),
});
export type OpenAngelInvestor = z.infer<typeof OpenAngelInvestorSchema>;

export const AngelNominationSchema = z.object({
  angel_name: z.string().min(1).max(160),
  website: url.max(2048),
  hq_city: z.string().min(1).max(80),
  hq_county: z.string().min(1).max(60),
  base_year: z.number().int().min(2000).max(2100),
  past_year_personal_capital_usd: z.number().nonnegative(),
  past_year_colorado_checks_count: z.number().int().nonnegative().optional(),
  contact_name: z.string().min(1).max(120),
  contact_email: z.email(),
  colorado_only_attestation: z.literal(true),
  consent_to_publish: z.literal(true),
  attestation: z.literal(true),
});
export type AngelNomination = z.infer<typeof AngelNominationSchema>;
