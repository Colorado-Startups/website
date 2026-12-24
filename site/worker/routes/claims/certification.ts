// GET/POST /api/claims/certification: simple 5-question Steward Certification
// required once per email-verified member before claiming any profile across
// all 6 Colorado Startups directories and leaderboards.
//
// GET never leaks the answer key. POST grades server-side, requires 5/5 plus
// signed attestation, stores member_certifications, and completes the
// claim_certification quest.

import {
  CertSubmitSchema,
  CLAIM_CERT_QUESTIONS,
  CLAIM_CERT_VERSION,
  gradeStewardCertification,
  publicCertQuestions,
} from "@cs/shared";

import { checkSameOriginCsrf, readJsonCapped, readSessionMember } from "../../lib/auth";
import { getActiveCertification } from "../../lib/claims";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";

const ROUTE_PATH = "/api/claims/certification";

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  if (request.method === "GET") {
    const cert = await getActiveCertification(env.DB, member.id, CLAIM_CERT_VERSION);
    return json(
      {
        cert_version: CLAIM_CERT_VERSION,
        email_verified: member.email_verified_at !== null,
        certified: cert !== null,
        certification: cert
          ? {
              cert_version: cert.cert_version,
              score: cert.score,
              passed: cert.passed === 1,
              attested_at: cert.attested_at,
            }
          : null,
        questions: publicCertQuestions(),
      },
      200,
    );
  }

  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }
  if (!member.email_verified_at) {
    return json({ error: "verification_required" }, 403);
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = CertSubmitSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const graded = gradeStewardCertification(parsed.data.answers);
  if (!graded.passed) {
    return json(
      {
        ok: false,
        passed: false,
        score: graded.score,
        total: graded.total,
        missed: graded.missed,
        explanations: CLAIM_CERT_QUESTIONS.filter((q) => graded.missed.includes(q.id)).map((q) => ({
          id: q.id,
          pillar: q.pillar,
          explanation: q.explanation,
        })),
      },
      200,
    );
  }

  const nowIso = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO member_certifications (member_id, cert_version, score, passed, attested_at, created_at)
       VALUES (?, ?, ?, 1, ?, ?)
       ON CONFLICT(member_id, cert_version) DO UPDATE SET
         score = excluded.score,
         passed = 1,
         attested_at = excluded.attested_at`,
    ).bind(member.id, CLAIM_CERT_VERSION, graded.score, nowIso, nowIso),
    env.DB.prepare(
      "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'claim_certification', ?)",
    ).bind(member.id, nowIso),
  ]);

  return json(
    {
      ok: true,
      passed: true,
      cert_version: CLAIM_CERT_VERSION,
      score: graded.score,
      total: graded.total,
      attested_at: nowIso,
    },
    200,
  );
}
