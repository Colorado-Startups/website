// The investor nomination form's field names and parser. Pure and
// runtime-agnostic: it unit-tests in plain Node and runs in the Worker.
// Dollar figures stay private in D1 and are never copied into a notice email.

import { type InvestorNomination, InvestorNominationSchema, withHttps } from "@cs/shared";

import { isColoradoCounty } from "./counties";
import { parseUsd } from "./nomination";

export const INVESTOR_NOMINATION_FIELDS = {
  firmName: "firm_name",
  website: "firm_website",
  hqCity: "hq_city",
  hqCounty: "hq_county",
  investorType: "investor_type",
  baseYear: "base_year",
  coloradoDeployed3yr: "colorado_deployed_3yr_usd",
  pastYearInvested: "past_year_invested_usd",
  coloradoDeals3yrCount: "colorado_deals_3yr_count",
  totalAum: "total_aum_usd",
  contactName: "contact_name",
  contactEmail: "contact_email",
  coloradoOnlyAttestation: "colorado_only_attestation",
  consentToPublish: "consent_to_publish",
  attestation: "attestation",
} as const;

export const INVESTOR_NOMINATE_PATH = "/investors/nominate/";
export const INVESTOR_NOMINATE_THANKS_PATH = "/investors/nominate/thanks/";
export const INVESTOR_NOMINATE_RETURN_PATHS = [INVESTOR_NOMINATE_PATH, "/investors/"] as const;

const F = INVESTOR_NOMINATION_FIELDS;

function text(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim() : "";
}

function checked(form: FormData, name: string): boolean {
  return text(form, name).length > 0;
}

function parseWholeNumber(raw: string): number {
  const cleaned = raw.replace(/[\s,]/g, "");
  return /^\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN;
}

export type InvestorNominationParse = { ok: true; data: InvestorNomination } | { ok: false; fields: string[] };

export function parseInvestorNominationForm(form: FormData): InvestorNominationParse {
  const candidate = {
    firm_name: text(form, F.firmName),
    website: withHttps(text(form, F.website)),
    hq_city: text(form, F.hqCity),
    hq_county: text(form, F.hqCounty),
    investor_type: text(form, F.investorType),
    base_year: parseWholeNumber(text(form, F.baseYear)),
    colorado_deployed_3yr_usd: parseUsd(text(form, F.coloradoDeployed3yr)),
    ...(text(form, F.pastYearInvested) ? { past_year_invested_usd: parseUsd(text(form, F.pastYearInvested)) } : {}),
    colorado_deals_3yr_count: parseWholeNumber(text(form, F.coloradoDeals3yrCount)),
    ...(text(form, F.totalAum) ? { total_aum_usd: parseUsd(text(form, F.totalAum)) } : {}),
    contact_name: text(form, F.contactName),
    contact_email: text(form, F.contactEmail),
    colorado_only_attestation: checked(form, F.coloradoOnlyAttestation),
    consent_to_publish: checked(form, F.consentToPublish),
    attestation: checked(form, F.attestation),
  };

  const parsed = InvestorNominationSchema.safeParse(candidate);
  const fields = parsed.success ? [] : parsed.error.issues.map((issue) => String(issue.path[0] ?? "form"));
  if (!isColoradoCounty(candidate.hq_county)) fields.push("hq_county");
  if (candidate.base_year > new Date().getUTCFullYear()) fields.push("base_year");
  if (!parsed.success || fields.length > 0) return { ok: false, fields: [...new Set(fields)] };
  return { ok: true, data: parsed.data };
}
