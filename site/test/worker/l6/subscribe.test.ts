import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import { RESEND_USER_AGENT } from "../../../worker/lib/resend";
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
