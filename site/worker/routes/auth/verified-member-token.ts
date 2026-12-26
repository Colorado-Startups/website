// Cross-origin ML-DSA-65 v2 verified-member token issuance & public JWKS (WEB-3B):
//   POST /api/auth/verified-member-token
//   GET  /.well-known/jwks.json
//
// Security invariants:
//   - Token issuance requires a verified community member session, passes
//     same-origin CSRF checks, per-IP and per-member AUTH_RATE_LIMIT, capped
//     body parsing, strict issuer origin allowlist (blocks guild.coloradostartups.org),
//     and explicit audience allowlist (leaderbeard, perkules, guildalf).
//   - Dual-issues v2 (ML-DSA-65) alongside legacy v1 (HMAC-SHA256) during
//     migration using separate dedicated secrets (never PASSWORD_PEPPER).
//   - Responses carrying tokens always set Cache-Control: no-store.
//   - /.well-known/jwks.json exposes public AKP ML-DSA-65 keys only.

import {
  attachVerifiedSessionHeader,
  buildFederationJwks,
} from "@colorado-startups/post-quantum-encrypted-logins/federation";
import * as z from "zod";

import {
  isVerifiedMemberAudience,
  issueVerifiedMemberTokens,
  MAX_AUTH_JSON_BYTES,
  readJsonCapped,
  readSessionMember,
  resolveVerifiedMemberIssuer,
  VERIFIED_MEMBER_SCOPES,
} from "../../lib/auth";
import { json } from "../../lib/forms";
import { guardAuthMutation, guardMemberRateLimit } from "../../lib/mfa";
import { loadMlDsa65Keyring } from "../../lib/pq-crypto";

const ROUTE_VERIFIED_MEMBER_TOKEN = "/api/auth/verified-member-token";

const NO_STORE_HEADERS: HeadersInit = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

const IssueTokenRequestSchema = z.object({
  audience: z.string().trim().min(1).max(64),
  include_email: z.boolean().optional(),
  include_profile: z.boolean().optional(),
  scopes: z.array(z.string().trim().min(1).max(64)).min(1).max(VERIFIED_MEMBER_SCOPES.length).optional(),
});

function jsonNoStore(body: unknown, status: number): Response {
  const res = json(body, status);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

/** POST /api/auth/verified-member-token */
export async function handleIssue(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_VERIFIED_MEMBER_TOKEN);
  if (blocked) return blocked;

  const issuer = resolveVerifiedMemberIssuer(request);
  if (!issuer) return jsonNoStore({ error: "forbidden" }, 403);

  const member = await readSessionMember(env.DB, request);
  if (!member) return jsonNoStore({ error: "unauthorized" }, 401);
  if (member.email_verified_at === null) {
    return jsonNoStore({ error: "email_unverified" }, 403);
  }

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_VERIFIED_MEMBER_TOKEN);
  if (memberBlocked) return memberBlocked;

  const body = await readJsonCapped(request, MAX_AUTH_JSON_BYTES);
  if (!body.ok) return jsonNoStore({ error: "invalid_request" }, 400);
  const parsed = IssueTokenRequestSchema.safeParse(body.data);
  if (!parsed.success) return jsonNoStore({ error: "invalid_request" }, 400);

  if (!isVerifiedMemberAudience(parsed.data.audience)) {
    return jsonNoStore({ error: "audience_not_allowed" }, 403);
  }

  const issued = await issueVerifiedMemberTokens(env, member, {
    audience: parsed.data.audience,
    issuer,
    includeEmail: parsed.data.include_email,
    includeProfile: parsed.data.include_profile,
    scopes: parsed.data.scopes,
  });
  if (!issued.ok) {
    const status =
      issued.error === "invalid_scope"
        ? 400
        : issued.error === "unavailable"
          ? 503
          : 403;
    return jsonNoStore({ error: issued.error }, status);
  }

  const headers = attachVerifiedSessionHeader(
    new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Pragma: "no-cache",
    }),
    issued.token,
  );
  return new Response(
    JSON.stringify({
      ok: true,
      token: issued.token,
      token_v2: issued.tokenV2,
      token_v1: issued.tokenV1,
      header: issued.header,
      version: issued.version,
      algorithm: issued.algorithm,
      kid: issued.kid,
      iss: issued.iss,
      aud: issued.aud,
      sub: issued.sub,
      email_verified: issued.emailVerified,
      expires_in: issued.expiresIn,
    }),
    { status: 200, headers },
  );
}

/** GET /.well-known/jwks.json */
export async function handleJwks(_request: Request, env: Env): Promise<Response> {
  let keyring: Awaited<ReturnType<typeof loadMlDsa65Keyring>> = null;
  try {
    keyring = await loadMlDsa65Keyring(env);
  } catch {
    console.error("dsa keyring unavailable");
    return jsonNoStore({ error: "unavailable" }, 503);
  }
  if (!keyring) {
    return jsonNoStore({ error: "unavailable" }, 503);
  }

  const doc = await buildFederationJwks({ mlDsa65Keys: keyring.verifyKeys });
  return new Response(JSON.stringify(doc), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
