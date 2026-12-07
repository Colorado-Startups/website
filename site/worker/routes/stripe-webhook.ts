// POST /api/stripe/webhook: Stripe reports a paid Checkout. Owner: website#181.
//
// The body must carry a Stripe-Signature from a webhook secret this Worker
// holds (live or sandbox), signed in the last five minutes. A paid
// checkout.session.completed, or a checkout.session.async_payment_succeeded,
// records the session (delivery/store.ts). Every other signed event gets a 200
// and changes nothing, so Stripe stops retrying it. A D1 failure throws, the
// Worker answers 503, and Stripe retries later.

import { recordPaid } from "../delivery/store";
import { sessionMode, verifyStripeSignature, webhookSecrets } from "../delivery/stripe";
import { json, readBodyCapped } from "../lib/forms";

/** A Checkout session event is a few KB; this cap leaves room and stops a flood. */
export const MAX_EVENT_BYTES = 256 * 1024;

export const PAID_EVENTS: ReadonlySet<string> = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);

interface StripeEvent {
  type?: unknown;
  livemode?: unknown;
  created?: unknown;
  data?: { object?: { object?: unknown; id?: unknown; payment_status?: unknown } };
}

/** Verifies and records one Stripe event. */
export async function handle(request: Request, env: Env): Promise<Response> {
  const secrets = webhookSecrets(env);
  if (secrets.length === 0) return json({ error: "unavailable" }, 503);

  const bytes = await readBodyCapped(request, MAX_EVENT_BYTES);
  if (!bytes) return json({ error: "invalid" }, 400);
  const payload = new TextDecoder().decode(bytes);
  const header = request.headers.get("Stripe-Signature") ?? "";

  let mode: "live" | "test" | null = null;
  for (const s of secrets) {
    if (await verifyStripeSignature(payload, header, s.secret)) {
      mode = s.mode;
      break;
    }
  }
  if (!mode) return json({ error: "verification" }, 400);

  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return json({ error: "invalid" }, 400);
  }
  // A sandbox secret never vouches for a live event, nor the other way round.
  if (event.livemode !== (mode === "live")) return json({ error: "invalid" }, 400);
  if (typeof event.type !== "string" || !PAID_EVENTS.has(event.type)) return json({ received: true }, 200);

  const session = event.data?.object;
  const id = typeof session?.id === "string" ? session.id : "";
  if (session?.object !== "checkout.session" || sessionMode(id) !== mode || typeof event.created !== "number") {
    return json({ error: "invalid" }, 400);
  }
  // A delayed payment method completes unpaid; its async_payment_succeeded follows.
  if (session.payment_status !== "paid") return json({ received: true }, 200);

  await recordPaid(env.DB, { session: id, livemode: mode === "live", paidAt: event.created });
  return json({ received: true }, 200);
}
