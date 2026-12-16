// Website#181 test helpers: a Stripe that signs events the way Stripe does,
// and answers Checkout session reads through MSW. Session and price IDs are
// invented; the secrets are the fake ones in vitest.config.ts.
import { SELF } from "cloudflare:test";
import { env as workerEnv } from "cloudflare:workers";
import { http, HttpResponse } from "msw";

import { STRIPE_API } from "../../../worker/delivery/stripe";
import { FIXTURE_PRICE } from "./fixture-catalog";

const env: Env = workerEnv;
export const BASE = "https://coloradostartups.org";

let n = 0;
/** A fresh session ID, so tests never share a row. */
export function sessionId(mode: "live" | "test" = "live"): string {
  n += 1;
  return `cs_${mode}_a1B2c3D4e5F6g7H8${n}`;
}

const encoder = new TextEncoder();

/** A Stripe-Signature header for this payload, as Stripe builds one. */
export async function sign(payload: string, secret: string, t: number = Math.floor(Date.now() / 1000)): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${t}.${payload}`)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${t},v1=${hex}`;
}

export interface EventOptions {
  type?: string;
  livemode?: boolean;
  paymentStatus?: string;
  created?: number;
}

/** A checkout.session event body for a session. */
export function event(id: string, o: EventOptions = {}): string {
  const livemode = o.livemode ?? id.startsWith("cs_live_");
  return JSON.stringify({
    id: `evt_${id.slice(-8)}`,
    object: "event",
    type: o.type ?? "checkout.session.completed",
    livemode,
    created: o.created ?? Math.floor(Date.now() / 1000),
    data: { object: { id, object: "checkout.session", livemode, payment_status: o.paymentStatus ?? "paid", status: "complete" } },
  });
}

/** Posts a signed event to the webhook through the whole Worker. */
export async function deliver(body: string, secret: string = env.STRIPE_WEBHOOK_SECRET!, header?: string): Promise<Response> {
  return SELF.fetch(`${BASE}/api/stripe/webhook`, {
    method: "POST",
    body,
    headers: { "Stripe-Signature": header ?? (await sign(body, secret)), "Content-Type": "application/json" },
  });
}

export interface SessionOptions {
  status?: string;
  paymentStatus?: string;
  livemode?: boolean;
  prices?: string[];
}

/** MSW: Stripe answers a Checkout session read, checking the restricted key it was sent. */
export function stripeSession(id: string, o: SessionOptions = {}) {
  return http.get(`${STRIPE_API}/v1/checkout/sessions/:id`, ({ params, request }) => {
    if (params.id !== id) return HttpResponse.json({ error: { type: "invalid_request_error" } }, { status: 404 });
    const livemode = o.livemode ?? id.startsWith("cs_live_");
    // The key follows the session ID's mode, as the Worker picks it.
    const key = id.startsWith("cs_live_") ? env.STRIPE_API_KEY : env.STRIPE_TEST_API_KEY;
    if (request.headers.get("Authorization") !== `Bearer ${key}`) return HttpResponse.json({}, { status: 401 });
    if (new URL(request.url).searchParams.get("expand[]") !== "line_items") return HttpResponse.json({}, { status: 400 });
    return HttpResponse.json({
      id,
      object: "checkout.session",
      status: o.status ?? "complete",
      payment_status: o.paymentStatus ?? "paid",
      livemode,
      line_items: { object: "list", data: (o.prices ?? [FIXTURE_PRICE]).map((p) => ({ price: { id: p } })) },
    });
  });
}

/** MSW: Stripe is down. */
export function stripeDown() {
  return http.get(`${STRIPE_API}/v1/checkout/sessions/:id`, () => HttpResponse.json({}, { status: 500 }));
}
