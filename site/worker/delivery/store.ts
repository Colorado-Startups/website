// The record of each paid Checkout session, written only by a signed Stripe
// webhook (routes/stripe-webhook.ts). Website#181.
//
// It holds the session ID, its mode and when Stripe sent the event. No name,
// email or IP address: Stripe keeps those. The download page needs a row here
// before it asks Stripe about the session, so a made-up session ID never
// reaches Stripe. A weekly job deletes each row DELIVERY_RETENTION_DAYS after
// the purchase (worker/index.ts RETENTION, data/legal/privacy.md).

export const DELIVERY_RETENTION_DAYS = 365;

export interface PaidCheckout {
  session: string;
  livemode: boolean;
  /** When Stripe created the event, in Unix seconds. */
  paidAt: number;
}

/** Records a paid session. A repeat of the same session (Stripe retries) changes nothing. */
export async function recordPaid(db: D1Database, c: PaidCheckout, nowS: number = Math.floor(Date.now() / 1000)): Promise<void> {
  await db
    .prepare("INSERT OR IGNORE INTO delivery_checkouts (session_id, livemode, paid_at, recorded_at) VALUES (?, ?, ?, ?)")
    .bind(c.session, c.livemode ? 1 : 0, c.paidAt, nowS)
    .run();
}

/** The recorded paid session, or null when no signed webhook has named it. */
export async function findPaid(db: D1Database, session: string): Promise<PaidCheckout | null> {
  const row = await db
    .prepare("SELECT livemode, paid_at FROM delivery_checkouts WHERE session_id = ?")
    .bind(session)
    .first<{ livemode: number; paid_at: number }>();
  return row ? { session, livemode: row.livemode === 1, paidAt: row.paid_at } : null;
}

/** Deletes rows past the retention limit. Returns how many. */
export async function purgeDeliveryCheckouts(db: D1Database, nowS: number = Math.floor(Date.now() / 1000)): Promise<number> {
  const cutoff = nowS - DELIVERY_RETENTION_DAYS * 86_400;
  const r = await db.prepare("DELETE FROM delivery_checkouts WHERE paid_at < ?").bind(cutoff).run();
  return r.meta.changes ?? 0;
}
