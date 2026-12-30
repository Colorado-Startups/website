// POST /api/suggest-resource end to end inside workerd: real D1 with every
// migration applied, Turnstile through MSW, and proof that the Worker never
// fetches the URL a visitor suggests (brief section 2.12).
import { createExecutionContext, SELF, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { createMemberSession, SESSION_COOKIE_NAME } from "../../../worker/lib/auth";
import { handle, normalizeSuggestedUrl, noteBody, parseSuggestion } from "../../../worker/routes/suggest-resource";
import { expectLimitedBeforeRead } from "../broken-upload";
import { burstOver, FORM_LIMIT } from "../rate-limit";
import { server } from "../server";
import { turnstileAccepting, turnstileDown } from "./turnstile-handlers";

const ORIGIN = "https://coloradostartups.org";
const ENDPOINT = `${ORIGIN}/api/suggest-resource`;
const GOOD = "good-token";
let ipCounter = 0;

async function seedMember(email = `member-${++ipCounter}@example.org`, verified = true) {
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO community_members (id, email, created_at, updated_at, email_verified_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(id, email.toLowerCase(), nowIso, nowIso, verified ? nowIso : null)
    .run();
  const session = await createMemberSession(env.DB, id);
  return { id, email: email.toLowerCase(), cookie: `${SESSION_COOKIE_NAME}=${session.token}` };
}

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

const valid = (overrides: Record<string, string> = {}) => ({
  name: `Founder Legal Clinic ${++ipCounter}`,
  url: "https://clinic.example.org/",
  stage: "launch",
  city: "Denver",
  note: "Free office hours on incorporation.\nTuesdays.",
  email: "founder@example.org",
  ts: String(Date.now() - 10_000),
  "cf-turnstile-response": GOOD,
  return_to: "/ecosystem-canvas/suggest/",
  ...overrides,
});

// Each request gets its own visitor IP so the per-IP form limit never trips
// by accident. Pass an explicit cookie or omit to test auth gating.
async function post(
  fields: Record<string, string>,
  ip = `203.0.113.${(ipCounter % 250) + 1}`,
  opts: { cookie?: string; origin?: string | null } = {},
) {
  const cookie = opts.cookie ?? (await seedMember()).cookie;
  const headers: Record<string, string> = { "CF-Connecting-IP": ip };
  if (cookie) headers.Cookie = cookie;
  if (opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
  return SELF.fetch(ENDPOINT, {
    method: "POST",
    body: form(fields),
    headers,
    redirect: "manual",
  });
}

async function rowFor(name: string) {
  return env.DB.prepare("SELECT * FROM resource_suggestions WHERE name = ?").bind(name).first<Record<string, unknown>>();
}

describe("POST /api/suggest-resource", () => {
  it("rejects cross-origin and missing-Origin CSRF attempts with 403", async () => {
    const member = await seedMember();
    for (const origin of ["https://evil.example", null]) {
      const fields = valid();
      const res = await post(fields, undefined, { cookie: member.cookie, origin });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "forbidden" });
      expect(await rowFor(fields.name)).toBeNull();
    }
  });

  it("rejects guests (401) and unverified members (403) without storing rows", async () => {
    server.use(turnstileAccepting(GOOD));
    const guestFields = valid();
    const guestRes = await SELF.fetch(ENDPOINT, {
      method: "POST",
      body: form(guestFields),
      headers: { "CF-Connecting-IP": "198.51.100.88", Origin: ORIGIN },
      redirect: "manual",
    });
    expect(guestRes.status).toBe(401);
    expect(await guestRes.json()).toEqual({ error: "auth_required" });
    expect(await rowFor(guestFields.name)).toBeNull();

    const unverified = await seedMember(`unverified-${++ipCounter}@example.org`, false);
    const unverifiedFields = valid();
    const unverifiedRes = await post(unverifiedFields, "198.51.100.89", { cookie: unverified.cookie });
    expect(unverifiedRes.status).toBe(403);
    expect(await unverifiedRes.json()).toEqual({ error: "verification_required" });
    expect(await rowFor(unverifiedFields.name)).toBeNull();
  });

  it("enforces per-member rate limit", async () => {
    const member = await seedMember(`limited-${++ipCounter}@example.org`, true);
    const seenKeys: string[] = [];
    const req = new Request(ENDPOINT, {
      method: "POST",
      body: form(valid()),
      headers: { "CF-Connecting-IP": "192.0.2.55", Origin: ORIGIN, Cookie: member.cookie },
    });
    const res = await handle(
      req,
      {
        ...env,
        FORM_RATE_LIMIT: {
          limit: async ({ key }: { key: string }) => {
            seenKeys.push(key);
            return { success: !key.startsWith(`member:${member.id}:`) };
          },
        },
      } as unknown as Env,
      createExecutionContext(),
    );
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/?error=ratelimit");
    expect(seenKeys.some((k) => k === `member:${member.id}:/api/suggest-resource`)).toBe(true);
  });

  it("stores a valid suggestion with verified member email and redirects to the thanks page", async () => {
    const seen: FormData[] = [];
    server.use(turnstileAccepting(GOOD, seen));
    const member = await seedMember("Verified@Example.org", true);
    const fields = valid({ email: "spoofed@example.org" });
    const res = await post(fields, "198.51.100.7", { cookie: member.cookie });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/thanks/");
    const row = await rowFor(fields.name);
    expect(row).toMatchObject({
      status: "new",
      url: "https://clinic.example.org/",
      stage: "launch",
      city: "Denver",
      note: "Free office hours on incorporation.\nTuesdays.",
      submitter_email: "verified@example.org",
    });
    expect(seen[0].get("secret")).toBe("test-secret");
    expect(seen[0].get("remoteip")).toBe("198.51.100.7");
  });

  it("never fetches the suggested URL", async () => {
    let visits = 0;
    server.use(
      turnstileAccepting(GOOD),
      http.all("https://suggested.example.org/*", () => {
        visits += 1;
        return HttpResponse.text("hello");
      }),
    );
    const fields = valid({ url: "https://suggested.example.org/page" });
    expect((await post(fields)).status).toBe(303);
    expect(await rowFor(fields.name)).not.toBeNull();
    expect(visits).toBe(0);
  });

  it("adds https:// to an address typed without a scheme", async () => {
    server.use(turnstileAccepting(GOOD));
    const fields = valid({ url: "acme-coworking.example" });
    await post(fields);
    expect((await rowFor(fields.name))?.url).toBe("https://acme-coworking.example/");
  });

  it("stores empty optional fields as NULL while keeping verified member email", async () => {
    server.use(turnstileAccepting(GOOD));
    const member = await seedMember("blank-fields@example.org", true);
    const fields = valid({ stage: "", city: "", note: "", email: "" });
    await post(fields, undefined, { cookie: member.cookie });
    expect(await rowFor(fields.name)).toMatchObject({
      stage: null,
      city: null,
      note: null,
      submitter_email: "blank-fields@example.org",
    });
  });

  it("answers a filled honeypot with the thanks page and stores nothing", async () => {
    server.use(turnstileAccepting(GOOD));
    const fields = valid({ website: "https://spam.example" });
    const res = await post(fields);
    expect(res.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/thanks/");
    expect(await rowFor(fields.name)).toBeNull();
  });

  it("sends a post that came too fast back with error=verification", async () => {
    server.use(turnstileAccepting(GOOD));
    const fields = valid({ ts: String(Date.now()) });
    const res = await post(fields);
    expect(res.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/?error=verification");
    expect(await rowFor(fields.name)).toBeNull();
  });

  it.each([
    ["a javascript: link", { url: "javascript:alert(1)" }],
    ["an ftp link", { url: "ftp://files.example.org/" }],
    ["a host with no dot", { url: "http://localhost:8787/" }],
    ["a link with a password", { url: "https://user:pw@example.org/" }],
    ["an over-long link", { url: `https://example.org/${"a".repeat(300)}` }],
    ["a missing name", { name: "" }],
    ["an unknown stage", { stage: "unicorn" }],
    ["a bad email", { email: "not-an-email" }],
    ["an over-long city", { city: "x".repeat(61) }],
  ])("rejects %s with error=invalid", async (_label, override) => {
    server.use(turnstileAccepting(GOOD));
    const fields = valid(override);
    const res = await post(fields);
    expect(res.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/?error=invalid");
    expect(await rowFor(fields.name)).toBeNull();
  });

  it("rejects a bad Turnstile token and fails closed when Turnstile is down", async () => {
    server.use(turnstileAccepting(GOOD));
    const bad = valid({ "cf-turnstile-response": "forged" });
    expect((await post(bad)).headers.get("Location")).toMatch(/\?error=verification$/);
    expect(await rowFor(bad.name)).toBeNull();

    server.use(turnstileDown());
    const down = valid();
    expect((await post(down)).headers.get("Location")).toMatch(/\?error=verification$/);
    expect(await rowFor(down.name)).toBeNull();
  });

  it("closes the form with error=unavailable when the Turnstile secret is missing", async () => {
    const member = await seedMember();
    const fields = valid();
    const request = new Request(ENDPOINT, {
      method: "POST",
      body: form(fields),
      headers: { "CF-Connecting-IP": "192.0.2.42", Origin: ORIGIN, Cookie: member.cookie },
    });
    const res = await handle(request, { ...env, TURNSTILE_SECRET_KEY: undefined }, createExecutionContext());
    expect(res.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/?error=unavailable");
    expect(await rowFor(fields.name)).toBeNull();
  });

  it("redirects without waiting on the notice to Paul, which runs through waitUntil", async () => {
    server.use(turnstileAccepting(GOOD));
    const member = await seedMember();
    const sent: unknown[] = [];
    let release = () => {};
    // A send that never settles until released. A route that awaited it
    // before redirecting would still be waiting when the timer fires.
    const FORM_EMAIL = {
      send: (message: unknown) => {
        sent.push(message);
        return new Promise<void>((resolve) => (release = resolve));
      },
    };
    const fields = valid();
    const request = new Request(ENDPOINT, {
      method: "POST",
      body: form(fields),
      headers: { "CF-Connecting-IP": "192.0.2.43", Origin: ORIGIN, Cookie: member.cookie },
    });
    const ctx = createExecutionContext();
    const answered = await Promise.race([
      handle(request, { ...env, FORM_EMAIL } as unknown as Env, ctx),
      new Promise<"still waiting">((resolve) => setTimeout(() => resolve("still waiting"), 2000)),
    ]);
    expect(answered).toBeInstanceOf(Response);
    expect((answered as Response).headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/thanks/");
    expect(sent).toHaveLength(1);
    release();
    await waitOnExecutionContext(ctx);
    expect(await rowFor(fields.name)).not.toBeNull();
  });

  it("reflects only an allowlisted return_to", async () => {
    server.use(turnstileAccepting(GOOD));
    const toCanvas = await post(valid({ name: "", return_to: "/ecosystem-canvas/" }));
    expect(toCanvas.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/?error=invalid");
    const evil = await post(valid({ name: "", return_to: "https://evil.example/" }));
    expect(evil.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/?error=invalid");
  });

  it("turns away a visitor over the per-IP limit before reading the body", async () => {
    const member = await seedMember();
    const answers = [];
    for (let i = 0; i < burstOver(FORM_LIMIT); i += 1) {
      const req = new Request(ENDPOINT, {
        method: "POST",
        body: new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode("name=Sam&website="));
            c.error(new Error("connection reset"));
          },
        }),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "CF-Connecting-IP": "192.0.2.99",
          Origin: ORIGIN,
          Cookie: member.cookie,
        },
        // @ts-expect-error duplex is required for a streamed request body
        duplex: "half",
        redirect: "manual",
      });
      const res = await handle(req, env, createExecutionContext());
      answers.push({ location: res.headers.get("Location"), read: req.bodyUsed });
    }
    expectLimitedBeforeRead(
      answers,
      "https://coloradostartups.org/ecosystem-canvas/suggest/?error=invalid",
      "https://coloradostartups.org/ecosystem-canvas/suggest/?error=ratelimit",
    );
  });

  it("rejects a body over the form byte cap (decision 35)", async () => {
    server.use(turnstileAccepting(GOOD));
    const fields = valid({ note: "x".repeat(17 * 1024) });
    const res = await post(fields);
    expect(res.headers.get("Location")).toBe("https://coloradostartups.org/ecosystem-canvas/suggest/?error=invalid");
    expect(await rowFor(fields.name)).toBeNull();
  });

  it("answers GET with 405", async () => {
    const res = await SELF.fetch(ENDPOINT, { method: "GET" });
    expect(res.status).toBe(405);
  });
});

describe("the notification to Paul", () => {
  it("carries the name, the link and the row id, never the suggester's email", () => {
    const s = { name: "Acme", url: "https://acme.example/", stage: null, city: "Denver", note: "a note", email: "person@example.org" };
    const body = noteBody(s, 7);
    expect(body).toContain("Acme");
    expect(body).toContain("https://acme.example/");
    expect(body).toContain("id 7");
    expect(body).not.toContain("person@example.org");
    expect(body).not.toContain("a note");
  });
});

describe("parseSuggestion and normalizeSuggestedUrl", () => {
  it("strips line breaks from single-line fields and control characters from the note", () => {
    const parsed = parseSuggestion(form({ name: "Acme\r\nBcc: x@y.z", url: "acme.example", note: "a\u0007b\r\nc" }));
    expect(parsed).toEqual({ name: "Acme Bcc: x@y.z", url: "https://acme.example/", stage: null, city: null, note: "ab\nc", email: null });
  });

  it("keeps http and https only", () => {
    expect(normalizeSuggestedUrl("http://example.org")).toBe("http://example.org/");
    expect(normalizeSuggestedUrl("data:text/html,hi")).toBeNull();
    expect(normalizeSuggestedUrl("")).toBeNull();
  });
});
