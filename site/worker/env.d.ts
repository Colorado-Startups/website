// Secrets set with `wrangler secret put`. They are not in wrangler.jsonc, so
// `wrangler types` cannot see them; they are declared here instead. Optional,
// because a route must degrade (503) rather than crash when one is missing.
interface Env {
  TURNSTILE_SECRET_KEY?: string;
  // Resend email sending and single opt-in newsletter contacts (routes/subscribe.ts, routes/join.ts, routes/waitlist.ts).
  RESEND_API_KEY?: string;
  // Resend Segment ID (formerly Audience ID) for Startupers newsletter contacts.
  RESEND_AUDIENCE_ID?: string;
  // Optional sender override; defaults to RESEND_DEFAULT_FROM in worker/lib/resend.ts.
  RESEND_FROM?: string;
  // Rotating Slack workspace invite URL, emailed only after Turnstile + D1 consent logging.
  SLACK_INVITE_URL?: string;
  // PostHog project token for /api/e (routes/e.ts). A write-only capture token.
  POSTHOG_PROJECT_TOKEN?: string;
  // Salt for the daily anonymous id (lib/anon-id.ts). Random, at least 32 bytes.
  ANON_ID_SALT?: string;
  // Delivery (website#181). Restricted keys with Checkout Sessions: read only,
  // and the webhook signing secrets, for live mode and for a Stripe sandbox.
  STRIPE_API_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_TEST_API_KEY?: string;
  STRIPE_TEST_WEBHOOK_SECRET?: string;
  // Signs the short-lived download links (delivery/link.ts). Random, at least 32 bytes.
  DOWNLOAD_LINK_SECRET?: string;
  // Server-side pepper for PBKDF2-SHA256 member passwords (worker/lib/auth.ts).
  PASSWORD_PEPPER?: string;
  // Test-only: lets loadCards() fall back to the fictional fixture cards. Never set in production.
  RESOURCUS_ALLOW_FIXTURE?: string;
}
