import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import { normalizeEmail, sha256Hex } from "../../../worker/lib/auth";
import { RESEND_FREE_CONTACT_CAP, RESEND_USER_AGENT } from "../../../worker/lib/resend";
import { handle, resendStatusOutcome, RETURN_PATHS } from "../../../worker/routes/subscribe";
import { expectLimitedBeforeRead, sendBrokenUploads } from "../broken-upload";
import { burstOver, FORM_LIMIT } from "../rate-limit";
import { server } from "../server";
import { resendHandlers, turnstileHandler } from "./resend-handlers";

const ORIGIN = "https://coloradostartups.org";
const URL_ = `${ORIGIN}/api/subscribe`;

let ipCounter = 0;
const configured = (over: Record<string, unknown> = {}): Env =>
  ({ ...env, RESEND_API_KEY: "test-resend-key", RESEND_AUDIENCE_ID: "aud_test_1234", ...over }) as Env;

function post(fields: Record<string, string>, ip = `203.0.113.${++ipCounter}`): Request {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return new Request(URL_, { method: "POST", body, headers: { "CF-Connecting-IP": ip } });
}

const valid = (over: Record<string, string> = {}) => ({
  email: "Reader@Example.org",
  ts: String(Date.now() - 10_000),
  return_to: "/community/",
  "cf-turnstile-response": "token",
  ...over,
});

const location = (res: Response) => res.headers.get("Location");

describe("POST /api/subscribe with Resend Contacts single opt-in", () => {
  it("adds a subscribed contact to the Resend audience and sends the visitor to thanks", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const res = await handle(post(valid()), configured());
    expect(res.status).toBe(303);
    expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
    expect(resend.contacts).toHaveLength(1);
    expect(resend.contacts[0]).toMatchObject({
      path: "/contacts",
      auth: "Bearer test-resend-key",
      userAgent: RESEND_USER_AGENT,
      body: { email: "reader@example.org", unsubscribed: false, segments: [{ id: "aud_test_1234" }] },
    });
    expect(resend.contacts[0]?.body).not.toHaveProperty("first_name");
    expect(resend.contacts[0]?.body).not.toHaveProperty("last_name");
  });

  it("returns neutral thanks for an in-flight reserving slot below cap without calling Resend (#547)", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const email = "reserving-sub@example.org";
    const hash = await sha256Hex(normalizeEmail(email));
    const now = new Date();
    const expires = new Date(now.getTime() + 60_000).toISOString();
    await env.DB.prepare(
      "INSERT INTO resend_contact_slots (email_sha256, status, claim_token, claim_expires_at, created_at, updated_at) VALUES (?, 'reserving', 'tok-1', ?, ?, ?)",
    )
      .bind(hash, expires, now.toISOString(), now.toISOString())
      .run();
    try {
      const res = await handle(post(valid({ email })), configured());
      expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
      expect(resend.contacts).toEqual([]);
    } finally {
      await env.DB.prepare("DELETE FROM resend_contact_slots WHERE email_sha256 = ?").bind(hash).run();
    }
  });

  it("returns neutral thanks for a suppressed email without calling Resend or reserving a slot (#543)", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const email = "suppressed-sub@example.org";
    const hash = await sha256Hex(normalizeEmail(email));
    await env.DB.prepare("INSERT OR IGNORE INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', ?)")
      .bind(hash, new Date().toISOString())
      .run();
    try {
      const res = await handle(post(valid({ email })), configured());
      expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
      expect(resend.contacts).toEqual([]);
      const slot = await env.DB.prepare("SELECT 1 AS hit FROM resend_contact_slots WHERE email_sha256 = ?")
        .bind(hash)
        .first();
      expect(slot).toBeNull();
    } finally {
      await env.DB.prepare("DELETE FROM email_suppressions WHERE email_sha256 = ?").bind(hash).run();
    }
  });

  it("returns unavailable at the 950-contact cap for new, existing, and suppressed emails without calling Resend (#543)", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(true), ...resend.handlers);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const nowIso = new Date().toISOString();
    const existingEmail = "existing-sub@example.org";
    const suppressedEmail = "suppressed-cap-sub@example.org";
    const suppressedHash = await sha256Hex(normalizeEmail(suppressedEmail));
    const existing = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
    ).first<{ n: number }>();
    const needed = RESEND_FREE_CONTACT_CAP - (existing?.n ?? 0);
    const batch: D1PreparedStatement[] = [];
    for (let i = 0; i < needed; i++) {
      const id = `sub-cap-${i}`;
      const addr = i === 0 ? existingEmail : `${id}@example.org`;
      batch.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(id, addr, nowIso, nowIso),
      );
      if (batch.length === 100) await env.DB.batch(batch.splice(0));
    }
    if (batch.length > 0) await env.DB.batch(batch);
    await env.DB.prepare("INSERT OR IGNORE INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', ?)")
      .bind(suppressedHash, nowIso)
      .run();
    try {
      for (const addr of ["new-cap-sub@example.org", existingEmail, suppressedEmail]) {
        const res = await handle(post(valid({ email: addr })), configured());
        expect(location(res), addr).toBe(`${ORIGIN}/community/?error=unavailable`);
      }
      expect(resend.contacts).toEqual([]);
      const warns = warn.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(warns).toContain(`synced=${RESEND_FREE_CONTACT_CAP}`);
      expect(warns).toContain(`cap=${RESEND_FREE_CONTACT_CAP}`);
      expect(warns).not.toContain("new-cap-sub@example.org");
      expect(warns).not.toContain(existingEmail);
      expect(warns).not.toContain(suppressedEmail);
    } finally {
      await env.DB.prepare("DELETE FROM community_members WHERE id LIKE 'sub-cap-%'").run();
      await env.DB.prepare("DELETE FROM email_suppressions WHERE email_sha256 = ?").bind(suppressedHash).run();
      warn.mockRestore();
    }
  });

  it("rolls back newly reserved resend_contact_slots rows on HTTP 500 and 422 and stores no raw email column (#543)", async () => {
    const cols = await env.DB.prepare("SELECT name FROM pragma_table_info('resend_contact_slots')").all<{ name: string }>();
    expect(cols.results.map((c) => c.name)).toContain("email_sha256");
    expect(cols.results.map((c) => c.name).filter((name) => name === "email")).toEqual([]);

    for (const [status, want] of [
      [500, "delivery"],
      [422, "invalid"],
    ] as const) {
      const addr = `rollback-${status}@example.org`;
      const hash = await sha256Hex(normalizeEmail(addr));
      const resend = resendHandlers({ contactStatus: status });
      server.use(turnstileHandler(true), ...resend.handlers);
      const res = await handle(post(valid({ email: addr })), configured());
      expect(location(res)).toBe(`${ORIGIN}/community/?error=${want}`);
      const slot = await env.DB.prepare("SELECT 1 AS hit FROM resend_contact_slots WHERE email_sha256 = ?")
        .bind(hash)
        .first();
      expect(slot).toBeNull();
    }
  });

  it("answers an address already on the list exactly like a new one", async () => {
    const resend = resendHandlers({ contactStatus: 200 });
    server.use(turnstileHandler(true), ...resend.handlers);
    const res = await handle(post(valid()), configured());
    expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
  });

  it("rejects an implausible address before Resend or Turnstile is called", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const res = await handle(post(valid({ email: "not-an-email" })), configured());
    expect(location(res)).toBe(`${ORIGIN}/community/?error=invalid`);
    expect(resend.contacts).toEqual([]);
  });

  it.each([
    ["400", 400],
    ["422", 422],
  ])("reports invalid when Resend rejects the address (%s)", async (_label, status) => {
    const resend = resendHandlers({ contactStatus: status });
    server.use(turnstileHandler(true), ...resend.handlers);
    const res = await handle(post(valid()), configured());
    expect(location(res)).toBe(`${ORIGIN}/community/?error=invalid`);
    expect(resend.contacts).toHaveLength(1);
  });

  it.each([
    ["a 500", { contactStatus: 500 }],
    ["a 429", { contactStatus: 429 }],
    ["a network failure", { network: true }],
  ])("reports delivery when Resend is down (%s)", async (_label, opts) => {
    const resend = resendHandlers(opts);
    server.use(turnstileHandler(true), ...resend.handlers);
    const errors = vi.spyOn(console, "error");
    const res = await handle(post(valid()), configured());
    expect(location(res)).toBe(`${ORIGIN}/community/?error=delivery`);
    expect(errors.mock.calls.map((c) => c.join(" ")).join("\n")).not.toContain("reader@example.org");
    errors.mockRestore();
  });

  it.each([
    ["no Resend API key", { RESEND_API_KEY: undefined }],
    ["no Resend audience id", { RESEND_AUDIENCE_ID: undefined }],
    ["no Turnstile secret", { TURNSTILE_SECRET_KEY: undefined }],
  ])("says sign-up is unavailable with %s, and calls nobody", async (_label, over) => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const res = await handle(post(valid()), configured(over));
    expect(location(res)).toBe(`${ORIGIN}/community/?error=unavailable`);
    expect(resend.contacts).toEqual([]);
  });

  it.each([401, 403, 404])("says unavailable when Resend refuses the key or audience (%d)", async (status) => {
    const resend = resendHandlers({ contactStatus: status });
    server.use(turnstileHandler(true), ...resend.handlers);
    const res = await handle(post(valid()), configured());
    expect(location(res)).toBe(`${ORIGIN}/community/?error=unavailable`);
  });

  it("fails verification when Turnstile says no, without calling Resend", async () => {
    const resend = resendHandlers();
    server.use(turnstileHandler(false), ...resend.handlers);
    const res = await handle(post(valid()), configured());
    expect(location(res)).toBe(`${ORIGIN}/community/?error=verification`);
    expect(resend.contacts).toEqual([]);
  });

  it("fails verification on a post faster than a person can type", async () => {
    const res = await handle(post(valid({ ts: String(Date.now()) })), configured());
    expect(location(res)).toBe(`${ORIGIN}/community/?error=verification`);
  });

  it("sends a filled honeypot to thanks and calls nobody", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const res = await handle(post(valid({ website: "spam" })), configured());
    expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
    expect(resend.contacts).toEqual([]);
  });

  it("never reflects a return path outside the allowlist", async () => {
    for (const bad of ["https://evil.example/", "//evil.example/", "/team/"]) {
      const res = await handle(post(valid({ email: "x", return_to: bad })), configured());
      expect(location(res)).toBe(`${ORIGIN}/newsletter/?error=invalid`);
    }
  });

  it("answers a body that is not form data with a plain 415, not a redirect", async () => {
    const req = new Request(URL_, { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
    const res = await handle(req, configured());
    expect(res.status).toBe(415);
    expect(location(res)).toBeNull();
  });

  it("sends a malformed form body back to the fallback page as invalid", async () => {
    const req = new Request(URL_, {
      method: "POST",
      body: "not multipart",
      headers: { "Content-Type": "multipart/form-data; boundary=x", "CF-Connecting-IP": "198.51.100.9" },
    });
    const res = await handle(req, configured());
    expect(location(res)).toBe(`${ORIGIN}/newsletter/?error=invalid`);
  });

  it("rejects a streamed body over 8 KB that carries no Content-Length", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const big = new TextEncoder().encode(`email=a%40example.org&pad=${"x".repeat(9000)}`);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < big.length; i += 1000) c.enqueue(big.slice(i, i + 1000));
        c.close();
      },
    });
    const req = new Request(URL_, {
      method: "POST",
      body: stream,
      headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "198.51.100.10" },
      // @ts-expect-error duplex is required for a streamed request body
      duplex: "half",
    });
    expect(req.headers.get("Content-Length")).toBeNull();
    const res = await handle(req, configured());
    expect(location(res)).toBe(`${ORIGIN}/newsletter/?error=invalid`);
    expect(resend.contacts).toEqual([]);
  });

  it("sends an upload that breaks off mid-read back as invalid (#316)", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const req = new Request(URL_, {
      method: "POST",
      body: new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode("email=a%40example.org"));
          c.error(new Error("connection reset"));
        },
      }),
      headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "198.51.100.11" },
      // @ts-expect-error duplex is required for a streamed request body
      duplex: "half",
    });
    const res = await handle(req, configured());
    expect(location(res)).toBe(`${ORIGIN}/newsletter/?error=invalid`);
    expect(resend.contacts).toEqual([]);
  });

  it("accepts a form body of exactly 8 KB and rejects one byte more", async () => {
    server.use(turnstileHandler(true), ...resendHandlers().handlers);
    const sized = (n: number) => {
      const head = new URLSearchParams(valid()).toString() + "&pad=";
      return new Request(URL_, {
        method: "POST",
        body: head + "y".repeat(n - head.length),
        headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": `203.0.113.${++ipCounter}` },
      });
    };
    expect(location(await handle(sized(8192), configured()))).toBe(`${ORIGIN}/newsletter/thanks/`);
    expect(location(await handle(sized(8193), configured()))).toBe(`${ORIGIN}/newsletter/?error=invalid`);
  });

  it("rate-limits a visitor before reading the body", async () => {
    const answers = await sendBrokenUploads(burstOver(FORM_LIMIT), URL_, "192.0.2.66", (req) => handle(req, configured()));
    expectLimitedBeforeRead(answers, `${ORIGIN}/newsletter/?error=invalid`, `${ORIGIN}/newsletter/?error=ratelimit`);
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
  it("answers with a 303 and the site security headers", async () => {
    const body = new FormData();
    body.append("website", "spam");
    const res = await SELF.fetch(URL_, { method: "POST", body, redirect: "manual" });
    expect(res.status).toBe(303);
    expect(location(res)).toBe(`${ORIGIN}/newsletter/thanks/`);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});
