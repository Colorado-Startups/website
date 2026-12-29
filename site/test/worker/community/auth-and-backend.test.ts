import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { http, HttpResponse } from "msw";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  COMMUNITY_CONSENT_VERSION,
  createAuthToken,
  createMemberSession,
  hashPassword,
  LOGGED_IN_COOKIE_NAME,
  normalizeEmail,
  PBKDF2_ITERATIONS,
  readSessionMember,
  SESSION_COOKIE_NAME,
  SESSION_LAST_SEEN_TOUCH_MS,
  sha256Hex,
  VALID_QUEST_IDS,
  verifyPassword,
} from "../../../worker/lib/auth";
import {
  backfillMemberNormalizedEmails,
  getResendCapacitySnapshot,
  listResendContacts,
  reconcilePendingResendPreferences,
  RESEND_CLAIM_LEASE_MS,
  RESEND_FREE_CONTACT_CAP,
  seedResendInventory,
  syncLegacyResendContactGuarded,
  syncResendContactGuarded,
} from "../../../worker/lib/resend";
import worker from "../../../worker/index";
import { handle as handleActivity } from "../../../worker/routes/account/activity";
import { handle as handleDelete } from "../../../worker/routes/account/delete";
import { handle as handleExport } from "../../../worker/routes/account/export";
import { handle as handlePreferences } from "../../../worker/routes/account/preferences";
import { handle as handleProfile } from "../../../worker/routes/account/profile";
import { handle as handleSessions } from "../../../worker/routes/account/sessions";
import { handle as handleSettings } from "../../../worker/routes/account/settings";
import { handle as handleLogin } from "../../../worker/routes/auth/login";
import { handle as handleLogout } from "../../../worker/routes/auth/logout";
import { handle as handleMe } from "../../../worker/routes/auth/me";
import { handle as handleReset } from "../../../worker/routes/auth/reset";
import { handle as handleSignup } from "../../../worker/routes/auth/signup";
import { handle as handleVerify } from "../../../worker/routes/auth/verify";
import { handle as handleCommunityJoin } from "../../../worker/routes/community-join";
import { handleComplete as handleQuestComplete, handleList as handleQuestList } from "../../../worker/routes/quests";
import { resendHandlers, turnstileHandler } from "../l6/resend-handlers";
import { burstOver } from "../rate-limit";
import { server } from "../server";

const ORIGIN = "https://coloradostartups.org";
const PEPPER = "test-password-pepper-32-bytes-minimum";
const AUTH_LIMIT = 10;

let ipSeq = 1;
const nextIp = () => `198.51.100.${(ipSeq++ % 240) + 1}`;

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

async function clearCommunityTables() {
  for (const t of [
    "member_quests",
    "member_sources",
    "member_preferences",
    "member_auth_tokens",
    "member_sessions",
    "community_members",
    "email_suppressions",
    "resend_contact_slots",
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

async function signupMember(email: string, password = "CorrectHorseBattery123!", extra: Record<string, unknown> = {}) {
  const res = await runWithCtx((ctx) =>
    handleSignup(
      makeReq("/api/auth/signup", "POST", {
        body: {
          email,
          password,
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          ...extra,
        },
      }),
      env,
      ctx,
    ),
  );
  const cookie = extractCookiePair(res, SESSION_COOKIE_NAME);
  return { res, cookie };
}

describe("unified community member backend", () => {
  beforeEach(async () => {
    await clearCommunityTables();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces exact 100,000 PBKDF2 iterations and rejects >100,000 and tampered hashes", async () => {
    expect(PBKDF2_ITERATIONS).toBe(100_000);
    const hash = await hashPassword("StrongPassphrase!42", PEPPER);
    expect(hash.startsWith("v1$pbkdf2-sha256$100000$")).toBe(true);
    expect(await verifyPassword("StrongPassphrase!42", hash, PEPPER)).toBe(true);
    expect(await verifyPassword("WrongPassphrase!42", hash, PEPPER)).toBe(false);
    expect(await verifyPassword("StrongPassphrase!42", hash, "wrong-pepper-value")).toBe(false);

    await expect(hashPassword("StrongPassphrase!42", PEPPER, 100_001)).rejects.toThrow(/100000/);
    await expect(hashPassword("StrongPassphrase!42", PEPPER, 210_000)).rejects.toThrow(/100000/);
    await expect(hashPassword("StrongPassphrase!42", PEPPER, 50_000)).rejects.toThrow(/100000/);

    const forgedHigh = hash.replace("$100000$", "$150000$");
    expect(await verifyPassword("StrongPassphrase!42", forgedHigh, PEPPER)).toBe(false);
    const forgedLow = hash.replace("$100000$", "$10000$");
    expect(await verifyPassword("StrongPassphrase!42", forgedLow, PEPPER)).toBe(false);
    expect(await verifyPassword("StrongPassphrase!42", "v2$pbkdf2-sha256$100000$aa$bb", PEPPER)).toBe(false);
  });

  it("returns 503 unavailable when PASSWORD_PEPPER is missing on password auth routes", async () => {
    const noPepper = { ...env, PASSWORD_PEPPER: undefined } as Env;

    const sRes = await runWithCtx((ctx) =>
      handleSignup(
        makeReq("/api/auth/signup", "POST", { body: { email: "nopepper@example.org", password: "ValidPassword123!" } }),
        noPepper,
        ctx,
      ),
    );
    expect(sRes.status).toBe(503);
    expect(await sRes.json()).toEqual({ error: "unavailable" });

    const lRes = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "nopepper@example.org", password: "ValidPassword123!" } }),
        noPepper,
        ctx,
      ),
    );
    expect(lRes.status).toBe(503);
    expect(await lRes.json()).toEqual({ error: "unavailable" });

    const rRes = await runWithCtx((ctx) =>
      handleReset(
        makeReq("/api/auth/reset", "POST", { body: { token: "a".repeat(32), password: "NewValidPassword123!" } }),
        noPepper,
        ctx,
      ),
    );
    expect(rRes.status).toBe(503);
    expect(await rRes.json()).toEqual({ error: "unavailable" });
  });

  it("handles signup, login, me, and logout with dual HttpOnly + presence cookies", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const logSpy = vi.spyOn(console, "log");
    const errSpy = vi.spyOn(console, "error");
    const warnSpy = vi.spyOn(console, "warn");

    const { res: signupRes, cookie } = await signupMember("Founder@Example.org", "StrongPassword123!", {
      display_name: "Ada Lovelace",
      consent_terms: true,
      consent_privacy: true,
    });
    expect(signupRes.status).toBe(201);
    const cookies = getSetCookies(signupRes);
    const sessionCookie = cookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
    const hintCookie = cookies.find((c) => c.startsWith(`${LOGGED_IN_COOKIE_NAME}=1`));
    expect(sessionCookie).toContain("HttpOnly");
    expect(sessionCookie).toContain("Secure");
    expect(sessionCookie).toContain("SameSite=Lax");
    expect(sessionCookie).toContain("Max-Age=2592000");
    expect(hintCookie).toBeTruthy();
    expect(hintCookie).not.toContain("HttpOnly");
    expect(hintCookie).toContain("Secure");
    expect(hintCookie).toContain("SameSite=Lax");
    expect(cookie).toBeTruthy();

    // Signup sends a verification email without leaking the token in logs.
    expect(resend.emails).toHaveLength(1);
    expect(resend.emails[0]?.body.to).toEqual(["founder@example.org"]);

    // Signup with claim destination embeds sanitized claim/target/#claims in verification email.
    const claimSignupRes = await signupMember("claim-signup@example.org", "StrongPassword123!", {
      tab: "claims",
      claim: "economic-development",
      target: "boulder-economic-council",
    });
    expect(claimSignupRes.res.status).toBe(201);
    const claimVerifyEmail = resend.emails.find((e) =>
      Array.isArray(e.body.to) && e.body.to.includes("claim-signup@example.org"),
    );
    expect(String(claimVerifyEmail?.body.text ?? "")).toContain(
      "&claim=economic-development&target=boulder-economic-council#claims",
    );

    const meRes = await handleMe(makeReq("/api/auth/me", "GET", { cookie: cookie! }), env);
    expect(meRes.status).toBe(200);
    const meData = (await meRes.json()) as { member: Record<string, unknown> };
    expect(meData.member.email).toBe("founder@example.org");
    expect(meData.member).not.toHaveProperty("password_hash");

    // Duplicate signup returns 409 conflict.
    const dupRes = await signupMember("founder@example.org", "AnotherStrongPass123!");
    expect(dupRes.res.status).toBe(409);

    // Wrong password returns 401.
    const badLogin = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "founder@example.org", password: "WrongPassword123!" } }),
        env,
        ctx,
      ),
    );
    expect(badLogin.status).toBe(401);

    // Right password logs in and sets dual cookies.
    const okLogin = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "founder@example.org", password: "StrongPassword123!" } }),
        env,
        ctx,
      ),
    );
    expect(okLogin.status).toBe(200);
    const loginCookie = extractCookiePair(okLogin, SESSION_COOKIE_NAME);
    expect(loginCookie).toBeTruthy();

    // Logout clears both cookies and revokes the session in D1.
    const logoutRes = await handleLogout(makeReq("/api/auth/logout", "POST", { cookie: loginCookie! }), env);
    expect(logoutRes.status).toBe(200);
    const cleared = getSetCookies(logoutRes);
    expect(cleared.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=;`) && c.includes("Max-Age=0"))).toBe(true);
    expect(cleared.some((c) => c.startsWith(`${LOGGED_IN_COOKIE_NAME}=;`) && c.includes("Max-Age=0"))).toBe(true);

    const afterLogout = await handleMe(makeReq("/api/auth/me", "GET", { cookie: loginCookie! }), env);
    expect(afterLogout.status).toBe(401);

    const allLogs = [...logSpy.mock.calls, ...errSpy.mock.calls, ...warnSpy.mock.calls].flat().join(" ");
    expect(allLogs).not.toContain("founder@example.org");
    expect(allLogs).not.toContain("StrongPassword123!");
    expect(allLogs).not.toContain("Ada Lovelace");
  });

  it("rejects /api/auth/signup without required legal consent and records consent version when accepted", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const cases: Array<[string, Record<string, unknown>]> = [
      ["missing all consent fields", { consent_code_of_conduct: undefined, consent_terms: undefined, consent_privacy: undefined }],
      ["false consent_code_of_conduct", { consent_code_of_conduct: false }],
      ["missing consent_code_of_conduct", { consent_code_of_conduct: undefined }],
      ["false consent_terms", { consent_terms: false }],
      ["missing consent_terms", { consent_terms: undefined }],
      ["false consent_privacy", { consent_privacy: false }],
      ["missing consent_privacy", { consent_privacy: undefined }],
    ];
    for (const [label, override] of cases) {
      const { res } = await signupMember(`noconsent-${Math.random().toString(36).slice(2)}@example.org`, "StrongPassword123!", override);
      expect(res.status, label).toBe(400);
      expect(await res.json(), label).toEqual({ error: "invalid" });
    }

    const email = "consented-signup@example.org";
    const { res } = await signupMember(email, "StrongPassword123!");
    expect(res.status).toBe(201);
    const row = await env.DB.prepare(
      "SELECT consent_terms_at, consent_privacy_at, consent_version FROM community_members WHERE email = ?",
    )
      .bind(email)
      .first<{ consent_terms_at: string | null; consent_privacy_at: string | null; consent_version: string | null }>();
    expect(row?.consent_terms_at).toBeTruthy();
    expect(row?.consent_privacy_at).toBeTruthy();
    expect(row?.consent_version).toBe(COMMUNITY_CONSENT_VERSION);
  });

  it("claims an imported passwordless contact via single-use magic link", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, password_hash, display_name, resend_sync_status, created_at, updated_at) VALUES ('imported-1', 'imported@example.org', NULL, 'Imported Contact', 'skipped', ?, ?)",
    )
      .bind(nowIso, nowIso)
      .run();

    // Password login fails on passwordless row.
    const pwRes = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "imported@example.org", password: "SomePassword123!" } }),
        env,
        ctx,
      ),
    );
    expect(pwRes.status).toBe(401);

    // Magic-link login sends link with sanitized claim destination and returns generic 202.
    const magicRes = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: {
            email: "imported@example.org",
            mode: "magic",
            tab: "claims",
            claim: "economic-development",
            target: "boulder-economic-council",
          },
        }),
        env,
        ctx,
      ),
    );
    expect(magicRes.status).toBe(202);
    expect(resend.emails).toHaveLength(1);
    const emailText = String(resend.emails[0]?.body.text ?? "");
    const match = emailText.match(/magic=([A-Za-z0-9_-]+)/);
    expect(match?.[1]).toBeTruthy();
    expect(emailText).toContain("&claim=economic-development&target=boulder-economic-council#claims");

    // Untrusted claim/target values are stripped from the outgoing email link.
    const badMagicRes = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: {
            email: "imported@example.org",
            mode: "magic",
            tab: "https://evil.example",
            claim: "bogus",
            target: "../evil",
          },
        }),
        env,
        ctx,
      ),
    );
    expect(badMagicRes.status).toBe(202);
    const badEmailText = String(resend.emails[1]?.body.text ?? "");
    expect(badEmailText).not.toContain("claim=");
    expect(badEmailText).not.toContain("target=");
    expect(badEmailText).not.toContain("evil.example");

    // Redeem magic link -> marks email verified and sets dual session cookies.
    const verifyRes = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: { token: match![1], purpose: "magic_login" } }),
      env,
    );
    expect(verifyRes.status).toBe(200);
    const verifyData = (await verifyRes.json()) as { member: { email_verified: boolean; has_password: boolean } };
    expect(verifyData.member.email_verified).toBe(true);
    expect(verifyData.member.has_password).toBe(false);
    expect(extractCookiePair(verifyRes, SESSION_COOKIE_NAME)).toBeTruthy();
    expect(extractCookiePair(verifyRes, LOGGED_IN_COOKIE_NAME)).toBe(`${LOGGED_IN_COOKIE_NAME}=1`);

    // Replaying the same token fails.
    const replayRes = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: { token: match![1], purpose: "magic_login" } }),
      env,
    );
    expect(replayRes.status).toBe(400);
  });

  it("revokes all existing sessions upon password reset", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const { cookie: session1 } = await signupMember("resetme@example.org", "InitialPassword123!");
    const login2 = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "resetme@example.org", password: "InitialPassword123!" } }),
        env,
        ctx,
      ),
    );
    const session2 = extractCookiePair(login2, SESSION_COOKIE_NAME);
    expect(session1 && session2).toBeTruthy();

    // Request reset -> creates token & sends email.
    const reqRes = await runWithCtx((ctx) =>
      handleReset(makeReq("/api/auth/reset", "POST", { body: { email: "resetme@example.org" } }), env, ctx),
    );
    expect(reqRes.status).toBe(202);
    const resetEmail = resend.emails.find((e) => String(e.body.subject).includes("Reset"));
    const token = String(resetEmail?.body.text ?? "").match(/reset=([A-Za-z0-9_-]+)/)?.[1];
    expect(token).toBeTruthy();

    // Confirm reset -> revokes both sessions and clears cookies.
    const confirmRes = await runWithCtx((ctx) =>
      handleReset(
        makeReq("/api/auth/reset", "POST", { body: { token, password: "BrandNewPassword456!" } }),
        env,
        ctx,
      ),
    );
    expect(confirmRes.status).toBe(200);
    const confirmBody = (await confirmRes.json()) as { sessions_revoked: number };
    expect(confirmBody.sessions_revoked).toBe(2);

    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: session1! }), env)).status).toBe(401);
    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: session2! }), env)).status).toBe(401);

    // Old password rejected, new password accepted.
    const oldPw = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "resetme@example.org", password: "InitialPassword123!" } }),
        env,
        ctx,
      ),
    );
    expect(oldPw.status).toBe(401);
    const newPw = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "resetme@example.org", password: "BrandNewPassword456!" } }),
        env,
        ctx,
      ),
    );
    expect(newPw.status).toBe(200);
  });

  it("rejects cross-site and missing-Origin mutating requests with 403 CSRF error", async () => {
    const crossOrigin = await runWithCtx((ctx) =>
      handleSignup(
        makeReq("/api/auth/signup", "POST", {
          origin: "https://evil.example",
          body: { email: "csrf@example.org", password: "ValidPassword123!" },
        }),
        env,
        ctx,
      ),
    );
    expect(crossOrigin.status).toBe(403);
    expect(await crossOrigin.json()).toEqual({ error: "forbidden" });

    const crossFetchSite = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          origin: ORIGIN,
          secFetchSite: "cross-site",
          body: { email: "csrf@example.org", mode: "magic" },
        }),
        env,
        ctx,
      ),
    );
    expect(crossFetchSite.status).toBe(403);

    const noOrigin = await handleLogout(
      makeReq("/api/auth/logout", "POST", { origin: null }),
      env,
    );
    expect(noOrigin.status).toBe(403);
  });

  it("enforces AUTH_RATE_LIMIT with 429 and Retry-After", async () => {
    const ip = "192.0.2.211";
    const statuses: number[] = [];
    for (let i = 0; i < burstOver(AUTH_LIMIT); i++) {
      const res = await handleLogout(makeReq("/api/auth/logout", "POST", { ip }), env);
      statuses.push(res.status);
    }
    expect(statuses).toContain(429);
  });

  it("handles /api/community/join (account-gated): 401 guest, 403 unverified, verified member updates profile, syncs Resend under 950 cap, sends Slack invite, and completes quest", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const warnSpy = vi.spyOn(console, "warn");
    const logSpy = vi.spyOn(console, "log");

    // Guest gets 401 auth_required.
    const guestRes = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        body: {
          email: "guest@example.org",
          first_name: "Guest",
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(guestRes.status).toBe(401);
    expect(await guestRes.json()).toEqual({ error: "auth_required" });

    // Unverified member gets 403 verification_required.
    const unverified = await signupMember("unverified-join@example.org", "StrongPassword123!");
    const unverifiedRes = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        cookie: unverified.cookie!,
        body: {
          first_name: "Unverified",
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(unverifiedRes.status).toBe(403);
    expect(await unverifiedRes.json()).toEqual({ error: "verification_required" });
    expect(resend.contacts).toHaveLength(0);

    // Verify helper for members.
    const makeVerified = async (email: string) => {
      const id = `cj-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO community_members (id, email, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)",
      )
        .bind(id, normalizeEmail(email), nowIso, nowIso, nowIso)
        .run();
      const s = await createMemberSession(env.DB, id);
      return { id, email: normalizeEmail(email), cookie: `${SESSION_COOKIE_NAME}=${s.token}` };
    };

    const joiner = await makeVerified("joiner@example.org");
    const emailsBefore = resend.emails.length;
    const first = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        cookie: joiner.cookie,
        body: {
          email: "spoofed@example.org",
          first_name: "Grace",
          last_name: "Hopper",
          region: "photon-mountain",
          source_channel: "hero_cta",
          newsletter_opt_in: true,
          join_slack: true,
          linkedin_url: "linkedin.com/in/grace-hopper",
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, status: "accepted" });
    expect(resend.contacts).toHaveLength(1);
    expect(resend.contacts[0]?.body.email).toBe("joiner@example.org");
    // Only Slack invite email (already verified & signed in; no magic-link email).
    expect(resend.emails.slice(emailsBefore)).toHaveLength(1);
    expect(resend.emails.slice(emailsBefore)[0]?.body.to).toEqual(["joiner@example.org"]);

    const joinerRow = await env.DB.prepare(
      "SELECT id, display_name, region, resend_synced, resend_sync_status, consent_terms_at FROM community_members WHERE id = ?",
    )
      .bind(joiner.id)
      .first<{
        id: string;
        display_name: string;
        region: string;
        resend_synced: number;
        resend_sync_status: string;
        consent_terms_at: string;
      }>();
    expect(joinerRow).toMatchObject({
      display_name: "Grace Hopper",
      region: "photon-mountain",
      resend_synced: 1,
      resend_sync_status: "synced",
    });
    const joinerQuest = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'join_community'",
    )
      .bind(joiner.id)
      .first<{ quest_id: string }>();
    expect(joinerQuest?.quest_id).toBe("join_community");

    // Strictly separate from founders_waitlist.
    const waitlistCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM founders_waitlist").first<{ n: number }>();
    expect(waitlistCount?.n).toBe(0);

    // Seed up to RESEND_FREE_CONTACT_CAP (950) synced members.
    const nowIso = new Date().toISOString();
    const existingSynced = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM community_members WHERE resend_synced = 1",
    ).first<{ n: number }>();
    const needed = RESEND_FREE_CONTACT_CAP - (existingSynced?.n ?? 0);
    const batchStmts: D1PreparedStatement[] = [];
    for (let i = 0; i < needed; i++) {
      batchStmts.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(`cap-${i}`, `cap-${i}@example.org`, nowIso, nowIso),
      );
      if (batchStmts.length === 100) {
        await env.DB.batch(batchStmts.splice(0));
      }
    }
    if (batchStmts.length > 0) await env.DB.batch(batchStmts);

    // The 951st verified member MUST be cap_deferred with zero external Resend /contacts POST!
    const member951 = await makeVerified("member951@example.org");
    const deferredRes = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        cookie: member951.cookie,
        body: {
          first_name: "NineFiveOne",
          newsletter_opt_in: true,
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(deferredRes.status).toBe(200);
    expect(await deferredRes.json()).toEqual({ ok: true, status: "accepted" });
    expect(resend.contacts).toHaveLength(1);
    const capRow = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(member951.id)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(capRow).toEqual({ resend_synced: 0, resend_sync_status: "cap_deferred" });

    const warns = warnSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(warns).toContain(`synced=${RESEND_FREE_CONTACT_CAP}`);
    expect(warns).toContain(`cap=${RESEND_FREE_CONTACT_CAP}`);
    expect(warns).not.toContain("member951@example.org");
    expect(warns).not.toContain("NineFiveOne");

    const logs = logSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logs).not.toContain("joiner@example.org");
    expect(logs).not.toContain("member951@example.org");
  });

  it("ignores client-supplied completed_quests on /api/community/join and records only server-verified quests", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const id = `cj-quest-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)",
    )
      .bind(id, "quest-sync@example.org", nowIso, nowIso, nowIso)
      .run();
    const s = await createMemberSession(env.DB, id);

    const res = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        cookie: `${SESSION_COOKIE_NAME}=${s.token}`,
        body: {
          first_name: "Ada",
          last_name: "Lovelace",
          region: "photon-mountain",
          source_channel: "hero_cta",
          newsletter_opt_in: false,
          join_slack: false,
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          completed_quests: ["explore_perks", "join_linkedin_group", "explore_perks", "not_a_real_quest"],
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(res.status).toBe(200);
    const syncedQuests = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? ORDER BY quest_id",
    )
      .bind(id)
      .all<{ quest_id: string }>();
    expect((syncedQuests.results ?? []).map((r) => r.quest_id)).toEqual([
      "complete_profile",
      "join_community",
    ]);
  });

  it("rejects /api/community/join without consent_code_of_conduct before writing or emailing", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const id = `cj-nococ-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)",
    )
      .bind(id, "nococ@example.org", nowIso, nowIso, nowIso)
      .run();
    const s = await createMemberSession(env.DB, id);
    const res = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        cookie: `${SESSION_COOKIE_NAME}=${s.token}`,
        body: {
          first_name: "NoCoc",
          join_slack: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid" });
    expect(resend.emails).toHaveLength(0);
  });

  it("defers Resend newsletter contact sync on /api/auth/signup until /api/auth/verify verifies the email", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const email = "deferred-nl@example.org";
    const { res } = await signupMember(email, "StrongPassword123!", {
      display_name: "Grace Hopper",
      newsletter_opt_in: true,
    });
    expect(res.status).toBe(201);
    expect(resend.contacts).toHaveLength(0);
    expect(resend.emails).toHaveLength(1);
    const verifyToken = String(resend.emails[0]?.body.text ?? "").match(/verify=([A-Za-z0-9_-]+)/)?.[1];
    expect(verifyToken).toBeTruthy();

    const beforeVerify = await env.DB.prepare(
      "SELECT m.resend_synced, m.resend_sync_status, p.newsletter_opt_in FROM community_members m JOIN member_preferences p ON p.member_id = m.id WHERE m.email = ?",
    )
      .bind(email)
      .first<{ resend_synced: number; resend_sync_status: string; newsletter_opt_in: number }>();
    expect(beforeVerify).toEqual({ resend_synced: 0, resend_sync_status: "pending", newsletter_opt_in: 1 });

    const verifyRes = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: { token: verifyToken, purpose: "verify_email" } }),
      env,
    );
    expect(verifyRes.status).toBe(200);
    expect(resend.contacts).toHaveLength(1);
    expect(resend.contacts[0]?.body).toMatchObject({ email, first_name: "Grace", unsubscribed: false });
  });

  it("syncs pending newsletter opt-in when /api/auth/reset verifies an unverified signup", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const email = "reset-nl@example.org";
    const { res } = await signupMember(email, "StrongPassword123!", {
      display_name: "Alan Turing",
      newsletter_opt_in: true,
    });
    expect(res.status).toBe(201);
    expect(resend.contacts).toHaveLength(0);

    const reqReset = await runWithCtx((ctx) =>
      handleReset(makeReq("/api/auth/reset", "POST", { body: { email } }), env, ctx),
    );
    expect(reqReset.status).toBe(202);
    const resetEmail = resend.emails.find((e) => String(e.body.text ?? "").includes("reset="));
    const resetToken = String(resetEmail?.body.text ?? "").match(/reset=([A-Za-z0-9_-]+)/)?.[1];
    expect(resetToken).toBeTruthy();

    const confirmRes = await runWithCtx((ctx) =>
      handleReset(
        makeReq("/api/auth/reset", "POST", { body: { token: resetToken, password: "NewStrongPassword456!" } }),
        env,
        ctx,
      ),
    );
    expect(confirmRes.status).toBe(200);
    expect(resend.contacts).toHaveLength(1);
    expect(resend.contacts[0]?.body).toMatchObject({ email, first_name: "Alan", unsubscribed: false });
  });

  it("clears optional company/website/linkedin in /api/community/join when explicitly sent as null", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const id = `cj-clear-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO community_members (id, email, email_verified_at, company, website_url, linkedin_url, resend_sync_status, created_at, updated_at)
       VALUES (?, ?, ?, 'Old Co', 'https://old.example/', 'https://linkedin.com/in/old', 'pending', ?, ?)`,
    )
      .bind(id, "clear-fields@example.org", nowIso, nowIso, nowIso)
      .run();
    const s = await createMemberSession(env.DB, id);

    const res = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        cookie: `${SESSION_COOKIE_NAME}=${s.token}`,
        body: {
          first_name: "Cleared",
          company: null,
          website_url: null,
          linkedin_url: null,
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(res.status).toBe(200);
    const after = await env.DB.prepare(
      "SELECT company, website_url, linkedin_url FROM community_members WHERE id = ?",
    )
      .bind(id)
      .first<{ company: string | null; website_url: string | null; linkedin_url: string | null }>();
    expect(after).toEqual({ company: null, website_url: null, linkedin_url: null });
  });

  it("shares the 950-contact cap with resend_contact_slots and deduplicates promoted slots (#543)", async () => {
    const resend = resendHandlers({ contactStatus: 201 });
    server.use(...resend.handlers);
    const nowIso = new Date().toISOString();
    const promotedEmail = "promoted-slot@example.org";
    const promotedHash = await sha256Hex(normalizeEmail(promotedEmail));

    const batch: D1PreparedStatement[] = [];
    for (let i = 0; i < RESEND_FREE_CONTACT_CAP - 1; i++) {
      batch.push(
        env.DB.prepare(
          "INSERT INTO resend_contact_slots (email_sha256, status, created_at, updated_at) VALUES (?, 'synced', ?, ?)",
        ).bind(await sha256Hex(`legacy-cap-${i}@example.org`), nowIso, nowIso),
      );
      if (batch.length === 100) await env.DB.batch(batch.splice(0));
    }
    if (batch.length > 0) await env.DB.batch(batch);
    await env.DB.prepare(
      "INSERT INTO resend_contact_slots (email_sha256, status, created_at, updated_at) VALUES (?, 'synced', ?, ?)",
    )
      .bind(promotedHash, nowIso, nowIso)
      .run();

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('new-cap-member', 'new-cap-member@example.org', 0, 'pending', ?, ?)",
      ).bind(nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('promoted-member', ?, 0, 'pending', ?, ?)",
      ).bind(promotedEmail, nowIso, nowIso),
    ]);

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deferredStatus = await syncResendContactGuarded(
      env.DB,
      { RESEND_API_KEY: "test-resend-key", RESEND_AUDIENCE_ID: "aud_test_1234" },
      { memberId: "new-cap-member", email: "new-cap-member@example.org", optedIn: true },
    );
    expect(deferredStatus).toBe("cap_deferred");
    expect(resend.contacts).toHaveLength(0);
    expect(warnSpy.mock.calls.map((c) => c.join(" ")).join("\n")).toContain(`synced=${RESEND_FREE_CONTACT_CAP}`);

    const promotedStatus = await syncResendContactGuarded(
      env.DB,
      { RESEND_API_KEY: "test-resend-key", RESEND_AUDIENCE_ID: "aud_test_1234" },
      { memberId: "promoted-member", email: promotedEmail, optedIn: true },
    );
    expect(promotedStatus).toBe("synced");
    expect(resend.contacts).toHaveLength(1);

    const memberRow = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE id = 'promoted-member'",
    ).first<{ resend_synced: number; resend_sync_status: string }>();
    expect(memberRow).toEqual({ resend_synced: 1, resend_sync_status: "synced" });

    const legacyLeft = await env.DB.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots").first<{ n: number }>();
    expect(legacyLeft?.n).toBe(RESEND_FREE_CONTACT_CAP - 1);
    const dupRow = await env.DB.prepare("SELECT 1 AS hit FROM resend_contact_slots WHERE email_sha256 = ?")
      .bind(promotedHash)
      .first();
    expect(dupRow).toBeNull();
  });

  it("marks member status 'error' when legacy refresh unsubscribe fails after concurrent opt-out and clears legacy slot on compensateUnsubscribe (#547)", async () => {
    const nowIso = new Date().toISOString();
    const raceEmail = "legacy-race-unsub@example.org";
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('race-unsub', ?, 1, 'synced', ?, ?)",
      ).bind(raceEmail, nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_preferences (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at) VALUES ('race-unsub', 1, 0, 0, 'private', ?)",
      ).bind(nowIso),
    ]);

    const realPrepare = env.DB.prepare.bind(env.DB);
    let flipped = false;
    const racingDb = {
      prepare(sql: string) {
        if (sql.includes("SELECT m.resend_sync_status, mp.newsletter_opt_in") && !flipped) {
          flipped = true;
          const stmt = realPrepare(sql);
          const origBind = stmt.bind.bind(stmt);
          return {
            bind(...args: unknown[]) {
              const bound = origBind(...args);
              return {
                first: async () => {
                  await realPrepare("UPDATE community_members SET resend_sync_status = 'suppressed' WHERE id = 'race-unsub'").run();
                  return { resend_sync_status: "suppressed", newsletter_opt_in: 0 };
                },
                run: bound.run.bind(bound),
                all: bound.all.bind(bound),
              };
            },
          };
        }
        return realPrepare(sql);
      },
    } as unknown as D1Database;

    const resendFailUnsub = resendHandlers({ contactStatus: 201, unsubscribeStatus: 500 });
    server.use(...resendFailUnsub.handlers);
    const legacyRes = await syncLegacyResendContactGuarded(
      racingDb,
      { RESEND_API_KEY: "test-resend-key", RESEND_AUDIENCE_ID: "aud_test_1234" },
      { email: raceEmail },
    );
    expect(legacyRes).toEqual({ status: "suppressed", outcome: null });
    const afterRace = await env.DB.prepare(
      "SELECT resend_sync_status FROM community_members WHERE id = 'race-unsub'",
    ).first<{ resend_sync_status: string }>();
    expect(afterRace?.resend_sync_status).toBe("error");

    // Promote + concurrent opt-out inside syncResendContactGuarded must delete the legacy slot.
    const compEmail = "comp-slot-del@example.org";
    const compHash = await sha256Hex(normalizeEmail(compEmail));
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('comp-slot', ?, 0, 'pending', ?, ?)",
      ).bind(compEmail, nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_preferences (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at) VALUES ('comp-slot', 1, 0, 0, 'private', ?)",
      ).bind(nowIso),
      env.DB.prepare(
        "INSERT INTO resend_contact_slots (email_sha256, status, created_at, updated_at) VALUES (?, 'synced', ?, ?)",
      ).bind(compHash, nowIso, nowIso),
    ]);

    let compFlipped = false;
    const compDb = {
      prepare(sql: string) {
        if (sql.includes("SELECT m.email, m.resend_sync_status, mp.newsletter_opt_in") && !compFlipped) {
          compFlipped = true;
          const stmt = realPrepare(sql);
          const origBind = stmt.bind.bind(stmt);
          return {
            bind(...args: unknown[]) {
              const bound = origBind(...args);
              return {
                first: async () => {
                  await realPrepare("UPDATE member_preferences SET newsletter_opt_in = 0 WHERE member_id = 'comp-slot'").run();
                  return { email: compEmail, resend_sync_status: "reserving", newsletter_opt_in: 0 };
                },
                run: bound.run.bind(bound),
                all: bound.all.bind(bound),
              };
            },
          };
        }
        return realPrepare(sql);
      },
    } as unknown as D1Database;

    const resendOk = resendHandlers({ contactStatus: 201, unsubscribeStatus: 200 });
    server.use(...resendOk.handlers);
    const compStatus = await syncResendContactGuarded(
      compDb,
      { RESEND_API_KEY: "test-resend-key", RESEND_AUDIENCE_ID: "aud_test_1234" },
      { memberId: "comp-slot", email: compEmail, optedIn: true },
    );
    expect(compStatus).toBe("suppressed");
    const leftoverSlot = await env.DB.prepare("SELECT 1 AS hit FROM resend_contact_slots WHERE email_sha256 = ?")
      .bind(compHash)
      .first();
    expect(leftoverSlot).toBeNull();
  });

  it("defers overlapping 'reserving' status instead of treating it as already synced", async () => {
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('reserving-1', 'reserving-1@example.org', 1, 'reserving', ?, ?)",
    )
      .bind(nowIso, nowIso)
      .run();

    const resend = resendHandlers({ contactStatus: 201 });
    server.use(...resend.handlers);
    const status = await syncResendContactGuarded(
      env.DB,
      { RESEND_API_KEY: "test-resend-key", RESEND_AUDIENCE_ID: "aud_test_1234" },
      { memberId: "reserving-1", email: "reserving-1@example.org", optedIn: true },
    );
    expect(status).toBe("cap_deferred");
    expect(resend.contacts).toHaveLength(0);
  });

  it("blocks session creation when password_hash changes concurrently during login", async () => {
    server.use(...resendHandlers().handlers);
    await signupMember("race-login@example.org", "OriginalPassword123!");
    const member = await env.DB.prepare("SELECT id, password_hash FROM community_members WHERE email = 'race-login@example.org'")
      .first<{ id: string; password_hash: string }>();

    // Simulate a password reset updating password_hash right after the initial
    // read and before the guarded session insert executes.
    const realPrepare = env.DB.prepare.bind(env.DB);
    let flipped = false;
    const racingDb = {
      prepare(sql: string) {
        const stmt = realPrepare(sql);
        if (sql.includes("INSERT INTO member_sessions") && !flipped) {
          flipped = true;
          const origBind = stmt.bind.bind(stmt);
          return {
            bind(...args: unknown[]) {
              const bound = origBind(...args);
              return {
                async run() {
                  await realPrepare("UPDATE community_members SET password_hash = ? WHERE id = ?")
                    .bind("v1$pbkdf2-sha256$100000$BBBBBBBBBBBBBBBBBBBBBB$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB", member!.id)
                    .run();
                  return bound.run();
                },
              };
            },
          } as unknown as D1PreparedStatement;
        }
        return stmt;
      },
      batch: env.DB.batch.bind(env.DB),
      exec: env.DB.exec.bind(env.DB),
    } as unknown as D1Database;

    const beforeSessions = await realPrepare("SELECT COUNT(*) AS n FROM member_sessions WHERE member_id = ?")
      .bind(member!.id)
      .first<{ n: number }>();

    const loginRes = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: "race-login@example.org", password: "OriginalPassword123!", mode: "password" },
        }),
        { ...env, DB: racingDb } as Env,
        ctx,
      ),
    );
    expect(loginRes.status).toBe(401);
    expect(await loginRes.json()).toEqual({ error: "invalid_credentials" });
    expect(extractCookiePair(loginRes, SESSION_COOKIE_NAME)).toBeNull();

    const afterSessions = await realPrepare("SELECT COUNT(*) AS n FROM member_sessions WHERE member_id = ?")
      .bind(member!.id)
      .first<{ n: number }>();
    expect(afterSessions?.n).toBe(beforeSessions?.n);
  });

  it("supports profile, settings, preferences (append-only suppression + verified re-opt-in), quests, export, and cascading delete", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const email = "account@example.org";
    const { cookie } = await signupMember(email, "AccountPassphrase123!", {
      display_name: "Katherine Johnson",
      newsletter_opt_in: true,
    });
    expect(cookie).toBeTruthy();

    // Profile PATCH rejects javascript: URL, accepts safe https URLs as text only.
    const badUrl = await handleProfile(
      makeReq("/api/account/profile", "PATCH", { cookie: cookie!, body: { website_url: "javascript:alert(1)" } }),
      env,
    );
    expect(badUrl.status).toBe(400);

    const patchProfile = await handleProfile(
      makeReq("/api/account/profile", "PATCH", {
        cookie: cookie!,
        body: {
          company: "Orbital Labs",
          role: "Founder",
          region: "fluxon-ridge",
          bio: "Building flight software in Colorado Springs.",
          website_url: "https://example.org/orbital",
          linkedin_url: "https://www.linkedin.com/in/example",
        },
      }),
      env,
    );
    expect(patchProfile.status).toBe(200);
    const profBody = (await patchProfile.json()) as { profile: Record<string, unknown> };
    expect(profBody.profile.company).toBe("Orbital Labs");

    // Settings PATCH updates profile_visibility.
    const patchSettings = await handleSettings(
      makeReq("/api/account/settings", "PATCH", { cookie: cookie!, body: { profile_visibility: "community" } }),
      env,
    );
    expect(patchSettings.status).toBe(200);
    expect((await patchSettings.json()) as { settings: { profile_visibility: string } }).toMatchObject({
      settings: { profile_visibility: "community" },
    });

    // Opt-out appends email_suppressions.
    const optOut = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: false } }),
      env,
    );
    expect(optOut.status).toBe(200);
    const emailHash = await sha256Hex(normalizeEmail(email));
    const supRow = await env.DB.prepare("SELECT email_sha256 FROM email_suppressions WHERE email_sha256 = ?")
      .bind(emailHash)
      .first<{ email_sha256: string }>();
    expect(supRow?.email_sha256).toBe(emailHash);

    // Unverified re-opt-in MUST fail with 403 verification_required.
    const unverifiedReopt = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: true } }),
      env,
    );
    expect(unverifiedReopt.status).toBe(403);
    expect(await unverifiedReopt.json()).toEqual({ error: "verification_required" });

    // Verify email via token, then re-opt-in records reopted_in_at while keeping suppression row.
    const memberRow = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    const verifyTok = await createAuthToken(env.DB, memberRow!.id, "verify_email");
    const vRes = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: { token: verifyTok.token, purpose: "verify_email" } }),
      env,
    );
    expect(vRes.status).toBe(200);

    const verifiedReopt = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: true } }),
      env,
    );
    expect(verifiedReopt.status).toBe(200);
    const reoptData = (await verifiedReopt.json()) as { preferences: { newsletter_opt_in: boolean; reopted_in_at: string | null } };
    expect(reoptData.preferences.newsletter_opt_in).toBe(true);
    expect(reoptData.preferences.reopted_in_at).toBeTruthy();

    // Suppression row remains (append-only).
    const stillSup = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_suppressions WHERE email_sha256 = ?")
      .bind(emailHash)
      .first<{ n: number }>();
    expect(stillSup?.n).toBe(1);

    // Quests: reject invalid ID, block manual completion for ALL valid quests, list matches VALID_QUEST_IDS.
    const badQuest = await handleQuestComplete(
      makeReq("/api/quests/complete", "POST", { cookie: cookie!, body: { quest_id: "not_a_real_quest" } }),
      env,
    );
    expect(badQuest.status).toBe(400);

    for (const questId of VALID_QUEST_IDS) {
      const blocked = await handleQuestComplete(
        makeReq("/api/quests/complete", "POST", { cookie: cookie!, body: { quest_id: questId } }),
        env,
      );
      expect(blocked.status, questId).toBe(403);
      expect(await blocked.json()).toEqual({ error: "server_action_required" });
    }

    const listRes = await handleQuestList(makeReq("/api/quests/list", "GET", { cookie: cookie! }), env);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      completed_count: number;
      total_count: number;
      quests: Array<{ quest_id: string; completed: boolean; completed_at: string | null }>;
    };
    expect(listBody.total_count).toBe(VALID_QUEST_IDS.length);
    expect(listBody.total_count).toBe(21);
    expect(listBody.quests.some((q) => q.quest_id === "join_community" && q.completed)).toBe(true);
    expect(listBody.quests.some((q) => q.quest_id === "complete_profile" && q.completed)).toBe(true);
    expect(listBody.quests.some((q) => q.quest_id === "explore_perks" && !q.completed)).toBe(true);
    expect(listBody.quests.some((q) => q.quest_id === "explore_credit_programs" && !q.completed)).toBe(true);
    expect(listBody.quests.some((q) => q.quest_id === "join_linkedin_group" && !q.completed)).toBe(true);
    const beforeSeedCount = listBody.completed_count;

    // Pre-existing D1 member_quests rows (including karma_angel_investors and founders_guild_apply) stay intact.
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, ?, ?)")
        .bind(memberRow!.id, "join_community", "2026-12-01T00:00:00.000Z"),
      env.DB.prepare("INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, ?, ?)")
        .bind(memberRow!.id, "karma_angel_investors", "2026-12-02T00:00:00.000Z"),
      env.DB.prepare("INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, ?, ?)")
        .bind(memberRow!.id, "founders_guild_apply", "2026-12-03T00:00:00.000Z"),
    ]);
    const seededListRes = await handleQuestList(makeReq("/api/quests/list", "GET", { cookie: cookie! }), env);
    expect(seededListRes.status).toBe(200);
    const seededBody = (await seededListRes.json()) as {
      completed_count: number;
      total_count: number;
      quests: Array<{ quest_id: string; completed: boolean; completed_at: string | null }>;
    };
    expect(seededBody.completed_count).toBe(beforeSeedCount + 2);
    expect(seededBody.total_count).toBe(21);
    expect(seededBody.quests.find((q) => q.quest_id === "join_community")?.completed).toBe(true);
    expect(seededBody.quests.find((q) => q.quest_id === "karma_angel_investors")?.completed_at).toBe("2026-12-02T00:00:00.000Z");
    expect(seededBody.quests.find((q) => q.quest_id === "founders_guild_apply")?.completed_at).toBe("2026-12-03T00:00:00.000Z");

    // Export strips password_hash and token_hash.
    const exportRes = await handleExport(makeReq("/api/account/export", "GET", { cookie: cookie! }), env);
    expect(exportRes.status).toBe(200);
    const exportText = await exportRes.text();
    expect(exportText).not.toContain("password_hash");
    expect(exportText).not.toContain("token_hash");
    const exportJson = JSON.parse(exportText) as { quests: unknown[]; member: { company: string } };
    expect(exportJson.member.company).toBe("Orbital Labs");
    expect(exportJson.quests).toHaveLength(seededBody.completed_count);

    // Delete cascades all child tables, clears cookies, and preserves suppression hash.
    const delRes = await handleDelete(
      makeReq("/api/account/delete", "POST", { cookie: cookie!, body: { suppress_email: true } }),
      env,
    );
    expect(delRes.status).toBe(200);
    const delCookies = getSetCookies(delRes);
    expect(delCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=;`) && c.includes("Max-Age=0"))).toBe(true);
    expect(delCookies.some((c) => c.startsWith(`${LOGGED_IN_COOKIE_NAME}=;`) && c.includes("Max-Age=0"))).toBe(true);

    for (const child of ["member_sessions", "member_auth_tokens", "member_preferences", "member_sources", "member_quests"]) {
      const c = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${child} WHERE member_id = ?`)
        .bind(memberRow!.id)
        .first<{ n: number }>();
      expect(c?.n, `${child} cascaded`).toBe(0);
    }
    const postDelSup = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_suppressions WHERE email_sha256 = ?")
      .bind(emailHash)
      .first<{ n: number }>();
    expect(postDelSup?.n).toBe(1);
  });

  it("forces suppressed signups to newsletter_opt_in=0 and resend_sync_status='suppressed' without calling Resend contacts", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const email = "sup-signup@example.org";
    const hash = await sha256Hex(normalizeEmail(email));
    await env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', ?)")
      .bind(hash, new Date().toISOString())
      .run();

    const { res } = await signupMember(email, "StrongPassword123!", { newsletter_opt_in: true });
    expect(res.status).toBe(201);
    expect(resend.contacts).toHaveLength(0);

    const row = await env.DB.prepare(
      "SELECT m.resend_synced, m.resend_sync_status, p.newsletter_opt_in FROM community_members m JOIN member_preferences p ON p.member_id = m.id WHERE m.email = ?",
    )
      .bind(email)
      .first<{ resend_synced: number; resend_sync_status: string; newsletter_opt_in: number }>();
    expect(row).toEqual({ resend_synced: 0, resend_sync_status: "suppressed", newsletter_opt_in: 0 });
  });

  it("rejects non-empty malformed JSON and invalid schema on account delete without deleting the account", async () => {
    server.use(...resendHandlers().handlers);
    const { cookie } = await signupMember("keepme@example.org", "StrongPassword123!");
    expect(cookie).toBeTruthy();

    const badJson = await handleDelete(
      new Request(`${ORIGIN}/api/account/delete`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          "CF-Connecting-IP": nextIp(),
          Cookie: cookie!,
          "Content-Type": "application/json",
        },
        body: "{not-valid-json",
      }),
      env,
    );
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: "invalid" });

    const badSchema = await handleDelete(
      makeReq("/api/account/delete", "POST", { cookie: cookie!, body: { suppress_email: "yes" } }),
      env,
    );
    expect(badSchema.status).toBe(400);
    expect(await badSchema.json()).toEqual({ error: "invalid" });

    // Account still exists and session still works.
    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: cookie! }), env)).status).toBe(200);

    // Empty body is allowed and deletes cleanly.
    const emptyOk = await handleDelete(
      new Request(`${ORIGIN}/api/account/delete`, {
        method: "POST",
        headers: { Origin: ORIGIN, "CF-Connecting-IP": nextIp(), Cookie: cookie! },
      }),
      env,
    );
    expect(emptyOk.status).toBe(200);
    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: cookie! }), env)).status).toBe(401);
  });

  it("releases resend_contact_slots on confirmed delete (200/204/404), preserves active reserving leases, and retains slot on deleted:false/500/skipped", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // 1. Confirmed remote delete (200) for verified member atomically transfers
      // ownership (no double-count during DELETE) and releases capacity slot.
      server.use(...resendHandlers().handlers);
      const emailOk = "del-confirmed@example.org";
      let deletesDuringOk = 0;
      let countDuringDelete = -1;
      server.use(
        http.delete("https://api.resend.com/contacts/:target", async () => {
          deletesDuringOk += 1;
          const row = await env.DB.prepare(
            "SELECT (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
          ).first<{ n: number }>();
          countDuringDelete = row?.n ?? -1;
          return HttpResponse.json({ object: "contact", id: "cnt_test_1", deleted: true }, { status: 200 });
        }),
      );
      const { cookie: cookieOk } = await signupMember(emailOk, "StrongPassword123!");
      await env.DB.prepare(
        "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE email = ?",
      )
        .bind(new Date().toISOString(), emailOk)
        .run();
      const resOk = await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cookieOk! }), env);
      expect(resOk.status).toBe(200);
      expect(deletesDuringOk).toBe(1);
      expect(countDuringDelete).toBe(1);
      expect(
        await env.DB.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(await sha256Hex(normalizeEmail(emailOk)))
          .first<{ n: number }>(),
      ).toEqual({ n: 0 });

      // 2. Empty 204 and 404 confirm deletion and release capacity slot.
      for (const [label, status] of [["204", 204], ["404", 404]] as const) {
        server.use(
          http.delete("https://api.resend.com/contacts/:target", () => new HttpResponse(null, { status })),
        );
        const emailCase = `del-${label}@example.org`;
        const { cookie: cookieCase } = await signupMember(emailCase, "StrongPassword123!");
        await env.DB.prepare(
          "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE email = ?",
        )
          .bind(new Date().toISOString(), emailCase)
          .run();
        const resCase = await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cookieCase! }), env);
        expect(resCase.status).toBe(200);
        expect(
          await env.DB.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots WHERE email_sha256 = ?")
            .bind(await sha256Hex(normalizeEmail(emailCase)))
            .first<{ n: number }>(),
        ).toEqual({ n: 0 });
      }

      // 3. HTTP 200 { deleted: false } fails closed: retries once, runs unsubscribe fallback, retains slot.
      let delFalseCalls = 0;
      let unsubFalseCalls = 0;
      server.use(
        http.delete("https://api.resend.com/contacts/:target", () => {
          delFalseCalls += 1;
          return HttpResponse.json({ deleted: false }, { status: 200 });
        }),
        http.patch("https://api.resend.com/contacts/:target", () => {
          unsubFalseCalls += 1;
          return HttpResponse.json({ id: "cnt_1" }, { status: 200 });
        }),
      );
      const emailFalse = "del-false@example.org";
      const falseHash = await sha256Hex(normalizeEmail(emailFalse));
      const { cookie: cookieFalse } = await signupMember(emailFalse, "StrongPassword123!");
      await env.DB.prepare(
        "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE email = ?",
      )
        .bind(new Date().toISOString(), emailFalse)
        .run();
      expect((await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cookieFalse! }), env)).status).toBe(200);
      expect(delFalseCalls).toBe(2);
      expect(unsubFalseCalls).toBe(1);
      expect(
        await env.DB.prepare("SELECT status FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(falseHash)
          .first<{ status: string }>(),
      ).toEqual({ status: "synced" });

      // 4. Failed remote delete (500) retains hash-only slot and attempts unsubscribe fallback.
      const resendFail = resendHandlers({ deleteStatus: 500, unsubscribeStatus: 200 });
      server.use(...resendFail.handlers);
      const emailFail = "del-failed@example.org";
      const failHash = await sha256Hex(normalizeEmail(emailFail));
      const { cookie: cookieFail } = await signupMember(emailFail, "StrongPassword123!");
      await env.DB.prepare(
        "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE email = ?",
      )
        .bind(new Date().toISOString(), emailFail)
        .run();
      expect((await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cookieFail! }), env)).status).toBe(200);
      expect(resendFail.deletes).toHaveLength(2);
      expect(resendFail.unsubscribes).toHaveLength(1);
      expect(
        await env.DB.prepare("SELECT status FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(failHash)
          .first<{ status: string }>(),
      ).toEqual({ status: "synced" });

      // 5. Missing RESEND_API_KEY (skipped) retains hash-only slot with zero Resend requests.
      const emailSkip = "del-skipped@example.org";
      const skipHash = await sha256Hex(normalizeEmail(emailSkip));
      const { cookie: cookieSkip } = await signupMember(emailSkip, "StrongPassword123!");
      await env.DB.prepare(
        "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE email = ?",
      )
        .bind(new Date().toISOString(), emailSkip)
        .run();
      const resSkip = await handleDelete(
        makeReq("/api/account/delete", "POST", { cookie: cookieSkip! }),
        { ...env, RESEND_API_KEY: undefined },
      );
      expect(resSkip.status).toBe(200);
      expect(resendFail.deletes).toHaveLength(2);
      expect(resendFail.unsubscribes).toHaveLength(1);
      expect(
        await env.DB.prepare("SELECT status FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(skipHash)
          .first<{ status: string }>(),
      ).toEqual({ status: "synced" });

      // 6. Active legacy 'reserving' slot for an unsynced member is NOT clobbered or deleted.
      const emailReserving = "del-reserving@example.org";
      const reservingHash = await sha256Hex(normalizeEmail(emailReserving));
      const { cookie: cookieReserving } = await signupMember(emailReserving, "StrongPassword123!");
      const futureIso = new Date(Date.now() + 60_000).toISOString();
      await env.DB.prepare(
        "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, created_at, updated_at) VALUES (?, 'reserving', 'tok_live', ?, ?, ?)",
      )
        .bind(reservingHash, futureIso, new Date().toISOString(), new Date().toISOString())
        .run();
      expect((await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cookieReserving! }), env)).status).toBe(200);
      expect(resendFail.deletes).toHaveLength(2);
      expect(
        await env.DB.prepare("SELECT status, claim_token FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(reservingHash)
          .first<{ status: string; claim_token: string | null }>(),
      ).toEqual({ status: "reserving", claim_token: "tok_live" });

      // 7. Unverified account CANNOT delete or unsubscribe a matching legacy subscriber slot.
      const emailUnverified = "del-unverified@example.org";
      const unverifiedHash = await sha256Hex(normalizeEmail(emailUnverified));
      await env.DB.prepare(
        "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, ?, ?)",
      )
        .bind(unverifiedHash, new Date().toISOString(), new Date().toISOString())
        .run();
      const { cookie: cookieUnverified } = await signupMember(emailUnverified, "StrongPassword123!");
      expect((await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cookieUnverified! }), env)).status).toBe(200);
      expect(resendFail.deletes).toHaveLength(2);
      expect(resendFail.unsubscribes).toHaveLength(1);
      expect(
        await env.DB.prepare("SELECT status FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(unverifiedHash)
          .first<{ status: string }>(),
      ).toEqual({ status: "synced" });

      const logged = [...errSpy.mock.calls, ...warnSpy.mock.calls].flat().map(String).join(" ");
      for (const e of [emailOk, emailFalse, emailFail, emailSkip, emailReserving, emailUnverified]) {
        expect(logged).not.toContain(e);
      }
    } finally {
      errSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("gates email_suppressions writes on email_verified_at !== null during account delete while preserving pre-existing rows", async () => {
    server.use(...resendHandlers().handlers);

    // 1. Unverified account with newsletter_opt_in = 1 and suppress_email: true does NOT suppress.
    const unverifiedOptIn = "del-unver-optin@example.org";
    const { cookie: c1 } = await signupMember(unverifiedOptIn, "StrongPassword123!", { newsletter_opt_in: true });
    const r1 = await handleDelete(
      makeReq("/api/account/delete", "POST", { cookie: c1!, body: { suppress_email: true } }),
      env,
    );
    expect(r1.status).toBe(200);
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM email_suppressions WHERE email_sha256 = ?")
        .bind(await sha256Hex(normalizeEmail(unverifiedOptIn)))
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });

    // 2. Unverified account with default newsletter_opt_in = 0 and suppress_email: true (or omitted) does NOT suppress.
    for (const [label, body] of [["explicit", { suppress_email: true }], ["omitted", {}]] as const) {
      const email = `del-unver-optout-${label}@example.org`;
      const { cookie } = await signupMember(email, "StrongPassword123!", { newsletter_opt_in: false });
      const res = await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cookie!, body }), env);
      expect(res.status).toBe(200);
      expect(
        await env.DB.prepare("SELECT COUNT(*) AS n FROM email_suppressions WHERE email_sha256 = ?")
          .bind(await sha256Hex(normalizeEmail(email)))
          .first<{ n: number }>(),
      ).toEqual({ n: 0 });
    }

    // 3. Unverified account whose email already exists in email_suppressions preserves the row.
    const preSupEmail = "del-unver-presup@example.org";
    const preSupHash = await sha256Hex(normalizeEmail(preSupEmail));
    await env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', ?)")
      .bind(preSupHash, "2026-12-01T00:00:00.000Z")
      .run();
    const { cookie: cPre } = await signupMember(preSupEmail, "StrongPassword123!");
    expect(
      (await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cPre!, body: { suppress_email: true } }), env)).status,
    ).toBe(200);
    expect(
      await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
        .bind(preSupHash)
        .first<{ reason: string }>(),
    ).toEqual({ reason: "user_opt_out" });

    // 4. Verified account with newsletter_opt_in = 1 and suppress_email: true records account_deleted.
    const verSuppressEmail = "del-ver-suppress@example.org";
    const verSuppressHash = await sha256Hex(normalizeEmail(verSuppressEmail));
    const { cookie: cVerSup } = await signupMember(verSuppressEmail, "StrongPassword123!", { newsletter_opt_in: true });
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE email = ?")
      .bind(new Date().toISOString(), verSuppressEmail)
      .run();
    expect(
      (await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cVerSup!, body: { suppress_email: true } }), env)).status,
    ).toBe(200);
    expect(
      await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
        .bind(verSuppressHash)
        .first<{ reason: string }>(),
    ).toEqual({ reason: "account_deleted" });

    // 5. Verified account with newsletter_opt_in = 0 and suppress_email: false still records account_deleted.
    const verOptOutEmail = "del-ver-optout@example.org";
    const verOptOutHash = await sha256Hex(normalizeEmail(verOptOutEmail));
    const { cookie: cVerOut } = await signupMember(verOptOutEmail, "StrongPassword123!", { newsletter_opt_in: false });
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE email = ?")
      .bind(new Date().toISOString(), verOptOutEmail)
      .run();
    expect(
      (await handleDelete(makeReq("/api/account/delete", "POST", { cookie: cVerOut!, body: { suppress_email: false } }), env)).status,
    ).toBe(200);
    expect(
      await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
        .bind(verOptOutHash)
        .first<{ reason: string }>(),
    ).toEqual({ reason: "account_deleted" });
  });

  it("applies CFG-12 schema/trigger, seeds remote Resend inventory without double-counting, and runs daily scheduled seed", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // Schema columns and indexes exist from migration 2500.
      const slotCols = await env.DB.prepare("PRAGMA table_info(resend_contact_slots)").all<{ name: string }>();
      expect((slotCols.results ?? []).map((c) => c.name)).toContain("member_id");
      const memberCols = await env.DB.prepare("PRAGMA table_info(community_members)").all<{ name: string }>();
      expect((memberCols.results ?? []).map((c) => c.name)).toContain("email_normalized");
      const triggerRow = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = 'trg_community_members_email_changed'",
      ).first<{ name: string }>();
      expect(triggerRow?.name).toBe("trg_community_members_email_changed");

      // Trigger invalidates email_normalized when email changes, and backfill restores it.
      const m1Email = "CFG12-Member@example.org";
      const m1NewEmail = "CFG12-Updated@example.org";
      const m1Norm = normalizeEmail(m1NewEmail);
      const m1Id = "mem-cfg12-1";
      const nowIso = "2026-12-28T12:00:00.000Z";
      await env.DB.prepare(
        "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 'synced', ?, ?)",
      )
        .bind(m1Id, m1Email, normalizeEmail(m1Email), nowIso, nowIso, nowIso)
        .run();
      // Unverified member matching legacyEmail must NOT be linked by seedResendInventory.
      const legacyEmail = "legacy-drift@example.org";
      await env.DB.prepare(
        "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, NULL, 0, 'pending', ?, ?)",
      )
        .bind("mem-cfg12-unver", legacyEmail, normalizeEmail(legacyEmail), nowIso, nowIso)
        .run();
      await env.DB.prepare("UPDATE community_members SET email = ? WHERE id = ?").bind(m1NewEmail, m1Id).run();
      expect(
        await env.DB.prepare("SELECT email_normalized FROM community_members WHERE id = ?")
          .bind(m1Id)
          .first<{ email_normalized: string | null }>(),
      ).toEqual({ email_normalized: null });

      const backfilled = await backfillMemberNormalizedEmails(env.DB, 1);
      expect(backfilled).toBe(1);
      expect(
        await env.DB.prepare("SELECT email_normalized FROM community_members WHERE id = ?")
          .bind(m1Id)
          .first<{ email_normalized: string | null }>(),
      ).toEqual({ email_normalized: m1Norm });

      // Seed paginated remote contacts: 1 matching verified synced member, 1 untracked legacy contact, 1 unsubscribed contact.
      const unsubEmail = "remote-unsub@example.org";
      const mock = resendHandlers({
        listPageSize: 2,
        listContacts: [
          { id: "cnt_1", email: m1NewEmail, unsubscribed: false },
          { id: "cnt_2", email: legacyEmail, unsubscribed: false },
          { id: "cnt_3", email: unsubEmail, unsubscribed: true },
        ],
      });
      server.use(...mock.handlers);

      const listOnly = await listResendContacts(env.RESEND_API_KEY, { pageSize: 2 });
      expect(listOnly.outcome).toBe("ok");
      expect(listOnly.complete).toBe(true);
      expect(listOnly.pagesFetched).toBe(2);
      expect(listOnly.totalContacts).toBe(3);
      expect(listOnly.unsubscribedCount).toBe(1);
      expect(JSON.stringify(listOnly)).not.toContain(legacyEmail);
      expect(JSON.stringify(listOnly)).not.toContain(m1Norm);

      const seeded = await seedResendInventory(env.DB, env, {
        pageSize: 2,
        now: new Date("2026-12-28T13:00:00.000Z"),
      });
      expect(seeded.outcome).toBe("ok");
      expect(seeded.complete).toBe(true);
      expect(seeded.remoteContacts).toBe(3);
      expect(seeded.remoteUnsubscribed).toBe(1);
      expect(seeded.slotsInserted).toBe(3);
      expect(seeded.suppressionsRecorded).toBe(1);
      // Matching member is linked via member_id and NOT double-counted: 3 total, not 4.
      expect(seeded.totalTrackedSlots).toBe(3);
      expect(seeded.remainingBeforeCap).toBe(RESEND_FREE_CONTACT_CAP - 3);

      const snap = await getResendCapacitySnapshot(env.DB);
      expect(snap.slotTableSynced).toBe(3);
      expect(snap.unlinkedSyncedMembers).toBe(0);
      expect(snap.trackedSlots).toBe(3);

      expect(
        await env.DB.prepare("SELECT member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(await sha256Hex(m1Norm))
          .first<{ member_id: string | null }>(),
      ).toEqual({ member_id: m1Id });
      expect(
        await env.DB.prepare("SELECT member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(await sha256Hex(normalizeEmail(legacyEmail)))
          .first<{ member_id: string | null }>(),
      ).toEqual({ member_id: null });
      expect(
        await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
          .bind(await sha256Hex(normalizeEmail(unsubEmail)))
          .first<{ reason: string }>(),
      ).toEqual({ reason: "resend_inventory_unsubscribed" });

      // Stale member_id link on a re-seeded remote contact is cleared if the member is no longer verified at that email.
      const legacyHash = await sha256Hex(normalizeEmail(legacyEmail));
      await env.DB.prepare("UPDATE resend_contact_slots SET member_id = 'stale-mem-id' WHERE email_sha256 = ?")
        .bind(legacyHash)
        .run();
      await seedResendInventory(env.DB, env, {
        pageSize: 2,
        now: new Date("2026-12-28T13:05:00.000Z"),
      });
      expect(
        await env.DB.prepare("SELECT member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(legacyHash)
          .first<{ member_id: string | null }>(),
      ).toEqual({ member_id: null });

      // Fails closed on remote 500 error without pruning existing slots.
      server.use(...resendHandlers({ listStatus: 500 }).handlers);
      const failedSeed = await seedResendInventory(env.DB, env, { pruneMissing: true });
      expect(failedSeed.outcome).toBe("delivery");
      expect(failedSeed.complete).toBe(false);
      expect(failedSeed.slotsPruned).toBe(0);
      expect((await getResendCapacitySnapshot(env.DB)).trackedSlots).toBe(3);

      // Daily non-Monday cron runs Resend seed + reconcile ONLY (skips RETENTION jobs).
      server.use(...resendHandlers({ listContacts: [{ id: "cnt_1", email: m1NewEmail }] }).handlers);
      await env.DB.prepare(
        "INSERT INTO csp_reports (signature, directive, blocked_uri, document_uri, count, first_seen, last_seen) VALUES ('old-sig', 'script-src', 'https://example.org', '/', 1, '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')",
      ).run();
      logSpy.mockClear();
      const ctx = createExecutionContext();
      await worker.scheduled!(createScheduledController({ cron: "17 9 * * SUN,TUE-SAT" }), env, ctx);
      await waitOnExecutionContext(ctx);
      const logs = logSpy.mock.calls.flat().map(String);
      expect(logs.some((l) => l.startsWith("resend inventory seed: outcome=ok complete=true "))).toBe(true);
      expect(logs.some((l) => l.startsWith("resend preferences reconcile:"))).toBe(true);
      expect(logs.some((l) => l.startsWith("csp_reports purge:"))).toBe(false);
      expect(
        await env.DB.prepare("SELECT COUNT(*) AS n FROM csp_reports WHERE signature = 'old-sig'").first<{ n: number }>(),
      ).toEqual({ n: 1 });

      // pruneMissing on a complete listing resets a member whose slot email hash matches,
      // and NEVER resets a member referenced by a stale member_id whose email changed.
      const pruneMatchEmail = "prune-match@example.org";
      const pruneStaleOldEmail = "prune-stale-old@example.org";
      const pruneStaleNewEmail = "prune-stale-new@example.org";
      const pruneMatchHash = await sha256Hex(normalizeEmail(pruneMatchEmail));
      const pruneStaleOldHash = await sha256Hex(normalizeEmail(pruneStaleOldEmail));
      const pruneTime = "2026-12-28T13:10:00.000Z";
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_contact_id, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 'cnt_match', 'synced', ?, ?)",
        ).bind("mem-prune-match", pruneMatchEmail, normalizeEmail(pruneMatchEmail), pruneTime, pruneTime, pruneTime),
        env.DB.prepare(
          "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, 'mem-prune-match', ?, ?)",
        ).bind(pruneMatchHash, pruneTime, pruneTime),
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_contact_id, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 'cnt_new', 'synced', ?, ?)",
        ).bind("mem-prune-stale", pruneStaleNewEmail, normalizeEmail(pruneStaleNewEmail), pruneTime, pruneTime, pruneTime),
        env.DB.prepare(
          "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, 'mem-prune-stale', ?, ?)",
        ).bind(pruneStaleOldHash, pruneTime, pruneTime),
      ]);
      // pruneMissing spares members with an active 'reserving' claim or resend_synced_at > seedStartedAtIso.
      const pruneReservingEmail = "prune-reserving@example.org";
      const pruneFreshEmail = "prune-fresh@example.org";
      const pruneReservingHash = await sha256Hex(normalizeEmail(pruneReservingEmail));
      const pruneFreshHash = await sha256Hex(normalizeEmail(pruneFreshEmail));
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_contact_id, resend_sync_status, resend_claim_token, created_at, updated_at) VALUES ('mem-prune-reserving', ?, ?, ?, 1, 'cnt_res', 'reserving', 'tok_live', ?, ?)",
        ).bind(pruneReservingEmail, normalizeEmail(pruneReservingEmail), pruneTime, pruneTime, pruneTime),
        env.DB.prepare(
          "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, 'mem-prune-reserving', ?, ?)",
        ).bind(pruneReservingHash, pruneTime, pruneTime),
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_contact_id, resend_sync_status, resend_synced_at, created_at, updated_at) VALUES ('mem-prune-fresh', ?, ?, ?, 1, 'cnt_fresh', 'synced', '2026-12-28T13:25:00.000Z', ?, ?)",
        ).bind(pruneFreshEmail, normalizeEmail(pruneFreshEmail), pruneTime, pruneTime, pruneTime),
        env.DB.prepare(
          "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, 'mem-prune-fresh', ?, ?)",
        ).bind(pruneFreshHash, pruneTime, pruneTime),
      ]);
      server.use(...resendHandlers({ listContacts: [{ id: "cnt_1", email: m1NewEmail }] }).handlers);
      const prunedSeed = await seedResendInventory(env.DB, env, {
        pruneMissing: true,
        now: new Date("2026-12-28T13:20:00.000Z"),
      });
      expect(prunedSeed.outcome).toBe("ok");
      expect(prunedSeed.complete).toBe(true);
      expect(prunedSeed.slotsPruned).toBeGreaterThanOrEqual(2);
      expect(
        await env.DB.prepare("SELECT resend_synced, resend_contact_id, resend_sync_status FROM community_members WHERE id = 'mem-prune-match'")
          .first<{ resend_synced: number; resend_contact_id: string | null; resend_sync_status: string }>(),
      ).toEqual({ resend_synced: 0, resend_contact_id: null, resend_sync_status: "pending" });
      expect(
        await env.DB.prepare("SELECT resend_synced, resend_contact_id, resend_sync_status FROM community_members WHERE id = 'mem-prune-stale'")
          .first<{ resend_synced: number; resend_contact_id: string | null; resend_sync_status: string }>(),
      ).toEqual({ resend_synced: 1, resend_contact_id: "cnt_new", resend_sync_status: "synced" });
      expect(
        await env.DB.prepare("SELECT resend_synced, resend_sync_status, resend_claim_token FROM community_members WHERE id = 'mem-prune-reserving'")
          .first<{ resend_synced: number; resend_sync_status: string; resend_claim_token: string | null }>(),
      ).toEqual({ resend_synced: 1, resend_sync_status: "reserving", resend_claim_token: "tok_live" });
      expect(
        await env.DB.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(pruneReservingHash)
          .first<{ n: number }>(),
      ).toEqual({ n: 1 });
      expect(
        await env.DB.prepare("SELECT resend_synced, resend_contact_id, resend_sync_status FROM community_members WHERE id = 'mem-prune-fresh'")
          .first<{ resend_synced: number; resend_contact_id: string | null; resend_sync_status: string }>(),
      ).toEqual({ resend_synced: 1, resend_contact_id: "cnt_fresh", resend_sync_status: "synced" });
      expect(
        await env.DB.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(pruneFreshHash)
          .first<{ n: number }>(),
      ).toEqual({ n: 1 });
      expect(
        await env.DB.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(pruneStaleOldHash)
          .first<{ n: number }>(),
      ).toEqual({ n: 0 });

      const allOutput = [...logSpy.mock.calls, ...errSpy.mock.calls].flat().map(String).join(" ");
      for (const e of [m1Email, m1NewEmail, legacyEmail, unsubEmail, pruneMatchEmail, pruneStaleOldEmail, pruneStaleNewEmail]) {
        expect(allOutput).not.toContain(e);
      }
    } finally {
      logSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("handles listResendContacts fail-closed errors, migration 2500 backfill, delete member_id retention, deduplicated cap, and email-change slot detachment", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // 1. listResendContacts fails closed on stalled cursor, malformed item, and maxPages truncation.
      server.use(
        http.get("https://api.resend.com/contacts", () =>
          HttpResponse.json({
            object: "list",
            has_more: true,
            data: [{ id: "cnt_loop", email: "loop@example.org", unsubscribed: false }],
          }),
        ),
      );
      const stalled = await listResendContacts(env.RESEND_API_KEY, { pageSize: 1, maxPages: 3 });
      expect(stalled.outcome).toBe("delivery");
      expect(stalled.complete).toBe(false);

      server.use(
        http.get("https://api.resend.com/contacts", () =>
          HttpResponse.json({
            object: "list",
            has_more: false,
            data: [{ id: "", email: "bad@example.org" }],
          }),
        ),
      );
      const malformed = await listResendContacts(env.RESEND_API_KEY);
      expect(malformed.outcome).toBe("delivery");
      expect(malformed.complete).toBe(false);

      server.use(
        ...resendHandlers({
          listPageSize: 1,
          listContacts: [
            { id: "cnt_p1", email: "p1@example.org" },
            { id: "cnt_p2", email: "p2@example.org" },
          ],
        }).handlers,
      );
      const truncated = await listResendContacts(env.RESEND_API_KEY, { pageSize: 1, maxPages: 1 });
      expect(truncated.outcome).toBe("ok");
      expect(truncated.complete).toBe(false);
      expect(truncated.totalContacts).toBe(1);

      // 2. Migration 2500 SQL backfill updates pure-ASCII rows and leaves non-ASCII / control-whitespace NULL for JS backfill.
      const nowIso = "2026-12-28T14:00:00.000Z";
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, created_at, updated_at) VALUES ('bf-ascii', '  ASCII-Mix@Example.ORG ', NULL, ?, ?)",
        ).bind(nowIso, nowIso),
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, created_at, updated_at) VALUES ('bf-uni', 'Üser@example.org', NULL, ?, ?)",
        ).bind(nowIso, nowIso),
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, created_at, updated_at) VALUES ('bf-ctrl', 'ctrl\t@example.org', NULL, ?, ?)",
        ).bind(nowIso, nowIso),
      ]);
      await env.DB.prepare(
        `UPDATE community_members
         SET email_normalized = LOWER(TRIM(email))
         WHERE email_normalized IS NULL
           AND LENGTH(CAST(email AS BLOB)) = LENGTH(email)
           AND email NOT GLOB '*[' || CHAR(9) || CHAR(10) || CHAR(11) || CHAR(12) || CHAR(13) || ']*'`,
      ).run();
      expect(
        await env.DB.prepare("SELECT email_normalized FROM community_members WHERE id = 'bf-ascii'").first<{ email_normalized: string | null }>(),
      ).toEqual({ email_normalized: "ascii-mix@example.org" });
      expect(
        await env.DB.prepare("SELECT email_normalized FROM community_members WHERE id = 'bf-uni'").first<{ email_normalized: string | null }>(),
      ).toEqual({ email_normalized: null });
      expect(
        await env.DB.prepare("SELECT email_normalized FROM community_members WHERE id = 'bf-ctrl'").first<{ email_normalized: string | null }>(),
      ).toEqual({ email_normalized: null });
      expect(await backfillMemberNormalizedEmails(env.DB, 10)).toBe(2);
      expect(
        await env.DB.prepare("SELECT email_normalized FROM community_members WHERE id = 'bf-uni'").first<{ email_normalized: string | null }>(),
      ).toEqual({ email_normalized: "üser@example.org" });
      expect(
        await env.DB.prepare("SELECT email_normalized FROM community_members WHERE id = 'bf-ctrl'").first<{ email_normalized: string | null }>(),
      ).toEqual({ email_normalized: "ctrl\t@example.org" });

      // 3. account/delete HTTP 500 retains resend_contact_slots.member_id.
      const delEmail = "del-500-mid@example.org";
      const delHash = await sha256Hex(normalizeEmail(delEmail));
      server.use(...resendHandlers({ deleteStatus: 500 }).handlers);
      const { cookie: delCookie } = await signupMember(delEmail, "StrongPassword123!");
      const delMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
        .bind(delEmail)
        .first<{ id: string }>();
      await env.DB.prepare("UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE id = ?")
        .bind(nowIso, delMember!.id)
        .run();
      expect((await handleDelete(makeReq("/api/account/delete", "POST", { cookie: delCookie! }), env)).status).toBe(200);
      expect(
        await env.DB.prepare("SELECT status, member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(delHash)
          .first<{ status: string; member_id: string | null }>(),
      ).toEqual({ status: "synced", member_id: delMember!.id });

      // 4. Deduplicated cap enforcement: a linked (member.resend_synced = 1, slot.member_id = member.id) pair counts as 1.
      const fillerStmts: D1PreparedStatement[] = [];
      for (let i = 0; i < RESEND_FREE_CONTACT_CAP - 3; i += 1) {
        fillerStmts.push(
          env.DB.prepare(
            "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, NULL, ?, ?)",
          ).bind(`fill_${String(i).padStart(4, "0")}`, nowIso, nowIso),
        );
      }
      // Run in chunks of 100 for D1 batch limits.
      for (let i = 0; i < fillerStmts.length; i += 100) {
        await env.DB.batch(fillerStmts.slice(i, i + 100));
      }
      const linkedEmail = "linked-cap@example.org";
      const linkedHash = await sha256Hex(normalizeEmail(linkedEmail));
      const newMemberEmail = "admit-950@example.org";
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('mem-linked', ?, ?, ?, 1, 'synced', ?, ?)",
        ).bind(linkedEmail, normalizeEmail(linkedEmail), nowIso, nowIso, nowIso),
        env.DB.prepare(
          "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, 'mem-linked', ?, ?)",
        ).bind(linkedHash, nowIso, nowIso),
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('mem-admit', ?, ?, ?, 0, 'pending', ?, ?)",
        ).bind(newMemberEmail, normalizeEmail(newMemberEmail), nowIso, nowIso, nowIso),
      ]);
      // Before admitting mem-admit, count should be 949 (947 fillers + 1 del-500 slot + 1 linked pair).
      const beforeSnap = await getResendCapacitySnapshot(env.DB);
      expect(beforeSnap.trackedSlots).toBe(RESEND_FREE_CONTACT_CAP - 1);
      server.use(...resendHandlers().handlers);
      const admitRes = await syncResendContactGuarded(env.DB, env, {
        memberId: "mem-admit",
        email: newMemberEmail,
        optedIn: true,
      });
      expect(admitRes).toBe("synced");
      expect((await getResendCapacitySnapshot(env.DB)).trackedSlots).toBe(RESEND_FREE_CONTACT_CAP);
      // At 950, legacy sync must defer.
      const legacyDeferred = await syncLegacyResendContactGuarded(env.DB, env, { email: "overcap@example.org" });
      expect(legacyDeferred.status).toBe("cap_deferred");

      // 5. Email change on an unverified member atomically detaches stale member_id links so both contacts count.
      await env.DB.prepare("DELETE FROM resend_contact_slots").run();
      await env.DB.prepare("DELETE FROM community_members").run();
      const oldSubEmail = "old-sub-unver@example.org";
      const oldSubHash = await sha256Hex(normalizeEmail(oldSubEmail));
      const newSubEmail = "new-verified-email@example.org";
      const { cookie: chCookie } = await signupMember(oldSubEmail, "StrongPassword123!", { newsletter_opt_in: true });
      const chMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
        .bind(oldSubEmail)
        .first<{ id: string }>();
      // Simulate a pre-existing legacy slot linked to this member_id.
      await env.DB.prepare(
        "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, ?, ?, ?)",
      )
        .bind(oldSubHash, chMember!.id, nowIso, nowIso)
        .run();
      const { EMAIL_CHANGE_TOKEN_PREFIX, signEmailChange } = await import("../../../worker/lib/auth");
      const rawTok = "emailchange_token_test_1234567890";
      const tokenHash = await sha256Hex(`${EMAIL_CHANGE_TOKEN_PREFIX}${rawTok}`);
      const expiresIso = new Date(Date.now() + 3600_000).toISOString();
      await env.DB.prepare(
        "INSERT INTO member_auth_tokens (token_hash, member_id, purpose, expires_at, created_at) VALUES (?, ?, 'verify_email', ?, ?)",
      )
        .bind(tokenHash, chMember!.id, expiresIso, nowIso)
        .run();
      const sig = await signEmailChange(env.PASSWORD_PEPPER!, chMember!.id, newSubEmail, tokenHash);
      server.use(...resendHandlers({ listContacts: [{ id: "cnt_old", email: oldSubEmail }, { id: "cnt_new", email: newSubEmail }] }).handlers);
      const changeRes = await handleVerify(
        makeReq("/api/auth/verify", "POST", {
          cookie: chCookie!,
          body: {
            token: rawTok,
            purpose: "verify_email",
            new_email: newSubEmail,
            sig,
          },
        }),
        env,
      );
      expect(changeRes.status).toBe(200);
      expect(
        await env.DB.prepare("SELECT member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(oldSubHash)
          .first<{ member_id: string | null }>(),
      ).toEqual({ member_id: null });
      const afterChangeSnap = await getResendCapacitySnapshot(env.DB);
      expect(afterChangeSnap.trackedSlots).toBe(2);
      // Re-seeding keeps member_id: null on the old legacy contact and links the new verified email.
      await seedResendInventory(env.DB, env, { now: new Date("2026-12-28T15:00:00.000Z") });
      expect(
        await env.DB.prepare("SELECT member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(oldSubHash)
          .first<{ member_id: string | null }>(),
      ).toEqual({ member_id: null });
      expect(
        await env.DB.prepare("SELECT member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(await sha256Hex(normalizeEmail(newSubEmail)))
          .first<{ member_id: string | null }>(),
      ).toEqual({ member_id: chMember!.id });
      expect((await getResendCapacitySnapshot(env.DB)).trackedSlots).toBe(2);
      // Legacy sync AND member sync both respect the detached slot count (fills up to cap cleanly without overshoot).
      const fillForLegacy: D1PreparedStatement[] = [];
      for (let i = 0; i < RESEND_FREE_CONTACT_CAP - 2; i += 1) {
        fillForLegacy.push(
          env.DB.prepare(
            "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, NULL, ?, ?)",
          ).bind(`leg_${String(i).padStart(4, "0")}`, nowIso, nowIso),
        );
      }
      for (let i = 0; i < fillForLegacy.length; i += 100) {
        await env.DB.batch(fillForLegacy.slice(i, i + 100));
      }
      expect((await syncLegacyResendContactGuarded(env.DB, env, { email: "blocked-after-change@example.org" })).status).toBe("cap_deferred");
      await env.DB.prepare(
        "INSERT INTO community_members (id, email, email_normalized, email_verified_at, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('mem-blocked-change', 'blocked-mem@example.org', 'blocked-mem@example.org', ?, 0, 'pending', ?, ?)",
      )
        .bind(nowIso, nowIso, nowIso)
        .run();
      expect(
        await syncResendContactGuarded(env.DB, env, {
          memberId: "mem-blocked-change",
          email: "blocked-mem@example.org",
          optedIn: true,
        }),
      ).toBe("cap_deferred");

      // 6. Verified email change with a linked slot and failed remote DELETE transfers
      //    capacity solely to resend_contact_slots (no double-count!).
      await env.DB.prepare("DELETE FROM resend_contact_slots").run();
      await env.DB.prepare("DELETE FROM community_members").run();
      const verOld = "ver-linked-old@example.org";
      const verOldHash = await sha256Hex(normalizeEmail(verOld));
      const verNew = "ver-linked-new@example.org";
      const { cookie: vCookie } = await signupMember(verOld, "StrongPassword123!", { newsletter_opt_in: true });
      const vMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
        .bind(verOld)
        .first<{ id: string }>();
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE id = ?",
        ).bind(nowIso, vMember!.id),
        env.DB.prepare(
          "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at) VALUES (?, 'synced', NULL, NULL, ?, ?, ?)",
        ).bind(verOldHash, vMember!.id, nowIso, nowIso),
      ]);
      const vTok = "verchange_token_test_1234567890";
      const vTokHash = await sha256Hex(`${EMAIL_CHANGE_TOKEN_PREFIX}${vTok}`);
      await env.DB.prepare(
        "INSERT INTO member_auth_tokens (token_hash, member_id, purpose, expires_at, created_at) VALUES (?, ?, 'verify_email', ?, ?)",
      )
        .bind(vTokHash, vMember!.id, expiresIso, nowIso)
        .run();
      const vSig = await signEmailChange(env.PASSWORD_PEPPER!, vMember!.id, verNew, vTokHash);
      server.use(...resendHandlers({ deleteStatus: 500 }).handlers);
      expect(
        (
          await handleVerify(
            makeReq("/api/auth/verify", "POST", {
              cookie: vCookie!,
              body: { token: vTok, purpose: "verify_email", new_email: verNew, sig: vSig },
            }),
            env,
          )
        ).status,
      ).toBe(200);
      expect(
        await env.DB.prepare("SELECT status, member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(verOldHash)
          .first<{ status: string; member_id: string | null }>(),
      ).toEqual({ status: "synced", member_id: null });
      expect((await getResendCapacitySnapshot(env.DB)).trackedSlots).toBe(1);
    } finally {
      errSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("invalidates pending magic_login and reset tokens upon password reset", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const email = "tokens-reset@example.org";
    await signupMember(email, "InitialPassword123!");
    const member = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();

    const magicTok = await createAuthToken(env.DB, member!.id, "magic_login");
    const resetTok = await createAuthToken(env.DB, member!.id, "password_reset");

    const confirmRes = await runWithCtx((ctx) =>
      handleReset(
        makeReq("/api/auth/reset", "POST", { body: { token: resetTok.token, password: "NewPassword456!" } }),
        env,
        ctx,
      ),
    );
    expect(confirmRes.status).toBe(200);

    // Pending magic_login token must have been deleted.
    const replayMagic = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: { token: magicTok.token, purpose: "magic_login" } }),
      env,
    );
    expect(replayMagic.status).toBe(400);

    const remaining = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM member_auth_tokens WHERE member_id = ? AND consumed_at IS NULL",
    )
      .bind(member!.id)
      .first<{ n: number }>();
    expect(remaining?.n).toBe(0);
  });

  it("atomically reserves the 950th slot under concurrency, rolls back newly reserved failures, and preserves already-synced slots on error", async () => {
    const nowIso = new Date().toISOString();
    const batchStmts: D1PreparedStatement[] = [];
    for (let i = 0; i < RESEND_FREE_CONTACT_CAP - 1; i++) {
      batchStmts.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(`slot-${i}`, `slot-${i}@example.org`, nowIso, nowIso),
      );
      if (batchStmts.length === 100) await env.DB.batch(batchStmts.splice(0));
    }
    if (batchStmts.length > 0) await env.DB.batch(batchStmts);

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('race-a', 'race-a@example.org', 0, 'pending', ?, ?)",
      ).bind(nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('race-b', 'race-b@example.org', 0, 'pending', ?, ?)",
      ).bind(nowIso, nowIso),
    ]);

    const resendEnv = { RESEND_API_KEY: "test-resend-key", RESEND_AUDIENCE_ID: "aud_test_1234" };
    const okResend = resendHandlers({ contactStatus: 201 });
    server.use(...okResend.handlers);
    const [r1, r2] = await Promise.all([
      syncResendContactGuarded(env.DB, resendEnv, { memberId: "race-a", email: "race-a@example.org", optedIn: true }),
      syncResendContactGuarded(env.DB, resendEnv, { memberId: "race-b", email: "race-b@example.org", optedIn: true }),
    ]);
    expect([r1, r2].sort()).toEqual(["cap_deferred", "synced"]);
    expect(okResend.contacts).toHaveLength(1);

    const winnerId = r1 === "synced" ? "race-a" : "race-b";
    const loserId = r1 === "synced" ? "race-b" : "race-a";

    // On error for an already-synced member, resend_synced=1 and status='synced' MUST be preserved.
    const errResend = resendHandlers({ contactStatus: 500 });
    server.use(...errResend.handlers);
    const refreshErr = await syncResendContactGuarded(env.DB, resendEnv, {
      memberId: winnerId,
      email: `${winnerId}@example.org`,
      optedIn: true,
    });
    expect(refreshErr).toBe("error");
    const winnerRow = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(winnerId)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(winnerRow).toEqual({ resend_synced: 1, resend_sync_status: "synced" });

    // Free one slot and force a Resend 500 on a newly reserved member -> rolls back to resend_synced=0, status='failed'.
    await env.DB.prepare("UPDATE community_members SET resend_synced = 0, resend_sync_status = 'pending' WHERE id = 'slot-0'").run();
    const failStatus = await syncResendContactGuarded(env.DB, resendEnv, {
      memberId: loserId,
      email: `${loserId}@example.org`,
      optedIn: true,
    });
    expect(failStatus).toBe("failed");
    const loserRow = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(loserId)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(loserRow).toEqual({ resend_synced: 0, resend_sync_status: "failed" });
  });

  it("returns 400 invalid when mode:'password' omits password instead of sending a magic link", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    await signupMember("pwmode@example.org", "StrongPassword123!");
    const before = resend.emails.length;

    const res = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "pwmode@example.org", mode: "password" } }),
        env,
        ctx,
      ),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid" });
    expect(resend.emails.length).toBe(before);

    // Missing user in password mode still returns 401 (after dummy PBKDF2 timing check).
    const missing = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "nobody@example.org", mode: "password", password: "WrongPassword123!" } }),
        env,
        ctx,
      ),
    );
    expect(missing.status).toBe(401);
  });

  it("rejects /api/community/join when join_slack is true without linkedin_url", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const id = `cj-nolink-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)",
    )
      .bind(id, "nolinkedin@example.org", nowIso, nowIso, nowIso)
      .run();
    const s = await createMemberSession(env.DB, id);
    const res = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        cookie: `${SESSION_COOKIE_NAME}=${s.token}`,
        body: {
          first_name: "NoLink",
          join_slack: true,
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid" });
    expect(resend.emails).toHaveLength(0);
  });

  it("persists full Hero quest payload including company, website, linkedin, role, and region for a verified member", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const id = `cj-hero-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)",
    )
      .bind(id, "hero-founder@example.org", nowIso, nowIso, nowIso)
      .run();
    const s = await createMemberSession(env.DB, id);
    const res = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        cookie: `${SESSION_COOKIE_NAME}=${s.token}`,
        body: {
          email: "spoofed@example.org",
          first_name: "Ada",
          last_name: "Lovelace",
          company: "Analytical Engines",
          website_url: "analytical.example",
          linkedin_url: "linkedin.com/in/ada-lovelace",
          place_type: "colorado",
          colorado_region: "zeolite-plateau",
          role: "founder",
          source_channel: "hero_quest",
          newsletter_opt_in: false,
          join_slack: true,
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: "accepted" });
    // Slack invite goes strictly to the verified account email.
    expect(resend.emails).toHaveLength(1);
    expect(resend.emails[0]?.body.to).toEqual(["hero-founder@example.org"]);

    const row = await env.DB.prepare(
      "SELECT display_name, company, role, region, website_url, linkedin_url FROM community_members WHERE id = ?",
    )
      .bind(id)
      .first<{
        display_name: string;
        company: string;
        role: string;
        region: string;
        website_url: string;
        linkedin_url: string;
      }>();
    expect(row).toMatchObject({
      display_name: "Ada Lovelace",
      company: "Analytical Engines",
      role: "founder",
      region: "zeolite-plateau",
      website_url: "https://analytical.example/",
      linkedin_url: "https://linkedin.com/in/ada-lovelace",
    });

    const source = await env.DB.prepare(
      "SELECT source_channel FROM member_sources WHERE member_id = ?",
    )
      .bind(id)
      .first<{ source_channel: string }>();
    expect(source?.source_channel).toBe("hero_quest");
  });

  it("supports no-JS application/x-www-form-urlencoded POST on /api/community/join with 303 redirect and honeypot", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);

    // Unauthenticated no-JS form redirects to /login/?next=%2F%23join.
    const guestRes = await handleCommunityJoin(
      new Request("https://coloradostartups.org/api/community/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://coloradostartups.org",
        },
        body: new URLSearchParams({ first_name: "Guest" }).toString(),
      }),
      env,
    );
    expect(guestRes.status).toBe(303);
    expect(guestRes.headers.get("Location")).toBe("https://coloradostartups.org/login/?next=%2F%23join");

    const id = `cj-nojs-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)",
    )
      .bind(id, "nojs@example.org", nowIso, nowIso, nowIso)
      .run();
    const s = await createMemberSession(env.DB, id);
    const cookie = `${SESSION_COOKIE_NAME}=${s.token}`;

    const validBody = new URLSearchParams({
      first_name: "No",
      last_name: "Script",
      place_type: "us_state",
      us_state: "CA",
      role: "operator",
      consent_code_of_conduct: "true",
      consent_terms: "true",
      consent_privacy: "true",
      "cf-turnstile-response": "ok-token",
    });
    const okRes = await handleCommunityJoin(
      new Request("https://coloradostartups.org/api/community/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://coloradostartups.org",
          Cookie: cookie,
        },
        body: validBody.toString(),
      }),
      env,
    );
    expect(okRes.status).toBe(303);
    expect(okRes.headers.get("Location")).toBe("https://coloradostartups.org/?join=ok");
    const saved = await env.DB.prepare("SELECT region, role FROM community_members WHERE id = ?")
      .bind(id)
      .first<{ region: string; role: string }>();
    expect(saved).toEqual({ region: "us:CA", role: "operator" });

    // Invalid form post redirects cleanly to ?join_error=invalid.
    const badRes = await handleCommunityJoin(
      new Request("https://coloradostartups.org/api/community/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://coloradostartups.org",
          Cookie: cookie,
        },
        body: new URLSearchParams({ first_name: "Bad" }).toString(),
      }),
      env,
    );
    expect(badRes.status).toBe(303);
    expect(badRes.headers.get("Location")).toBe("https://coloradostartups.org/?join_error=invalid");

    // Honeypot redirects cleanly without mutating row.
    const hpRes = await handleCommunityJoin(
      new Request("https://coloradostartups.org/api/community/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://coloradostartups.org",
          Cookie: cookie,
        },
        body: new URLSearchParams({
          first_name: "Bot",
          website_hp: "spam.example",
        }).toString(),
      }),
      env,
    );
    expect(hpRes.status).toBe(303);
    expect(hpRes.headers.get("Location")).toBe("https://coloradostartups.org/?join=ok");
    const afterHp = await env.DB.prepare("SELECT display_name FROM community_members WHERE id = ?")
      .bind(id)
      .first<{ display_name: string }>();
    expect(afterHp?.display_name).toBe("No Script");
  });

  it("supports extended /api/account/settings updates (display_name, email re-verify, password change, initial setup)", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);

    // 1. Password member updates display name, changes email (triggers re-verify), and changes password.
    const { cookie: c1 } = await signupMember("settings-a@example.org", "InitialPassword123!", {
      display_name: "Old Name",
    });
    const login2 = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: "settings-a@example.org", password: "InitialPassword123!", mode: "password" },
        }),
        env,
        ctx,
      ),
    );
    const c2 = extractCookiePair(login2, SESSION_COOKIE_NAME);
    expect(c1 && c2).toBeTruthy();

    // Missing current_password on email change fails with 401.
    const noPwEmail = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", { cookie: c1!, body: { new_email: "settings-new@example.org" } }),
        env,
        ctx,
      ),
    );
    expect(noPwEmail.status).toBe(401);

    const updated = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie: c1!,
          body: {
            display_name: "New Name",
            new_email: "settings-new@example.org",
            current_password: "InitialPassword123!",
          },
        }),
        env,
        ctx,
      ),
    );
    expect(updated.status).toBe(200);
    const updatedJson = (await updated.json()) as {
      settings: { display_name: string; email: string; email_verified: boolean };
      verification_sent: boolean;
      pending_email: string;
    };
    // Email stays unchanged until the signed verification link is redeemed.
    expect(updatedJson.settings).toMatchObject({
      display_name: "New Name",
      email: "settings-a@example.org",
      email_verified: false,
    });
    expect(updatedJson.pending_email).toBe("settings-new@example.org");
    expect(updatedJson.verification_sent).toBe(true);

    const changeEmail = resend.emails.find((e) => String(e.body.text ?? "").includes("new_email="));
    const linkMatch = String(changeEmail?.body.text ?? "").match(
      /verify=([A-Za-z0-9_-]+)&new_email=([^&\s]+)&sig=([A-Za-z0-9_-]+)/,
    );
    expect(linkMatch).toBeTruthy();
    const [, verifyTok, encodedNewEmail, emailSig] = linkMatch!;
    expect(decodeURIComponent(encodedNewEmail!)).toBe("settings-new@example.org");

    // Stripping new_email/sig MUST NOT downgrade an email-change token to plain verify_email.
    const stripped = await handleVerify(
      makeReq("/api/auth/verify", "POST", {
        body: { token: verifyTok, purpose: "verify_email" },
      }),
      env,
    );
    expect(stripped.status).toBe(400);
    const stillUnverified = await env.DB.prepare(
      "SELECT email, email_verified_at FROM community_members WHERE email = 'settings-a@example.org'",
    ).first<{ email: string; email_verified_at: string | null }>();
    expect(stillUnverified).toEqual({ email: "settings-a@example.org", email_verified_at: null });

    // Tampered new_email or sig MUST fail without burning the token.
    const tampered = await handleVerify(
      makeReq("/api/auth/verify", "POST", {
        body: { token: verifyTok, purpose: "verify_email", new_email: "evil@example.org", sig: emailSig },
      }),
      env,
    );
    expect(tampered.status).toBe(400);

    // Legitimate signed link updates email and marks it verified.
    const confirmedEmail = await handleVerify(
      makeReq("/api/auth/verify", "POST", {
        body: { token: verifyTok, purpose: "verify_email", new_email: "settings-new@example.org", sig: emailSig },
      }),
      env,
    );
    expect(confirmedEmail.status).toBe(200);
    expect(
      ((await confirmedEmail.json()) as { member: { email: string; email_verified: boolean } }).member,
    ).toMatchObject({ email: "settings-new@example.org", email_verified: true });

    // Seed pending reset + magic tokens, then verify password change revokes
    // both other sessions (c2) AND all unconsumed member_auth_tokens.
    const memberRowA = await env.DB.prepare("SELECT id FROM community_members WHERE email = 'settings-new@example.org'")
      .first<{ id: string }>();
    const pendingReset = await createAuthToken(env.DB, memberRowA!.id, "password_reset");
    const pendingMagic = await createAuthToken(env.DB, memberRowA!.id, "magic_login");

    const pwRes = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie: c1!,
          body: { current_password: "InitialPassword123!", new_password: "UpdatedPassword456!" },
        }),
        env,
        ctx,
      ),
    );
    expect(pwRes.status).toBe(200);
    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: c1! }), env)).status).toBe(200);
    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: c2! }), env)).status).toBe(401);
    const replayMagicAfterPw = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: { token: pendingMagic.token, purpose: "magic_login" } }),
      env,
    );
    expect(replayMagicAfterPw.status).toBe(400);
    const replayResetAfterPw = await runWithCtx((ctx) =>
      handleReset(
        makeReq("/api/auth/reset", "POST", { body: { token: pendingReset.token, password: "AnotherPassword789!" } }),
        env,
        ctx,
      ),
    );
    expect(replayResetAfterPw.status).toBe(400);

    // 2. Duplicate email conflict returns 409.
    await signupMember("taken@example.org", "TakenPassword123!");
    const dupRes = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie: c1!,
          body: { new_email: "taken@example.org", current_password: "UpdatedPassword456!" },
        }),
        env,
        ctx,
      ),
    );
    expect(dupRes.status).toBe(409);

    // 3. Passwordless magic-link member can set initial password without current_password.
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, password_hash, resend_sync_status, created_at, updated_at) VALUES ('ml-only', 'ml-only@example.org', NULL, 'skipped', ?, ?)",
    )
      .bind(nowIso, nowIso)
      .run();
    const mlTok = await createAuthToken(env.DB, "ml-only", "magic_login");
    const mlVerify = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: { token: mlTok.token, purpose: "magic_login" } }),
      env,
    );
    const mlCookie = extractCookiePair(mlVerify, SESSION_COOKIE_NAME)!;
    const setInitPw = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie: mlCookie,
          body: { new_password: "FirstTimePassword123!" },
        }),
        env,
        ctx,
      ),
    );
    expect(setInitPw.status).toBe(200);
    expect(((await setInitPw.json()) as { settings: { has_password: boolean } }).settings.has_password).toBe(true);

    // 4. Reports verification_sent: false when Resend rejects delivery.
    server.use(...resendHandlers({ emailStatus: 500 }).handlers);
    const failedSend = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie: mlCookie,
          body: { new_email: "fail-delivery@example.org", current_password: "FirstTimePassword123!" },
        }),
        env,
        ctx,
      ),
    );
    expect(failedSend.status).toBe(200);
    expect(((await failedSend.json()) as { verification_sent: boolean }).verification_sent).toBe(false);
  });

  it("preserves safe next path on resend_verification and rejects unsafe or lone next", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const { cookie } = await signupMember("resend-next@example.org", "StrongPassword123!");
    expect(cookie).toBeTruthy();

    const loneNext = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie: cookie!,
          body: { next: "/leaderboard/rate/" },
        }),
        env,
        ctx,
      ),
    );
    expect(loneNext.status).toBe(400);

    const safeNext = "/leaderboard/rate/?target=jumpcloud";
    const beforeSafe = resend.emails.length;
    const safeRes = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie: cookie!,
          body: { resend_verification: true, next: safeNext },
        }),
        env,
        ctx,
      ),
    );
    expect(safeRes.status).toBe(200);
    expect(((await safeRes.json()) as { verification_sent: boolean }).verification_sent).toBe(true);
    const safeBody = String(resend.emails[beforeSafe]?.body.text ?? "");
    expect(safeBody).toContain(`next=${encodeURIComponent(safeNext)}`);

    const beforeUnsafe = resend.emails.length;
    const unsafeRes = await runWithCtx((ctx) =>
      handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie: cookie!,
          body: { resend_verification: true, next: "https://evil.example/steal" },
        }),
        env,
        ctx,
      ),
    );
    expect(unsafeRes.status).toBe(200);
    expect(((await unsafeRes.json()) as { verification_sent: boolean }).verification_sent).toBe(true);
    const unsafeBody = String(resend.emails[beforeUnsafe]?.body.text ?? "");
    expect(unsafeBody).not.toContain("next=");
    expect(unsafeBody).not.toContain("evil.example");
  });

  it("lists opaque sessions and revokes individual or other sessions via /api/account/sessions", async () => {
    server.use(...resendHandlers().handlers);
    const { cookie: s1 } = await signupMember("sess@example.org", "StrongPassword123!");
    const l2 = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: "sess@example.org", password: "StrongPassword123!", mode: "password" },
        }),
        env,
        ctx,
      ),
    );
    const s2 = extractCookiePair(l2, SESSION_COOKIE_NAME)!;

    const listRes = await handleSessions(makeReq("/api/account/sessions", "GET", { cookie: s1! }), env);
    expect(listRes.status).toBe(200);
    const rawText = await listRes.text();
    expect(rawText).not.toContain("token_hash");
    const listData = JSON.parse(rawText) as {
      sessions: Array<{ session_id: string; is_current: boolean }>;
    };
    expect(listData.sessions).toHaveLength(2);
    const other = listData.sessions.find((s) => !s.is_current)!;
    expect(other.session_id).toMatch(/^[0-9a-f]{16}$/);

    // Revoke other session.
    const revRes = await handleSessions(
      makeReq("/api/account/sessions", "POST", {
        cookie: s1!,
        body: { action: "revoke", session_id: other.session_id },
      }),
      env,
    );
    expect(revRes.status).toBe(200);
    expect(await revRes.json()).toEqual({ ok: true, revoked: true, signed_out: false });
    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: s2 }), env)).status).toBe(401);
    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: s1! }), env)).status).toBe(200);

    // Revoke others when adding a third session.
    const l3 = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: "sess@example.org", password: "StrongPassword123!", mode: "password" },
        }),
        env,
        ctx,
      ),
    );
    const s3 = extractCookiePair(l3, SESSION_COOKIE_NAME)!;
    const revOthers = await handleSessions(
      makeReq("/api/account/sessions", "POST", { cookie: s1!, body: { action: "revoke_others" } }),
      env,
    );
    expect(revOthers.status).toBe(200);
    expect(await revOthers.json()).toEqual({ ok: true, revoked_count: 1 });
    expect((await handleMe(makeReq("/api/auth/me", "GET", { cookie: s3 }), env)).status).toBe(401);
  });

  it("refreshes member_sessions.last_seen_at on session reads after the throttle interval (#544)", async () => {
    server.use(...resendHandlers().handlers);
    const { cookie } = await signupMember("seen@example.org", "StrongPassword123!");
    const row0 = await env.DB.prepare(
      "SELECT created_at, last_seen_at FROM member_sessions LIMIT 1",
    ).first<{ created_at: string; last_seen_at: string }>();
    expect(row0).not.toBeNull();
    expect(row0!.last_seen_at).toBe(row0!.created_at);

    const baseMs = Date.parse(row0!.created_at);
    const req = makeReq("/api/auth/me", "GET", { cookie: cookie! });

    // Within throttle window: read succeeds, last_seen_at stays unchanged.
    const within = new Date(baseMs + SESSION_LAST_SEEN_TOUCH_MS - 60_000);
    const mWithin = await readSessionMember(env.DB, req, within);
    expect(mWithin).not.toBeNull();
    const row1 = await env.DB.prepare("SELECT last_seen_at FROM member_sessions LIMIT 1").first<{
      last_seen_at: string;
    }>();
    expect(row1!.last_seen_at).toBe(row0!.created_at);

    // At/after throttle window: read succeeds and refreshes last_seen_at.
    const after = new Date(baseMs + SESSION_LAST_SEEN_TOUCH_MS + 1_000);
    const mAfter = await readSessionMember(env.DB, req, after);
    expect(mAfter).not.toBeNull();
    expect(mAfter!.session_last_seen_at).toBe(after.toISOString());
    const row2 = await env.DB.prepare("SELECT last_seen_at FROM member_sessions LIMIT 1").first<{
      last_seen_at: string;
    }>();
    expect(row2!.last_seen_at).toBe(after.toISOString());

    // /api/account/sessions reflects the refreshed timestamp after backdating past the throttle window.
    const staleIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    await env.DB.prepare("UPDATE member_sessions SET last_seen_at = ?").bind(staleIso).run();
    const sessRes = await handleSessions(makeReq("/api/account/sessions", "GET", { cookie: cookie! }), env);
    expect(sessRes.status).toBe(200);
    const sessData = (await sessRes.json()) as { sessions: Array<{ last_seen_at: string }> };
    expect(sessData.sessions).toHaveLength(1);
    expect(Date.parse(sessData.sessions[0]!.last_seen_at)).toBeGreaterThan(Date.parse(staleIso));
  });

  it("returns member ratings, events, suggestions, and sources from /api/account/activity", async () => {
    server.use(...resendHandlers().handlers);
    const unauth = await handleActivity(makeReq("/api/account/activity", "GET"), env);
    expect(unauth.status).toBe(401);

    const email = "activity@example.org";
    const { cookie } = await signupMember(email, "StrongPassword123!");
    const nowIso = new Date().toISOString();
    const salt = "test-anon-id-salt";
    const envWithSalt = { ...env, ANON_ID_SALT: salt } as Env;
    const raterHash = await sha256Hex(`${salt}:${email}`);

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score) VALUES (?, ?, '2026-q4', 'startup', 'acme-co', ?, '{}', 4.5)",
      ).bind(nowIso, nowIso, raterHash),
      env.DB.prepare(
        "INSERT INTO event_submissions (created_at, status, title, start_iso, organizer, region, submitter_email) VALUES (?, 'new', 'Founder Coffee', ?, 'Ada', 'photon-mountain', ?)",
      ).bind(nowIso, nowIso, email),
      env.DB.prepare(
        "INSERT INTO resource_suggestions (created_at, status, name, url, submitter_email) VALUES (?, 'new', 'CO Grant DB', 'https://example.org', ?)",
      ).bind(nowIso, email),
    ]);

    // Unverified member MUST NOT see email-matched ratings, events, or suggestions.
    const unverifiedRes = await handleActivity(makeReq("/api/account/activity", "GET", { cookie: cookie! }), envWithSalt);
    expect(unverifiedRes.status).toBe(200);
    const unverifiedBody = (await unverifiedRes.json()) as {
      activity: {
        email_verified: boolean;
        ratings: unknown[];
        event_submissions: unknown[];
        resource_suggestions: unknown[];
        sources: Array<{ source_channel: string }>;
      };
    };
    expect(unverifiedBody.activity.email_verified).toBe(false);
    expect(unverifiedBody.activity.ratings).toEqual([]);
    expect(unverifiedBody.activity.event_submissions).toEqual([]);
    expect(unverifiedBody.activity.resource_suggestions).toEqual([]);
    expect(unverifiedBody.activity.sources[0]?.source_channel).toBe("web_signup");

    // Verify email, then confirm all three email-matched lists appear.
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE email = ?")
      .bind(nowIso, email)
      .run();

    const res = await handleActivity(makeReq("/api/account/activity", "GET", { cookie: cookie! }), envWithSalt);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      activity: {
        email_verified: boolean;
        ratings: Array<{ target_id: string }>;
        event_submissions: Array<{ title: string }>;
        resource_suggestions: Array<{ name: string }>;
        sources: Array<{ source_channel: string }>;
      };
    };
    expect(body.activity.email_verified).toBe(true);
    expect(body.activity.ratings).toHaveLength(1);
    expect(body.activity.ratings[0]?.target_id).toBe("acme-co");
    expect(body.activity.event_submissions[0]?.title).toBe("Founder Coffee");
    expect(body.activity.resource_suggestions[0]?.name).toBe("CO Grant DB");
    expect(body.activity.sources[0]?.source_channel).toBe("web_signup");

    // Without ANON_ID_SALT, legacy email-hash ratings return empty, while member_id-linked ratings still appear even after email change.
    const memberRowForActivity = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    await env.DB.prepare(
      "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, member_id, scores_json, weighted_score) VALUES (?, ?, '2026', 'startup', 'jumpcloud', 'different-old-hash', ?, '{}', 5)",
    )
      .bind(nowIso, nowIso, memberRowForActivity!.id)
      .run();

    const noSaltRes = await handleActivity(
      makeReq("/api/account/activity", "GET", { cookie: cookie! }),
      { ...env, ANON_ID_SALT: undefined } as Env,
    );
    expect(noSaltRes.status).toBe(200);
    const noSaltRatings = ((await noSaltRes.json()) as { activity: { ratings: Array<{ target_id: string }> } }).activity.ratings;
    expect(noSaltRatings.map((r) => r.target_id)).toEqual(["jumpcloud"]);

    const bothRes = await handleActivity(makeReq("/api/account/activity", "GET", { cookie: cookie! }), envWithSalt);
    expect(bothRes.status).toBe(200);
    const bothRatings = ((await bothRes.json()) as { activity: { ratings: Array<{ target_id: string }> } }).activity.ratings;
    expect(bothRatings.map((r) => r.target_id).sort()).toEqual(["acme-co", "jumpcloud"]);

    // When both a member-owned rating and a legacy unclaimed email-hash rating exist for the same target,
    // /api/account/activity returns only the canonical member-owned row to match GET /api/fan-rate/mine.
    const newerLegacyIso = new Date(Date.now() + 60_000).toISOString();
    await env.DB.prepare(
      "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, member_id, scores_json, weighted_score) VALUES (?, ?, '2026-q4', 'startup', 'jumpcloud', ?, NULL, '{}', 1)",
    )
      .bind(newerLegacyIso, newerLegacyIso, raterHash)
      .run();

    const dedupRes = await handleActivity(makeReq("/api/account/activity", "GET", { cookie: cookie! }), envWithSalt);
    expect(dedupRes.status).toBe(200);
    const dedupRatings = ((await dedupRes.json()) as {
      activity: { ratings: Array<{ target_id: string; weighted_score: number }> };
    }).activity.ratings;
    const jumpcloudRows = dedupRatings.filter((r) => r.target_id === "jumpcloud");
    expect(jumpcloudRows).toHaveLength(1);
    expect(jumpcloudRows[0]?.weighted_score).toBe(5);
  });

  it("marks saved ratings for delisted angels as archived in /api/account/activity", async () => {
    server.use(...resendHandlers().handlers);
    const email = "angel-rater@example.org";
    const { cookie } = await signupMember(email, "StrongPassword123!");
    const nowIso = new Date().toISOString();
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE email = ?")
      .bind(nowIso, email)
      .run();
    const member = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, member_id, scores_json, weighted_score) VALUES (?, ?, '2026', 'angel-investor', 'paul-foley', 'h1', ?, '{}', 4)",
      ).bind(nowIso, nowIso, member!.id),
      env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, member_id, scores_json, weighted_score) VALUES (?, ?, '2026', 'angel-investor', 'bart-lorang', 'h2', ?, '{}', 5)",
      ).bind(nowIso, nowIso, member!.id),
    ]);

    const envWithAssets = {
      ...env,
      ASSETS: {
        fetch: async (req: Request) =>
          new URL(req.url).pathname === "/data/angel-investors.json"
            ? new Response(JSON.stringify([{ id: "paul-foley" }]), {
                status: 200,
                headers: { "content-type": "application/json" },
              })
            : new Response("not found", { status: 404 }),
      },
    } as unknown as Env;

    const res = await handleActivity(makeReq("/api/account/activity", "GET", { cookie: cookie! }), envWithAssets);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      activity: {
        ratings: Array<{ target_id: string; archived?: boolean }>;
      };
    };
    const byId = new Map(body.activity.ratings.map((r) => [r.target_id, r]));
    expect(byId.get("paul-foley")?.archived).toBeFalsy();
    expect(byId.get("bart-lorang")?.archived).toBe(true);
  });

  it("includes member fan_ratings in /api/account/export without exposing rater_hash or leaking unverified legacy rows (#524)", async () => {
    server.use(...resendHandlers().handlers);
    const email = "export-ratings@example.org";
    const { cookie } = await signupMember(email, "StrongPassword123!");
    const memberRow = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    const salt = "test-export-salt";
    const envWithSalt = { ...env, ANON_ID_SALT: salt } as Env;
    const legacyHash = await sha256Hex(`${salt}:${email}`);
    const nowIso = new Date().toISOString();

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, member_id, scores_json, weighted_score, note)
         VALUES (?, ?, '2026', 'startup', 'jumpcloud', 'member-hash-secret', ?, ?, 5, 'Updated vote note')`,
      ).bind(nowIso, nowIso, memberRow!.id, JSON.stringify({ product_innovation: 5, momentum: 5 })),
      env.DB.prepare(
        `INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, member_id, scores_json, weighted_score, note)
         VALUES (?, ?, '2025', 'startup', 'legacy-co', ?, NULL, ?, 4, 'Legacy note')`,
      ).bind(nowIso, nowIso, legacyHash, JSON.stringify({ product_innovation: 4, momentum: 4 })),
    ]);

    // Unverified member export must include own member_id row ONLY, never legacy email-hash row.
    const unvRes = await handleExport(makeReq("/api/account/export", "GET", { cookie: cookie! }), envWithSalt);
    expect(unvRes.status).toBe(200);
    const unvText = await unvRes.text();
    expect(unvText).not.toContain("rater_hash");
    expect(unvText).not.toContain(legacyHash);
    expect(unvText).not.toContain("member-hash-secret");
    const unvJson = JSON.parse(unvText) as { fan_ratings: Array<{ target_id: string }> };
    expect(unvJson.fan_ratings.map((r) => r.target_id)).toEqual(["jumpcloud"]);

    // Verify member email: export includes both member_id and legacy rows, with parsed scores, note, and timestamps, zero hashes.
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE id = ?")
      .bind(nowIso, memberRow!.id)
      .run();
    const verRes = await handleExport(makeReq("/api/account/export", "GET", { cookie: cookie! }), envWithSalt);
    expect(verRes.status).toBe(200);
    const verText = await verRes.text();
    expect(verText).not.toContain("rater_hash");
    expect(verText).not.toContain(legacyHash);
    expect(verText).not.toContain("member-hash-secret");
    const verJson = JSON.parse(verText) as {
      fan_ratings: Array<{
        edition: string;
        target_type: string;
        target_id: string;
        scores: Record<string, number>;
        weighted_score: number;
        note: string | null;
        created_at: string;
        updated_at: string;
      }>;
    };
    expect(verJson.fan_ratings).toHaveLength(2);
    const jc = verJson.fan_ratings.find((r) => r.target_id === "jumpcloud");
    expect(jc).toMatchObject({
      edition: "2026",
      target_type: "startup",
      target_id: "jumpcloud",
      scores: { product_innovation: 5, momentum: 5 },
      weighted_score: 5,
      note: "Updated vote note",
    });
    const leg = verJson.fan_ratings.find((r) => r.target_id === "legacy-co");
    expect(leg).toMatchObject({
      edition: "2025",
      target_type: "startup",
      target_id: "legacy-co",
      scores: { product_innovation: 4, momentum: 4 },
      weighted_score: 4,
      note: "Legacy note",
    });
  });

  it("propagates /api/account/preferences newsletter opt-out and verified re-opt-in to Resend Contacts (#483)", async () => {
    server.use(...resendHandlers().handlers);
    const email = "pref-sync@example.org";
    const { cookie } = await signupMember(email);
    const resendEnv = {
      ...env,
      RESEND_API_KEY: "test-resend-key",
      RESEND_AUDIENCE_ID: "aud_test_1234",
    } as Env;

    const memberRow = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    const memberId = memberRow!.id;

    // 1. Unverified (non-suppressed) opt-in MUST NOT call Resend.
    const unverifiedMock = resendHandlers();
    server.use(...unverifiedMock.handlers);
    const unverifiedOptIn = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: true } }),
      resendEnv,
    );
    expect(unverifiedOptIn.status).toBe(200);
    expect(unverifiedMock.contacts).toHaveLength(0);
    expect(unverifiedMock.unsubscribes).toHaveLength(0);

    // 2. Unverified opt-out updates D1/suppressions but MUST NOT call Resend (prevents unsubscribing someone else).
    const unverifiedOptOutMock = resendHandlers();
    server.use(...unverifiedOptOutMock.handlers);
    const unverifiedOptOut = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: false } }),
      resendEnv,
    );
    expect(unverifiedOptOut.status).toBe(200);
    expect(unverifiedOptOutMock.unsubscribes).toHaveLength(0);
    const unverifiedRow = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(memberId)
      .first<{ resend_sync_status: string }>();
    expect(unverifiedRow?.resend_sync_status).toBe("suppressed");

    // 3. Verify email, store a stale resend_contact_id (simulating post-email-change), and opt out.
    //    MUST target the normalized current email, NEVER the stale contact ID.
    await env.DB.prepare(
      "UPDATE community_members SET email_verified_at = ?, resend_contact_id = 'cnt_stale_old_99', resend_synced = 1, resend_sync_status = 'synced' WHERE id = ?",
    )
      .bind(new Date().toISOString(), memberId)
      .run();
    const optOutByEmailMock = resendHandlers();
    server.use(...optOutByEmailMock.handlers);
    const optOutByEmail = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: false } }),
      resendEnv,
    );
    expect(optOutByEmail.status).toBe(200);
    expect(optOutByEmailMock.unsubscribes).toHaveLength(1);
    expect(optOutByEmailMock.unsubscribes[0]?.path).toBe(`/contacts/${encodeURIComponent(email)}`);
    expect(optOutByEmailMock.unsubscribes[0]?.path).not.toContain("cnt_stale_old_99");
    expect(optOutByEmailMock.unsubscribes[0]?.body).toEqual({ unsubscribed: true });

    // 4. Opt-out treats 404 idempotently, and marks 'error' on 500/network without failing D1 or logging PII.
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mock404 = resendHandlers({ unsubscribeStatus: 404 });
    server.use(...mock404.handlers);
    const res404 = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: false } }),
      resendEnv,
    );
    expect(res404.status).toBe(200);
    expect(errorSpy).not.toHaveBeenCalled();
    const after404 = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(memberId)
      .first<{ resend_sync_status: string }>();
    expect(after404?.resend_sync_status).toBe("suppressed");

    const mock500 = resendHandlers({ unsubscribeStatus: 500 });
    server.use(...mock500.handlers);
    const res500 = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: false } }),
      resendEnv,
    );
    expect(res500.status).toBe(200);
    const after500 = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(memberId)
      .first<{ resend_sync_status: string }>();
    expect(after500?.resend_sync_status).toBe("error");

    const mockNet = resendHandlers({ network: true });
    server.use(...mockNet.handlers);
    const resNet = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: false } }),
      resendEnv,
    );
    expect(resNet.status).toBe(200);
    const afterNet = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(memberId)
      .first<{ resend_sync_status: string }>();
    expect(afterNet?.resend_sync_status).toBe("error");
    const logged = errorSpy.mock.calls.flat().join(" ");
    expect(logged).toContain("HTTP 500");
    expect(logged).not.toContain(email);
    expect(logged).not.toContain("cnt_stale_old_99");
    errorSpy.mockRestore();

    // 4b. Subsequent PATCH omitting newsletter_opt_in retries the failed opt-out automatically.
    const retrySaveMock = resendHandlers();
    server.use(...retrySaveMock.handlers);
    const retrySaveRes = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { events_opt_in: true } }),
      resendEnv,
    );
    expect(retrySaveRes.status).toBe(200);
    expect(retrySaveMock.unsubscribes).toHaveLength(1);
    const afterRetrySave = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(memberId)
      .first<{ resend_sync_status: string }>();
    expect(afterRetrySave?.resend_sync_status).toBe("suppressed");

    // 4c. reconcilePendingResendPreferences retries 'error' rows using latest state, skips 'cap_deferred'.
    await env.DB.prepare("UPDATE community_members SET resend_sync_status = 'error' WHERE id = ?")
      .bind(memberId)
      .run();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, email_verified_at, resend_synced, resend_sync_status, created_at, updated_at) VALUES ('cap-skip', 'cap-skip@example.org', ?, 0, 'cap_deferred', ?, ?)",
    )
      .bind(new Date().toISOString(), new Date().toISOString(), new Date().toISOString())
      .run();
    await env.DB.prepare(
      "INSERT INTO member_preferences (member_id, newsletter_opt_in, updated_at) VALUES ('cap-skip', 1, ?)",
    )
      .bind(new Date().toISOString())
      .run();
    const cronUnsubMock = resendHandlers();
    server.use(...cronUnsubMock.handlers);
    const cronUnsubCounts = await reconcilePendingResendPreferences(env.DB, resendEnv);
    expect(cronUnsubCounts).toEqual({ synced: 0, unsubscribed: 1, deferred: 0, failed: 0 });
    expect(cronUnsubMock.unsubscribes).toHaveLength(1);
    expect(cronUnsubMock.contacts).toHaveLength(0);

    // 5. Verified re-opt-in failure marks 'error' (retried by reconcile), success sets 'synced',
    //    reuses existing resend_synced=1 slot, and preserves append-only email_suppressions.
    const reoptFailMock = resendHandlers({ contactStatus: 500 });
    server.use(...reoptFailMock.handlers);
    const reoptFailRes = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: cookie!, body: { newsletter_opt_in: true } }),
      resendEnv,
    );
    expect(reoptFailRes.status).toBe(200);
    const afterFail = await env.DB.prepare("SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?")
      .bind(memberId)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(afterFail).toEqual({ resend_synced: 1, resend_sync_status: "error" });

    const reoptMock = resendHandlers();
    server.use(...reoptMock.handlers);
    const cronReoptCounts = await reconcilePendingResendPreferences(env.DB, resendEnv);
    expect(cronReoptCounts).toEqual({ synced: 1, unsubscribed: 0, deferred: 0, failed: 0 });
    expect(reoptMock.contacts).toHaveLength(1);
    expect(reoptMock.contacts[0]?.body).toEqual({
      email,
      unsubscribed: false,
      segments: [{ id: "aud_test_1234" }],
    });
    const syncedRow = await env.DB.prepare("SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?")
      .bind(memberId)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(syncedRow).toEqual({ resend_synced: 1, resend_sync_status: "synced" });
    const emailHash = await sha256Hex(normalizeEmail(email));
    const supStill = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_suppressions WHERE email_sha256 = ?")
      .bind(emailHash)
      .first<{ n: number }>();
    expect(supStill?.n).toBe(1);

    // 6. Verified re-opt-in for an unsynced member enforces RESEND_FREE_CONTACT_CAP = 950.
    server.use(...resendHandlers().handlers);
    const capEmail = "cap-reopt@example.org";
    const { cookie: capCookie } = await signupMember(capEmail);
    const capMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(capEmail)
      .first<{ id: string }>();
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), capMember!.id)
      .run();
    const existingSynced = (await getResendCapacitySnapshot(env.DB)).trackedSlots;
    const needed = RESEND_FREE_CONTACT_CAP - existingSynced;
    const nowIso = new Date().toISOString();
    const stmts: D1PreparedStatement[] = [];
    for (let i = 0; i < needed; i++) {
      stmts.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(`cap-filler-${i}`, `cap-${i}@example.org`, nowIso, nowIso),
      );
      if (stmts.length === 100) {
        await env.DB.batch(stmts.splice(0));
      }
    }
    if (stmts.length > 0) await env.DB.batch(stmts);
    const capMock = resendHandlers();
    server.use(...capMock.handlers);
    const capRes = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: capCookie!, body: { newsletter_opt_in: true } }),
      resendEnv,
    );
    expect(capRes.status).toBe(200);
    expect(capMock.contacts).toHaveLength(0);
    const capRow = await env.DB.prepare("SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?")
      .bind(capMember!.id)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(capRow).toEqual({ resend_synced: 0, resend_sync_status: "cap_deferred" });
  });

  it("unsubscribes previously verified email in Resend on email change without clobbering new email status (#519)", async () => {
    const resendEnv: Env = {
      ...env,
      RESEND_API_KEY: "test-resend-key",
      RESEND_AUDIENCE_ID: "aud_test_1234",
    };

    const requestEmailChange = async (cookie: string, newEmail: string) => {
      const mock = resendHandlers();
      server.use(...mock.handlers);
      const res = await handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie,
          body: { new_email: newEmail, current_password: "ChangePassphrase123!" },
        }),
        resendEnv,
      );
      expect(res.status).toBe(200);
      const text = String(mock.emails[0]?.body.text ?? "");
      const urlMatch = text.match(/https:\/\/[^\s]+/);
      expect(urlMatch?.[0]).toBeTruthy();
      const parsedUrl = new URL(urlMatch![0]);
      return {
        token: parsedUrl.searchParams.get("verify")!,
        new_email: parsedUrl.searchParams.get("new_email")!,
        sig: parsedUrl.searchParams.get("sig")!,
      };
    };

    // 1. Verified opted-in member changes email -> old contact deleted, slot freed,
    //    new email synced; subsequent opt-out unsubscribes new email and sets suppressed.
    const oldEmail = "verified-old@example.org";
    const newEmail = "verified-new@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie } = await signupMember(oldEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    const member = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(oldEmail)
      .first<{ id: string }>();
    await env.DB.prepare(
      "UPDATE community_members SET email_verified_at = ?, resend_contact_id = 'cnt_old_1', resend_synced = 1, resend_sync_status = 'synced' WHERE id = ?",
    )
      .bind(new Date().toISOString(), member!.id)
      .run();

    const link = await requestEmailChange(cookie!, newEmail);
    const changeMock = resendHandlers();
    server.use(...changeMock.handlers);
    const verifyRes = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: link }),
      resendEnv,
    );
    expect(verifyRes.status).toBe(200);
    expect(changeMock.deletes).toHaveLength(1);
    expect(changeMock.deletes[0]?.path).toBe(`/contacts/${encodeURIComponent(oldEmail)}`);
    expect(changeMock.contacts).toHaveLength(1);
    expect(changeMock.contacts[0]?.body).toEqual({
      email: newEmail,
      unsubscribed: false,
      segments: [{ id: "aud_test_1234" }],
    });

    const updated = await env.DB.prepare(
      "SELECT email, resend_contact_id, resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(member!.id)
      .first<{ email: string; resend_contact_id: string | null; resend_synced: number; resend_sync_status: string }>();
    expect(updated).toEqual({
      email: newEmail,
      resend_contact_id: "cnt_test_1",
      resend_synced: 1,
      resend_sync_status: "synced",
    });

    const newCookie = extractCookiePair(verifyRes, SESSION_COOKIE_NAME)!;
    const optOutMock = resendHandlers();
    server.use(...optOutMock.handlers);
    const optOutRes = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: newCookie, body: { newsletter_opt_in: false } }),
      resendEnv,
    );
    expect(optOutRes.status).toBe(200);
    expect(optOutMock.unsubscribes).toHaveLength(1);
    expect(optOutMock.unsubscribes[0]?.path).toBe(`/contacts/${encodeURIComponent(newEmail)}`);
    const optedOut = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(member!.id)
      .first<{ resend_sync_status: string }>();
    expect(optedOut?.resend_sync_status).toBe("suppressed");

    // 1a. Direct verified re-opt-in after successful opt-out (no error in between)
    //     reuses the existing slot and stays 'synced' without compensating unsubscribe.
    const directReoptMock = resendHandlers();
    server.use(...directReoptMock.handlers);
    const directReoptRes = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: newCookie, body: { newsletter_opt_in: true } }),
      resendEnv,
    );
    expect(directReoptRes.status).toBe(200);
    expect(directReoptMock.contacts).toHaveLength(1);
    expect(directReoptMock.contacts[0]?.body).toEqual({
      email: newEmail,
      unsubscribed: false,
      segments: [{ id: "aud_test_1234" }],
    });
    expect(directReoptMock.unsubscribes).toHaveLength(0);
    const directReopted = await env.DB.prepare("SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?")
      .bind(member!.id)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(directReopted).toEqual({ resend_synced: 1, resend_sync_status: "synced" });

    // 1b. Non-opted-in member deletes old contact, clears resend_contact_id, leaves pending.
    const noOptOld = "noopt-old@example.org";
    const noOptNew = "noopt-new@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie: noOptCookie } = await signupMember(noOptOld, "ChangePassphrase123!", { newsletter_opt_in: false });
    const noOptMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(noOptOld)
      .first<{ id: string }>();
    await env.DB.prepare(
      "UPDATE community_members SET email_verified_at = ?, resend_contact_id = 'cnt_stale', resend_synced = 1, resend_sync_status = 'synced' WHERE id = ?",
    )
      .bind(new Date().toISOString(), noOptMember!.id)
      .run();
    const noOptLink = await requestEmailChange(noOptCookie!, noOptNew);
    const noOptMock = resendHandlers();
    server.use(...noOptMock.handlers);
    const noOptVerify = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: noOptLink }),
      resendEnv,
    );
    expect(noOptVerify.status).toBe(200);
    expect(noOptMock.deletes).toHaveLength(1);
    expect(noOptMock.deletes[0]?.path).toBe(`/contacts/${encodeURIComponent(noOptOld)}`);
    expect(noOptMock.contacts).toHaveLength(0);
    const noOptRow = await env.DB.prepare(
      "SELECT email, resend_contact_id, resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(noOptMember!.id)
      .first<{ email: string; resend_contact_id: string | null; resend_synced: number; resend_sync_status: string }>();
    expect(noOptRow).toEqual({
      email: noOptNew,
      resend_contact_id: null,
      resend_synced: 0,
      resend_sync_status: "pending",
    });

    // 2. Transient Resend DELETE 500 retries once, falls back to unsubscribe on old email,
    //    returns 200, retains resend_synced=1 slot (does not POST new contact), and logs zero PII.
    const failOld = "fail-old@example.org";
    const failNew = "fail-new@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie: failCookie } = await signupMember(failOld, "ChangePassphrase123!", { newsletter_opt_in: true });
    const failMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(failOld)
      .first<{ id: string }>();
    await env.DB.prepare(
      "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE id = ?",
    )
      .bind(new Date().toISOString(), failMember!.id)
      .run();
    const failLink = await requestEmailChange(failCookie!, failNew);
    const failMock = resendHandlers({ deleteStatus: 500 });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      server.use(...failMock.handlers);
      const failVerifyRes = await handleVerify(
        makeReq("/api/auth/verify", "POST", { body: failLink }),
        resendEnv,
      );
      expect(failVerifyRes.status).toBe(200);
      expect(failMock.deletes).toHaveLength(2);
      expect(failMock.unsubscribes).toHaveLength(1);
      expect(failMock.unsubscribes[0]?.path).toBe(`/contacts/${encodeURIComponent(failOld)}`);
      expect(failMock.contacts).toHaveLength(0);
      const failRow = await env.DB.prepare(
        "SELECT email, resend_synced, resend_sync_status FROM community_members WHERE id = ?",
      )
        .bind(failMember!.id)
        .first<{ email: string; resend_synced: number; resend_sync_status: string }>();
      expect(failRow).toEqual({ email: failNew, resend_synced: 0, resend_sync_status: "pending" });
      expect(
        await env.DB.prepare("SELECT status, member_id FROM resend_contact_slots WHERE email_sha256 = ?")
          .bind(await sha256Hex(normalizeEmail(failOld)))
          .first<{ status: string; member_id: string | null }>(),
      ).toEqual({ status: "synced", member_id: null });
      const warnText = warnSpy.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(warnText).not.toContain(failOld);
      expect(warnText).not.toContain(failNew);
    } finally {
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }

    // 3. Unverified previous email calls neither delete nor unsubscribe.
    const unvOld = "unverified-old@example.org";
    const unvNew = "unverified-new@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie: unvCookie } = await signupMember(unvOld, "ChangePassphrase123!");
    const unvLink = await requestEmailChange(unvCookie!, unvNew);
    const unvMock = resendHandlers();
    server.use(...unvMock.handlers);
    const unvVerifyRes = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: unvLink }),
      resendEnv,
    );
    expect(unvVerifyRes.status).toBe(200);
    expect(unvMock.deletes).toHaveLength(0);
    expect(unvMock.unsubscribes).toHaveLength(0);

    // 4. Concurrent opt-out during POST /contacts compensates by unsubscribing and never leaves 'synced'.
    const raceEmail = "race-optout@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie: raceCookie } = await signupMember(raceEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    const raceMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(raceEmail)
      .first<{ id: string }>();
    await env.DB.prepare(
      "UPDATE community_members SET email_verified_at = ?, resend_synced = 0, resend_sync_status = 'pending' WHERE id = ?",
    )
      .bind(new Date().toISOString(), raceMember!.id)
      .run();

    const { http, HttpResponse } = await import("msw");
    let releaseCreate!: () => void;
    let createStarted!: () => void;
    const createStartedPromise = new Promise<void>((resolve) => { createStarted = resolve; });
    const releaseCreatePromise = new Promise<void>((resolve) => { releaseCreate = resolve; });
    const raceUnsubscribes: string[] = [];
    server.use(
      http.post("https://api.resend.com/contacts", async () => {
        createStarted();
        await releaseCreatePromise;
        return HttpResponse.json({ object: "contact", id: "cnt_race_1" }, { status: 201 });
      }),
      http.patch("https://api.resend.com/contacts/:target", ({ request }) => {
        raceUnsubscribes.push(new URL(request.url).pathname);
        // Simulate 404 on the opt-out call before POST finishes, then 200 on compensation.
        return raceUnsubscribes.length === 1
          ? HttpResponse.json({ name: "not_found" }, { status: 404 })
          : HttpResponse.json({ object: "contact", id: "cnt_race_1" }, { status: 200 });
      }),
    );

    const syncPromise = syncResendContactGuarded(env.DB, resendEnv, {
      memberId: raceMember!.id,
      email: raceEmail,
      optedIn: true,
    });
    await createStartedPromise;
    const raceOptOutRes = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: raceCookie!, body: { newsletter_opt_in: false } }),
      resendEnv,
    );
    expect(raceOptOutRes.status).toBe(200);
    releaseCreate();
    const raceStatus = await syncPromise;
    expect(raceStatus).toBe("suppressed");
    expect(raceUnsubscribes).toHaveLength(2);
    expect(raceUnsubscribes[1]).toBe(`/contacts/${encodeURIComponent(raceEmail)}`);
    const raceRow = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(raceMember!.id)
      .first<{ resend_sync_status: string }>();
    expect(raceRow?.resend_sync_status).toBe("suppressed");

    // 5. unsubscribeResendContact falls back to writing 'error' if its first status write rejects.
    const fbMock = resendHandlers({ unsubscribeStatus: 500 });
    const fbErrSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      server.use(...fbMock.handlers);
      const { unsubscribeResendContact } = await import("../../../worker/lib/resend");
      const realPrepare = env.DB.prepare.bind(env.DB);
      let writeCalls = 0;
      const flakyDb = {
        prepare(sql: string) {
          const stmt = realPrepare(sql);
          if (sql.includes("UPDATE community_members SET resend_sync_status")) {
            const origBind = stmt.bind.bind(stmt);
            return {
              bind(...args: unknown[]) {
                const bound = origBind(...args);
                return {
                  async run() {
                    writeCalls += 1;
                    if (writeCalls === 1) throw new Error("transient D1 write error");
                    return bound.run();
                  },
                };
              },
            } as unknown as D1PreparedStatement;
          }
          return stmt;
        },
      } as unknown as D1Database;
      const fbMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
        .bind(unvNew)
        .first<{ id: string }>();
      const fbOutcome = await unsubscribeResendContact(flakyDb, resendEnv, {
        memberId: fbMember!.id,
        email: unvNew,
      });
      expect(fbOutcome).toBe("delivery");
      expect(writeCalls).toBe(2);
      const fbRow = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE email = ?")
        .bind(unvNew)
        .first<{ resend_sync_status: string }>();
      expect(fbRow?.resend_sync_status).toBe("error");
    } finally {
      fbErrSpy.mockRestore();
    }

    // 6. Near-quota (RESEND_FREE_CONTACT_CAP = 950) verified email change swaps 1-for-1 when DELETE returns 200.
    const quotaOld = "quota-old@example.org";
    const quotaNew = "quota-new@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie: quotaCookie } = await signupMember(quotaOld, "ChangePassphrase123!", { newsletter_opt_in: true });
    const quotaMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(quotaOld)
      .first<{ id: string }>();
    await env.DB.prepare(
      "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE id = ?",
    )
      .bind(new Date().toISOString(), quotaMember!.id)
      .run();
    const existingSynced = (await getResendCapacitySnapshot(env.DB)).trackedSlots;
    const needed = RESEND_FREE_CONTACT_CAP - existingSynced;
    const nowIso = new Date().toISOString();
    const stmts: D1PreparedStatement[] = [];
    for (let i = 0; i < needed; i++) {
      stmts.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(`quota-filler-${i}`, `qf-${i}@example.org`, nowIso, nowIso),
      );
      if (stmts.length === 100) await env.DB.batch(stmts.splice(0));
    }
    if (stmts.length > 0) await env.DB.batch(stmts);
    const quotaLink = await requestEmailChange(quotaCookie!, quotaNew);
    const quotaMock = resendHandlers();
    server.use(...quotaMock.handlers);
    const quotaRes = await handleVerify(
      makeReq("/api/auth/verify", "POST", { body: quotaLink }),
      resendEnv,
    );
    expect(quotaRes.status).toBe(200);
    expect(quotaMock.deletes).toHaveLength(1);
    expect(quotaMock.contacts).toHaveLength(1);
    const quotaRow = await env.DB.prepare(
      "SELECT email, resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(quotaMember!.id)
      .first<{ email: string; resend_synced: number; resend_sync_status: string }>();
    expect(quotaRow).toEqual({ email: quotaNew, resend_synced: 1, resend_sync_status: "synced" });
    const finalSyncedCount = (await getResendCapacitySnapshot(env.DB)).trackedSlots;
    expect(finalSyncedCount).toBe(RESEND_FREE_CONTACT_CAP);
  });

  it("handles expiring reservation leases, ctx.waitUntil, and slot ownership tracking for syncResendContactGuarded (#527)", async () => {
    const resendEnv: Env = {
      ...env,
      RESEND_API_KEY: "test-resend-key",
      RESEND_AUDIENCE_ID: "aud_test_1234",
    };

    const requestEmailChange = async (cookie: string, newEmail: string) => {
      const mock = resendHandlers();
      server.use(...mock.handlers);
      const res = await handleSettings(
        makeReq("/api/account/settings", "PATCH", {
          cookie,
          body: { new_email: newEmail, current_password: "ChangePassphrase123!" },
        }),
        resendEnv,
      );
      expect(res.status).toBe(200);
      const text = String(mock.emails[0]?.body.text ?? "");
      const urlMatch = text.match(/https:\/\/[^\s]+/);
      expect(urlMatch?.[0]).toBeTruthy();
      const parsedUrl = new URL(urlMatch![0]);
      return {
        token: parsedUrl.searchParams.get("verify")!,
        new_email: parsedUrl.searchParams.get("new_email")!,
        sig: parsedUrl.searchParams.get("sig")!,
      };
    };

    // 1. ctx.waitUntil registers in-flight Resend updates on verified opt-out and re-opt-in.
    const waitEmail = "waituntil-527@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie: waitCookie } = await signupMember(waitEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    const waitMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(waitEmail)
      .first<{ id: string }>();
    await env.DB.prepare(
      "UPDATE community_members SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced' WHERE id = ?",
    )
      .bind(new Date().toISOString(), waitMember!.id)
      .run();

    const optOutCtx = createExecutionContext();
    const optOutSpy = vi.spyOn(optOutCtx, "waitUntil");
    const optOutMock = resendHandlers();
    server.use(...optOutMock.handlers);
    const optOutRes = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: waitCookie!, body: { newsletter_opt_in: false } }),
      resendEnv,
      optOutCtx,
    );
    expect(optOutRes.status).toBe(200);
    expect(optOutSpy).toHaveBeenCalledTimes(1);
    await waitOnExecutionContext(optOutCtx);
    expect(optOutMock.unsubscribes).toHaveLength(1);

    const reoptCtx = createExecutionContext();
    const reoptSpy = vi.spyOn(reoptCtx, "waitUntil");
    const reoptMock = resendHandlers();
    server.use(...reoptMock.handlers);
    const reoptRes = await handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: waitCookie!, body: { newsletter_opt_in: true } }),
      resendEnv,
      reoptCtx,
    );
    expect(reoptRes.status).toBe(200);
    expect(reoptSpy).toHaveBeenCalledTimes(1);
    await waitOnExecutionContext(reoptCtx);
    expect(reoptMock.contacts).toHaveLength(1);

    // 2. First-sync HTTP 422 racing concurrent opt-out releases the unconfirmed slot
    //    while preserving the newer 'suppressed' status.
    const race422Email = "race-422-527@example.org";
    server.use(...resendHandlers().handlers);
    await signupMember(race422Email, "ChangePassphrase123!", { newsletter_opt_in: true });
    const race422Login = await handleLogin(
      makeReq("/api/auth/login", "POST", { body: { email: race422Email, password: "ChangePassphrase123!" } }),
      resendEnv,
    );
    const race422Cookie = extractCookiePair(race422Login, SESSION_COOKIE_NAME)!;
    const race422Member = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(race422Email)
      .first<{ id: string }>();
    await env.DB.prepare(
      `UPDATE community_members
       SET email_verified_at = ?,
           resend_synced = 0,
           resend_sync_status = 'pending',
           resend_claim_token = NULL,
           resend_claim_expires_at = NULL,
           resend_slot_owner = NULL
       WHERE id = ?`,
    )
      .bind(new Date().toISOString(), race422Member!.id)
      .run();

    const { http, HttpResponse } = await import("msw");
    let release422!: () => void;
    let started422!: () => void;
    const started422Promise = new Promise<void>((resolve) => { started422 = resolve; });
    const release422Promise = new Promise<void>((resolve) => { release422 = resolve; });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      server.use(
        http.post("https://api.resend.com/contacts", async () => {
          started422();
          await release422Promise;
          return HttpResponse.json({ name: "validation_error" }, { status: 422 });
        }),
        http.patch("https://api.resend.com/contacts/:target", () =>
          HttpResponse.json({ name: "not_found" }, { status: 404 }),
        ),
      );

      const sync422Promise = syncResendContactGuarded(env.DB, resendEnv, {
        memberId: race422Member!.id,
        email: race422Email,
        optedIn: true,
      });
      await started422Promise;

      const reservedRow = await env.DB.prepare(
        "SELECT resend_synced, resend_sync_status, resend_claim_token, resend_claim_expires_at, resend_slot_owner FROM community_members WHERE id = ?",
      )
        .bind(race422Member!.id)
        .first<{
          resend_synced: number;
          resend_sync_status: string;
          resend_claim_token: string | null;
          resend_claim_expires_at: string | null;
          resend_slot_owner: string | null;
        }>();
      expect(reservedRow?.resend_synced).toBe(1);
      expect(reservedRow?.resend_sync_status).toBe("reserving");
      expect(reservedRow?.resend_claim_token).toBeTruthy();
      expect(reservedRow?.resend_claim_expires_at).toBeTruthy();
      expect(reservedRow?.resend_slot_owner).toBe(reservedRow?.resend_claim_token);

      const raceOptOutRes = await handlePreferences(
        makeReq("/api/account/preferences", "PATCH", { cookie: race422Cookie, body: { newsletter_opt_in: false } }),
        resendEnv,
      );
      expect(raceOptOutRes.status).toBe(200);

      release422();
      const sync422Status = await sync422Promise;
      expect(sync422Status).toBe("failed");

      const after422 = await env.DB.prepare(
        "SELECT resend_synced, resend_sync_status, resend_claim_token, resend_claim_expires_at, resend_slot_owner FROM community_members WHERE id = ?",
      )
        .bind(race422Member!.id)
        .first<{
          resend_synced: number;
          resend_sync_status: string;
          resend_claim_token: string | null;
          resend_claim_expires_at: string | null;
          resend_slot_owner: string | null;
        }>();
      expect(after422).toEqual({
        resend_synced: 0,
        resend_sync_status: "suppressed",
        resend_claim_token: null,
        resend_claim_expires_at: null,
        resend_slot_owner: null,
      });
    } finally {
      errSpy.mockRestore();
    }

    // 3. Email change replacing original reservation prevents stale first-sync 422 from
    //    releasing the newly synced email's slot.
    const swapOld = "swap-old-527@example.org";
    const swapNew = "swap-new-527@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie: swapCookie } = await signupMember(swapOld, "ChangePassphrase123!", { newsletter_opt_in: true });
    const swapMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(swapOld)
      .first<{ id: string }>();
    await env.DB.prepare(
      `UPDATE community_members
       SET email_verified_at = ?,
           resend_synced = 0,
           resend_sync_status = 'pending',
           resend_claim_token = NULL,
           resend_claim_expires_at = NULL,
           resend_slot_owner = NULL
       WHERE id = ?`,
    )
      .bind(new Date().toISOString(), swapMember!.id)
      .run();
    const swapLink = await requestEmailChange(swapCookie!, swapNew);

    let releaseSwapStale!: () => void;
    let startedSwapStale!: () => void;
    const startedSwapPromise = new Promise<void>((resolve) => { startedSwapStale = resolve; });
    const releaseSwapPromise = new Promise<void>((resolve) => { releaseSwapStale = resolve; });
    const swapErrSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      server.use(
        http.post("https://api.resend.com/contacts", async ({ request }) => {
          const body = (await request.json()) as { email?: string };
          if (body.email === swapOld) {
            startedSwapStale();
            await releaseSwapPromise;
            return HttpResponse.json({ name: "validation_error" }, { status: 422 });
          }
          return HttpResponse.json({ object: "contact", id: "cnt_swap_new" }, { status: 201 });
        }),
        http.delete("https://api.resend.com/contacts/:target", () =>
          HttpResponse.json({ object: "contact", deleted: true }, { status: 200 }),
        ),
      );

      const staleSyncPromise = syncResendContactGuarded(env.DB, resendEnv, {
        memberId: swapMember!.id,
        email: swapOld,
        optedIn: true,
      });
      await startedSwapPromise;

      const swapVerifyRes = await handleVerify(
        makeReq("/api/auth/verify", "POST", { body: swapLink }),
        resendEnv,
      );
      expect(swapVerifyRes.status).toBe(200);

      releaseSwapStale();
      await staleSyncPromise;

      const afterSwap = await env.DB.prepare(
        "SELECT email, resend_synced, resend_sync_status, resend_slot_owner FROM community_members WHERE id = ?",
      )
        .bind(swapMember!.id)
        .first<{ email: string; resend_synced: number; resend_sync_status: string; resend_slot_owner: string | null }>();
      expect(afterSwap).toEqual({
        email: swapNew,
        resend_synced: 1,
        resend_sync_status: "synced",
        resend_slot_owner: null,
      });
    } finally {
      swapErrSpy.mockRestore();
    }

    // 4. reconcilePendingResendPreferences skips active 'reserving' leases and reclaims
    //    expired leases without releasing the existing slot (even at RESEND_FREE_CONTACT_CAP = 950).
    const now = new Date();
    const activeLeaseEmail = "active-lease-527@example.org";
    const expiredOptInEmail = "expired-optin-527@example.org";
    const expiredOptOutEmail = "expired-optout-527@example.org";
    server.use(...resendHandlers().handlers);
    await signupMember(activeLeaseEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    await signupMember(expiredOptInEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    await signupMember(expiredOptOutEmail, "ChangePassphrase123!", { newsletter_opt_in: false });

    const activeId = (await env.DB.prepare("SELECT id FROM community_members WHERE email = ?").bind(activeLeaseEmail).first<{ id: string }>())!.id;
    const expInId = (await env.DB.prepare("SELECT id FROM community_members WHERE email = ?").bind(expiredOptInEmail).first<{ id: string }>())!.id;
    const expOutId = (await env.DB.prepare("SELECT id FROM community_members WHERE email = ?").bind(expiredOptOutEmail).first<{ id: string }>())!.id;

    const futureIso = new Date(now.getTime() + RESEND_CLAIM_LEASE_MS).toISOString();
    const pastIso = new Date(now.getTime() - 1000).toISOString();

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE community_members
         SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'reserving',
             resend_claim_token = 'tok-active', resend_claim_expires_at = ?, resend_slot_owner = NULL
         WHERE id = ?`,
      ).bind(now.toISOString(), futureIso, activeId),
      env.DB.prepare(
        `UPDATE community_members
         SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'reserving',
             resend_claim_token = 'tok-exp-in', resend_claim_expires_at = ?, resend_slot_owner = NULL
         WHERE id = ?`,
      ).bind(now.toISOString(), pastIso, expInId),
      env.DB.prepare(
        `UPDATE community_members
         SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'reserving',
             resend_claim_token = 'tok-exp-out', resend_claim_expires_at = ?, resend_slot_owner = NULL
         WHERE id = ?`,
      ).bind(now.toISOString(), pastIso, expOutId),
    ]);

    // Fill to exact RESEND_FREE_CONTACT_CAP = 950 so expired opt-in must reuse its slot.
    const existingSynced = await env.DB.prepare("SELECT COUNT(*) AS n FROM community_members WHERE resend_synced = 1")
      .first<{ n: number }>();
    const fillerNeeded = RESEND_FREE_CONTACT_CAP - (existingSynced?.n ?? 0);
    const fillerStmts: D1PreparedStatement[] = [];
    for (let i = 0; i < fillerNeeded; i++) {
      fillerStmts.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(`lease-filler-${i}`, `lf-${i}@example.org`, now.toISOString(), now.toISOString()),
      );
      if (fillerStmts.length === 100) await env.DB.batch(fillerStmts.splice(0));
    }
    if (fillerStmts.length > 0) await env.DB.batch(fillerStmts);

    const reconcileMock = resendHandlers();
    server.use(...reconcileMock.handlers);
    const counts = await reconcilePendingResendPreferences(env.DB, resendEnv, now);
    expect(counts).toEqual({ synced: 1, unsubscribed: 1, deferred: 0, failed: 0 });
    expect(reconcileMock.contacts.map((c) => c.body.email)).toEqual([expiredOptInEmail]);
    expect(reconcileMock.unsubscribes.map((u) => u.path)).toEqual([`/contacts/${encodeURIComponent(expiredOptOutEmail)}`]);

    const activeAfter = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status, resend_claim_token, resend_claim_expires_at FROM community_members WHERE id = ?",
    ).bind(activeId).first();
    expect(activeAfter).toEqual({
      resend_synced: 1,
      resend_sync_status: "reserving",
      resend_claim_token: "tok-active",
      resend_claim_expires_at: futureIso,
    });

    const expInAfter = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status, resend_claim_token, resend_claim_expires_at FROM community_members WHERE id = ?",
    ).bind(expInId).first();
    expect(expInAfter).toEqual({
      resend_synced: 1,
      resend_sync_status: "synced",
      resend_claim_token: null,
      resend_claim_expires_at: null,
    });

    const expOutAfter = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status, resend_claim_token, resend_claim_expires_at FROM community_members WHERE id = ?",
    ).bind(expOutId).first();
    expect(expOutAfter).toEqual({
      resend_synced: 1,
      resend_sync_status: "suppressed",
      resend_claim_token: null,
      resend_claim_expires_at: null,
    });

    // 5. Retryable HTTP 409 racing concurrent opt-out preserves the slot instead of releasing it.
    await env.DB.prepare("DELETE FROM community_members WHERE id LIKE 'lease-filler-%'").run();
    const conflictEmail = "race-409-527@example.org";
    server.use(...resendHandlers().handlers);
    await signupMember(conflictEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    const conflictLogin = await handleLogin(
      makeReq("/api/auth/login", "POST", { body: { email: conflictEmail, password: "ChangePassphrase123!" } }),
      resendEnv,
    );
    const conflictCookie = extractCookiePair(conflictLogin, SESSION_COOKIE_NAME)!;
    const conflictMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(conflictEmail)
      .first<{ id: string }>();
    await env.DB.prepare(
      `UPDATE community_members
       SET email_verified_at = ?, resend_synced = 0, resend_sync_status = 'pending',
           resend_claim_token = NULL, resend_claim_expires_at = NULL, resend_slot_owner = NULL
       WHERE id = ?`,
    )
      .bind(new Date().toISOString(), conflictMember!.id)
      .run();
    let release409!: () => void;
    let started409!: () => void;
    const started409Promise = new Promise<void>((resolve) => { started409 = resolve; });
    const release409Promise = new Promise<void>((resolve) => { release409 = resolve; });
    const err409Spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      server.use(
        http.post("https://api.resend.com/contacts", async () => {
          started409();
          await release409Promise;
          return HttpResponse.json({ name: "conflict" }, { status: 409 });
        }),
        http.patch("https://api.resend.com/contacts/:target", () =>
          HttpResponse.json({ name: "not_found" }, { status: 404 }),
        ),
      );
      const sync409Promise = syncResendContactGuarded(env.DB, resendEnv, {
        memberId: conflictMember!.id,
        email: conflictEmail,
        optedIn: true,
      });
      await started409Promise;
      await handlePreferences(
        makeReq("/api/account/preferences", "PATCH", { cookie: conflictCookie, body: { newsletter_opt_in: false } }),
        resendEnv,
      );
      release409();
      await sync409Promise;
      const after409 = await env.DB.prepare(
        "SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?",
      )
        .bind(conflictMember!.id)
        .first<{ resend_synced: number; resend_sync_status: string }>();
      expect(after409).toEqual({ resend_synced: 1, resend_sync_status: "suppressed" });
    } finally {
      err409Spy.mockRestore();
    }

    // 6. Pre-migration NULL resend_claim_expires_at with stale updated_at is reclaimed.
    const legacyStaleEmail = "legacy-stale-527@example.org";
    server.use(...resendHandlers().handlers);
    await signupMember(legacyStaleEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    const legacyStaleId = (await env.DB.prepare("SELECT id FROM community_members WHERE email = ?").bind(legacyStaleEmail).first<{ id: string }>())!.id;
    const staleUpdatedIso = new Date(now.getTime() - RESEND_CLAIM_LEASE_MS - 1000).toISOString();
    await env.DB.prepare(
      `UPDATE community_members
       SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'reserving',
           resend_claim_token = NULL, resend_claim_expires_at = NULL, resend_slot_owner = NULL, updated_at = ?
       WHERE id = ?`,
    )
      .bind(now.toISOString(), staleUpdatedIso, legacyStaleId)
      .run();
    const legacyMock = resendHandlers();
    server.use(...legacyMock.handlers);
    const legacyCounts = await reconcilePendingResendPreferences(env.DB, resendEnv, now);
    expect(legacyCounts).toEqual({ synced: 1, unsubscribed: 0, deferred: 0, failed: 0 });
    expect(legacyMock.contacts.map((c) => c.body.email)).toEqual([legacyStaleEmail]);
    const legacyAfter = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(legacyStaleId)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(legacyAfter).toEqual({ resend_synced: 1, resend_sync_status: "synced" });

    // 7. compensateUnsubscribe does not clobber a newer claim token acquired during unsubscribe.
    const compRaceEmail = "comp-race-527@example.org";
    server.use(...resendHandlers().handlers);
    await signupMember(compRaceEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    const compRaceId = (await env.DB.prepare("SELECT id FROM community_members WHERE email = ?").bind(compRaceEmail).first<{ id: string }>())!.id;
    await env.DB.prepare(
      `UPDATE community_members
       SET email_verified_at = ?, resend_synced = 0, resend_sync_status = 'pending',
           resend_claim_token = NULL, resend_claim_expires_at = NULL, resend_slot_owner = NULL
       WHERE id = ?`,
    )
      .bind(now.toISOString(), compRaceId)
      .run();
    let releaseCompPatch!: () => void;
    let startedCompPatch!: () => void;
    const startedCompPatchPromise = new Promise<void>((resolve) => { startedCompPatch = resolve; });
    const releaseCompPatchPromise = new Promise<void>((resolve) => { releaseCompPatch = resolve; });
    server.use(
      http.post("https://api.resend.com/contacts", () =>
        HttpResponse.json({ object: "contact", id: "cnt_comp_race" }, { status: 201 }),
      ),
      http.patch("https://api.resend.com/contacts/:target", async () => {
        startedCompPatch();
        await releaseCompPatchPromise;
        return HttpResponse.json({ object: "contact", id: "cnt_comp_race" }, { status: 200 });
      }),
    );
    // Simulate opt-out status before Attempt A's POST completes; Attempt B takes over tokenB during PATCH.
    await env.DB.prepare(
      "UPDATE member_preferences SET newsletter_opt_in = 0 WHERE member_id = ?",
    )
      .bind(compRaceId)
      .run();
    const compAttemptA = syncResendContactGuarded(env.DB, resendEnv, {
      memberId: compRaceId,
      email: compRaceEmail,
      optedIn: true,
    });
    await startedCompPatchPromise;
    await env.DB.prepare(
      `UPDATE community_members
       SET resend_sync_status = 'reserving', resend_claim_token = 'tok-attempt-b',
           resend_claim_expires_at = ?, resend_slot_owner = 'tok-attempt-b'
       WHERE id = ?`,
    )
      .bind(futureIso, compRaceId)
      .run();
    releaseCompPatch();
    expect(await compAttemptA).toBe("cap_deferred");
    const afterCompRace = await env.DB.prepare(
      "SELECT resend_sync_status, resend_claim_token, resend_slot_owner FROM community_members WHERE id = ?",
    )
      .bind(compRaceId)
      .first<{ resend_sync_status: string; resend_claim_token: string | null; resend_slot_owner: string | null }>();
    expect(afterCompRace).toEqual({
      resend_sync_status: "reserving",
      resend_claim_token: "tok-attempt-b",
      resend_slot_owner: "tok-attempt-b",
    });

    // 8. Inherited expired-lease retry failures (429 and 422) preserve the slot and mark 'error'.
    for (const statusCode of [429, 422]) {
      const inhEmail = `inherited-${statusCode}-527@example.org`;
      server.use(...resendHandlers().handlers);
      await signupMember(inhEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
      const inhId = (await env.DB.prepare("SELECT id FROM community_members WHERE email = ?").bind(inhEmail).first<{ id: string }>())!.id;
      await env.DB.prepare(
        `UPDATE community_members
         SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'reserving',
             resend_claim_token = 'tok-dead', resend_claim_expires_at = ?, resend_slot_owner = 'tok-dead'
         WHERE id = ?`,
      )
        .bind(now.toISOString(), pastIso, inhId)
        .run();
      const inhErrSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        server.use(
          http.post("https://api.resend.com/contacts", () =>
            HttpResponse.json({ name: "retry_fail" }, { status: statusCode }),
          ),
        );
        const inhCounts = await reconcilePendingResendPreferences(env.DB, resendEnv, now);
        expect(inhCounts.failed).toBe(1);
        const inhAfter = await env.DB.prepare(
          "SELECT resend_synced, resend_sync_status, resend_claim_token, resend_claim_expires_at, resend_slot_owner FROM community_members WHERE id = ?",
        )
          .bind(inhId)
          .first<{
            resend_synced: number;
            resend_sync_status: string;
            resend_claim_token: string | null;
            resend_claim_expires_at: string | null;
            resend_slot_owner: string | null;
          }>();
        expect(inhAfter).toEqual({
          resend_synced: 1,
          resend_sync_status: "error",
          resend_claim_token: null,
          resend_claim_expires_at: null,
          resend_slot_owner: null,
        });
      } finally {
        inhErrSpy.mockRestore();
      }
      // Clear status so next loop iteration doesn't re-pick this row.
      await env.DB.prepare("UPDATE community_members SET resend_sync_status = 'synced' WHERE id = ?").bind(inhId).run();
    }

    // 9. Re-opt-in claim miss after concurrent first-sync 422 rollback reserves a fresh slot.
    const rollbackEmail = "reopt-rollback-527@example.org";
    server.use(...resendHandlers().handlers);
    await signupMember(rollbackEmail, "ChangePassphrase123!", { newsletter_opt_in: true });
    const rollbackId = (await env.DB.prepare("SELECT id FROM community_members WHERE email = ?").bind(rollbackEmail).first<{ id: string }>())!.id;
    await env.DB.prepare(
      `UPDATE community_members
       SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'suppressed',
           resend_claim_token = NULL, resend_claim_expires_at = NULL, resend_slot_owner = 'tok-old'
       WHERE id = ?`,
    )
      .bind(now.toISOString(), rollbackId)
      .run();
    const realPrepare = env.DB.prepare.bind(env.DB);
    let injectedRollback = false;
    const racingDb = {
      prepare(sql: string) {
        const stmt = realPrepare(sql);
        if (!injectedRollback && sql.includes("AND resend_sync_status = 'suppressed'")) {
          const origBind = stmt.bind.bind(stmt);
          return {
            bind(...args: unknown[]) {
              const bound = origBind(...args);
              return {
                async run() {
                  injectedRollback = true;
                  await realPrepare(
                    "UPDATE community_members SET resend_synced = 0, resend_slot_owner = NULL WHERE id = ?",
                  )
                    .bind(rollbackId)
                    .run();
                  return bound.run();
                },
              };
            },
          } as unknown as D1PreparedStatement;
        }
        return stmt;
      },
    } as unknown as D1Database;
    const rollbackMock = resendHandlers();
    server.use(...rollbackMock.handlers);
    const rollbackStatus = await syncResendContactGuarded(
      racingDb,
      resendEnv,
      { memberId: rollbackId, email: rollbackEmail, optedIn: true, allowVerifiedReoptIn: true },
      now,
    );
    expect(injectedRollback).toBe(true);
    expect(rollbackStatus).toBe("synced");
    expect(rollbackMock.contacts.map((c) => c.body.email)).toEqual([rollbackEmail]);
    const rollbackAfter = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(rollbackId)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(rollbackAfter).toEqual({ resend_synced: 1, resend_sync_status: "synced" });

    // 10. Preference save during email-change old-contact deletion keeps the active claimed slot counted.
    const delOld = "del-race-old-527@example.org";
    const delNew = "del-race-new-527@example.org";
    server.use(...resendHandlers().handlers);
    const { cookie: delCookie } = await signupMember(delOld, "ChangePassphrase123!", { newsletter_opt_in: true });
    const delId = (await env.DB.prepare("SELECT id FROM community_members WHERE email = ?").bind(delOld).first<{ id: string }>())!.id;
    await env.DB.prepare(
      `UPDATE community_members
       SET email_verified_at = ?, resend_synced = 1, resend_sync_status = 'synced',
           resend_claim_token = NULL, resend_claim_expires_at = NULL, resend_slot_owner = NULL
       WHERE id = ?`,
    )
      .bind(now.toISOString(), delId)
      .run();
    const delLink = await requestEmailChange(delCookie!, delNew);
    let startedDel!: () => void;
    let releaseDel!: () => void;
    let startedNewPost!: () => void;
    let releaseNewPost!: () => void;
    const startedDelP = new Promise<void>((r) => { startedDel = r; });
    const releaseDelP = new Promise<void>((r) => { releaseDel = r; });
    const startedNewPostP = new Promise<void>((r) => { startedNewPost = r; });
    const releaseNewPostP = new Promise<void>((r) => { releaseNewPost = r; });
    server.use(
      http.delete("https://api.resend.com/contacts/:target", async () => {
        startedDel();
        await releaseDelP;
        return HttpResponse.json({ object: "contact", deleted: true }, { status: 200 });
      }),
      http.post("https://api.resend.com/contacts", async () => {
        startedNewPost();
        await releaseNewPostP;
        return HttpResponse.json({ object: "contact", id: "cnt_del_new" }, { status: 201 });
      }),
    );
    const verifyPromise = handleVerify(makeReq("/api/auth/verify", "POST", { body: delLink }), resendEnv);
    await startedDelP;
    const prefPromise = handlePreferences(
      makeReq("/api/account/preferences", "PATCH", { cookie: delCookie!, body: { newsletter_opt_in: true } }),
      resendEnv,
    );
    await startedNewPostP;
    releaseDel();
    const delVerifyRes = await verifyPromise;
    expect(delVerifyRes.status).toBe(200);
    const midDelRow = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(delId)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(midDelRow).toEqual({ resend_synced: 1, resend_sync_status: "reserving" });
    releaseNewPost();
    const delPrefRes = await prefPromise;
    expect(delPrefRes.status).toBe(200);
    const finalDelRow = await env.DB.prepare(
      "SELECT email, resend_synced, resend_sync_status FROM community_members WHERE id = ?",
    )
      .bind(delId)
      .first<{ email: string; resend_synced: number; resend_sync_status: string }>();
    expect(finalDelRow).toEqual({ email: delNew, resend_synced: 1, resend_sync_status: "synced" });

    // 11. Internal lease/ownership columns are never exposed by /api/auth/me or /api/account/export.
    const meRes = await handleMe(makeReq("/api/auth/me", "GET", { cookie: waitCookie! }), resendEnv);
    expect(meRes.status).toBe(200);
    const meText = await meRes.text();
    const expRes = await handleExport(makeReq("/api/account/export", "GET", { cookie: waitCookie! }), resendEnv);
    expect(expRes.status).toBe(200);
    const expText = await expRes.text();
    for (const col of ["resend_claim_token", "resend_claim_expires_at", "resend_slot_owner"]) {
      expect(meText).not.toContain(col);
      expect(expText).not.toContain(col);
    }
  });

  it("auto-completes join_community on verify, complete_profile on complete profile patch, and backfills both on /api/quests/list (#619)", async () => {
    const e = env;
    const nowIso = new Date().toISOString();

    // 1. Email verify auto-completes join_community.
    const verifyId = `vq-${crypto.randomUUID()}`;
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, resend_sync_status, created_at, updated_at) VALUES (?, ?, 'pending', ?, ?)",
    )
      .bind(verifyId, "verify-quest@example.org", nowIso, nowIso)
      .run();
    const tok = await createAuthToken(env.DB, verifyId, "verify_email");
    const vRes = await handleVerify(makeReq("/api/auth/verify", "POST", { body: { token: tok.token } }), e);
    expect(vRes.status).toBe(200);
    const vCookie = extractCookiePair(vRes, SESSION_COOKIE_NAME);
    const vJoinRow = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'join_community'",
    )
      .bind(verifyId)
      .first<{ quest_id: string }>();
    expect(vJoinRow?.quest_id).toBe("join_community");

    // Incomplete profile patch does NOT complete complete_profile.
    const partialRes = await handleProfile(
      makeReq("/api/account/profile", "PATCH", {
        cookie: vCookie!,
        body: { display_name: "Ada Builder" },
      }),
      e,
    );
    expect(partialRes.status).toBe(200);
    const noCompleteRow = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'complete_profile'",
    )
      .bind(verifyId)
      .first<{ quest_id: string }>();
    expect(noCompleteRow).toBeNull();

    // Full profile patch (display_name + region + role) DOES complete complete_profile.
    const fullRes = await handleProfile(
      makeReq("/api/account/profile", "PATCH", {
        cookie: vCookie!,
        body: { display_name: "Ada Builder", region: "photon-mountain", role: "founder" },
      }),
      e,
    );
    expect(fullRes.status).toBe(200);
    const completeRow = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'complete_profile'",
    )
      .bind(verifyId)
      .first<{ quest_id: string }>();
    expect(completeRow?.quest_id).toBe("complete_profile");

    // 2. Pre-existing verified member with complete profile gets both backfilled on GET /api/quests/list.
    const bfId = `bf-${crypto.randomUUID()}`;
    await env.DB.prepare(
      `INSERT INTO community_members (id, email, display_name, region, role, email_verified_at, resend_sync_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
      .bind(bfId, "backfill@example.org", "Grace Hopper", "fluxon-ridge", "founder", nowIso, nowIso, nowIso)
      .run();
    const bfSession = await createMemberSession(env.DB, bfId);
    const bfCookie = `${SESSION_COOKIE_NAME}=${bfSession.token}`;
    const bfListRes = await handleQuestList(makeReq("/api/quests/list", "GET", { cookie: bfCookie }), e);
    expect(bfListRes.status).toBe(200);
    const bfBody = (await bfListRes.json()) as {
      quests: Array<{ quest_id: string; completed: boolean }>;
      completed_count: number;
    };
    expect(bfBody.completed_count).toBe(2);
    expect(bfBody.quests.find((q) => q.quest_id === "join_community")?.completed).toBe(true);
    expect(bfBody.quests.find((q) => q.quest_id === "complete_profile")?.completed).toBe(true);

    // 3. Unverified member does NOT get either quest backfilled.
    const uvId = `uv-${crypto.randomUUID()}`;
    await env.DB.prepare(
      `INSERT INTO community_members (id, email, display_name, region, role, email_verified_at, resend_sync_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, 'pending', ?, ?)`,
    )
      .bind(uvId, "unverified-q@example.org", "Unverified User", "photon-mountain", "founder", nowIso, nowIso)
      .run();
    const uvSession = await createMemberSession(env.DB, uvId);
    const uvCookie = `${SESSION_COOKIE_NAME}=${uvSession.token}`;
    const uvListRes = await handleQuestList(makeReq("/api/quests/list", "GET", { cookie: uvCookie }), e);
    expect(uvListRes.status).toBe(200);
    const uvBody = (await uvListRes.json()) as {
      quests: Array<{ quest_id: string; completed: boolean }>;
      completed_count: number;
    };
    expect(uvBody.completed_count).toBe(0);
    expect(uvBody.quests.find((q) => q.quest_id === "join_community")?.completed).toBe(false);
    expect(uvBody.quests.find((q) => q.quest_id === "complete_profile")?.completed).toBe(false);
  });
});
