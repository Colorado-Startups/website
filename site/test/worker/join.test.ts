// POST /api/join end to end inside workerd: account-gated Slack onboarding for
// email-verified community members only, real D1 with every migration applied,
// Turnstile and Resend through MSW, admin notice email via fake FORM_EMAIL,
// and the never-fetch / never-leak-invite-URL rules.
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
import { createMemberSession, normalizeEmail, SESSION_COOKIE_NAME, sha256Hex } from "../../worker/lib/auth";
import { RESEND_FREE_CONTACT_CAP, RESEND_USER_AGENT } from "../../worker/lib/resend";
import { handle, JOIN_REQUEST_RETENTION_DAYS, purgeJoinRequests } from "../../worker/routes/join";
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
  email: "spoofed@example.org",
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

async function seedMember(opts: { email?: string; verified?: boolean } = {}) {
  const id = `join-member-${crypto.randomUUID()}`;
  const email = normalizeEmail(opts.email ?? `member-${n + 1}-${id.slice(0, 6)}@example.org`);
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO community_members (id, email, email_verified_at, resend_sync_status, created_at, updated_at)
     VALUES (?, ?, ?, 'pending', ?, ?)`,
  )
    .bind(id, email, opts.verified === false ? null : nowIso, nowIso, nowIso)
    .run();
  const session = await createMemberSession(env.DB, id);
  return { id, email, cookie: `${SESSION_COOKIE_NAME}=${session.token}` };
}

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

async function call(
  fields: Record<string, string>,
  opts: { cookie?: string; origin?: string; over?: Partial<Env>; ip?: string } = {},
) {
  const ctx = createExecutionContext();
  const headers: Record<string, string> = {
    "CF-Connecting-IP": opts.ip ?? `203.0.113.${(n % 250) + 1}`,
  };
  if (opts.origin !== "") headers.Origin = opts.origin ?? BASE;
  if (opts.cookie) headers.Cookie = opts.cookie;
  const request = new Request(ENDPOINT, { method: "POST", body: form(fields), headers });
  const res = await handle(request, { ...env, ...(opts.over ?? {}) } as Env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/join (account-gated)", () => {
  it("returns 403 forbidden when Origin is cross-site", async () => {
    const fields = valid();
    const res = await call(fields, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
    expect(await rowFor(fields.last_name)).toBeNull();
  });

  it("returns 401 auth_required for unauthenticated posts with 0 Resend calls and 0 D1 writes", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const fields = valid();
    const res = await call(fields);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "auth_required" });
    expect(await rowFor(fields.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);
    expect(resend.contacts).toHaveLength(0);
  });

  it("returns 403 verification_required for unverified sessions", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: false });
    const fields = valid();
    const res = await call(fields, { cookie: member.cookie });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "verification_required" });
    expect(await rowFor(fields.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);
  });

  it("uses strictly sessionMember.email, logs consent + source + quest, emails Slack invite via Resend, and notifies Paul", async () => {
    const seen: FormData[] = [];
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD, seen), ...resend.handlers);
    const email = fakeEmail();
    const member = await seedMember({ email: "verified-join@example.org", verified: true });
    const fields = valid({ first_name: "Testa <script>", email: "attacker@example.org" });
    const res = await call(fields, {
      cookie: member.cookie,
      over: { FORM_EMAIL: email.binding as unknown as SendEmail },
      ip: "198.51.100.50",
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(res.headers.get("Location")).not.toContain(INVITE_URL);

    const row = await rowFor(fields.last_name);
    expect(row).toMatchObject({
      status: "invited",
      first_name: "Testa <script>",
      email: "verified-join@example.org",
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
    expect(JSON.stringify(row)).not.toContain(INVITE_URL);

    expect(resend.emails).toHaveLength(1);
    expect(resend.emails[0]).toMatchObject({
      path: "/emails",
      auth: "Bearer test-resend-key",
      userAgent: RESEND_USER_AGENT,
      body: { to: ["verified-join@example.org"] },
    });
    expect(String(resend.emails[0]?.body.html)).toContain("Testa &lt;script&gt;");
    expect(String(resend.emails[0]?.body.html)).not.toContain("<script>");
    expect(resend.contacts).toHaveLength(0);

    const quest = await env.DB.prepare("SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'join_community'")
      .bind(member.id)
      .first();
    expect(quest).not.toBeNull();
    const src = await env.DB.prepare("SELECT source_channel FROM member_sources WHERE member_id = ? AND source_channel = 'slack_join'")
      .bind(member.id)
      .first();
    expect(src).not.toBeNull();

    expect(email.sent).toHaveLength(1);
    expect(JSON.stringify(email.sent)).not.toContain(INVITE_URL);
    expect(seen[0]?.get("remoteip")).toBe("198.51.100.50");
  });

  it("is routed through the Worker's route table", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: true });
    const fields = valid();
    const res = await SELF.fetch(ENDPOINT, {
      method: "POST",
      body: form(fields),
      headers: { Origin: BASE, Cookie: member.cookie, "CF-Connecting-IP": "198.51.100.51" },
      redirect: "manual",
    });
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(await rowFor(fields.last_name)).toMatchObject({ status: "invited", email: member.email });
  });

  it("answers GET with 405", async () => {
    expect((await SELF.fetch(ENDPOINT, { method: "GET" })).status).toBe(405);
  });

  it("adds https:// to a LinkedIn link typed without it", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: true });
    const fields = valid({ linkedin: "linkedin.com/in/test-requester" });
    expect((await call(fields, { cookie: member.cookie })).headers.get("Location")).toBe(THANKS);
    expect((await rowFor(fields.last_name))?.linkedin).toBe("https://linkedin.com/in/test-requester");
  });

  it("updates member_preferences and syncs via syncResendContactGuarded (not resend_contact_slots) when newsletter is ticked", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ email: "opted.in@example.org", verified: true });
    const ticked = valid({ newsletter: "on" });
    expect((await call(ticked, { cookie: member.cookie })).headers.get("Location")).toBe(THANKS);
    expect((await rowFor(ticked.last_name))?.newsletter).toBe(1);
    const prefs = await env.DB.prepare("SELECT newsletter_opt_in FROM member_preferences WHERE member_id = ?")
      .bind(member.id)
      .first<{ newsletter_opt_in: number }>();
    expect(prefs?.newsletter_opt_in).toBe(1);
    expect(resend.contacts).toHaveLength(1);
    expect(resend.contacts[0]?.body).toMatchObject({
      email: "opted.in@example.org",
      unsubscribed: false,
      segments: [{ id: "aud_test_1234" }],
      first_name: "Testa",
      last_name: ticked.last_name,
    });
    const hash = await sha256Hex(normalizeEmail(member.email));
    const slot = await env.DB.prepare("SELECT 1 FROM resend_contact_slots WHERE email_sha256 = ?").bind(hash).first();
    expect(slot).toBeNull();
  });

  it("defers Resend contact sync at the 950-contact cap while still emailing the Slack invite", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const member = await seedMember({ email: "join-over-cap@example.org", verified: true });
    const nowIso = new Date().toISOString();
    const existing = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
    ).first<{ n: number }>();
    const needed = RESEND_FREE_CONTACT_CAP - (existing?.n ?? 0);
    const batch: D1PreparedStatement[] = [];
    for (let i = 0; i < needed; i++) {
      const id = `join-cap-${i}`;
      batch.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, 1, 'synced', ?, ?)",
        ).bind(id, `${id}@example.org`, nowIso, nowIso),
      );
      if (batch.length === 100) await env.DB.batch(batch.splice(0));
    }
    if (batch.length > 0) await env.DB.batch(batch);
    try {
      const fields = valid({ newsletter: "on" });
      const res = await call(fields, { cookie: member.cookie });
      expect(res.headers.get("Location")).toBe(THANKS);
      expect(await rowFor(fields.last_name)).toMatchObject({ status: "invited" });
      expect(resend.emails).toHaveLength(1);
      expect(resend.contacts).toHaveLength(0);
    } finally {
      await env.DB.prepare("DELETE FROM community_members WHERE id LIKE 'join-cap-%'").run();
      warn.mockRestore();
    }
  });

  it("needs a city only from someone based in Colorado", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: true });
    const missing = valid({ city: "" });
    expect((await call(missing, { cookie: member.cookie })).headers.get("Location")).toBe(`${FORM_PAGE}?field=city&error=invalid`);
    expect(await rowFor(missing.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);

    for (const based of ["connected", "other"]) {
      const outside = valid({ based, city: "" });
      expect((await call(outside, { cookie: member.cookie })).headers.get("Location"), based).toBe(THANKS);
      expect(await rowFor(outside.last_name)).toMatchObject({ based, city: null });
    }
  });

  it.each([
    ["a missing first name", { first_name: "" }, "first_name"],
    ["a missing last name", { last_name: "" }, "last_name"],
    ["a missing LinkedIn link", { linkedin: "" }, "linkedin"],
    ["an http LinkedIn link", { linkedin: "http://www.linkedin.com/in/x" }, "linkedin"],
    ["a LinkedIn link on a lookalike host", { linkedin: "https://linkedin.com.evil.example/in/x" }, "linkedin"],
    ["a missing based", { based: "" }, "based"],
    ["a missing describes", { describes: "" }, "describes"],
    ["an unknown heard", { heard: "billboard" }, "heard"],
    ["an unticked Code of Conduct box", { consent_code_of_conduct: "" }, "consent_code_of_conduct"],
    ["an unticked Terms box", { consent_terms: "" }, "consent_terms"],
    ["an unticked Privacy Policy box", { consent_privacy: "" }, "consent_privacy"],
  ])("sends %s back with error=invalid naming the field", async (_label, over, field) => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: true });
    const fields = valid(over);
    const res = await call(fields, { cookie: member.cookie });
    expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?field=${field}&error=invalid`);
    expect(await rowFor(fields.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);
  });

  it("returns unavailable without writing to D1 when RESEND_API_KEY or SLACK_INVITE_URL is missing or unsafe", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: true });
    for (const over of [
      { RESEND_API_KEY: undefined },
      { SLACK_INVITE_URL: undefined },
      { SLACK_INVITE_URL: "http://join.slack.com/t/example/shared_invite/abc" },
    ]) {
      const fields = valid();
      const res = await call(fields, { cookie: member.cookie, over });
      expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?error=unavailable`);
      expect(await rowFor(fields.last_name)).toBeNull();
    }
    expect(resend.emails).toHaveLength(0);
  });

  it("returns delivery or unavailable and keeps status new when Resend fails to email the invite", async () => {
    const member = await seedMember({ verified: true });
    for (const [status, want] of [
      [500, "delivery"],
      [401, "unavailable"],
    ] as const) {
      const resend = resendHandlers({ emailStatus: status });
      server.use(turnstileAccepting(GOOD), ...resend.handlers);
      const fields = valid();
      const res = await call(fields, { cookie: member.cookie });
      expect(res.headers.get("Location")).toBe(`${FORM_PAGE}?error=${want}`);
      expect(await rowFor(fields.last_name)).toMatchObject({ status: "new", invite_sent_at: null });
    }
  });

  it("answers a filled honeypot with the thanks page and stores or sends nothing", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: true });
    const fields = valid({ website: "https://spam.example" });
    const res = await call(fields, { cookie: member.cookie });
    expect(res.headers.get("Location")).toBe(THANKS);
    expect(await rowFor(fields.last_name)).toBeNull();
    expect(resend.emails).toHaveLength(0);
  });

  it("sends a post that came too fast back with error=verification", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: true });
    const fields = valid({ ts: String(Date.now()) });
    expect((await call(fields, { cookie: member.cookie })).headers.get("Location")).toBe(`${FORM_PAGE}?error=verification`);
    expect(resend.emails).toHaveLength(0);
  });

  it("refuses a bad Turnstile token and fails closed when Turnstile is down", async () => {
    const resend = resendHandlers();
    server.use(turnstileAccepting(GOOD), ...resend.handlers);
    const member = await seedMember({ verified: true });
    expect((await call(valid({ "cf-turnstile-response": "forged" }), { cookie: member.cookie })).headers.get("Location")).toBe(
      `${FORM_PAGE}?error=verification`,
    );

    server.use(turnstileDown());
    expect((await call(valid(), { cookie: member.cookie })).headers.get("Location")).toBe(`${FORM_PAGE}?error=verification`);
    expect(resend.emails).toHaveLength(0);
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
    const member = await seedMember({ verified: true });
    expect((await call(valid(), { cookie: member.cookie })).headers.get("Location")).toBe(THANKS);
    expect(visits).toBe(0);
  });

  it("turns away a visitor over the per-IP limit before auth or body read", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < burstOver(FORM_LIMIT); i++) {
      const res = await handle(
        new Request(ENDPOINT, {
          method: "POST",
          body: "",
          headers: { Origin: BASE, "CF-Connecting-IP": "192.0.2.205" },
        }),
        env,
        createExecutionContext(),
      );
      statuses.push(res.status);
    }
    expect(statuses).toContain(303);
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
    await worker.scheduled!(createScheduledController({ cron: "17 9 * * MON" }), { ...env, RESEND_API_KEY: undefined }, ctx);
    await waitOnExecutionContext(ctx);
    const lines = log.mock.calls.map((c) => c.map(String).join(" ")).filter((l) => l.startsWith("slack_join_requests purge"));
    expect(lines).toEqual(["slack_join_requests purge: 1 deleted"]);
    expect(await rowFor("Purge Scheduled")).toBeNull();
  });
});
