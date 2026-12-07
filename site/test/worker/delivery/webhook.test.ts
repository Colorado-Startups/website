// POST /api/stripe/webhook inside workerd (website#181): real D1 with every
// migration, events signed the way Stripe signs them (stripe-fakes.ts). Only a
// fresh signature from a secret this Worker holds records anything, and a
// sandbox secret never vouches for a live event.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findPaid } from "../../../worker/delivery/store";
import { verifyStripeSignature } from "../../../worker/delivery/stripe";
import { handle, MAX_EVENT_BYTES } from "../../../worker/routes/stripe-webhook";
import { BASE, deliver, event, sessionId, sign } from "./stripe-fakes";

const rows = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM delivery_checkouts").first<{ n: number }>())?.n ?? -1;

describe("verifyStripeSignature", () => {
  const secret = "test-secret";
  const now = 1_800_000_000;

  it("accepts Stripe's signature over the exact payload", async () => {
    expect(await verifyStripeSignature("{}", await sign("{}", secret, now), secret, now)).toBe(true);
  });

  it("accepts any one good v1 among several", async () => {
    const good = (await sign("{}", secret, now)).split(",")[1];
    expect(await verifyStripeSignature("{}", `t=${now},v1=${"0".repeat(64)},${good}`, secret, now)).toBe(true);
  });

  it("refuses another payload, another secret, an old timestamp, or a mangled header", async () => {
    const header = await sign("{}", secret, now);
    expect(await verifyStripeSignature("{ }", header, secret, now)).toBe(false);
    expect(await verifyStripeSignature("{}", header, "other", now)).toBe(false);
    expect(await verifyStripeSignature("{}", header, secret, now + 301)).toBe(false);
    expect(await verifyStripeSignature("{}", header.replace("t=", "x="), secret, now)).toBe(false);
    expect(await verifyStripeSignature("{}", `t=${now},v0=${header.split("v1=")[1]}`, secret, now)).toBe(false);
    expect(await verifyStripeSignature("{}", "", secret, now)).toBe(false);
  });
});

describe("POST /api/stripe/webhook", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records a paid checkout, once, however often Stripe retries", async () => {
    const id = sessionId();
    const body = event(id, { created: 1_800_000_000 });
    expect((await deliver(body)).status).toBe(200);
    expect((await deliver(body)).status).toBe(200);
    expect(await findPaid(env.DB, id)).toEqual({ session: id, livemode: true, paidAt: 1_800_000_000 });
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM delivery_checkouts WHERE session_id = ?").bind(id).first<{ n: number }>();
    expect(count?.n).toBe(1);
  });

  it("records a sandbox checkout signed with the sandbox secret", async () => {
    const id = sessionId("test");
    expect((await deliver(event(id), env.STRIPE_TEST_WEBHOOK_SECRET!)).status).toBe(200);
    expect((await findPaid(env.DB, id))?.livemode).toBe(false);
  });

  it("refuses a live event signed with the sandbox secret, and a sandbox event signed with the live one", async () => {
    const before = await rows();
    expect((await deliver(event(sessionId("live")), env.STRIPE_TEST_WEBHOOK_SECRET!)).status).toBe(400);
    expect((await deliver(event(sessionId("test")), env.STRIPE_WEBHOOK_SECRET!)).status).toBe(400);
    expect(await rows()).toBe(before);
  });

  it("refuses a bad or stale signature, and stores nothing", async () => {
    const before = await rows();
    const body = event(sessionId());
    const warn = vi.spyOn(console, "warn");
    expect((await deliver(body, "not-the-secret")).status).toBe(400);
    // The log says why, with no body or header in it.
    expect(warn.mock.calls.map((c) => c.join(" "))).toEqual(["stripe webhook refused: signature"]);
    const stale = await sign(body, env.STRIPE_WEBHOOK_SECRET!, Math.floor(Date.now() / 1000) - 600);
    expect((await deliver(body, undefined, stale)).status).toBe(400);
    expect((await deliver(body, undefined, "")).status).toBe(400);
    expect(await rows()).toBe(before);
  });

  it("waits for async_payment_succeeded when a checkout completes unpaid", async () => {
    const id = sessionId();
    expect((await deliver(event(id, { paymentStatus: "unpaid" }))).status).toBe(200);
    expect(await findPaid(env.DB, id)).toBeNull();
    expect((await deliver(event(id, { type: "checkout.session.async_payment_succeeded" }))).status).toBe(200);
    expect(await findPaid(env.DB, id)).not.toBeNull();
  });

  it("answers 200 to other signed events and records nothing", async () => {
    const id = sessionId();
    expect((await deliver(event(id, { type: "checkout.session.expired" }))).status).toBe(200);
    expect(await findPaid(env.DB, id)).toBeNull();
  });

  it("refuses a signed event that is not a Checkout session, or carries no time", async () => {
    const odd = JSON.stringify({ type: "checkout.session.completed", livemode: true, created: 1, data: { object: { id: "pi_123", object: "payment_intent" } } });
    expect((await deliver(odd)).status).toBe(400);
    const timeless = JSON.stringify({ ...JSON.parse(event(sessionId())), created: "soon" });
    expect((await deliver(timeless)).status).toBe(400);
    expect((await deliver("not json")).status).toBe(400);
  });

  it("refuses an oversized body before checking it", async () => {
    const big = "x".repeat(MAX_EVENT_BYTES + 1);
    expect((await deliver(big)).status).toBe(400);
  });

  it("answers 503 when no webhook secret is set, so Stripe retries later", async () => {
    const body = event(sessionId());
    const request = new Request(`${BASE}/api/stripe/webhook`, { method: "POST", body, headers: { "Stripe-Signature": await sign(body, "x") } });
    const error = vi.spyOn(console, "error");
    const res = await handle(request, { ...env, STRIPE_WEBHOOK_SECRET: undefined, STRIPE_TEST_WEBHOOK_SECRET: undefined } as Env);
    expect(res.status).toBe(503);
    expect(error).toHaveBeenCalledWith("stripe webhook: no webhook secret set");
  });
});
