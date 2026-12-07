// Stripe, as the delivery Worker needs it: the webhook signature check and one
// read of a Checkout session. Website#181.
//
// Two modes share the code. Live sessions (cs_live_...) use STRIPE_API_KEY and
// STRIPE_WEBHOOK_SECRET. A Stripe sandbox's sessions (cs_test_...) use the
// STRIPE_TEST_ pair. A mode with no secrets set delivers nothing, so removing
// the test pair turns sandbox delivery off.

export type Mode = "live" | "test";

const SESSION_ID = /^cs_(live|test)_[A-Za-z0-9]{1,250}$/;

/** The mode a Checkout session ID belongs to, or null when it is not one. */
export function sessionMode(id: string): Mode | null {
  const m = SESSION_ID.exec(id);
  return m ? (m[1] as Mode) : null;
}

export type StripeEnv = Pick<
  Env,
  "STRIPE_API_KEY" | "STRIPE_WEBHOOK_SECRET" | "STRIPE_TEST_API_KEY" | "STRIPE_TEST_WEBHOOK_SECRET"
>;

/** The restricted API key for a mode. It needs only Checkout Sessions: read. */
export function apiKey(env: StripeEnv, mode: Mode): string | undefined {
  return (mode === "live" ? env.STRIPE_API_KEY : env.STRIPE_TEST_API_KEY) || undefined;
}

/** Each mode's webhook signing secret that is set, live first. */
export function webhookSecrets(env: StripeEnv): { mode: Mode; secret: string }[] {
  const out: { mode: Mode; secret: string }[] = [];
  if (env.STRIPE_WEBHOOK_SECRET) out.push({ mode: "live", secret: env.STRIPE_WEBHOOK_SECRET });
  if (env.STRIPE_TEST_WEBHOOK_SECRET) out.push({ mode: "test", secret: env.STRIPE_TEST_WEBHOOK_SECRET });
  return out;
}

/** Stripe's default: a signature older than five minutes is a replay (docs.stripe.com/webhooks). */
export const SIGNATURE_TOLERANCE_S = 300;

const encoder = new TextEncoder();

function hexBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]{64}$/.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/**
 * True when a Stripe-Signature header signs this exact payload with this
 * secret, and its timestamp is within the tolerance of now. Stripe signs
 * `${t}.${payload}` with HMAC-SHA256 and sends each signature as v1=hex.
 * crypto.subtle.verify compares in constant time.
 */
export async function verifyStripeSignature(
  payload: string,
  header: string,
  secret: string,
  nowS: number = Math.floor(Date.now() / 1000),
  toleranceS: number = SIGNATURE_TOLERANCE_S,
): Promise<boolean> {
  let t = NaN;
  const sigs: Uint8Array<ArrayBuffer>[] = [];
  for (const part of header.split(",")) {
    const [k, v = ""] = part.trim().split("=", 2);
    if (k === "t" && /^\d{1,12}$/.test(v)) t = Number(v);
    if (k === "v1") {
      const bytes = hexBytes(v);
      if (bytes) sigs.push(bytes);
    }
  }
  if (!Number.isFinite(t) || sigs.length === 0 || Math.abs(nowS - t) > toleranceS) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const signed = encoder.encode(`${t}.${payload}`);
  for (const sig of sigs) {
    if (await crypto.subtle.verify("HMAC", key, sig, signed)) return true;
  }
  return false;
}

export interface CheckoutSession {
  status: string | null;
  paymentStatus: string | null;
  livemode: boolean;
  /** The price of each line item. */
  prices: string[];
}

export const STRIPE_API = "https://api.stripe.com";
/** Goal: the download page answers in under 5 s even when Stripe is slow. */
export const STRIPE_TIMEOUT_MS = 4000;

interface SessionBody {
  status?: string | null;
  payment_status?: string | null;
  livemode?: boolean;
  line_items?: { data?: { price?: { id?: string } | null }[] };
}

/**
 * Reads a Checkout session with its line items. Null when Stripe has no such
 * session. Throws when Stripe cannot answer, so the caller says "try again".
 */
export async function fetchSession(id: string, key: string): Promise<CheckoutSession | null> {
  const url = `${STRIPE_API}/v1/checkout/sessions/${encodeURIComponent(id)}?expand%5B%5D=line_items`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Stripe answered ${res.status} for a Checkout session`);
  const body = (await res.json()) as SessionBody;
  const prices = (body.line_items?.data ?? [])
    .map((item) => item.price?.id)
    .filter((p): p is string => typeof p === "string");
  return {
    status: body.status ?? null,
    paymentStatus: body.payment_status ?? null,
    livemode: body.livemode === true,
    prices,
  };
}
