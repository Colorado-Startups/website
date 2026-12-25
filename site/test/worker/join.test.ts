// POST /api/join end to end inside workerd: real D1 with every migration
// applied, Turnstile and Resend through MSW, the admin notice email through a
// fake FORM_EMAIL binding, and the never-fetch / never-leak-invite-URL rules.
// Fixtures use example.org and invented names only.
import { createExecutionContext, createScheduledController, SELF, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BASED_CHOICES,
  DESCRIBES_CHOICES,
  HEARD_CHOICES,
  JOIN_CONSENT_VERSION,
} from "../../src/components/join/fields";
import worker from "../../worker/index";
import { normalizeEmail, sha256Hex } from "../../worker/lib/auth";
import { RESEND_FREE_CONTACT_CAP, RESEND_USER_AGENT } from "../../worker/lib/resend";
import { handle, JOIN_REQUEST_RETENTION_DAYS, purgeJoinRequests } from "../../worker/routes/join";
import { expectLimitedBeforeRead, sendBrokenUploads } from "./broken-upload";
import { turnstileAccepting, turnstileDown } from "./l3/turnstile-handlers";
import { resendHandlers } from "./l6/resend-handlers";
import { burstOver, FORM_LIMIT } from "./rate-limit";
import { server } from "./server";

const BASE = "https://coloradostartups.org";
const ENDPOINT = `${BASE}/api/join`;
const FORM_PAGE = `${BASE}/join/slack/`;
const THANKS = `${BASE}/join/slack/thanks/`;
const GOOD = "good-token";
const INVITE_URL = "https://join.slack.com/t/example/shared_invite/zt-test-invite";
let n = 0;

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

const valid = (over: Record<string, string> = {}) => ({
  first_name: "Testa",
  last_name: `Requester ${++n}`,
  email: "requester@example.org",
  linkedin: "https://www.linkedin.com/in/test-requester",
  based: "colorado",
  city: "Summit County",
  describes: "founder",
  heard: "event",
  consent_code_of_conduct: "on",
  consent_terms: "on",
  consent_privacy: "on",
  ts: String(Date.now() - 10_000),
  "cf-turnstile-response": GOOD,
  ...over,
});

type Row = Record<string, string | number | null>;
const rowFor = (lastName: string) =>
  env.DB.prepare("SELECT * FROM slack_join_requests WHERE last_name = ?").bind(lastName).first<Row>();

function fakeEmail(fail = false) {
  const sent: unknown[] = [];
  const binding = {
    send: async (message: unknown) => {
      sent.push(message);
      if (fail) throw new Error("send refused");
    },
  };
  return { sent, binding };
}

async function call(fields: Record<string, string>, over: Partial<Env> = {}, ip = `203.0.113.${(n % 250) + 1}`) {
  const ctx = createExecutionContext();
  const request = new Request(ENDPOINT, { method: "POST", body: form(fields), headers: { "CF-Connecting-IP": ip } });
  const res = await handle(request, { ...env, ...over } as Env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/join", () => {
  it("logs signed consent in D1, emails the Slack invite via Resend, notifies Paul and redirects to thanks", async () => {
    const seen: FormData[] = [];
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD, seen), ...resend.handlers);
    const email = fakeEmail();
    const fields = valid({ first_name: "Testa <script>" });
    const res = await call(fields, { FORM_EMAIL: email.binding as unknown as SendEmail }, "198.51.100.50");
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(res.headers.get("Location")).not.toContain(INVITE_URL);

    const row = await rowFor(fields.last_name);
    expect(row).toMatchObject({
      status: "invited",
      first_name: "Testa <script>",
      email: "requester@example.org",
      linkedin: "https://www.linkedin.com/in/test-requester",
      based: "colorado",
      city: "Summit County",
      describes: "founder",
      heard: "event",
      newsletter: 0,
      consent_code_of_conduct: 1,
      consent_terms: 1,
      consent_privacy: 1,
      consent_version: JOIN_CONSENT_VERSION,
    });
    expect(typeof row?.consent_at).toBe("string");
    expect(typeof row?.invite_sent_at).toBe("string");
    expect(row?.decided_at).toBe(row?.invite_sent_at);
    // Invite URL is never persisted in D1.
    expect(JSON.stringify(row)).not.toContain(INVITE_URL);

    expect(resend.emails).toHaveLength(1);
    expect(resend.emails[0]).toMatchObject({
      path: "/emails",
      auth: "Bearer test-resend-key",
      userAgent: RESEND_USER_AGENT,
      body: { to: ["requester@example.org"] },
    });
    expect(String(resend.emails[0]?.body.text)).toContain(INVITE_URL);
    expect(String(resend.emails[0]?.body.html)).toContain(INVITE_URL);
    // User-supplied first name is HTML-escaped in the email body.
    expect(String(resend.emails[0]?.body.html)).toContain("Testa &lt;script&gt;");
    expect(String(resend.emails[0]?.body.html)).not.toContain("<script>");
    // Unticked newsletter box makes zero Resend Contacts calls.
    expect(resend.contacts).toHaveLength(0);

    expect(email.sent).toHaveLength(1);
    expect(JSON.stringify(email.sent)).not.toContain(INVITE_URL);
    expect(seen[0]?.get("secret")).toBe("test-secret");
    expect(seen[0]?.get("remoteip")).toBe("198.51.100.50");
  });

  it("is routed through the Worker's route table", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const fields = valid();
    const res = await SELF.fetch(ENDPOINT, {
      method: "POST",
      body: form(fields),
      headers: { "CF-Connecting-IP": "198.51.100.51" },
      redirect: "manual",
    });
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(await rowFor(fields.last_name)).toMatchObject({ status: "invited" });
  });

  it("answers GET with 405", async () => {
    expect((await SELF.fetch(ENDPOINT, { method: "GET" })).status).toBe(405);
  });

  it("adds https:// to a LinkedIn link typed without it", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const fields = valid({ linkedin: "linkedin.com/in/test-requester" });
    expect((await call(fields)).headers.get("Location")).toBe(THANKS);
    expect((await rowFor(fields.last_name))?.linkedin).toBe("https://linkedin.com/in/test-requester");
  });

  it("stores the newsletter flag and adds a Resend contact only when ticked", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const ticked = valid({ newsletter: "on", email: "Opted.In@Example.org" });
    const unticked = valid();
    const empty = valid({ newsletter: "" });
    for (const f of [ticked, unticked, empty]) expect((await call(f)).headers.get("Location")).toBe(THANKS);
    expect((await rowFor(ticked.last_name))?.newsletter).toBe(1);
    expect((await rowFor(unticked.last_name))?.newsletter).toBe(0);
    expect((await rowFor(empty.last_name))?.newsletter).toBe(0);
    expect(resend.contacts).toHaveLength(1);
    expect(resend.contacts[0]?.path).toBe("/contacts");
    expect(resend.contacts[0]?.body).toMatchObject({
      email: "opted.in@example.org",
      unsubscribed: false,
      segments: [{ id: "aud_test_1234" }],
      first_name: "Testa",
      last_name: ticked.last_name,
    });
  });

  it("logs a skip without PII when newsletter is ticked and RESEND_AUDIENCE_ID is unset", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const log = vi.spyOn(console, "log");
    const fields = valid({ newsletter: "on" });
    const res = await call(fields, { RESEND_AUDIENCE_ID: undefined });
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(resend.contacts).toHaveLength(0);
    const logged = log.mock.calls.map((c) => c.map(String).join(" ")).join("\n");
    expect(logged).toContain("join: newsletter skipped: Resend not configured");
    expect(logged).not.toContain(fields.email);
  });

  it("skips Resend contact sync for a suppressed email while still emailing the Slack invite (#543)", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const suppressedEmail = "join-suppressed@example.org";
    const hash = await sha256Hex(normalizeEmail(suppressedEmail));
    await env.DB.prepare("INSERT OR IGNORE INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', ?)")
      .bind(hash, new Date().toISOString())
      .run();
    try {
      const fields = valid({ email: suppressedEmail, newsletter: "on" });
      const res = await call(fields);
      expect(res.headers.get("Location")).toBe(THANKS);
      expect(await rowFor(fields.last_name)).toMatchObject({ status: "invited" });
      expect(resend.emails).toHaveLength(1);
      expect(resend.contacts).toHaveLength(0);
    } finally {
      await env.DB.prepare("DELETE FROM email_suppressions WHERE email_sha256 = ?").bind(hash).run();
    }
  });

  it("defers Resend contact sync at the 950-contact cap while still emailing the Slack invite (#543)", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const nowIso = new Date().toISOString();
    const ids: string[] = [];
    const existing = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
    ).first<{ n: number }>();
    const needed = RESEND_FREE_CONTACT_CAP - (existing?.n ?? 0);
    const batch: D1PreparedStatement[] = [];
    for (let i = 0; i < needed; i++) {
      const id = `join-cap-${i}`;
      ids.push(id);
      batch.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(id, `${id}@example.org`, nowIso, nowIso),
      );
      if (batch.length === 100) await env.DB.batch(batch.splice(0));
    }
    if (batch.length > 0) await env.DB.batch(batch);
    try {
      const fields = valid({ email: "join-over-cap@example.org", newsletter: "on" });
      const res = await call(fields);
      expect(res.headers.get("Location")).toBe(THANKS);
      expect(await rowFor(fields.last_name)).toMatchObject({ status: "invited" });
      expect(resend.emails).toHaveLength(1);
      expect(resend.contacts).toHaveLength(0);
      const warns = warn.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(warns).toContain(`synced=${RESEND_FREE_CONTACT_CAP}`);
      expect(warns).toContain(`cap=${RESEND_FREE_CONTACT_CAP}`);
      expect(warns).not.toContain(fields.email);
    } finally {
      await env.DB.prepare("DELETE FROM community_members WHERE id LIKE 'join-cap-%'").run();
    }
  });

  it("still delivers the Slack invite and redirects to thanks if optional newsletter signup fails", async () => {
    const resend = resendHandlers({ contactStatus: 500, emailStatus: 200 });
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const fields = valid({ newsletter: "on" });
    const res = await call(fields);
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(resend.emails).toHaveLength(1);
    expect(resend.contacts).toHaveLength(1);
    expect((await rowFor(fields.last_name))?.status).toBe("invited");
  });

  it("needs a city only from someone based in Colorado", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const missing = valid({ city: "" });
    expect((await call(missing)).headers.get("Location")).toBe(`${FORM_PAGE}?field=city&error=invalid`);
    expect(await rowFor(missing.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);

    for (const based of ["connected", "other"]) {
      const outside = valid({ based, city: "" });
      expect((await call(outside)).headers.get("Location"), based).toBe(THANKS);
      expect(await rowFor(outside.last_name)).toMatchObject({ based, city: null });
    }
  });

  it("stores an unanswered how-you-heard as NULL", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const fields = valid({ heard: "" });
    expect((await call(fields)).headers.get("Location")).toBe(THANKS);
    expect((await rowFor(fields.last_name))?.heard).toBeNull();
  });

  it.each([
    ["a missing first name", { first_name: "" }, "first_name"],
    ["a missing last name", { last_name: "" }, "last_name"],
    ["a missing email", { email: "" }, "email"],
    ["a bad email", { email: "not-an-email" }, "email"],
    ["a missing LinkedIn link", { linkedin: "" }, "linkedin"],
    ["an http LinkedIn link", { linkedin: "http://www.linkedin.com/in/x" }, "linkedin"],
    ["a LinkedIn link on a lookalike host", { linkedin: "https://linkedin.com.evil.example/in/x" }, "linkedin"],
    ["a LinkedIn link on another host", { linkedin: "https://example.org/in/x" }, "linkedin"],
    ["a LinkedIn link with no path", { linkedin: "https://www.linkedin.com/" }, "linkedin"],
    ["a javascript: link", { linkedin: "javascript:alert(1)" }, "linkedin"],
    ["a missing based", { based: "" }, "based"],
    ["an unknown based", { based: "mars" }, "based"],
    ["a missing describes", { describes: "" }, "describes"],
    ["an unknown describes", { describes: "astronaut" }, "describes"],
    ["an unknown heard", { heard: "billboard" }, "heard"],
    ["a city over the cap", { city: "x".repeat(81) }, "city"],
    ["an unticked Code of Conduct box", { consent_code_of_conduct: "" }, "consent_code_of_conduct"],
    ["an unticked Terms box", { consent_terms: "" }, "consent_terms"],
    ["an unticked Privacy Policy box", { consent_privacy: "" }, "consent_privacy"],
  ])("sends %s back with error=invalid naming the field", async (_label, over, field) => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const fields = valid(over);
    const log = vi.spyOn(console, "log");
    const res = await call(fields);
    expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?field=${field}&error=invalid`);
    const logged = log.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logged).toContain(`join: invalid fields ${field}`);
    for (const value of Object.values(over)) if (value.length > 3) expect(logged).not.toContain(value);
    expect(await rowFor(fields.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);
    expect(resend.contacts).toHaveLength(0);
  });

  it("returns unavailable without writing to D1 when RESEND_API_KEY or SLACK_INVITE_URL is missing or unsafe", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    for (const over of [
      { RESEND_API_KEY: undefined },
      { SLACK_INVITE_URL: undefined },
      { SLACK_INVITE_URL: "http://join.slack.com/t/example/shared_invite/abc" },
      { SLACK_INVITE_URL: "https://evil.example/t/example/shared_invite/abc" },
    ]) {
      const fields = valid();
      const res = await call(fields, over);
      expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?error=unavailable`);
      expect(await rowFor(fields.last_name)).toBeNull();
    }
    expect(resend.emails).toHaveLength(0);
  });

  it("returns delivery or unavailable and keeps status new when Resend fails to email the invite", async () => {
    for (const [status, want] of [
      [400, "delivery"],
      [422, "delivery"],
      [500, "delivery"],
      [429, "delivery"],
      [401, "unavailable"],
      [403, "unavailable"],
    ] as const) {
      const resend = resendHandlers({ emailStatus: status });
      server.use(turnstileAccepting(GOOD), ...resend.handlers);
      const errors = vi.spyOn(console, "error");
      const fields = valid();
      const res = await call(fields);
      expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?error=${want}`);
      expect(await rowFor(fields.last_name)).toMatchObject({ status: "new", invite_sent_at: null });
      const logged = errors.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(logged).not.toContain(INVITE_URL);
      expect(logged).not.toContain(fields.email);
      errors.mockRestore();
    }

    const resendNet = resendHandlers({ network: true });
    server.use(turnstileAccepting(GOOD), ...resendNet.handlers);
    const fields = valid();
    const res = await call(fields);
    expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?error=delivery`);
    expect(await rowFor(fields.last_name)).toMatchObject({ status: "new", invite_sent_at: null });
  });

  it("answers a filled honeypot with the thanks page and stores or sends nothing", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const email = fakeEmail();
    const fields = valid({ website: "https://spam.example" });
    const res = await call(fields, { FORM_EMAIL: email.binding as unknown as SendEmail });
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(await rowFor(fields.last_name)).toBeNull();
    expect(email.sent).toHaveLength(0);
    expect(resend.emails).toHaveLength(0);
  });

  it("sends a post that came too fast back with error=verification", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const fields = valid({ ts: String(Date.now()) });
    expect((await call(fields)).headers.get("Location")).toBe(`${FORM_PAGE}?error=verification`);
    expect(await rowFor(fields.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);
  });

  it("refuses a bad Turnstile token and fails closed when Turnstile is down", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const bad = valid({ "cf-turnstile-response": "forged" });
    expect((await call(bad)).headers.get("Location")).toBe(`${FORM_PAGE}?error=verification`);
    expect(await rowFor(bad.last_name)).toBeNull();

    server.use(turnstileDown());
    const down = valid();
    expect((await call(down)).headers.get("Location")).toBe(`${FORM_PAGE}?error=verification`);
    expect(await rowFor(down.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);
  });

  it("closes the form with error=unavailable when the Turnstile secret is missing", async () => {
    const fields = valid();
    const res = await call(fields, { TURNSTILE_SECRET_KEY: undefined });
    expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?error=unavailable`);
    expect(await rowFor(fields.last_name)).toBeNull();
  });

  it("never fetches the LinkedIn link", async () => {
    let visits = 0;
    const resend = resendHandlers();
    server.use(
      turnstileAccepting(GOOD),
      ...resend.handlers,
      http.all("https://www.linkedin.com/*", () => {
        visits += 1;
        return HttpResponse.text("profile");
      }),
    );
    const fields = valid();
    expect((await call(fields, { FORM_EMAIL: fakeEmail().binding as unknown as SendEmail })).headers.get("Location")).toBe(
      THANKS,
    );
    expect(visits).toBe(0);
  });

  it("still succeeds when the admin notice email fails, and logs the failure", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const email = fakeEmail(true);
    const errors = vi.spyOn(console, "error");
    const fields = valid();
    const res = await call(fields, { FORM_EMAIL: email.binding as unknown as SendEmail });
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(await rowFor(fields.last_name)).toMatchObject({ status: "invited" });
    expect(email.sent).toHaveLength(1);
    expect(errors.mock.calls.some((c) => String(c[0]).startsWith("notify failed:"))).toBe(true);
  });

  it("tells the visitor when the row cannot be stored, sends no email, and logs the failure without personal details", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const email = fakeEmail();
    const errors = vi.spyOn(console, "error");
    const brokenDb = {
      prepare() {
        throw new Error("D1 unavailable");
      },
    } as unknown as D1Database;
    const fields = valid();
    const res = await call(fields, { DB: brokenDb, FORM_EMAIL: email.binding as unknown as SendEmail });
    expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?error=delivery`);
    expect(email.sent).toHaveLength(0);
    expect(resend.emails).toHaveLength(0);
    const logged = errors.mock.calls.map((c) => c.map(String).join(" "));
    expect(logged.find((l) => l.startsWith("join: insert failed:"))).toBe("join: insert failed: D1 unavailable");
    for (const value of [fields.first_name, fields.last_name, fields.email, fields.linkedin, INVITE_URL]) {
      expect(logged.join("\n")).not.toContain(value);
    }
  });

  it("still succeeds when the admin email binding is not set, and logs the skip", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const log = vi.spyOn(console, "log");
    const fields = valid();
    const res = await call(fields, { FORM_EMAIL: undefined });
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(await rowFor(fields.last_name)).toMatchObject({ status: "invited" });
    expect(log.mock.calls.some((c) => String(c[0]) === "notify skipped: FORM_EMAIL binding not configured")).toBe(true);
  });

  it("rejects a body over the form byte cap (decision 35)", async () => {
    server.use(turnstileAccepting(GOOD));
    const fields = valid({ city: "x".repeat(17 * 1024) });
    expect((await call(fields)).headers.get("Location")).toBe(`${FORM_PAGE}?error=invalid`);
    expect(await rowFor(fields.last_name)).toBeNull();
  });

  it("turns away a visitor over the per-IP limit before reading the body", async () => {
    const answers = await sendBrokenUploads(burstOver(FORM_LIMIT), ENDPOINT, "192.0.2.205", (req) =>
      handle(req, env, createExecutionContext()),
    );
    expectLimitedBeforeRead(answers, `${FORM_PAGE}?error=invalid`, `${FORM_PAGE}?error=ratelimit`);
  });
});

describe("the slack_join_requests table's CHECKs", () => {
  const insert = (over: Record<string, string | number | null> = {}) => {
    const row = {
      based: "colorado",
      city: "Durango",
      describes: "founder",
      heard: null,
      newsletter: 0,
      status: "new",
      consent_code_of_conduct: 1,
      consent_terms: 1,
      consent_privacy: 1,
      ...over,
    };
    return env.DB.prepare(
      "INSERT INTO slack_join_requests (created_at, status, first_name, last_name, email, linkedin, based, city, describes, heard, newsletter, consent_code_of_conduct, consent_terms, consent_privacy) VALUES ('2026-11-16T00:00:00Z', ?, 'Check', 'Requester', 'check@example.org', 'https://www.linkedin.com/in/check', ?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        row.status,
        row.based,
        row.city,
        row.describes,
        row.heard,
        row.newsletter,
        row.consent_code_of_conduct,
        row.consent_terms,
        row.consent_privacy,
      )
      .run();
  };

  it("accepts every choice id the form offers", async () => {
    for (const [based] of BASED_CHOICES) await insert({ based });
    for (const [describes] of DESCRIBES_CHOICES) await insert({ describes });
    for (const [heard] of HEARD_CHOICES) await insert({ heard });
  });

  it.each([
    ["an unknown based", { based: "mars" }],
    ["an unknown describes", { describes: "astronaut" }],
    ["an unknown heard", { heard: "billboard" }],
    ["a newsletter flag other than 0 or 1", { newsletter: 2 }],
    ["a consent_code_of_conduct flag other than 0 or 1", { consent_code_of_conduct: 2 }],
    ["a consent_terms flag other than 0 or 1", { consent_terms: 2 }],
    ["a consent_privacy flag other than 0 or 1", { consent_privacy: 2 }],
    ["an unknown status", { status: "invted" }],
    ["a Colorado request with no city", { city: null }],
    ["a Colorado request with an empty city", { city: "" }],
  ])("refuses %s", async (_label, over) => {
    await expect(insert(over)).rejects.toThrow(/CHECK constraint failed/);
  });

  it("stores no IP address", async () => {
    const cols = await env.DB.prepare("SELECT name FROM pragma_table_info('slack_join_requests')").all<{ name: string }>();
    expect(cols.results.map((c) => c.name).filter((c) => /ip|addr/i.test(c))).toEqual([]);
  });
});

describe("the weekly slack_join_requests purge", () => {
  const DAY = 86_400_000;
  const NOW = new Date("2026-11-16T12:00:00Z");
  const insert = (createdAt: string, lastName: string, status = "new") =>
    env.DB.prepare(
      "INSERT INTO slack_join_requests (created_at, status, first_name, last_name, email, linkedin, based, city, describes) VALUES (?, ?, 'Purge', ?, 'purge@example.org', 'https://www.linkedin.com/in/purge', 'other', NULL, 'other')",
    )
      .bind(createdAt, status, lastName)
      .run();

  it("keeps 90 days", () => {
    expect(JOIN_REQUEST_RETENTION_DAYS).toBe(90);
  });

  it("deletes a request older than 90 days, whatever its status, and keeps one at 89 days", async () => {
    await env.DB.prepare("DELETE FROM slack_join_requests").run();
    await insert(new Date(NOW.getTime() - 91 * DAY).toISOString(), "Purge Old New");
    await insert(new Date(NOW.getTime() - 91 * DAY).toISOString(), "Purge Old Invited", "invited");
    await insert(new Date(NOW.getTime() - 89 * DAY).toISOString(), "Purge Recent");
    expect(await purgeJoinRequests(env.DB, NOW)).toBe(2);
    expect(await rowFor("Purge Old New")).toBeNull();
    expect(await rowFor("Purge Old Invited")).toBeNull();
    expect(await rowFor("Purge Recent")).not.toBeNull();
    expect(await purgeJoinRequests(env.DB, NOW)).toBe(0);
  });

  it("runs in the scheduled handler's RETENTION jobs and logs a count only", async () => {
    await env.DB.prepare("DELETE FROM slack_join_requests").run();
    await insert(new Date(Date.now() - 100 * DAY).toISOString(), "Purge Scheduled");
    const log = vi.spyOn(console, "log");
    const ctx = createExecutionContext();
    await worker.scheduled!(createScheduledController({ cron: "17 9 * * 1" }), env, ctx);
    await waitOnExecutionContext(ctx);
    const lines = log.mock.calls.map((c) => c.map(String).join(" ")).filter((l) => l.startsWith("slack_join_requests purge"));
    expect(lines).toEqual(["slack_join_requests purge: 1 deleted"]);
    expect(await rowFor("Purge Scheduled")).toBeNull();
  });
});
