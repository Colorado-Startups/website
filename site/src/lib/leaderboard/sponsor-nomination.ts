// Community sponsor dollar submission fields and parser. Pure and
// runtime-agnostic; dollar figures stay in D1 and never enter notice emails.

import { type SponsorNomination, SponsorNominationSchema, withHttps } from "@cs/shared";

import {
  cleanText,
  isChecked,
  parseNonNegativeNumber,
  parseWholeNumber,
  type StructuredParse,
  validateColoradoNomination,
} from "./org-nomination";

export const SPONSOR_NOMINATION_FIELDS = {
  sponsorName: "sponsor_name",
  website: "sponsor_website",
  hqCity: "hq_city",
  hqCounty: "hq_county",
  sponsorType: "sponsor_type",
  baseYear: "base_year",
  pastYearSponsoredUsd: "past_year_sponsored_usd",
  inKindValueUsd: "in_kind_value_usd",
  programsBackedCount: "programs_backed_count",
  contactName: "contact_name",
  contactEmail: "contact_email",
  coloradoOnlyAttestation: "colorado_only_attestation",
  consentToPublish: "consent_to_publish",
  attestation: "attestation",
} as const;

export const SPONSOR_NOMINATE_PATH = "/sponsor-leaderboard/nominate/";
export const SPONSOR_NOMINATE_THANKS_PATH = "/sponsor-leaderboard/nominate/thanks/";
export const SPONSOR_NOMINATE_RETURN_PATHS = [SPONSOR_NOMINATE_PATH, "/sponsor-leaderboard/"] as const;

const F = SPONSOR_NOMINATION_FIELDS;

export function parseSponsorNominationForm(form: FormData): StructuredParse<SponsorNomination> {
  const hqCounty = cleanText(form, F.hqCounty);
  const baseYear = parseWholeNumber(cleanText(form, F.baseYear));
  const inKindRaw = cleanText(form, F.inKindValueUsd);
  const programsRaw = cleanText(form, F.programsBackedCount);
  const candidate = {
    sponsor_name: cleanText(form, F.sponsorName),
    website: withHttps(cleanText(form, F.website)),
    hq_city: cleanText(form, F.hqCity),
    hq_county: hqCounty,
    sponsor_type: cleanText(form, F.sponsorType),
    base_year: baseYear,
    past_year_sponsored_usd: parseNonNegativeNumber(cleanText(form, F.pastYearSponsoredUsd), { allowDollar: true }),
    ...(inKindRaw ? { in_kind_value_usd: parseNonNegativeNumber(inKindRaw, { allowDollar: true }) } : {}),
    ...(programsRaw ? { programs_backed_count: parseWholeNumber(programsRaw) } : {}),
    contact_name: cleanText(form, F.contactName),
    contact_email: cleanText(form, F.contactEmail),
    colorado_only_attestation: isChecked(form, F.coloradoOnlyAttestation),
    consent_to_publish: isChecked(form, F.consentToPublish),
    attestation: isChecked(form, F.attestation),
  };
  return validateColoradoNomination(SponsorNominationSchema, candidate, hqCounty, baseYear);
}
