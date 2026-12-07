-- Website#181: each paid Checkout session a signed Stripe webhook reported.
-- No name, email or IP address (worker/delivery/store.ts). A weekly job
-- deletes a row 365 days after paid_at (DELIVERY_RETENTION_DAYS).
CREATE TABLE delivery_checkouts (
  session_id  TEXT PRIMARY KEY,
  livemode    INTEGER NOT NULL CHECK (livemode IN (0, 1)),
  paid_at     INTEGER NOT NULL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX delivery_checkouts_paid_at ON delivery_checkouts (paid_at);
