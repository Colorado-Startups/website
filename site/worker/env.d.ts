// Secrets set with `wrangler secret put`. They are not in wrangler.jsonc, so
// `wrangler types` cannot see them; they are declared here instead. Optional,
// because a route must degrade (503) rather than crash when one is missing.
interface Env {
  TURNSTILE_SECRET_KEY?: string;
  KIT_API_KEY?: string;
  // Kit form id for double opt-in. Not secret; set beside the key with `wrangler secret put`.
  KIT_FORM_ID?: string;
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
  // Test-only: lets loadCards() fall back to the fictional fixture cards. Never set in production.
  RESOURCUS_ALLOW_FIXTURE?: string;
}
