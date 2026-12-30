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
  // Option B3 newsletter Batch API & RFC 8058 unsubscribe (worker/lib/newsletter.ts).
  NEWSLETTER_UNSUBSCRIBE_SECRET?: string;
  NEWSLETTER_ADMIN_SECRET?: string;
  NEWSLETTER_FROM?: string;
  // Hard $0 spend gate: must equal "1" to allow non-dry-run /emails/batch sends.
  NEWSLETTER_LIVE_SEND_ENABLED?: string;
  // Cohort warm-up daily cap (UTC day) and monthly send cap (UTC month, default 48,000).
  NEWSLETTER_DAILY_SEND_CAP?: string;
  NEWSLETTER_MONTHLY_SEND_CAP?: string;
  // Resend/Svix webhook signing secret (whsec_...) for email.bounced / email.complained.
  RESEND_WEBHOOK_SECRET?: string;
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
  // HMAC secret for signing OAuth state/pending cookies (falls back to PASSWORD_PEPPER).
  OAUTH_STATE_SECRET?: string;
  // Post-quantum ML-KEM-768 private seeds (64-byte base64url) for encrypting
  // member MFA secrets in D1. Set via `wrangler secret put`; never in wrangler.jsonc.
  PQ_KEM_PRIVATE_SEED_V1?: string;
  PQ_KEM_PRIVATE_SEED_V2?: string;
  // Active ML-KEM-768 encryption key id ("kem-v1" or "kem-v2"). Optional.
  PQ_KEM_ACTIVE_KID?: string;
  // Post-quantum ML-DSA-65 private seeds (32-byte base64url raw-seed) for signing
  // audience-scoped v2 verified-member assertions (WEB-3B). Set via `wrangler secret put`.
  PQ_DSA_PRIVATE_SEED_V1?: string;
  PQ_DSA_PRIVATE_SEED_V2?: string;
  // Active ML-DSA-65 signing key id ("dsa-v1" or "dsa-v2"). Optional.
  PQ_DSA_ACTIVE_KID?: string;
  // Dedicated HMAC-SHA256 secrets for legacy v1 verified-member token dual-issuance
  // and dual-verification during migration. Never falls back to PASSWORD_PEPPER.
  VERIFIED_SESSION_HMAC_SECRET_V1?: string;
  VERIFIED_SESSION_HMAC_SECRET_V2?: string;
  // External OAuth 2.0 / OIDC providers for /login/ and /account/ linking.
  // Never committed or placed in wrangler.jsonc; set via `wrangler secret put`.
  HUGGINGFACE_CLIENT_ID?: string;
  HUGGINGFACE_CLIENT_SECRET?: string;
  APPLE_CLIENT_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  APPLE_PRIVATE_KEY?: string;
  GITHUB_OAUTH_CLIENT_ID?: string;
  GITHUB_OAUTH_CLIENT_SECRET?: string;
  CLAUDE_CLIENT_ID?: string;
  CLAUDE_CLIENT_SECRET?: string;
  OPENAI_CLIENT_ID?: string;
  OPENAI_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  MICROSOFT_OAUTH_CLIENT_ID?: string;
  MICROSOFT_OAUTH_CLIENT_SECRET?: string;
  CIVITAI_CLIENT_ID?: string;
  CIVITAI_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  GITLAB_CLIENT_ID?: string;
  GITLAB_CLIENT_SECRET?: string;
  KAGGLE_CLIENT_ID?: string;
  KAGGLE_CLIENT_SECRET?: string;
  LINKEDIN_OAUTH_CLIENT_ID?: string;
  LINKEDIN_OAUTH_CLIENT_SECRET?: string;
  SLACK_OAUTH_CLIENT_ID?: string;
  SLACK_OAUTH_CLIENT_SECRET?: string;
  ORCID_CLIENT_ID?: string;
  ORCID_CLIENT_SECRET?: string;
  // Test-only: lets loadCards() fall back to the fictional fixture cards. Never set in production.
  RESOURCUS_ALLOW_FIXTURE?: string;
}
