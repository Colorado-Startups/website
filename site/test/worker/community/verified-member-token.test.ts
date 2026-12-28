import {
  base64UrlToBytes,
  exportMlDsa65PrivateSeed,
  generateMlDsa65KeyPair,
  ML_DSA_65_PUBLIC_KEY_BYTES,
} from "@colorado-startups/post-quantum-encrypted-logins/core";
import {
  createRemoteJwksVerifier,
  importKeyringFromJwks,
  type FederationJwksDocument,
} from "@colorado-startups/post-quantum-encrypted-logins/federation";
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import {
  SESSION_COOKIE_NAME,
  VERIFIED_MEMBER_AUDIENCES,
  VERIFIED_MEMBER_ISSUER,
  VERIFIED_SESSION_HEADER,
  verifyVerifiedMemberToken,
} from "../../../worker/lib/auth";
import {
  PQ_DSA_KID_V1,
  PQ_DSA_KID_V2,
  VERIFIED_SESSION_HMAC_KID_V1,
  type PqDsaEnv,
} from "../../../worker/lib/pq-crypto";
import { handle as handleSignup } from "../../../worker/routes/auth/signup";
import {
  handleIssue,
  handleJwks,
} from "../../../worker/routes/auth/verified-member-token";
import { resendHandlers } from "../l6/resend-handlers";
import { burstOver } from "../rate-limit";
import { server } from "../server";

const ORIGIN = "https://coloradostartups.org";
const AUTH_LIMIT = 10;
const TEST_HMAC_SECRET = "test-verified-session-hmac-secret-separate-from-pepper";

let ipSeq = 1;
const nextIp = () => `198.51.100.${(ipSeq++ % 240) + 1}`;

let dsaSeedV1 = "";
let dsaSeedV2 = "";

function makeReq(
  path: string,
  method: string,
  opts: {
    base?: string;
    body?: unknown;
    origin?: string | null;
    secFetchSite?: string | null;
    cookie?: string;
    ip?: string;
  } = {},
): Request {
  const base = opts.base ?? ORIGIN;
  const headers = new Headers();
  headers.set("CF-Connecting-IP", opts.ip ?? nextIp());
  if (opts.origin !== null) headers.set("Origin", opts.origin ?? base);
  if (opts.secFetchSite !== undefined && opts.secFetchSite !== null) {
    headers.set("Sec-Fetch-Site", opts.secFetchSite);
  }
  if (opts.cookie) headers.set("Cookie", opts.cookie);
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(opts.body);
  }
  return new Request(`${base}${path}`, { method, headers, body });
}

function getSetCookies(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === "function") return h.getSetCookie();
  const single = res.headers.get("Set-Cookie");
  return single ? [single] : [];
}

function extractCookiePair(res: Response, name: string): string | null {
  for (const c of getSetCookies(res)) {
    const first = c.split(";")[0]?.trim() ?? "";
    if (first.startsWith(`${name}=`)) return first;
  }
  return null;
}

function withKeys(extra: Partial<PqDsaEnv>): Env {
  return Object.assign(Object.create(env), {
    PQ_DSA_PRIVATE_SEED_V1: undefined,
    PQ_DSA_PRIVATE_SEED_V2: undefined,
    PQ_DSA_ACTIVE_KID: undefined,
    VERIFIED_SESSION_HMAC_SECRET_V1: undefined,
    VERIFIED_SESSION_HMAC_SECRET_V2: undefined,
    ...extra,
  }) as Env;
}

async function signupMember(
  email: string,
  opts: { verified?: boolean } = {},
): Promise<{ id: string; cookie: string }> {
  const resend = resendHandlers();
  server.use(...resend.handlers);
  const ctx = createExecutionContext();
  const res = await handleSignup(
    makeReq("/api/auth/signup", "POST", {
      body: {
        email,
        password: "correct-horse-battery-staple",
        display_name: "Founder One",
        consent_code_of_conduct: true,
        consent_terms: true,
        consent_privacy: true,
      },
    }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  expect(res.status).toBe(201);
  const cookie = extractCookiePair(res, SESSION_COOKIE_NAME);
  expect(cookie).toBeTruthy();

  const row = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  expect(row?.id).toBeTruthy();

  if (opts.verified !== false) {
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), row!.id)
      .run();
  }
  return { id: row!.id, cookie: cookie! };
}

beforeEach(async () => {
  if (!dsaSeedV1 || !dsaSeedV2) {
    const k1 = await generateMlDsa65KeyPair(true);
    const k2 = await generateMlDsa65KeyPair(true);
    dsaSeedV1 = await exportMlDsa65PrivateSeed(k1.privateKey);
    dsaSeedV2 = await exportMlDsa65PrivateSeed(k2.privateKey);
  }
  for (const table of [
    "member_sessions",
    "member_auth_tokens",
    "member_sources",
    "member_preferences",
    "member_quests",
    "community_members",
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

describe("WEB-3B verified-member ML-DSA-65 v2 & HMAC v1 dual-issuance (workerd)", () => {
  it("enforces auth, CSRF, email verification, host/audience allowlists, scopes, key presence, and rate limit", async () => {
    const keyedEnv = withKeys({
      PQ_DSA_PRIVATE_SEED_V1: dsaSeedV1,
      VERIFIED_SESSION_HMAC_SECRET_V1: TEST_HMAC_SECRET,
    });

    // Unauthenticated -> 401
    const unauth = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", { body: { audience: "leaderbeard" } }),
      keyedEnv,
    );
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("Cache-Control")).toContain("no-store");

    const verified = await signupMember("verified@example.org", { verified: true });

    // Cross-origin CSRF -> 403
    const csrf = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: verified.cookie,
        origin: "https://evil.example",
        body: { audience: "leaderbeard" },
      }),
      keyedEnv,
    );
    expect(csrf.status).toBe(403);

    // Untrusted issuer host (guild subdomain) -> 403
    const guildHost = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        base: "https://guild.coloradostartups.org",
        cookie: verified.cookie,
        body: { audience: "guildalf" },
      }),
      keyedEnv,
    );
    expect(guildHost.status).toBe(403);

    // Unverified email -> 403
    const unverified = await signupMember("unverified@example.org", { verified: false });
    const unvRes = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: unverified.cookie,
        body: { audience: "leaderbeard" },
      }),
      keyedEnv,
    );
    expect(unvRes.status).toBe(403);
    expect(await unvRes.json()).toEqual({ error: "email_unverified" });

    // Disallowed audiences -> 403
    for (const badAud of ["founders-guild", "unknown"]) {
      const badAudRes = await handleIssue(
        makeReq("/api/auth/verified-member-token", "POST", {
          cookie: verified.cookie,
          body: { audience: badAud },
        }),
        keyedEnv,
      );
      expect(badAudRes.status).toBe(403);
      expect(await badAudRes.json()).toEqual({ error: "audience_not_allowed" });
    }

    // Invalid scopes -> 400
    const badScope = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: verified.cookie,
        body: { audience: "leaderbeard", scopes: ["admin:root"] },
      }),
      keyedEnv,
    );
    expect(badScope.status).toBe(400);
    expect(await badScope.json()).toEqual({ error: "invalid_scope" });

    // Missing keys -> 503 fail closed (both token issuance and JWKS)
    const emptyEnv = withKeys({});
    const noKeys = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: verified.cookie,
        body: { audience: "leaderbeard" },
      }),
      emptyEnv,
    );
    expect(noKeys.status).toBe(503);
    expect(noKeys.headers.get("Cache-Control")).toContain("no-store");

    const noJwks = await handleJwks(
      new Request(`${ORIGIN}/.well-known/jwks.json`),
      emptyEnv,
    );
    expect(noJwks.status).toBe(503);
    expect(noJwks.headers.get("Cache-Control")).toContain("no-store");

    // Per-IP rate limit -> 429
    const statuses: number[] = [];
    for (let i = 0; i < burstOver(AUTH_LIMIT); i++) {
      const r = await handleIssue(
        makeReq("/api/auth/verified-member-token", "POST", {
          ip: "198.51.100.250",
          cookie: verified.cookie,
          body: { audience: "leaderbeard" },
        }),
        keyedEnv,
      );
      statuses.push(r.status);
    }
    expect(statuses).toContain(429);
  });

  it("dual-issues v2 ML-DSA-65 + v1 HMAC across all 3 audiences and enforces audience/exp/tamper/allowV1", async () => {
    const keyedEnv = withKeys({
      PQ_DSA_PRIVATE_SEED_V1: dsaSeedV1,
      VERIFIED_SESSION_HMAC_SECRET_V1: TEST_HMAC_SECRET,
    });
    const member = await signupMember("dual@example.org", { verified: true });

    for (const audience of VERIFIED_MEMBER_AUDIENCES) {
      const res = await handleIssue(
        makeReq("/api/auth/verified-member-token", "POST", {
          cookie: member.cookie,
          body: {
            audience,
            include_email: true,
            include_profile: true,
            scopes: ["openid", "profile", "email"],
          },
        }),
        keyedEnv,
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toContain("no-store");

      const data = (await res.json()) as {
        ok: boolean;
        token: string;
        token_v2: string;
        token_v1: string;
        header: string;
        version: string;
        algorithm: string;
        kid: string;
        iss: string;
        aud: string;
        sub: string;
        email_verified: boolean;
        expires_in: number;
      };
      expect(data.ok).toBe(true);
      expect(data.header).toBe(VERIFIED_SESSION_HEADER);
      expect(res.headers.get(VERIFIED_SESSION_HEADER)).toBe(data.token);
      expect(data.token).toBe(data.token_v2);
      expect(data.token_v2.startsWith(`v2.${PQ_DSA_KID_V1}.`)).toBe(true);
      expect(data.token_v1.startsWith(`v1.${VERIFIED_SESSION_HMAC_KID_V1}.`)).toBe(true);
      expect(data.version).toBe("v2");
      expect(data.algorithm).toBe("ML-DSA-65");
      expect(data.kid).toBe(PQ_DSA_KID_V1);
      expect(data.iss).toBe(VERIFIED_MEMBER_ISSUER);
      expect(data.aud).toBe(audience);
      expect(data.sub).toBe(member.id);
      expect(data.email_verified).toBe(true);
      expect(data.expires_in).toBe(300);

      // Verify both v2 and v1 for matching audience.
      const v2Check = await verifyVerifiedMemberToken(keyedEnv, data.token_v2, {
        expectedAud: audience,
        expectedScopes: ["openid", "email"],
      });
      expect(v2Check.ok).toBe(true);
      if (v2Check.ok) {
        expect(v2Check.version).toBe("v2");
        expect(v2Check.migratedFromV1).toBe(false);
        expect(v2Check.claims.sub).toBe(member.id);
        expect(v2Check.claims.email).toBe("dual@example.org");
        expect(v2Check.claims.displayName).toBe("Founder One");
      }

      const v1Check = await verifyVerifiedMemberToken(keyedEnv, data.token_v1, {
        expectedAud: audience,
        expectedScopes: ["openid", "email"],
      });
      expect(v1Check.ok).toBe(true);
      if (v1Check.ok) {
        expect(v1Check.version).toBe("v1");
        expect(v1Check.migratedFromV1).toBe(true);
      }

      // Cross-audience rejection for both v2 and v1.
      const otherAud = audience === "leaderbeard" ? "perkules" : "leaderbeard";
      const wrongV2 = await verifyVerifiedMemberToken(keyedEnv, data.token_v2, {
        expectedAud: otherAud,
      });
      expect(wrongV2.ok).toBe(false);
      if (!wrongV2.ok) expect(wrongV2.code).toBe("AUDIENCE_MISMATCH");

      const wrongV1 = await verifyVerifiedMemberToken(keyedEnv, data.token_v1, {
        expectedAud: otherAud,
      });
      expect(wrongV1.ok).toBe(false);
      if (!wrongV1.ok) expect(wrongV1.code).toBe("AUDIENCE_MISMATCH");

      // Issuer mismatch, expiry, tamper, and allowV1: false checks on leaderbeard tokens.
      if (audience === "leaderbeard") {
        const wrongIss = await verifyVerifiedMemberToken(keyedEnv, data.token_v2, {
          expectedAud: "leaderbeard",
          expectedIss: "https://other.example",
        });
        expect(wrongIss.ok).toBe(false);
        if (!wrongIss.ok) expect(wrongIss.code).toBe("ISSUER_MISMATCH");

        const expired = await verifyVerifiedMemberToken(keyedEnv, data.token_v2, {
          expectedAud: "leaderbeard",
          nowSeconds: Math.floor(Date.now() / 1000) + 400,
        });
        expect(expired.ok).toBe(false);
        if (!expired.ok) expect(expired.code).toBe("TOKEN_EXPIRED");

        const parts = data.token_v2.split(".");
        const sig = parts[3]!;
        parts[3] = `${sig.slice(0, -1)}${sig.at(-1) === "A" ? "B" : "A"}`;
        const tampered = await verifyVerifiedMemberToken(keyedEnv, parts.join("."), {
          expectedAud: "leaderbeard",
        });
        expect(tampered.ok).toBe(false);
        if (!tampered.ok) expect(tampered.code).toBe("INVALID_SIGNATURE");

        const v1Disabled = await verifyVerifiedMemberToken(keyedEnv, data.token_v1, {
          expectedAud: "leaderbeard",
          allowV1: false,
        });
        expect(v1Disabled.ok).toBe(false);
        if (!v1Disabled.ok) expect(v1Disabled.code).toBe("V1_DISABLED");

        const v2StillOk = await verifyVerifiedMemberToken(keyedEnv, data.token_v2, {
          expectedAud: "leaderbeard",
          allowV1: false,
        });
        expect(v2StillOk.ok).toBe(true);
      }
    }
  });

  it("supports v2-only mode and v1-only fallback mode", async () => {
    const member = await signupMember("modes@example.org", { verified: true });

    // v2-only mode
    const v2Env = withKeys({ PQ_DSA_PRIVATE_SEED_V1: dsaSeedV1 });
    const v2Res = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: member.cookie,
        body: { audience: "perkules" },
      }),
      v2Env,
    );
    expect(v2Res.status).toBe(200);
    const v2Body = (await v2Res.json()) as {
      token: string;
      token_v2: string | null;
      token_v1: string | null;
      version: string;
      algorithm: string;
    };
    expect(v2Body.version).toBe("v2");
    expect(v2Body.algorithm).toBe("ML-DSA-65");
    expect(v2Body.token_v2).toBe(v2Body.token);
    expect(v2Body.token_v1).toBeNull();

    // v1-only fallback mode
    const v1Env = withKeys({ VERIFIED_SESSION_HMAC_SECRET_V1: TEST_HMAC_SECRET });
    const v1Res = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: member.cookie,
        body: { audience: "guildalf" },
      }),
      v1Env,
    );
    expect(v1Res.status).toBe(200);
    const v1Body = (await v1Res.json()) as {
      token: string;
      token_v2: string | null;
      token_v1: string | null;
      version: string;
      algorithm: string;
    };
    expect(v1Body.version).toBe("v1");
    expect(v1Body.algorithm).toBe("HMAC-SHA256");
    expect(v1Body.token_v2).toBeNull();
    expect(v1Body.token_v1).toBe(v1Body.token);
    const v1Verify = await verifyVerifiedMemberToken(v1Env, v1Body.token, {
      expectedAud: "guildalf",
    });
    expect(v1Verify.ok).toBe(true);
    if (v1Verify.ok) expect(v1Verify.migratedFromV1).toBe(true);
  });

  it("rotates dsa-v1 -> dsa-v2 cleanly and publishes public-only AKP JWKS", async () => {
    const member = await signupMember("rotate@example.org", { verified: true });

    const v1Env = withKeys({ PQ_DSA_PRIVATE_SEED_V1: dsaSeedV1 });
    const t1Res = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: member.cookie,
        body: { audience: "leaderbeard" },
      }),
      v1Env,
    );
    const t1 = ((await t1Res.json()) as { token_v2: string }).token_v2;
    expect(t1.startsWith(`v2.${PQ_DSA_KID_V1}.`)).toBe(true);

    const dualEnv = withKeys({
      PQ_DSA_PRIVATE_SEED_V1: dsaSeedV1,
      PQ_DSA_PRIVATE_SEED_V2: dsaSeedV2,
    });
    const t2Res = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: member.cookie,
        body: { audience: "leaderbeard" },
      }),
      dualEnv,
    );
    const t2 = ((await t2Res.json()) as { token_v2: string }).token_v2;
    expect(t2.startsWith(`v2.${PQ_DSA_KID_V2}.`)).toBe(true);

    const jwksRes = await handleJwks(
      new Request(`${ORIGIN}/.well-known/jwks.json`),
      dualEnv,
    );
    expect(jwksRes.status).toBe(200);
    expect(jwksRes.headers.get("Cache-Control")).toBe("public, max-age=300");

    const jwks = (await jwksRes.json()) as FederationJwksDocument;
    expect(jwks.keys).toHaveLength(2);
    expect(jwks.keys.map((k) => k.kid).sort()).toEqual([PQ_DSA_KID_V1, PQ_DSA_KID_V2]);
    for (const key of jwks.keys) {
      expect(key.kty).toBe("AKP");
      expect(key.alg).toBe("ML-DSA-65");
      expect(key.use).toBe("sig");
      expect(key).not.toHaveProperty("priv");
      expect(key).not.toHaveProperty("d");
      expect(key).not.toHaveProperty("ext");
      expect(key).not.toHaveProperty("key_ops");
      if (key.kty === "AKP") {
        expect(base64UrlToBytes(key.pub)?.byteLength).toBe(ML_DSA_65_PUBLIC_KEY_BYTES);
      }
    }

    // Direct JWKS import and remote verifier validate both dsa-v1 and dsa-v2 tokens.
    const imported = await importKeyringFromJwks(jwks);
    expect(imported.mlDsa65Keys).toHaveLength(2);

    const remoteVerifier = createRemoteJwksVerifier({
      jwksUrl: `${ORIGIN}/.well-known/jwks.json`,
      fetchImpl: async () =>
        new Response(JSON.stringify(jwks), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });
    const r1 = await remoteVerifier.verifyAssertion(t1, {
      expectedIss: VERIFIED_MEMBER_ISSUER,
      expectedAud: "leaderbeard",
    });
    const r2 = await remoteVerifier.verifyAssertion(t2, {
      expectedIss: VERIFIED_MEMBER_ISSUER,
      expectedAud: "leaderbeard",
    });
    expect(r1.ok && r1.kid === PQ_DSA_KID_V1).toBe(true);
    expect(r2.ok && r2.kid === PQ_DSA_KID_V2).toBe(true);
  });

  it("sanitizes tabs, control characters, and over-length display_name when include_profile is true", async () => {
    const keyedEnv = withKeys({
      PQ_DSA_PRIVATE_SEED_V1: dsaSeedV1,
      VERIFIED_SESSION_HMAC_SECRET_V1: TEST_HMAC_SECRET,
    });
    const member = await signupMember("ctrl-name@example.org", { verified: true });
    const rawName = `Founder\tOne\u0007 ${"X".repeat(180)}`;
    await env.DB.prepare("UPDATE community_members SET display_name = ? WHERE id = ?")
      .bind(rawName, member.id)
      .run();

    const res = await handleIssue(
      makeReq("/api/auth/verified-member-token", "POST", {
        cookie: member.cookie,
        body: { audience: "leaderbeard", include_profile: true },
      }),
      keyedEnv,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { token_v2: string };
    const checked = await verifyVerifiedMemberToken(keyedEnv, data.token_v2, {
      expectedAud: "leaderbeard",
    });
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.claims.displayName).toBeDefined();
      expect(checked.claims.displayName!.length).toBeLessThanOrEqual(160);
      expect(checked.claims.displayName).toMatch(/^Founder One X+$/);
      expect(checked.claims.displayName).not.toMatch(/[\u0000-\u001f\u007f]/);
    }
  });
});
