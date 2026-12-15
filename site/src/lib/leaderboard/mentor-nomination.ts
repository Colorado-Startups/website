// Community mentor hour submission fields and parser. Pure and
// runtime-agnostic; hour logs stay in D1 and never enter notice emails.

import { type MentorNomination, MentorNominationSchema, withHttps } from "@cs/shared";

import {
  cleanText,
  isChecked,
  parseNonNegativeNumber,
  parseWholeNumber,
  type StructuredParse,
  validateColoradoNomination,
} from "./org-nomination";

export const MENTOR_NOMINATION_FIELDS = {
  mentorName: "mentor_name",
  website: "mentor_website",
  hqCity: "hq_city",
  hqCounty: "hq_county",
  mentorType: "mentor_type",
  baseYear: "base_year",
  pastYearMentoredHours: "past_year_mentored_hours",
  foundersMentoredCount: "founders_mentored_count",
  contactName: "contact_name",
  contactEmail: "contact_email",
  coloradoOnlyAttestation: "colorado_only_attestation",
  consentToPublish: "consent_to_publish",
  attestation: "attestation",
} as const;

export const MENTOR_NOMINATE_PATH = "/mentors/nominate/";
export const MENTOR_NOMINATE_THANKS_PATH = "/mentors/nominate/thanks/";
export const MENTOR_NOMINATE_RETURN_PATHS = [MENTOR_NOMINATE_PATH, "/mentors/"] as const;

const F = MENTOR_NOMINATION_FIELDS;

export function parseMentorNominationForm(form: FormData): StructuredParse<MentorNomination> {
  const hqCounty = cleanText(form, F.hqCounty);
  const baseYear = parseWholeNumber(cleanText(form, F.baseYear));
  const foundersRaw = cleanText(form, F.foundersMentoredCount);
  const candidate = {
    mentor_name: cleanText(form, F.mentorName),
    website: withHttps(cleanText(form, F.website)),
    hq_city: cleanText(form, F.hqCity),
    hq_county: hqCounty,
    mentor_type: cleanText(form, F.mentorType),
    base_year: baseYear,
    past_year_mentored_hours: parseNonNegativeNumber(cleanText(form, F.pastYearMentoredHours)),
    ...(foundersRaw ? { founders_mentored_count: parseWholeNumber(foundersRaw) } : {}),
    contact_name: cleanText(form, F.contactName),
    contact_email: cleanText(form, F.contactEmail),
    colorado_only_attestation: isChecked(form, F.coloradoOnlyAttestation),
    consent_to_publish: isChecked(form, F.consentToPublish),
    attestation: isChecked(form, F.attestation),
  };
  return validateColoradoNomination(MentorNominationSchema, candidate, hqCounty, baseYear);
}
