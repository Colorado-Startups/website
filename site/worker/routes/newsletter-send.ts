// POST /api/newsletter/send: admin-authenticated Option B3 D1-backed Resend
// /emails/batch campaign sender. Defaults to dry_run: true and fails closed
// (403 live_send_disabled) whenever NEWSLETTER_LIVE_SEND_ENABLED !== "1".
// Returns count-only summaries with zero PII.

import * as z from "zod";

import { SITE_ORIGIN } from "../lib/config";
import { json, readBodyCapped } from "../lib/forms";
import { runNewsletterCampaignBatch, verifyBearerSecret } from "../lib/newsletter";

const MAX_BODY_BYTES = 256 * 1024;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

const SendCampaignSchema = z.object({
  campaign_id: z.string().regex(/^[a-z0-9][a-z0-9_-]{2,63}$/),
  subject: z.string().trim().min(1).max(200).refine((s) => !/[\r\n]/.test(s)),
  text: z.string().min(1).max(50_000),
  html: z.string().min(1).max(100_000),
  from: z.string().trim().min(3).max(200).refine((s) => !/[\r\n]/.test(s)).optional(),
  reply_to: z.string().trim().min(3).max(254).refine((s) => !/[\r\n]/.test(s)).optional(),
  dry_run: z.boolean().default(true),
  persist: z.boolean().default(true),
  max_recipients: z.number().int().min(1).max(500).default(100),
  batch_size: z.number().int().min(1).max(100).default(100),
  cursor: z.string().min(1).max(128).optional(),
  cohort: z.enum(["verified_only", "all_marketable"]).default("all_marketable"),
  exclude_email_sha256: z.array(z.string().regex(SHA256_HEX_RE)).max(1000).optional(),
  allowlist_email_sha256: z.array(z.string().regex(SHA256_HEX_RE)).max(1000).optional(),
});

function jsonNoStore(body: unknown, status: number): Response {
  const res = json(body, status);
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex");
  return new Response(res.body, { status: res.status, headers });
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const adminSecret = env.NEWSLETTER_ADMIN_SECRET;
  if (!adminSecret) {
    return jsonNoStore({ error: "unavailable" }, 503);
  }

  const authorized = await verifyBearerSecret(request.headers.get("Authorization"), adminSecret);
  if (!authorized) {
    return jsonNoStore({ error: "unauthorized" }, 401);
  }

  const bytes = await readBodyCapped(request, MAX_BODY_BYTES);
  if (!bytes) return jsonNoStore({ error: "invalid" }, 400);

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return jsonNoStore({ error: "invalid" }, 400);
  }

  const parsed = SendCampaignSchema.safeParse(rawJson);
  if (!parsed.success) {
    return jsonNoStore({ error: "invalid" }, 400);
  }

  const data = parsed.data;
  const result = await runNewsletterCampaignBatch(env.DB, env, {
    campaignId: data.campaign_id,
    subject: data.subject,
    text: data.text,
    html: data.html,
    from: data.from,
    replyTo: data.reply_to,
    dryRun: data.dry_run,
    persist: data.persist,
    maxRecipients: data.max_recipients,
    batchSize: data.batch_size,
    cursor: data.cursor,
    cohort: data.cohort,
    excludeEmailSha256: data.exclude_email_sha256,
    allowlistEmailSha256: data.allowlist_email_sha256,
    origin: SITE_ORIGIN,
  });

  if (!result.ok) {
    const status =
      result.error === "live_send_disabled"
        ? 403
        : result.error === "daily_cap_reached" || result.error === "monthly_cap_reached"
          ? 429
          : 503;
    return jsonNoStore({ error: result.error }, status);
  }

  return jsonNoStore(result, 200);
}
