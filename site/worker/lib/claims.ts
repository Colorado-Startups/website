// Helpers for unified profile claiming & Steward Certification across all 6
// Colorado Startups directories and leaderboards.
//
// URLs are stored as text only and never fetched (BRIEF hard constraint 11).

import {
  CLAIM_CERT_VERSION,
  matchesOrgEmailDomain,
  type ClaimDirectoryType,
  type ClaimEntityKind,
  type ClaimStatus,
  type ClaimVerificationMethod,
} from "@cs/shared";

import type { OpenData } from "../mcp/data";

export interface ProfileClaimRow {
  id: string;
  member_id: string;
  directory_type: ClaimDirectoryType;
  entity_kind: ClaimEntityKind;
  target_id: string | null;
  display_name: string;
  website_url: string | null;
  linkedin_url: string | null;
  role_title: string;
  status: ClaimStatus;
  verification_method: ClaimVerificationMethod;
  cert_version: string;
  attested_at: string;
  verified_at: string | null;
  dispute_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CertificationRow {
  member_id: string;
  cert_version: string;
  score: number;
  passed: number;
  attested_at: string;
  created_at: string;
}

export interface ListedEntityMatch {
  readonly id: string;
  readonly name: string;
  readonly website: string;
}

/** Looks up an existing listed entity by (directory_type, target_id, entity_kind) from ASSETS open data. */
export function findListedEntity(
  data: OpenData,
  directoryType: ClaimDirectoryType,
  targetId: string,
  entityKind?: ClaimEntityKind,
): ListedEntityMatch | null {
  if (directoryType === "startup") {
    const found = data.companies.find((c) => c.id === targetId);
    return found ? { id: found.id, name: found.name, website: found.website } : null;
  }
  if (directoryType === "investor") {
    if (entityKind === "individual") {
      const found = (data.angelInvestors ?? []).find((a) => a.id === targetId);
      return found ? { id: found.id, name: found.name, website: found.website } : null;
    }
    const found = data.investors.find((i) => i.id === targetId);
    return found ? { id: found.id, name: found.name, website: found.website } : null;
  }
  if (directoryType === "mentor") {
    const found = (data.mentors ?? []).find((m) => m.id === targetId);
    return found ? { id: found.id, name: found.name, website: found.website } : null;
  }
  if (directoryType === "sponsor") {
    const found = data.sponsors.find((s) => s.id === targetId);
    return found ? { id: found.id, name: found.name, website: found.website } : null;
  }
  // economic-development entities are typed directly on OpenData.
  if (directoryType === "economic-development") {
    const found = (data.economicDevelopment ?? []).find((e) => e.id === targetId);
    return found ? { id: found.id, name: found.name, website: found.website } : null;
  }
  return null;
}

export async function getActiveCertification(
  db: D1Database,
  memberId: string,
  certVersion: string = CLAIM_CERT_VERSION,
): Promise<CertificationRow | null> {
  const row = await db
    .prepare(
      `SELECT member_id, cert_version, score, passed, attested_at, created_at
       FROM member_certifications
       WHERE member_id = ? AND cert_version = ? AND passed = 1`,
    )
    .bind(memberId, certVersion)
    .first<CertificationRow>();
  return row ?? null;
}

/**
 * Determines verification outcome for a claim submission using one uniform rule
 * across all 6 directories/leaderboards.
 */
export function resolveClaimVerification(params: {
  directoryType: ClaimDirectoryType;
  entityKind: ClaimEntityKind;
  memberEmail: string;
  listedEntity: ListedEntityMatch | null;
  existingVerifiedByOther: boolean;
}): { status: ClaimStatus; verificationMethod: ClaimVerificationMethod } {
  if (params.existingVerifiedByOther) {
    return { status: "disputed", verificationMethod: "dispute_review" };
  }
  if (params.directoryType === "startuper") {
    return { status: "verified", verificationMethod: "self_verified" };
  }
  if (
    params.entityKind === "organization" &&
    params.listedEntity &&
    matchesOrgEmailDomain(params.memberEmail, params.listedEntity.website)
  ) {
    return { status: "verified", verificationMethod: "domain_match" };
  }
  return { status: "pending", verificationMethod: "manual_review" };
}

export function formatPublicClaim(row: ProfileClaimRow) {
  return {
    id: row.id,
    directory_type: row.directory_type,
    entity_kind: row.entity_kind,
    target_id: row.target_id,
    display_name: row.display_name,
    website_url: row.website_url,
    linkedin_url: row.linkedin_url,
    role_title: row.role_title,
    status: row.status,
    verification_method: row.verification_method,
    cert_version: row.cert_version,
    attested_at: row.attested_at,
    verified_at: row.verified_at,
    dispute_reason: row.dispute_reason,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
