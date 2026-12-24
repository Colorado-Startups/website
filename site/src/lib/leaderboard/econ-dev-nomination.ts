// Economic Development & SBDC impact submission fields and parser.
// Raw dollar figures and contact details stay in D1 only and purge after 180 days if unclaimed.

import { type EconDevNomination, EconDevNominationSchema, withHttps } from "@cs/shared";

import {
  cleanText,
  isChecked,
  parseNonNegativeNumber,
  parseWholeNumber,
  type StructuredParse,
  validateColoradoNomination,
} from "./org-nomination";

export const ECON_DEV_NOMINATION_FIELDS = {
  orgName: "org_name",
  website: "org_website",
  hqCity: "hq_city",
  hqCounty: "hq_county",
  orgType: "org_type",
  baseYear: "base_year",
  pastYearCapitalFacilitatedUsd: "past_year_capital_facilitated_usd",
  businessesAssistedCount: "businesses_assisted_count",
  jobsSupportedCount: "jobs_supported_count",
  contactName: "contact_name",
  contactEmail: "contact_email",
  coloradoOnlyAttestation: "colorado_only_attestation",
  consentToPublish: "consent_to_publish",
  attestation: "attestation",
} as const;

export const ECON_DEV_NOMINATE_PATH = "/economic-development/nominate/";
export const ECON_DEV_NOMINATE_THANKS_PATH = "/economic-development/nominate/thanks/";
export const ECON_DEV_NOMINATE_RETURN_PATHS = [ECON_DEV_NOMINATE_PATH, "/economic-development/"] as const;

const F = ECON_DEV_NOMINATION_FIELDS;

export function parseEconDevNominationForm(form: FormData): StructuredParse<EconDevNomination> {
  const hqCounty = cleanText(form, F.hqCounty);
  const baseYear = parseWholeNumber(cleanText(form, F.baseYear));
  const bizRaw = cleanText(form, F.businessesAssistedCount);
  const jobsRaw = cleanText(form, F.jobsSupportedCount);
  const candidate = {
    org_name: cleanText(form, F.orgName),
    website: withHttps(cleanText(form, F.website)),
    hq_city: cleanText(form, F.hqCity),
    hq_county: hqCounty,
    org_type: cleanText(form, F.orgType),
    base_year: baseYear,
    past_year_capital_facilitated_usd: parseNonNegativeNumber(cleanText(form, F.pastYearCapitalFacilitatedUsd), { allowDollar: true }),
    ...(bizRaw ? { businesses_assisted_count: parseWholeNumber(bizRaw) } : {}),
    ...(jobsRaw ? { jobs_supported_count: parseWholeNumber(jobsRaw) } : {}),
    contact_name: cleanText(form, F.contactName),
    contact_email: cleanText(form, F.contactEmail),
    colorado_only_attestation: isChecked(form, F.coloradoOnlyAttestation),
    consent_to_publish: isChecked(form, F.consentToPublish),
    attestation: isChecked(form, F.attestation),
  };
  return validateColoradoNomination(EconDevNominationSchema, candidate, hqCounty, baseYear);
}
