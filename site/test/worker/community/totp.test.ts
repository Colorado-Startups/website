import {
  exportMlKem768PrivateSeed,
  generateMlKem768KeyPair,
} from "@colorado-startups/post-quantum-encrypted-logins/core";
import { generateTotpCode } from "@colorado-startups/post-quantum-encrypted-logins/totp";
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LOGGED_IN_COOKIE_NAME, SESSION_COOKIE_NAME } from "../../../worker/lib/auth";
import { MFA_PENDING_COOKIE } from "../../../worker/lib/mfa";
import { parseEnvelopeHeader, PQ_KEM_KID_V1, PQ_KEM_KID_V2 } from "../../../worker/lib/pq-crypto";
import { handle as handleDeleteAccount } from "../../../worker/routes/account/delete";
import { handle as handleExport } from "../../../worker/routes/account/export";
import { handle as handleLogin } from "../../../worker/routes/auth/login";
import { handle as handleMe } from "../../../worker/routes/auth/me";
import {
  handleGenerate as handleRecoveryGenerate,
  handleRegenerate as handleRecoveryRegenerate,
  handleStatus as handleRecoveryStatus,
  handleVerify as handleRecoveryVerify,
} from "../../../worker/routes/auth/recovery-codes";
import { handle as handleSignup } from "../../../worker/routes/auth/signup";
import {
  handleConfirm as handleTotpConfirm,
  handleDisable as handleTotpDisable,
  handleEnroll as handleTotpEnroll,
  handleStatus as handleTotpStatus,
  handleVerify as handleTotpVerify,
} from "../../../worker/routes/auth/totp";
import { resendHandlers } from "../l6/resend-handlers";
import { burstOver } from "../rate-limit";
import { server } from "../server";

const ORIGIN = "https://coloradostartups.org";
const AUTH_LIMIT = 10;

let ipSeq = 1;
const nextIp = () => `203.0.113.${(ipSeq++ % 240) + 1}`;

let seedV1 = "";
let seedV2 = "";

function makeReq(
  path: string,
  method: string,
  opts: {
    body?: unknown;
    origin?: string | null;
    secFetchSite?: string | null;
    cookie?: string;
    ip?: string;
  } = {},
): Request {
  const headers = new Headers();
  headers.set("CF-Connecting-IP", opts.ip ?? nextIp());
  if (opts.origin !== null) headers.set("Origin", opts.origin ?? ORIGIN);
  if (opts.secFetchSite !== undefined && opts.secFetchSite !== null) {
    headers.set("Sec-Fetch-Site", opts.secFetchSite);
  }
  if (opts.cookie) headers.set("Cookie", opts.cookie);
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(opts.body);
  }
  return new Request(`${ORIGIN}${path}`, { method, headers, body });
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

async function runWithCtx(fn: (ctx: ExecutionContext) => Promise<Response>): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await fn(ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    ...env,
    PQ_KEM_PRIVATE_SEED_V1: seedV1,
    PQ_KEM_PRIVATE_SEED_V2: undefined,
    PQ_KEM_ACTIVE_KID: undefined,
    ...overrides,
  } as Env;
}

async function clearTables() {
  for (const t of [
    "member_recovery_codes",
    "member_totp_factors",
    "member_passkeys",
    "member_webauthn_challenges",
    "member_oauth_identities",
    "member_quests",
    "member_sources",
    "member_preferences",
    "member_auth_tokens",
    "member_sessions",
    "community_members",
    "email_suppressions",
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

async function signupMember(
  email: string,
  password = "CorrectHorseBattery123!",
  opts: { verifyEmail?: boolean } = {},
) {
  const res = await runWithCtx((ctx) =>
    handleSignup(
      makeReq("/api/auth/signup", "POST", {
        body: {
          email,
          password,
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
        },
      }),
      makeEnv(),
      ctx,
    ),
  );
  expect(res.status).toBe(201);
  const cookie = extractCookiePair(res, SESSION_COOKIE_NAME)!;
  const body = (await res.json()) as { member: { id: string; email: string } };
  if (opts.verifyEmail !== false) {
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), body.member.id)
      .run();
  }
  return { cookie, member: body.member, password };
}

async function enrollAndConfirmTotp(cookie: string, testEnv: Env) {
  const enrollRes = await handleTotpEnroll(
    makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }),
    testEnv,
  );
  expect(enrollRes.status).toBe(200);
  const enrolled = (await enrollRes.json()) as { secret: string; otpauth_uri: string };
  const ts = Math.floor(Date.now() / 1000);
  const { code } = await generateTotpCode(enrolled.secret, { timestampSeconds: ts });
  const confirmRes = await handleTotpConfirm(
    makeReq("/api/auth/totp/confirm", "POST", { cookie, body: { code } }),
    testEnv,
  );
  expect(confirmRes.status).toBe(200);
  return { secret: enrolled.secret, otpauthUri: enrolled.otpauth_uri, confirmCode: code, confirmTs: ts };
}

describe("WEB-1B TOTP & recovery-codes Worker APIs (workerd)", () => {
  beforeEach(async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    await clearTables();
    if (!seedV1 || !seedV2) {
      const k1 = await generateMlKem768KeyPair(true);
      const k2 = await generateMlKem768KeyPair(true);
      seedV1 = await exportMlKem768PrivateSeed(k1.privateKey);
      seedV2 = await exportMlKem768PrivateSeed(k2.privateKey);
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("blocks unverified email members from enrolling, confirming, generating, or regenerating", async () => {
    const testEnv = makeEnv();
    const { cookie } = await signupMember("unverified-mfa@example.org", undefined, {
      verifyEmail: false,
    });

    const enrollRes = await handleTotpEnroll(
      makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }),
      testEnv,
    );
    expect(enrollRes.status).toBe(403);
    expect(await enrollRes.json()).toEqual({ error: "email_unverified" });

    const confirmRes = await handleTotpConfirm(
      makeReq("/api/auth/totp/confirm", "POST", { cookie, body: { code: "123456" } }),
      testEnv,
    );
    expect(confirmRes.status).toBe(403);
    expect(await confirmRes.json()).toEqual({ error: "email_unverified" });

    const genRes = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }),
      testEnv,
    );
    expect(genRes.status).toBe(403);
    expect(await genRes.json()).toEqual({ error: "email_unverified" });

    const regenRes = await handleRecoveryRegenerate(
      makeReq("/api/auth/recovery-codes/regenerate", "POST", { cookie, body: { code: "123456" } }),
      testEnv,
    );
    expect(regenRes.status).toBe(403);
    expect(await regenRes.json()).toEqual({ error: "email_unverified" });
  });

  it("enrolls ML-KEM-768 encrypted TOTP, confirms once, omits secret afterward, and protects against overwrites", async () => {
    const testEnv = makeEnv();
    const { cookie, member } = await signupMember("totp-lifecycle@example.org");

    // Status before enrollment.
    const status0 = await handleTotpStatus(makeReq("/api/auth/totp/status", "GET", { cookie }), testEnv);
    expect(status0.status).toBe(200);
    expect(await status0.json()).toEqual({
      configured: true,
      enabled: false,
      pending: false,
      verified_at: null,
      algorithm: null,
      digits: null,
      period: null,
      recovery_codes_remaining: 0,
    });

    // First enrollment.
    const enroll1 = await handleTotpEnroll(
      makeReq("/api/auth/totp/enroll", "POST", { cookie }),
      testEnv,
    );
    expect(enroll1.status).toBe(200);
    expect(enroll1.headers.get("Cache-Control")).toBe("no-store");
    const body1 = (await enroll1.json()) as {
      ok: boolean;
      secret: string;
      otpauth_uri: string;
      algorithm: string;
      digits: number;
      period: number;
    };
    expect(body1.ok).toBe(true);
    expect(body1.otpauth_uri).toContain("Colorado+Startups");
    expect(body1.algorithm).toBe("SHA-1");
    expect(body1.digits).toBe(6);
    expect(body1.period).toBe(30);
    expect(JSON.stringify(body1)).not.toContain("encrypted_secret");

    // Allowing replacement of unverified enrollment.
    const enroll2 = await handleTotpEnroll(
      makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }),
      testEnv,
    );
    expect(enroll2.status).toBe(200);
    const body2 = (await enroll2.json()) as { secret: string; otpauth_uri: string };
    expect(body2.secret).not.toBe(body1.secret);

    // D1 stores ML-KEM-768 envelope, never plaintext seed.
    const stored = await env.DB.prepare(
      "SELECT encrypted_secret, verified_at, last_used_step FROM member_totp_factors WHERE member_id = ?",
    )
      .bind(member.id)
      .first<{ encrypted_secret: string; verified_at: string | null; last_used_step: number | null }>();
    expect(stored).not.toBeNull();
    expect(stored!.encrypted_secret).not.toContain(body2.secret);
    expect(parseEnvelopeHeader(stored!.encrypted_secret)).toEqual({
      version: "pqe1",
      kid: PQ_KEM_KID_V1,
    });
    expect(stored!.verified_at).toBeNull();

    // Pending status reflects unverified factor without leaking secrets.
    const statusPending = await handleTotpStatus(
      makeReq("/api/auth/totp/status", "GET", { cookie }),
      testEnv,
    );
    const pendingText = await statusPending.text();
    expect(pendingText).not.toContain("encrypted_secret");
    expect(pendingText).not.toContain("last_used_step");
    expect(JSON.parse(pendingText)).toMatchObject({ enabled: false, pending: true });

    // Confirm rejects wrong code.
    const badConfirm = await handleTotpConfirm(
      makeReq("/api/auth/totp/confirm", "POST", { cookie, body: { code: "000000" } }),
      testEnv,
    );
    expect(badConfirm.status).toBe(401);
    expect(await badConfirm.json()).toEqual({ error: "invalid_code" });

    // Confirm with valid code enables MFA and returns no secret/uri/envelope.
    const { code } = await generateTotpCode(body2.secret);
    const confirmRes = await handleTotpConfirm(
      makeReq("/api/auth/totp/confirm", "POST", { cookie, body: { code } }),
      testEnv,
    );
    expect(confirmRes.status).toBe(200);
    const confirmText = await confirmRes.text();
    expect(confirmText).not.toContain(body2.secret);
    expect(confirmText).not.toContain("otpauth_uri");
    expect(confirmText).not.toContain("encrypted_secret");
    expect(JSON.parse(confirmText)).toMatchObject({
      ok: true,
      enabled: true,
      recovery_codes_remaining: 0,
    });

    // Re-confirming returns 409 already_confirmed.
    const reconfirm = await handleTotpConfirm(
      makeReq("/api/auth/totp/confirm", "POST", { cookie, body: { code } }),
      testEnv,
    );
    expect(reconfirm.status).toBe(409);
    expect(await reconfirm.json()).toEqual({ error: "already_confirmed" });

    // Re-enrolling while active returns 409 already_enrolled and preserves active envelope.
    const reenroll = await handleTotpEnroll(
      makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }),
      testEnv,
    );
    expect(reenroll.status).toBe(409);
    expect(await reenroll.json()).toEqual({ error: "already_enrolled" });

    const storedAfter = await env.DB.prepare(
      "SELECT encrypted_secret FROM member_totp_factors WHERE member_id = ?",
    )
      .bind(member.id)
      .first<{ encrypted_secret: string }>();
    expect(storedAfter!.encrypted_secret).toBe(stored!.encrypted_secret);
  });

  it("enforces +/-1 window skew tolerance and monotonic replay protection", async () => {
    vi.useFakeTimers();
    const t0Ms = Date.parse("2026-12-25T12:00:15Z");
    const t0Sec = Math.floor(t0Ms / 1000);
    vi.setSystemTime(t0Ms);

    const testEnv = makeEnv();
    const { cookie } = await signupMember("totp-skew@example.org");
    const { secret, confirmCode } = await enrollAndConfirmTotp(cookie, testEnv);

    // Immediate replay of the confirmation code fails.
    const replayConfirm = await handleTotpVerify(
      makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: confirmCode } }),
      testEnv,
    );
    expect(replayConfirm.status).toBe(401);
    expect(await replayConfirm.json()).toEqual({ error: "invalid_code" });

    // Advance one full step (+30s).
    const t1Ms = t0Ms + 30_000;
    const t1Sec = t0Sec + 30;
    vi.setSystemTime(t1Ms);

    const codePrev2 = (await generateTotpCode(secret, { timestampSeconds: t1Sec - 60 })).code;
    const codePrev1 = (await generateTotpCode(secret, { timestampSeconds: t1Sec - 30 })).code;
    const codeCurr = (await generateTotpCode(secret, { timestampSeconds: t1Sec })).code;
    const codeNext1 = (await generateTotpCode(secret, { timestampSeconds: t1Sec + 30 })).code;
    const codeNext2 = (await generateTotpCode(secret, { timestampSeconds: t1Sec + 60 })).code;

    // -2 and +2 steps fail.
    expect(
      (await handleTotpVerify(makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: codePrev2 } }), testEnv))
        .status,
    ).toBe(401);
    expect(
      (await handleTotpVerify(makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: codeNext2 } }), testEnv))
        .status,
    ).toBe(401);

    // -1 step equals last_used_step (from confirm) so replay is blocked.
    expect(
      (await handleTotpVerify(makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: codePrev1 } }), testEnv))
        .status,
    ).toBe(401);

    // Current step succeeds.
    const currOk = await handleTotpVerify(
      makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: codeCurr } }),
      testEnv,
    );
    expect(currOk.status).toBe(200);
    expect(await currOk.json()).toEqual({ ok: true, verified: true, mode: "totp" });

    // Replay of current step fails.
    expect(
      (await handleTotpVerify(makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: codeCurr } }), testEnv))
        .status,
    ).toBe(401);

    // +1 skew step succeeds and advances last_used_step.
    expect(
      (await handleTotpVerify(makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: codeNext1 } }), testEnv))
        .status,
    ).toBe(200);

    // Now even current step is behind last_used_step and fails.
    expect(
      (await handleTotpVerify(makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: codeCurr } }), testEnv))
        .status,
    ).toBe(401);
  });

  it("supports ML-KEM-768 key rotation (v1 -> v2) and rejects cross-member AAD transplantation", async () => {
    vi.useFakeTimers();
    const baseMs = Date.parse("2026-12-25T13:00:15Z");
    vi.setSystemTime(baseMs);

    const v1Env = makeEnv({ PQ_KEM_PRIVATE_SEED_V1: seedV1, PQ_KEM_PRIVATE_SEED_V2: undefined });
    const bothEnv = makeEnv({ PQ_KEM_PRIVATE_SEED_V1: seedV1, PQ_KEM_PRIVATE_SEED_V2: seedV2 });

    const alice = await signupMember("alice-kem@example.org");
    const bob = await signupMember("bob-kem@example.org");

    // Alice enrolls under kem-v1.
    const aliceTotp = await enrollAndConfirmTotp(alice.cookie, v1Env);
    // Bob enrolls under both (defaults to kem-v2).
    const bobTotp = await enrollAndConfirmTotp(bob.cookie, bothEnv);

    const aliceRow = await env.DB.prepare(
      "SELECT encrypted_secret FROM member_totp_factors WHERE member_id = ?",
    )
      .bind(alice.member.id)
      .first<{ encrypted_secret: string }>();
    const bobRow = await env.DB.prepare(
      "SELECT encrypted_secret FROM member_totp_factors WHERE member_id = ?",
    )
      .bind(bob.member.id)
      .first<{ encrypted_secret: string }>();
    expect(parseEnvelopeHeader(aliceRow!.encrypted_secret)?.kid).toBe(PQ_KEM_KID_V1);
    expect(parseEnvelopeHeader(bobRow!.encrypted_secret)?.kid).toBe(PQ_KEM_KID_V2);

    // Alice can still verify under dual-key env.
    vi.setSystemTime(baseMs + 30_000);
    const aliceNext = (await generateTotpCode(aliceTotp.secret)).code;
    const aliceVerify = await handleTotpVerify(
      makeReq("/api/auth/totp/verify", "POST", { cookie: alice.cookie, body: { code: aliceNext } }),
      bothEnv,
    );
    expect(aliceVerify.status).toBe(200);

    // Transplant Alice's encrypted_secret onto Bob's row -> AAD mismatch rejects Alice's valid code.
    await env.DB.prepare("UPDATE member_totp_factors SET encrypted_secret = ? WHERE member_id = ?")
      .bind(aliceRow!.encrypted_secret, bob.member.id)
      .run();
    const bobAttack = await handleTotpVerify(
      makeReq("/api/auth/totp/verify", "POST", { cookie: bob.cookie, body: { code: aliceNext } }),
      bothEnv,
    );
    expect(bobAttack.status).toBe(401);
    expect(await bobAttack.json()).toEqual({ error: "invalid_code" });
    expect(bobTotp.secret).toBeTruthy();
  });

  it("handles recovery code generation, single-use normalized consumption, isolation, and regeneration", async () => {
    vi.useFakeTimers();
    const baseMs = Date.parse("2026-12-25T14:00:15Z");
    vi.setSystemTime(baseMs);

    const testEnv = makeEnv();
    const alice = await signupMember("alice-rec@example.org");
    const bob = await signupMember("bob-rec@example.org");

    // Cannot generate before TOTP is confirmed.
    const earlyGen = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie: alice.cookie, body: {} }),
      testEnv,
    );
    expect(earlyGen.status).toBe(409);
    expect(await earlyGen.json()).toEqual({ error: "totp_required" });

    const aliceTotp = await enrollAndConfirmTotp(alice.cookie, testEnv);
    await enrollAndConfirmTotp(bob.cookie, testEnv);

    // Generate 10 codes for Alice.
    const genRes = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie: alice.cookie, body: {} }),
      testEnv,
    );
    expect(genRes.status).toBe(201);
    expect(genRes.headers.get("Cache-Control")).toBe("no-store");
    const genBody = (await genRes.json()) as { ok: boolean; codes: string[]; remaining: number };
    expect(genBody.ok).toBe(true);
    expect(genBody.codes).toHaveLength(10);
    expect(genBody.remaining).toBe(10);

    // D1 stores only hashed digests.
    const dbRows = await env.DB.prepare(
      "SELECT code_hash FROM member_recovery_codes WHERE member_id = ?",
    )
      .bind(alice.member.id)
      .all<{ code_hash: string }>();
    expect(dbRows.results).toHaveLength(10);
    for (const c of genBody.codes) {
      expect(dbRows.results!.some((r) => r.code_hash.includes(c))).toBe(false);
    }

    // Second /generate fails with 409 already_generated.
    const dupGen = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie: alice.cookie, body: {} }),
      testEnv,
    );
    expect(dupGen.status).toBe(409);
    expect(await dupGen.json()).toEqual({ error: "already_generated" });

    // Status reports remaining without exposing codes.
    const statusRes = await handleRecoveryStatus(
      makeReq("/api/auth/recovery-codes/status", "GET", { cookie: alice.cookie }),
      testEnv,
    );
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({ enabled: true, remaining: 10, total: 10 });

    // Normalized lowercase + spaces code succeeds once.
    const code0 = genBody.codes[0]!;
    const use0 = await handleRecoveryVerify(
      makeReq("/api/auth/recovery-codes/verify", "POST", {
        cookie: alice.cookie,
        body: { code: code0.toLowerCase().replaceAll("-", " ") },
      }),
      testEnv,
    );
    expect(use0.status).toBe(200);
    expect(await use0.json()).toEqual({
      ok: true,
      verified: true,
      mode: "recovery_code",
      remaining: 9,
    });

    // Reusing consumed code fails.
    const reuse0 = await handleRecoveryVerify(
      makeReq("/api/auth/recovery-codes/verify", "POST", {
        cookie: alice.cookie,
        body: { code: code0 },
      }),
      testEnv,
    );
    expect(reuse0.status).toBe(401);
    expect(await reuse0.json()).toEqual({ error: "invalid_code" });

    // Bob cannot consume Alice's unused recovery code.
    const code1 = genBody.codes[1]!;
    const crossUse = await handleRecoveryVerify(
      makeReq("/api/auth/recovery-codes/verify", "POST", {
        cookie: bob.cookie,
        body: { code: code1 },
      }),
      testEnv,
    );
    expect(crossUse.status).toBe(401);

    // Regenerate rejects invalid or replayed TOTP code.
    const badRegen = await handleRecoveryRegenerate(
      makeReq("/api/auth/recovery-codes/regenerate", "POST", {
        cookie: alice.cookie,
        body: { code: aliceTotp.confirmCode },
      }),
      testEnv,
    );
    expect(badRegen.status).toBe(401);

    // Regenerate succeeds with a fresh live TOTP code and invalidates old codes.
    vi.setSystemTime(baseMs + 30_000);
    const freshTotp = (await generateTotpCode(aliceTotp.secret)).code;
    const regenRes = await handleRecoveryRegenerate(
      makeReq("/api/auth/recovery-codes/regenerate", "POST", {
        cookie: alice.cookie,
        body: { code: freshTotp },
      }),
      testEnv,
    );
    expect(regenRes.status).toBe(200);
    const regenBody = (await regenRes.json()) as { ok: boolean; codes: string[]; remaining: number };
    expect(regenBody.ok).toBe(true);
    expect(regenBody.codes).toHaveLength(10);
    expect(regenBody.remaining).toBe(10);

    const oldAfterRegen = await handleRecoveryVerify(
      makeReq("/api/auth/recovery-codes/verify", "POST", {
        cookie: alice.cookie,
        body: { code: code1 },
      }),
      testEnv,
    );
    expect(oldAfterRegen.status).toBe(401);

    const newWorks = await handleRecoveryVerify(
      makeReq("/api/auth/recovery-codes/verify", "POST", {
        cookie: alice.cookie,
        body: { code: regenBody.codes[0]! },
      }),
      testEnv,
    );
    expect(newWorks.status).toBe(200);
    expect(await newWorks.json()).toMatchObject({ ok: true, remaining: 9 });
  });

  it("challenges MFA-enabled password logins with cs_mfa_pending and completes via TOTP or recovery code", async () => {
    vi.useFakeTimers();
    const baseMs = Date.parse("2026-12-25T15:00:15Z");
    vi.setSystemTime(baseMs);

    const testEnv = makeEnv();
    const { cookie, member, password } = await signupMember("mfa-login@example.org");

    // Without MFA confirmed, login still issues a session directly.
    const plainLogin = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: member.email, password, mode: "password" },
        }),
        testEnv,
        ctx,
      ),
    );
    expect(plainLogin.status).toBe(200);
    expect(extractCookiePair(plainLogin, SESSION_COOKIE_NAME)).toBeTruthy();

    // Enroll & confirm TOTP + generate recovery codes.
    const totp = await enrollAndConfirmTotp(cookie, testEnv);
    const genRes = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }),
      testEnv,
    );
    const { codes } = (await genRes.json()) as { codes: string[] };

    // Password login now returns mfa_required + cs_mfa_pending and NO session cookie.
    const mfaLogin1 = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: member.email, password, mode: "password" },
        }),
        testEnv,
        ctx,
      ),
    );
    expect(mfaLogin1.status).toBe(200);
    expect(await mfaLogin1.json()).toEqual({
      ok: true,
      mode: "mfa_required",
      mfa_required: true,
      methods: ["totp", "recovery_code"],
    });
    expect(extractCookiePair(mfaLogin1, SESSION_COOKIE_NAME)).toBeNull();
    expect(extractCookiePair(mfaLogin1, LOGGED_IN_COOKIE_NAME)).toBeNull();
    const pendingCookie1 = extractCookiePair(mfaLogin1, MFA_PENDING_COOKIE);
    expect(pendingCookie1).toBeTruthy();
    const pendingHeader1 = getSetCookies(mfaLogin1).find((c) => c.startsWith(`${MFA_PENDING_COOKIE}=`))!;
    expect(pendingHeader1).toContain("HttpOnly");
    expect(pendingHeader1).toContain("Secure");
    expect(pendingHeader1).toContain("SameSite=Lax");
    expect(pendingHeader1).not.toMatch(/;\s*Domain=/i);

    // cs_mfa_pending cannot access authenticated endpoints.
    expect(
      (await handleMe(makeReq("/api/auth/me", "GET", { cookie: pendingCookie1! }), testEnv)).status,
    ).toBe(401);
    expect(
      (await handleTotpStatus(makeReq("/api/auth/totp/status", "GET", { cookie: pendingCookie1! }), testEnv))
        .status,
    ).toBe(401);

    // Complete login via TOTP.
    vi.setSystemTime(baseMs + 30_000);
    const loginCode = (await generateTotpCode(totp.secret)).code;
    const verifyRes = await handleTotpVerify(
      makeReq("/api/auth/totp/verify", "POST", {
        cookie: pendingCookie1!,
        body: { code: loginCode },
      }),
      testEnv,
    );
    expect(verifyRes.status).toBe(200);
    const verifyCookies = getSetCookies(verifyRes);
    expect(verifyCookies.some((c) => c.startsWith(`${MFA_PENDING_COOKIE}=;`) && c.includes("Max-Age=0"))).toBe(true);
    const sessionCookie1 = extractCookiePair(verifyRes, SESSION_COOKIE_NAME);
    expect(sessionCookie1).toBeTruthy();
    expect(extractCookiePair(verifyRes, LOGGED_IN_COOKIE_NAME)).toBe(`${LOGGED_IN_COOKIE_NAME}=1`);
    expect(await verifyRes.json()).toMatchObject({
      ok: true,
      verified: true,
      mode: "totp",
      member: { id: member.id, email: member.email },
    });

    // Session works on /api/auth/me.
    expect(
      (await handleMe(makeReq("/api/auth/me", "GET", { cookie: sessionCookie1! }), testEnv)).status,
    ).toBe(200);

    // Second login completed via single-use recovery code.
    const mfaLogin2 = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: member.email, password, mode: "password" },
        }),
        testEnv,
        ctx,
      ),
    );
    const pendingCookie2 = extractCookiePair(mfaLogin2, MFA_PENDING_COOKIE)!;
    const recLoginRes = await handleRecoveryVerify(
      makeReq("/api/auth/recovery-codes/verify", "POST", {
        cookie: pendingCookie2,
        body: { code: codes[0]! },
      }),
      testEnv,
    );
    expect(recLoginRes.status).toBe(200);
    expect(extractCookiePair(recLoginRes, SESSION_COOKIE_NAME)).toBeTruthy();
    expect(await recLoginRes.json()).toMatchObject({
      ok: true,
      verified: true,
      mode: "recovery_code",
      remaining: 9,
      member: { id: member.id },
    });

    // Changing password_hash invalidates any issued cs_mfa_pending cookie.
    const mfaLogin3 = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: member.email, password, mode: "password" },
        }),
        testEnv,
        ctx,
      ),
    );
    const pendingCookie3 = extractCookiePair(mfaLogin3, MFA_PENDING_COOKIE)!;
    await env.DB.prepare("UPDATE community_members SET password_hash = ? WHERE id = ?")
      .bind("v1$pbkdf2-sha256$100000$CHANGED$CHANGED", member.id)
      .run();

    vi.setSystemTime(baseMs + 60_000);
    const nextCode = (await generateTotpCode(totp.secret)).code;
    const stalePending = await handleTotpVerify(
      makeReq("/api/auth/totp/verify", "POST", {
        cookie: pendingCookie3,
        body: { code: nextCode },
      }),
      testEnv,
    );
    expect(stalePending.status).toBe(401);
    expect(await stalePending.json()).toEqual({ error: "unauthorized" });
    expect(
      getSetCookies(stalePending).some(
        (c) => c.startsWith(`${MFA_PENDING_COOKIE}=;`) && c.includes("Max-Age=0"),
      ),
    ).toBe(true);

    // Invalid cs_mfa_pending on /recovery-codes/verify also clears the stale cookie.
    const staleRecPending = await handleRecoveryVerify(
      makeReq("/api/auth/recovery-codes/verify", "POST", {
        cookie: pendingCookie3,
        body: { code: codes[1]! },
      }),
      testEnv,
    );
    expect(staleRecPending.status).toBe(401);
    expect(await staleRecPending.json()).toEqual({ error: "unauthorized" });
    expect(
      getSetCookies(staleRecPending).some(
        (c) => c.startsWith(`${MFA_PENDING_COOKIE}=;`) && c.includes("Max-Age=0"),
      ),
    ).toBe(true);
  });

  it("supports canceling pending enrollment and disabling confirmed TOTP with step-up proof", async () => {
    vi.useFakeTimers();
    const baseMs = Date.parse("2026-12-25T16:00:15Z");
    vi.setSystemTime(baseMs);

    const testEnv = makeEnv();
    const { cookie, member } = await signupMember("totp-disable@example.org");

    // Cancel unverified pending enrollment with empty body.
    const enrollPending = await handleTotpEnroll(
      makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }),
      testEnv,
    );
    expect(enrollPending.status).toBe(200);
    const cancelRes = await handleTotpDisable(
      makeReq("/api/auth/totp/disable", "POST", { cookie, body: {} }),
      testEnv,
    );
    expect(cancelRes.status).toBe(200);
    expect(await cancelRes.json()).toEqual({ ok: true, enabled: false });

    // Confirm TOTP + generate codes.
    const totp = await enrollAndConfirmTotp(cookie, testEnv);
    const genRes = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }),
      testEnv,
    );
    const { codes } = (await genRes.json()) as { codes: string[] };

    // Disable without proof fails 400.
    const noProof = await handleTotpDisable(
      makeReq("/api/auth/totp/disable", "POST", { cookie, body: {} }),
      testEnv,
    );
    expect(noProof.status).toBe(400);
    expect(await noProof.json()).toEqual({ error: "verification_required" });

    // Wrong code fails 401.
    const badProof = await handleTotpDisable(
      makeReq("/api/auth/totp/disable", "POST", { cookie, body: { code: "000000" } }),
      testEnv,
    );
    expect(badProof.status).toBe(401);

    // Valid TOTP code disables and clears both tables.
    vi.setSystemTime(baseMs + 30_000);
    const liveCode = (await generateTotpCode(totp.secret)).code;
    const disableTotpRes = await handleTotpDisable(
      makeReq("/api/auth/totp/disable", "POST", { cookie, body: { code: liveCode } }),
      testEnv,
    );
    expect(disableTotpRes.status).toBe(200);
    expect(await disableTotpRes.json()).toEqual({ ok: true, enabled: false });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM member_totp_factors WHERE member_id = ?")
        .bind(member.id)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM member_recovery_codes WHERE member_id = ?")
        .bind(member.id)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });
    expect(codes).toHaveLength(10);

    // Re-enroll & disable using a valid recovery code.
    await enrollAndConfirmTotp(cookie, testEnv);
    const genRes2 = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }),
      testEnv,
    );
    const { codes: codes2 } = (await genRes2.json()) as { codes: string[] };
    const disableByRec = await handleTotpDisable(
      makeReq("/api/auth/totp/disable", "POST", { cookie, body: { recovery_code: codes2[0]! } }),
      testEnv,
    );
    expect(disableByRec.status).toBe(200);
    expect(await disableByRec.json()).toEqual({ ok: true, enabled: false });
  });

  it("exposes only safe MFA metadata in /api/account/export and cascades on /api/account/delete", async () => {
    const testEnv = makeEnv();
    const { cookie, member } = await signupMember("totp-export@example.org");
    const totp = await enrollAndConfirmTotp(cookie, testEnv);
    const genRes = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }),
      testEnv,
    );
    const { codes } = (await genRes.json()) as { codes: string[] };

    const expRes = await handleExport(makeReq("/api/account/export", "GET", { cookie }), testEnv);
    expect(expRes.status).toBe(200);
    const expText = await expRes.text();
    expect(expText).not.toContain("encrypted_secret");
    expect(expText).not.toContain("last_used_step");
    expect(expText).not.toContain("code_hash");
    expect(expText).not.toContain(totp.secret);
    for (const c of codes) {
      expect(expText).not.toContain(c);
    }
    const expJson = JSON.parse(expText) as {
      totp: { enabled: boolean; algorithm: string; digits: number; period: number } | null;
      recovery_codes_remaining: number;
    };
    expect(expJson.totp).toMatchObject({
      enabled: true,
      algorithm: "SHA-1",
      digits: 6,
      period: 30,
    });
    expect(expJson.recovery_codes_remaining).toBe(10);

    const delRes = await handleDeleteAccount(
      makeReq("/api/account/delete", "POST", { cookie, body: {} }),
      testEnv,
    );
    expect(delRes.status).toBe(200);
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM member_totp_factors WHERE member_id = ?")
        .bind(member.id)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM member_recovery_codes WHERE member_id = ?")
        .bind(member.id)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });
  });

  it("enforces same-origin CSRF checks, AUTH_RATE_LIMIT (IP + member), 503 degradation, and zero plaintext logging", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const testEnv = makeEnv();
    const { cookie } = await signupMember("totp-guards@example.org");

    // Cross-origin and missing Origin/Sec-Fetch-Site rejected on all mutating endpoints.
    const mutating: Array<[string, (req: Request, e: Env) => Promise<Response>, unknown]> = [
      ["/api/auth/totp/enroll", handleTotpEnroll, {}],
      ["/api/auth/totp/confirm", handleTotpConfirm, { code: "123456" }],
      ["/api/auth/totp/verify", handleTotpVerify, { code: "123456" }],
      ["/api/auth/totp/disable", handleTotpDisable, {}],
      ["/api/auth/recovery-codes/generate", handleRecoveryGenerate, {}],
      ["/api/auth/recovery-codes/verify", handleRecoveryVerify, { code: "AAAA-BBBB-CCCC" }],
      ["/api/auth/recovery-codes/regenerate", handleRecoveryRegenerate, { code: "123456" }],
    ];
    for (const [path, handler, body] of mutating) {
      const cross = await handler(
        makeReq(path, "POST", { cookie, body, origin: "https://evil.example" }),
        testEnv,
      );
      expect(cross.status, `${path} cross-origin`).toBe(403);
      const missing = await handler(
        makeReq(path, "POST", { cookie, body, origin: null, secFetchSite: null }),
        testEnv,
      );
      expect(missing.status, `${path} missing origin`).toBe(403);
    }

    // 503 degradation when KEM seeds are missing or active KID is invalid.
    const noKemEnv = makeEnv({ PQ_KEM_PRIVATE_SEED_V1: undefined, PQ_KEM_PRIVATE_SEED_V2: undefined });
    const statusNoKem = await handleTotpStatus(
      makeReq("/api/auth/totp/status", "GET", { cookie }),
      noKemEnv,
    );
    expect(statusNoKem.status).toBe(200);
    expect(await statusNoKem.json()).toMatchObject({ configured: false });
    expect(
      (await handleTotpEnroll(makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }), noKemEnv)).status,
    ).toBe(503);
    const badKidEnv = makeEnv({ PQ_KEM_ACTIVE_KID: "kem-v9" });
    expect(
      (await handleTotpEnroll(makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }), badKidEnv)).status,
    ).toBe(503);

    // 503 degradation when PASSWORD_PEPPER is missing on recovery-code routes and disable.
    const noPepperEnv = makeEnv({ PASSWORD_PEPPER: undefined });
    expect(
      (
        await handleRecoveryGenerate(
          makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }),
          noPepperEnv,
        )
      ).status,
    ).toBe(503);
    expect(
      (
        await handleRecoveryVerify(
          makeReq("/api/auth/recovery-codes/verify", "POST", {
            cookie,
            body: { code: "AAAA-BBBB-CCCC" },
          }),
          noPepperEnv,
        )
      ).status,
    ).toBe(503);
    expect(
      (
        await handleRecoveryRegenerate(
          makeReq("/api/auth/recovery-codes/regenerate", "POST", {
            cookie,
            body: { code: "123456" },
          }),
          noPepperEnv,
        )
      ).status,
    ).toBe(503);

    // Enroll + confirm + generate to capture secrets for log assertions.
    const totp = await enrollAndConfirmTotp(cookie, testEnv);
    expect(
      (
        await handleTotpDisable(
          makeReq("/api/auth/totp/disable", "POST", {
            cookie,
            body: { recovery_code: "AAAA-BBBB-CCCC" },
          }),
          noPepperEnv,
        )
      ).status,
    ).toBe(503);
    const genRes = await handleRecoveryGenerate(
      makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }),
      testEnv,
    );
    const { codes } = (await genRes.json()) as { codes: string[] };

    // Rate limit by IP on /api/auth/totp/verify (no fake timers).
    const fixedIp = "198.51.100.200";
    let sawIp429 = false;
    for (let i = 0; i < burstOver(AUTH_LIMIT); i++) {
      const res = await handleTotpVerify(
        makeReq("/api/auth/totp/verify", "POST", { cookie, ip: fixedIp, body: { code: "000000" } }),
        testEnv,
      );
      if (res.status === 429) {
        expect(res.headers.get("Retry-After")).toBe("60");
        sawIp429 = true;
        break;
      }
    }
    expect(sawIp429).toBe(true);

    // Rate limit by member ID across rotating IPs on /api/auth/recovery-codes/verify.
    let sawMember429 = false;
    for (let i = 0; i < burstOver(AUTH_LIMIT); i++) {
      const res = await handleRecoveryVerify(
        makeReq("/api/auth/recovery-codes/verify", "POST", {
          cookie,
          ip: `192.0.2.${i + 1}`,
          body: { code: "ZZZZ-ZZZZ-ZZZZ" },
        }),
        testEnv,
      );
      if (res.status === 429) {
        expect(res.headers.get("Retry-After")).toBe("60");
        sawMember429 = true;
        break;
      }
    }
    expect(sawMember429).toBe(true);

    // Assert zero plaintext seeds, otpauth URIs, recovery codes, or KEM seeds were logged.
    const logged = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls]
      .flat()
      .map((v) => String(v))
      .join("\n");
    expect(logged).not.toContain(totp.secret);
    expect(logged).not.toContain("otpauth://");
    expect(logged).not.toContain(seedV1);
    expect(logged).not.toContain(seedV2);
    for (const c of codes) {
      expect(logged).not.toContain(c);
    }
  });

  it("prevents TOCTOU races on concurrent TOTP verify, recovery generate/verify, confirm vs disable, and regenerate vs disable", async () => {
    vi.useFakeTimers();
    const baseMs = Date.parse("2026-12-25T17:00:15Z");
    vi.setSystemTime(baseMs);

    const testEnv = makeEnv();
    const { cookie, member } = await signupMember("totp-race@example.org");

    // 1. Concurrent confirm vs empty-body pending disable never leaves a confirmed factor wiped.
    const enrollRes = await handleTotpEnroll(
      makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }),
      testEnv,
    );
    const { secret } = (await enrollRes.json()) as { secret: string };
    const confirmCode = (await generateTotpCode(secret)).code;
    const [confirmRes, cancelRes] = await Promise.all([
      handleTotpConfirm(makeReq("/api/auth/totp/confirm", "POST", { cookie, body: { code: confirmCode } }), testEnv),
      handleTotpDisable(makeReq("/api/auth/totp/disable", "POST", { cookie, body: {} }), testEnv),
    ]);
    if (confirmRes.status === 200) {
      // If confirm won, empty-body disable must fail with 400 verification_required (or 404 if cancel won first).
      expect(cancelRes.status).toBe(400);
      const stillThere = await env.DB.prepare(
        "SELECT verified_at FROM member_totp_factors WHERE member_id = ?",
      )
        .bind(member.id)
        .first<{ verified_at: string | null }>();
      expect(stillThere?.verified_at).not.toBeNull();
    } else {
      expect(cancelRes.status).toBe(200);
      expect(confirmRes.status).toBe(404);
      await enrollAndConfirmTotp(cookie, testEnv);
    }

    // Re-read active secret for deterministic subsequent assertions.
    await env.DB.prepare("DELETE FROM member_totp_factors WHERE member_id = ?").bind(member.id).run();
    const active = await enrollAndConfirmTotp(cookie, testEnv);

    // 2. Concurrent /totp/verify with identical live code allows strictly one winner.
    vi.setSystemTime(baseMs + 30_000);
    const liveCode = (await generateTotpCode(active.secret)).code;
    const [v1, v2] = await Promise.all([
      handleTotpVerify(makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: liveCode } }), testEnv),
      handleTotpVerify(makeReq("/api/auth/totp/verify", "POST", { cookie, body: { code: liveCode } }), testEnv),
    ]);
    expect([v1.status, v2.status].sort()).toEqual([200, 401]);

    // 3. Concurrent /recovery-codes/generate allows strictly one winner (10 rows total).
    const [g1, g2] = await Promise.all([
      handleRecoveryGenerate(makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }), testEnv),
      handleRecoveryGenerate(makeReq("/api/auth/recovery-codes/generate", "POST", { cookie, body: {} }), testEnv),
    ]);
    expect([g1.status, g2.status].sort()).toEqual([201, 409]);
    const winnerBody = (await (g1.status === 201 ? g1 : g2).json()) as { codes: string[] };
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM member_recovery_codes WHERE member_id = ?")
        .bind(member.id)
        .first<{ n: number }>(),
    ).toEqual({ n: 10 });

    // 4. Concurrent /recovery-codes/verify with identical code allows strictly one winner.
    const [r1, r2] = await Promise.all([
      handleRecoveryVerify(
        makeReq("/api/auth/recovery-codes/verify", "POST", { cookie, body: { code: winnerBody.codes[0]! } }),
        testEnv,
      ),
      handleRecoveryVerify(
        makeReq("/api/auth/recovery-codes/verify", "POST", { cookie, body: { code: winnerBody.codes[0]! } }),
        testEnv,
      ),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 401]);

    // 5. Concurrent /recovery-codes/regenerate vs /totp/disable never leaves orphan recovery codes.
    vi.setSystemTime(baseMs + 60_000);
    const regenCode = (await generateTotpCode(active.secret)).code;
    const [regenRace, disableRace] = await Promise.all([
      handleRecoveryRegenerate(
        makeReq("/api/auth/recovery-codes/regenerate", "POST", { cookie, body: { code: regenCode } }),
        testEnv,
      ),
      handleTotpDisable(
        makeReq("/api/auth/totp/disable", "POST", { cookie, body: { recovery_code: winnerBody.codes[1]! } }),
        testEnv,
      ),
    ]);
    const factorAfter = await env.DB.prepare(
      "SELECT verified_at FROM member_totp_factors WHERE member_id = ?",
    )
      .bind(member.id)
      .first<{ verified_at: string | null }>();
    const codesAfter = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM member_recovery_codes WHERE member_id = ?",
    )
      .bind(member.id)
      .first<{ n: number }>();
    if (!factorAfter) {
      expect(disableRace.status).toBe(200);
      expect(codesAfter).toEqual({ n: 0 });
    } else {
      expect(regenRace.status).toBe(200);
      expect(codesAfter).toEqual({ n: 10 });
    }

    // 6. Regenerate against a missing factor returns 409 and leaves zero orphan recovery codes.
    await env.DB.prepare("DELETE FROM member_totp_factors WHERE member_id = ?").bind(member.id).run();
    await env.DB.prepare("DELETE FROM member_recovery_codes WHERE member_id = ?").bind(member.id).run();
    vi.setSystemTime(baseMs + 90_000);
    const orphanCode = (await generateTotpCode(active.secret)).code;
    const regenNoFactor = await handleRecoveryRegenerate(
      makeReq("/api/auth/recovery-codes/regenerate", "POST", { cookie, body: { code: orphanCode } }),
      testEnv,
    );
    expect(regenNoFactor.status).toBe(409);
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM member_recovery_codes WHERE member_id = ?")
        .bind(member.id)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });

    // 7. Concurrent /totp/confirm vs /totp/enroll never confirms an overwritten pending secret.
    const pendingA = await handleTotpEnroll(
      makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }),
      testEnv,
    );
    const { secret: secretA } = (await pendingA.json()) as { secret: string };
    const codeA = (await generateTotpCode(secretA)).code;
    const [confirmRace, reenrollRace] = await Promise.all([
      handleTotpConfirm(makeReq("/api/auth/totp/confirm", "POST", { cookie, body: { code: codeA } }), testEnv),
      handleTotpEnroll(makeReq("/api/auth/totp/enroll", "POST", { cookie, body: {} }), testEnv),
    ]);
    if (confirmRace.status === 200) {
      expect(reenrollRace.status).toBe(409);
    } else {
      expect(reenrollRace.status).toBe(200);
      expect(confirmRace.status).toBe(409);
      const stillPending = await env.DB.prepare(
        "SELECT verified_at FROM member_totp_factors WHERE member_id = ?",
      )
        .bind(member.id)
        .first<{ verified_at: string | null }>();
      expect(stillPending?.verified_at).toBeNull();
    }

    // 8. Concurrent password /api/auth/login vs /totp/confirm never bypasses MFA.
    const { cookie: raceCookie, member: raceMember, password: racePassword } = await signupMember(
      "login-mfa-race@example.org",
    );
    const raceEnroll = await handleTotpEnroll(
      makeReq("/api/auth/totp/enroll", "POST", { cookie: raceCookie, body: {} }),
      testEnv,
    );
    const { secret: raceSecret } = (await raceEnroll.json()) as { secret: string };
    const raceCode = (await generateTotpCode(raceSecret)).code;
    const [loginRace, raceConfirm] = await Promise.all([
      runWithCtx((ctx) =>
        handleLogin(
          makeReq("/api/auth/login", "POST", {
            body: { email: raceMember.email, password: racePassword, mode: "password" },
          }),
          testEnv,
          ctx,
        ),
      ),
      handleTotpConfirm(
        makeReq("/api/auth/totp/confirm", "POST", { cookie: raceCookie, body: { code: raceCode } }),
        testEnv,
      ),
    ]);
    expect(raceConfirm.status).toBe(200);
    expect(loginRace.status).toBe(200);
    const loginRaceBody = (await loginRace.json()) as { mode: string };
    if (loginRaceBody.mode === "mfa_required") {
      expect(extractCookiePair(loginRace, SESSION_COOKIE_NAME)).toBeNull();
      expect(extractCookiePair(loginRace, MFA_PENDING_COOKIE)).toBeTruthy();
    }
    // Any subsequent password login after confirm must always challenge MFA.
    const afterLogin = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: raceMember.email, password: racePassword, mode: "password" },
        }),
        testEnv,
        ctx,
      ),
    );
    expect(afterLogin.status).toBe(200);
    expect(await afterLogin.json()).toMatchObject({ mode: "mfa_required", mfa_required: true });
    expect(extractCookiePair(afterLogin, SESSION_COOKIE_NAME)).toBeNull();
  });
});
