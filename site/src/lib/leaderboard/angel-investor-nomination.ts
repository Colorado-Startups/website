// Angel Investor Leaderboard nomination fields and parser.
// Raw personal capital figures and contact details stay in D1 only and purge after 180 days if unclaimed.

import { type AngelNomination, AngelNominationSchema, withHttps } from "@cs/shared";

import {
  cleanText,
  isChecked,
  parseNonNegativeNumber,
  parseWholeNumber,
  type StructuredParse,
  validateColoradoNomination,
} from "./org-nomination";

export const ANGEL_INVESTOR_NOMINATION_FIELDS = {
  angelName: "angel_name",
  website: "angel_website",
  hqCity: "hq_city",
  hqCounty: "hq_county",
  baseYear: "base_year",
  pastYearPersonalCapitalUsd: "past_year_personal_capital_usd",
  pastYearColoradoChecksCount: "past_year_colorado_checks_count",
  contactName: "contact_name",
  contactEmail: "contact_email",
  coloradoOnlyAttestation: "colorado_only_attestation",
  consentToPublish: "consent_to_publish",
  attestation: "attestation",
} as const;

export const ANGEL_INVESTOR_NOMINATE_PATH = "/angel-investors/nominate/";
export const ANGEL_INVESTOR_NOMINATE_THANKS_PATH = "/angel-investors/nominate/thanks/";
export const ANGEL_INVESTOR_NOMINATE_RETURN_PATHS = [ANGEL_INVESTOR_NOMINATE_PATH, "/angel-investors/"] as const;

const F = ANGEL_INVESTOR_NOMINATION_FIELDS;

export function parseAngelNominationForm(form: FormData): StructuredParse<AngelNomination> {
  const hqCounty = cleanText(form, F.hqCounty);
  const baseYear = parseWholeNumber(cleanText(form, F.baseYear));
  const checksRaw = cleanText(form, F.pastYearColoradoChecksCount);
  const candidate = {
    angel_name: cleanText(form, F.angelName),
    website: withHttps(cleanText(form, F.website)),
    hq_city: cleanText(form, F.hqCity),
    hq_county: hqCounty,
    base_year: baseYear,
    past_year_personal_capital_usd: parseNonNegativeNumber(cleanText(form, F.pastYearPersonalCapitalUsd), {
      allowDollar: true,
    }),
    ...(checksRaw ? { past_year_colorado_checks_count: parseWholeNumber(checksRaw) } : {}),
    contact_name: cleanText(form, F.contactName),
    contact_email: cleanText(form, F.contactEmail),
    colorado_only_attestation: isChecked(form, F.coloradoOnlyAttestation),
    consent_to_publish: isChecked(form, F.consentToPublish),
    attestation: isChecked(form, F.attestation),
  };
  return validateColoradoNomination(AngelNominationSchema, candidate, hqCounty, baseYear);
}
