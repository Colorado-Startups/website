import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import { createMemberSession, normalizeEmail, SESSION_COOKIE_NAME, sha256Hex } from "../../../worker/lib/auth";
import { RESEND_FREE_CONTACT_CAP, RESEND_USER_AGENT } from "../../../worker/lib/resend";
import { handle, resendStatusOutcome, RETURN_PATHS } from "../../../worker/routes/subscribe";
import { server } from "../server";
import { resendHandlers, turnstileHandler } from "./resend-handlers";

const ORIGIN = "https://coloradostartups.org";
const URL_ = `${ORIGIN}/api/subscribe`;

let ipCounter = 0;
const configured = (over: Record<string, unknown> = {}): Env =>
  ({ ...env, RESEND_API_KEY: "test-resend-key", RESEND_AUDIENCE_ID: "aud_test_1234", ...over }) as Env;

async function seedMember(opts: { email?: string; verified?: boolean; displayName?: string } = {}) {
  const id = `sub-member-${crypto.randomUUID()}`;
  const email = normalizeEmail(opts.email ?? `sub-${++ipCounter}-${id.slice(0, 6)}@example.org`);
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO community_members (id, email, display_name, email_verified_at, resend_sync_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
  )
    .bind(id, email, opts.displayName ?? null, opts.verified === false ? null : nowIso, nowIso, nowIso)
    .run();
  const session = await createMemberSession(env.DB, id);
  return { id, email, cookie: `${SESSION_COOKIE_NAME}=${session.token}` };
}

function post(
  fields: Record<string, string>,
  opts: { cookie?: string; origin?: string; ip?: string } = {},
): Request {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  const headers: Record<string, string> = {
    "CF-Connecting-IP": opts.ip ?? `203.0.113.${++ipCounter}`,
  };
  if (opts.origin !== "") headers.Origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.Cookie = opts.cookie;
  return new Request(URL_, { method: "POST", body, headers });
}

const valid = (over: Record<string, string> = {}) => ({
  email: "spoofed@example.org",
  ts: String(Date.now() - 10_000),
  return_to: "/newsletter/",
  "cf-turnstile-response": "token",
  ...over,
});

const location = (res: Response) => res.headers.get("Location");

describe("POST /api/subscribe (account-gated)", () => {
  it("returns 403 forbidden on cross-site Origin", async () => {
    const res = await handle(post(valid(), { origin: "https://evil.example" }), configured());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
  });

  it("returns 401 auth_required for anonymous posts with 0 Resend calls", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const res = await handle(post(valid()), configured());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "auth_required" });
    expect(resend.contacts).toEqual([]);
  });

  it("returns 403 verification_required for unverified sessions", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const member = await seedMember({ verified: false });
    const res = await handle(post(valid(), { cookie: member.cookie }), configured());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "verification_required" });
    expect(resend.contacts).toEqual([]);
  });

  it("ignores spoofed form email, updates member_preferences, syncs verified email to Resend, and redirects to thanks", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const member = await seedMember({ email: "Reader@Example.org", verified: true, displayName: "Ada Lovelace" });
    const res = await handle(post(valid({ email: "attacker@example.org" }), { cookie: member.cookie }), configured());
    expect(res.status).toBe(303);
    expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
    expect(resend.contacts).toHaveLength(1);
    expect(resend.contacts[0]).toMatchObject({
      path: "/contacts",
      auth: "Bearer test-resend-key",
      userAgent: RESEND_USER_AGENT,
      body: {
        email: "reader@example.org",
        unsubscribed: false,
        segments: [{ id: "aud_test_1234" }],
        first_name: "Ada",
      },
    });
    const prefs = await env.DB.prepare("SELECT newsletter_opt_in FROM member_preferences WHERE member_id = ?")
      .bind(member.id)
      .first<{ newsletter_opt_in: number }>();
    expect(prefs?.newsletter_opt_in).toBe(1);
    const src = await env.DB.prepare("SELECT source_channel FROM member_sources WHERE member_id = ? AND source_channel = 'newsletter_subscribe'")
      .bind(member.id)
      .first();
    expect(src).not.toBeNull();
  });

  it("allows verified member re-opt-in even when previously suppressed", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const member = await seedMember({ email: "reopt-sub@example.org", verified: true });
    const hash = await sha256Hex(normalizeEmail(member.email));
    await env.DB.prepare("INSERT OR IGNORE INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', ?)")
      .bind(hash, new Date().toISOString())
      .run();
    try {
      const res = await handle(post(valid(), { cookie: member.cookie }), configured());
      expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
      expect(resend.contacts).toHaveLength(1);
      const prefs = await env.DB.prepare("SELECT newsletter_opt_in, reopted_in_at FROM member_preferences WHERE member_id = ?")
        .bind(member.id)
        .first<{ newsletter_opt_in: number; reopted_in_at: string | null }>();
      expect(prefs?.newsletter_opt_in).toBe(1);
      expect(prefs?.reopted_in_at).not.toBeNull();
    } finally {
      await env.DB.prepare("DELETE FROM email_suppressions WHERE email_sha256 = ?").bind(hash).run();
    }
  });

  it("returns unavailable at the 950-contact cap without calling Resend", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const member = await seedMember({ email: "cap-sub@example.org", verified: true });
    const nowIso = new Date().toISOString();
    const existing = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
    ).first<{ n: number }>();
    const needed = RESEND_FREE_CONTACT_CAP - (existing?.n ?? 0);
    const batch: D1PreparedStatement[] = [];
    for (let i = 0; i < needed; i++) {
      const id = `sub-cap-${i}`;
      batch.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(id, `${id}@example.org`, nowIso, nowIso),
      );
      if (batch.length === 100) await env.DB.batch(batch.splice(0));
    }
    if (batch.length > 0) await env.DB.batch(batch);
    try {
      const res = await handle(post(valid({ return_to: "/community/" }), { cookie: member.cookie }), configured());
      expect(location(res)).toBe(`${ORIGIN}/community/?error=unavailable`);
      expect(resend.contacts).toEqual([]);
    } finally {
      await env.DB.prepare("DELETE FROM community_members WHERE id LIKE 'sub-cap-%'").run();
      warn.mockRestore();
    }
  });

  it("answers a body that is not form data with a plain 415", async () => {
    const req = new Request(URL_, {
      method: "POST",
      body: "{}",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    });
    const res = await handle(req, configured());
    expect(res.status).toBe(415);
    expect(location(res)).toBeNull();
  });

  it("fails verification when Turnstile says no, without calling Resend", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(false), ...resend.handlers);
    const member = await seedMember({ verified: true });
    const res = await handle(post(valid(), { cookie: member.cookie }), configured());
    expect(location(res)).toBe(`${ORIGIN}/newsletter/?error=verification`);
    expect(resend.contacts).toEqual([]);
  });

  it("sends a filled honeypot to thanks for a verified member and calls nobody", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const member = await seedMember({ verified: true });
    const res = await handle(post(valid({ website: "spam" }), { cookie: member.cookie }), configured());
    expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
    expect(resend.contacts).toEqual([]);
  });

  it("returns unavailable when Resend or Turnstile secrets are missing", async () => {
    const member = await seedMember({ verified: true });
    for (const over of [
      { RESEND_API_KEY: undefined },
      { RESEND_AUDIENCE_ID: undefined },
      { TURNSTILE_SECRET_KEY: undefined },
    ]) {
      const res = await handle(post(valid(), { cookie: member.cookie }), configured(over));
      expect(location(res)).toBe(`${ORIGIN}/newsletter/?error=unavailable`);
    }
  });

  it("keeps the allowlist L1 places the form on", () => {
    expect(RETURN_PATHS).toEqual(["/", "/newsletter/", "/community/"]);
  });

  it("maps Resend statuses to outcomes", () => {
    expect([200, 201, 202, 400, 422, 401, 403, 404, 409, 429, 500].map(resendStatusOutcome)).toEqual([
      "ok", "ok", "ok", "invalid", "invalid", "unavailable", "unavailable", "unavailable", "delivery", "delivery", "delivery",
    ]);
  });
});

describe("POST /api/subscribe through the router", () => {
  it("returns 401 with security headers for unauthenticated same-origin form post", async () => {
    const body = new FormData();
    body.append("email", "guest@example.org");
    const res = await SELF.fetch(URL_, {
      method: "POST",
      body,
      headers: { Origin: ORIGIN },
      redirect: "manual",
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "auth_required" });
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});
