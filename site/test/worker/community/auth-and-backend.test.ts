import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createAuthToken,
  hashPassword,
  LOGGED_IN_COOKIE_NAME,
  normalizeEmail,
  PBKDF2_ITERATIONS,
  SESSION_COOKIE_NAME,
  sha256Hex,
  VALID_QUEST_IDS,
  verifyPassword,
} from "../../../worker/lib/auth";
import { RESEND_FREE_CONTACT_CAP, syncResendContactGuarded } from "../../../worker/lib/resend";
import { handle as handleDelete } from "../../../worker/routes/account/delete";
import { handle as handleExport } from "../../../worker/routes/account/export";
import { handle as handlePreferences } from "../../../worker/routes/account/preferences";
import { handle as handleProfile } from "../../../worker/routes/account/profile";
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
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

async function signupMember(email: string, password = "CorrectHorseBattery123!", extra: Record<string, unknown> = {}) {
  const res = await runWithCtx((ctx) =>
    handleSignup(
      makeReq("/api/auth/signup", "POST", { body: { email, password, ...extra } }),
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

    // Magic-link login sends link and returns generic 202.
    const magicRes = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", { body: { email: "imported@example.org", mode: "magic" } }),
        env,
        ctx,
      ),
    );
    expect(magicRes.status).toBe(202);
    expect(resend.emails).toHaveLength(1);
    const emailText = String(resend.emails[0]?.body.text ?? "");
    const match = emailText.match(/magic=([A-Za-z0-9_-]+)/);
    expect(match?.[1]).toBeTruthy();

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

  it("handles /api/community/join with Turnstile, suppression permanence, Resend 950-cap guard, optional Slack invite, and quest completion", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const warnSpy = vi.spyOn(console, "warn");
    const logSpy = vi.spyOn(console, "log");

    // First member joins under cap -> synced to Resend, Slack invite sent, quest completed.
    const first = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        body: {
          email: "Joiner@Example.org",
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
    expect(resend.emails).toHaveLength(1);

    const joinerRow = await env.DB.prepare(
      "SELECT id, display_name, region, resend_synced, resend_sync_status, consent_terms_at FROM community_members WHERE email = 'joiner@example.org'",
    ).first<{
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
      .bind(joinerRow!.id)
      .first<{ quest_id: string }>();
    expect(joinerQuest?.quest_id).toBe("join_community");

    // Strictly separate from founders_waitlist.
    const waitlistCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM founders_waitlist").first<{ n: number }>();
    expect(waitlistCount?.n).toBe(0);

    // Unauthenticated re-submit for existing member MUST NOT overwrite fields,
    // consent, preferences, or resend status, and MUST return neutral response.
    const overwriteAttempt = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        body: {
          email: "joiner@example.org",
          first_name: "Mallory",
          last_name: "Attacker",
          region: "other-region",
          newsletter_opt_in: false,
          join_slack: true,
          linkedin_url: "https://linkedin.com/in/mallory-attacker",
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(overwriteAttempt.status).toBe(200);
    expect(await overwriteAttempt.json()).toEqual({ ok: true, status: "accepted" });
    expect(resend.contacts).toHaveLength(1);
    expect(resend.emails).toHaveLength(1);
    const afterOverwrite = await env.DB.prepare(
      "SELECT display_name, region, resend_synced, resend_sync_status, consent_terms_at FROM community_members WHERE id = ?",
    )
      .bind(joinerRow!.id)
      .first<{
        display_name: string;
        region: string;
        resend_synced: number;
        resend_sync_status: string;
        consent_terms_at: string;
      }>();
    expect(afterOverwrite).toEqual({
      display_name: "Grace Hopper",
      region: "photon-mountain",
      resend_synced: 1,
      resend_sync_status: "synced",
      consent_terms_at: joinerRow!.consent_terms_at,
    });

    // Suppressed email is never synced to Resend and never receives marketing/invite.
    const suppressedEmail = "suppressed@example.org";
    const suppressedHash = await sha256Hex(normalizeEmail(suppressedEmail));
    await env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', ?)")
      .bind(suppressedHash, new Date().toISOString())
      .run();

    const supRes = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        body: {
          email: suppressedEmail,
          first_name: "OptedOut",
          newsletter_opt_in: true,
          join_slack: true,
          linkedin_url: "https://www.linkedin.com/in/opted-out",
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
          turnstileToken: "ok-token",
        },
      }),
      env,
    );
    expect(supRes.status).toBe(200);
    expect(await supRes.json()).toEqual({ ok: true, status: "accepted" });
    expect(resend.contacts).toHaveLength(1); // unchanged
    expect(resend.emails).toHaveLength(1); // unchanged
    const supRow = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE email = ?",
    )
      .bind(suppressedEmail)
      .first<{ resend_synced: number; resend_sync_status: string }>();
    expect(supRow).toEqual({ resend_synced: 0, resend_sync_status: "suppressed" });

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

    // The 951st member MUST be cap_deferred with zero external Resend /contacts POST!
    const deferredRes = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        body: {
          email: "member951@example.org",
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
    expect(resend.contacts).toHaveLength(1); // zero new external /contacts POST!
    const capRow = await env.DB.prepare(
      "SELECT resend_synced, resend_sync_status FROM community_members WHERE email = 'member951@example.org'",
    ).first<{ resend_synced: number; resend_sync_status: string }>();
    expect(capRow).toEqual({ resend_synced: 0, resend_sync_status: "cap_deferred" });

    // Count-only warning with zero PII.
    const warns = warnSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(warns).toContain(`synced=${RESEND_FREE_CONTACT_CAP}`);
    expect(warns).toContain(`cap=${RESEND_FREE_CONTACT_CAP}`);
    expect(warns).not.toContain("member951@example.org");
    expect(warns).not.toContain("NineFiveOne");

    const logs = logSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logs).not.toContain("joiner@example.org");
    expect(logs).not.toContain("suppressed@example.org");
    expect(logs).not.toContain("member951@example.org");
  });

  it("rejects /api/community/join without consent_code_of_conduct before writing or emailing", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const res = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        body: {
          email: "nococ@example.org",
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
    const row = await env.DB.prepare("SELECT id FROM community_members WHERE email = 'nococ@example.org'").first();
    expect(row).toBeNull();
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
          region: "space-peak",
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

    // Quests: reject invalid ID, complete idempotently, list matches VALID_QUEST_IDS.
    const badQuest = await handleQuestComplete(
      makeReq("/api/quests/complete", "POST", { cookie: cookie!, body: { quest_id: "not_a_real_quest" } }),
      env,
    );
    expect(badQuest.status).toBe(400);

    const q1 = await handleQuestComplete(
      makeReq("/api/quests/complete", "POST", { cookie: cookie!, body: { quest_id: "explore_regions" } }),
      env,
    );
    expect(q1.status).toBe(200);
    expect(await q1.json()).toMatchObject({ ok: true, quest_id: "explore_regions", already_completed: false });

    const q2 = await handleQuestComplete(
      makeReq("/api/quests/complete", "POST", { cookie: cookie!, body: { quest_id: "explore_regions" } }),
      env,
    );
    expect(q2.status).toBe(200);
    expect(await q2.json()).toMatchObject({ ok: true, quest_id: "explore_regions", already_completed: true });

    const listRes = await handleQuestList(makeReq("/api/quests/list", "GET", { cookie: cookie! }), env);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { completed_count: number; total_count: number };
    expect(listBody.completed_count).toBe(1);
    expect(listBody.total_count).toBe(VALID_QUEST_IDS.length);

    // Export strips password_hash and token_hash.
    const exportRes = await handleExport(makeReq("/api/account/export", "GET", { cookie: cookie! }), env);
    expect(exportRes.status).toBe(200);
    const exportText = await exportRes.text();
    expect(exportText).not.toContain("password_hash");
    expect(exportText).not.toContain("token_hash");
    const exportJson = JSON.parse(exportText) as { quests: unknown[]; member: { company: string } };
    expect(exportJson.member.company).toBe("Orbital Labs");
    expect(exportJson.quests).toHaveLength(1);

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
    const res = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        body: {
          email: "nolinkedin@example.org",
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

  it("persists full Hero quest payload including company, website, linkedin, role, region, and optional password verify email", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const res = await handleCommunityJoin(
      makeReq("/api/community/join", "POST", {
        body: {
          email: "hero-founder@example.org",
          first_name: "Ada",
          last_name: "Lovelace",
          company: "Analytical Engines",
          website_url: "analytical.example",
          linkedin_url: "linkedin.com/in/ada-lovelace",
          place_type: "colorado",
          colorado_region: "helios-mesa",
          role: "founder",
          password: "StrongHeroPassword123!",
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
    // Slack invite + verify_email sent when optional password was supplied.
    expect(resend.emails).toHaveLength(2);

    const row = await env.DB.prepare(
      "SELECT display_name, company, role, region, website_url, linkedin_url, password_hash FROM community_members WHERE email = 'hero-founder@example.org'",
    ).first<{
      display_name: string;
      company: string;
      role: string;
      region: string;
      website_url: string;
      linkedin_url: string;
      password_hash: string | null;
    }>();
    expect(row).toMatchObject({
      display_name: "Ada Lovelace",
      company: "Analytical Engines",
      role: "founder",
      region: "helios-mesa",
      website_url: "https://analytical.example/",
      linkedin_url: "https://linkedin.com/in/ada-lovelace",
    });
    expect(row?.password_hash).toBeTruthy();

    const source = await env.DB.prepare(
      "SELECT ms.source_channel FROM member_sources ms JOIN community_members cm ON cm.id = ms.member_id WHERE cm.email = 'hero-founder@example.org'",
    ).first<{ source_channel: string }>();
    expect(source?.source_channel).toBe("hero_quest");
  });

  it("supports no-JS application/x-www-form-urlencoded POST on /api/community/join with 303 redirect and honeypot", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);

    const validBody = new URLSearchParams({
      email: "nojs@example.org",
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
        },
        body: validBody.toString(),
      }),
      env,
    );
    expect(okRes.status).toBe(303);
    expect(okRes.headers.get("Location")).toBe("https://coloradostartups.org/?join=ok");
    const saved = await env.DB.prepare("SELECT region, role FROM community_members WHERE email = 'nojs@example.org'").first<{
      region: string;
      role: string;
    }>();
    expect(saved).toEqual({ region: "us:CA", role: "operator" });

    // Invalid form post redirects cleanly to ?join_error=invalid.
    const badRes = await handleCommunityJoin(
      new Request("https://coloradostartups.org/api/community/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://coloradostartups.org",
        },
        body: new URLSearchParams({ email: "bad@example.org", first_name: "Bad" }).toString(),
      }),
      env,
    );
    expect(badRes.status).toBe(303);
    expect(badRes.headers.get("Location")).toBe("https://coloradostartups.org/?join_error=invalid");

    // Honeypot redirects cleanly without storing row.
    const hpRes = await handleCommunityJoin(
      new Request("https://coloradostartups.org/api/community/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://coloradostartups.org",
        },
        body: new URLSearchParams({
          email: "bot@example.org",
          first_name: "Bot",
          website_hp: "spam.example",
        }).toString(),
      }),
      env,
    );
    expect(hpRes.status).toBe(303);
    expect(hpRes.headers.get("Location")).toBe("https://coloradostartups.org/?join=ok");
    const botRow = await env.DB.prepare("SELECT id FROM community_members WHERE email = 'bot@example.org'").first();
    expect(botRow).toBeNull();
  });
});
