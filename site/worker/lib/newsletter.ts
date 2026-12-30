// Option B3 D1-backed Resend /emails/batch sender, signed RFC 8058 one-click
// List-Unsubscribe-Post token helpers, CAN-SPAM footer builder, and Svix
// webhook signature verification. Zero external dependencies: uses WebCrypto
// and native fetch with AbortSignal.timeout. Logs only counts, HTTP statuses,
// or error names so raw emails, names, tokens, headers, secrets, and response
// bodies never reach logs.

import { normalizeEmail, sha256Hex } from "./auth";
import { SITE_ORIGIN } from "./config";
import { escapeHtml, RESEND_REPLY_TO, RESEND_TIMEOUT_MS, RESEND_USER_AGENT, resendStatusOutcome, type ResendOutcome } from "./resend";

export const RESEND_BATCH_API = "https://api.resend.com/emails/batch";
export const RESEND_BATCH_MAX_SIZE = 100;
export const NEWSLETTER_DEFAULT_FROM = "Startupers by Colorado Startups <startupers@newsletter.coloradostartups.org>";
export const NEWSLETTER_POSTAL_ADDRESS = "Colorado Startups, Ltd., 951 20th Street, Unit 2194, Denver, CO 80201";
export const UNSUBSCRIBE_PATH = "/api/newsletter/unsubscribe";
export const UNSUBSCRIBE_TOKEN_TTL_S = 90 * 86_400; // 90 days (exceeds CAN-SPAM 30-day minimum)
export const SVIX_TOLERANCE_S = 300; // 5-minute replay window

const TOKEN_VERSION = "v1";
const MEMBER_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const B64URL_SIG_RE = /^[A-Za-z0-9_-]{43}$/;
const D1_IN_CHUNK_SIZE = 50;
const D1_BATCH_CHUNK_SIZE = 100;
const encoder = new TextEncoder();

export interface UnsubscribeTokenClaims {
  readonly memberId: string;
  readonly emailSha256: string;
  readonly exp: number;
}

export interface VerifiedUnsubscribeToken extends UnsubscribeTokenClaims {
  readonly expired: boolean;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  if (!B64URL_SIG_RE.test(input)) return null;
  try {
    const bin = atob(input.replaceAll("-", "+").replaceAll("_", "/") + "=");
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function base64ToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  if (!input || !/^[A-Za-z0-9+/=]+$/.test(input)) return null;
  try {
    const bin = atob(input);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function hmacKeyFromBytes(rawKey: BufferSource, usage: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", rawKey, { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

function unsubscribeBody(claims: UnsubscribeTokenClaims): string {
  return `${TOKEN_VERSION}.${claims.memberId}.${claims.emailSha256}.${claims.exp}`;
}

/**
 * Signs an RFC 8058 one-click unsubscribe token using a dedicated HMAC-SHA256
 * secret (NEWSLETTER_UNSUBSCRIBE_SECRET). Never falls back to PASSWORD_PEPPER.
 */
export async function signUnsubscribeToken(claims: UnsubscribeTokenClaims, secret: string): Promise<string> {
  if (!secret) throw new Error("NEWSLETTER_UNSUBSCRIBE_SECRET is required");
  if (!MEMBER_ID_RE.test(claims.memberId)) throw new RangeError("invalid memberId");
  if (!SHA256_HEX_RE.test(claims.emailSha256)) throw new RangeError("invalid emailSha256");
  if (!Number.isSafeInteger(claims.exp) || claims.exp <= 0) throw new RangeError("invalid exp");

  const data = unsubscribeBody(claims);
  const sig = await crypto.subtle.sign("HMAC", await hmacKeyFromBytes(encoder.encode(secret), "sign"), encoder.encode(data));
  return `${data}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

/**
 * Constant-time verification of a signed unsubscribe token. Returns null on any
 * malformed shape, version mismatch, or invalid signature.
 */
export async function verifyUnsubscribeToken(
  token: string,
  secret: string,
  nowS: number = Math.floor(Date.now() / 1000),
): Promise<VerifiedUnsubscribeToken | null> {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 5) return null;
  const [version, memberId, emailSha256, expRaw, sig] = parts as [string, string, string, string, string];
  if (
    version !== TOKEN_VERSION ||
    !MEMBER_ID_RE.test(memberId) ||
    !SHA256_HEX_RE.test(emailSha256) ||
    !/^[1-9]\d{0,11}$/.test(expRaw)
  ) {
    return null;
  }
  const sigBytes = base64UrlToBytes(sig);
  if (!sigBytes) return null;
  const claims: UnsubscribeTokenClaims = { memberId, emailSha256, exp: Number(expRaw) };
  const ok = await crypto.subtle.verify(
    "HMAC",
    await hmacKeyFromBytes(encoder.encode(secret), "verify"),
    sigBytes,
    encoder.encode(unsubscribeBody(claims)),
  );
  if (!ok) return null;
  return { ...claims, expired: claims.exp <= nowS };
}

export function buildUnsubscribeUrl(token: string, origin: string = SITE_ORIGIN): string {
  return `${origin.replace(/\/+$/, "")}${UNSUBSCRIBE_PATH}?t=${encodeURIComponent(token)}`;
}

export function buildNewsletterHeaders(unsubscribeUrl: string): Readonly<Record<string, string>> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export function buildNewsletterEmail(input: {
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
  preferencesUrl?: string;
}): { subject: string; text: string; html: string } {
  const preferencesUrl = input.preferencesUrl ?? `${SITE_ORIGIN}/account/#preferences`;
  const textFooter = [
    "",
    "--",
    NEWSLETTER_POSTAL_ADDRESS,
    `Unsubscribe: ${input.unsubscribeUrl}`,
    `Manage email preferences: ${preferencesUrl}`,
  ].join("\n");
  const htmlFooter = [
    '<hr style="border:0;border-top:1px solid #d4d4d8;margin:24px 0;">',
    '<p style="font-size:12px;line-height:1.5;color:#52525b;">',
    `${escapeHtml(NEWSLETTER_POSTAL_ADDRESS)}<br>`,
    `<a href="${escapeHtml(input.unsubscribeUrl)}">Unsubscribe</a> &middot; `,
    `<a href="${escapeHtml(preferencesUrl)}">Manage email preferences</a>`,
    "</p>",
  ].join("\n");
  return {
    subject: input.subject,
    text: `${input.text.trimEnd()}\n${textFooter}`,
    html: `${input.html.trimEnd()}\n${htmlFooter}`,
  };
}

export interface SvixHeaders {
  readonly id: string | null;
  readonly timestamp: string | null;
  readonly signature: string | null;
}

/**
 * Verifies a Resend/Svix webhook signature over the raw request body using
 * constant-time HMAC-SHA256 verification, replay tolerance, and multi-signature
 * support for secret rotation.
 */
export async function verifySvixWebhookSignature(
  rawBody: string,
  headers: SvixHeaders,
  secret: string,
  nowS: number = Math.floor(Date.now() / 1000),
  toleranceS: number = SVIX_TOLERANCE_S,
): Promise<boolean> {
  if (!secret || !headers.id || !headers.timestamp || !headers.signature) return false;
  const id = headers.id.trim();
  const timestamp = headers.timestamp.trim();
  if (!id || id.length > 256 || /[\r\n]/.test(id)) return false;
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  const ts = Number(timestamp);
  if (!Number.isSafeInteger(ts) || Math.abs(nowS - ts) > toleranceS) return false;

  const secretBody = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  const keyBytes = base64ToBytes(secretBody);
  if (!keyBytes || keyBytes.byteLength === 0) return false;

  const key = await hmacKeyFromBytes(keyBytes, "verify");
  const signedBytes = encoder.encode(`${id}.${timestamp}.${rawBody}`);

  const parts = headers.signature.trim().split(/\s+/).slice(0, 10);
  for (const part of parts) {
    if (!part.startsWith("v1,")) continue;
    const sigBytes = base64ToBytes(part.slice(3));
    if (!sigBytes || sigBytes.byteLength !== 32) continue;
    if (await crypto.subtle.verify("HMAC", key, sigBytes, signedBytes)) return true;
  }
  return false;
}

/** Constant-time bearer secret check hashing both values with SHA-256 first. */
export async function verifyBearerSecret(authHeader: string | null, expectedSecret: string): Promise<boolean> {
  if (!expectedSecret || !authHeader) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match || !match[1]) return false;
  const [actualDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(match[1])),
    crypto.subtle.digest("SHA-256", encoder.encode(expectedSecret)),
  ]);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean;
  };
  return subtle.timingSafeEqual(new Uint8Array(actualDigest), new Uint8Array(expectedDigest));
}

export interface ResendBatchEmailItem {
  readonly from: string;
  readonly to: readonly [string];
  readonly reply_to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly tags?: readonly { readonly name: string; readonly value: string }[];
}

export interface SendResendEmailBatchResult {
  readonly outcome: ResendOutcome;
  readonly status: number | null;
  readonly ids: readonly string[];
}

/** Sends up to 100 emails in one Resend /emails/batch request. Logs status only. */
export async function sendResendEmailBatch(
  apiKey: string,
  emails: readonly ResendBatchEmailItem[],
  idempotencyKey: string,
): Promise<SendResendEmailBatchResult> {
  if (emails.length === 0 || emails.length > RESEND_BATCH_MAX_SIZE) {
    throw new RangeError(`batch size must be between 1 and ${RESEND_BATCH_MAX_SIZE}`);
  }
  if (!idempotencyKey || idempotencyKey.length > 256) {
    throw new RangeError("idempotencyKey must be between 1 and 256 characters");
  }

  try {
    const res = await fetch(RESEND_BATCH_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": RESEND_USER_AGENT,
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(emails),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const outcome = resendStatusOutcome(res.status);
    if (outcome !== "ok") {
      console.error(`resend emails batch failed: HTTP ${res.status}`);
      return { outcome, status: res.status, ids: [] };
    }
    let payload: { data?: unknown };
    try {
      payload = (await res.json()) as { data?: unknown };
    } catch {
      console.error("resend emails batch invalid json");
      return { outcome: "delivery", status: res.status, ids: [] };
    }
    if (!payload || !Array.isArray(payload.data) || payload.data.length !== emails.length) {
      console.error("resend emails batch malformed data length");
      return { outcome: "delivery", status: res.status, ids: [] };
    }
    const ids: string[] = [];
    for (const item of payload.data) {
      const id =
        item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string"
          ? (item as { id: string }).id
          : "";
      if (!id || id.length > 128) {
        console.error("resend emails batch missing email id");
        return { outcome: "delivery", status: res.status, ids: [] };
      }
      ids.push(id);
    }
    return { outcome: "ok", status: res.status, ids };
  } catch (err) {
    console.error("resend emails batch unreachable:", err instanceof Error ? err.name : "error");
    return { outcome: "delivery", status: null, ids: [] };
  }
}

export type NewsletterCohort = "verified_only" | "all_marketable";

export interface RunNewsletterCampaignInput {
  readonly campaignId: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly from?: string;
  readonly replyTo?: string;
  readonly dryRun?: boolean;
  readonly persist?: boolean;
  readonly maxRecipients?: number;
  readonly batchSize?: number;
  readonly cursor?: string | null;
  readonly cohort?: NewsletterCohort;
  readonly excludeEmailSha256?: readonly string[];
  readonly allowlistEmailSha256?: readonly string[];
  readonly origin?: string;
  readonly now?: Date;
}

export interface BatchPlanItem {
  readonly batchIndex: number;
  readonly size: number;
  readonly idempotencyKey: string;
}

export type RunNewsletterCampaignResult =
  | {
      readonly ok: false;
      readonly error: "live_send_disabled" | "unavailable";
    }
  | {
      readonly ok: true;
      readonly campaignId: string;
      readonly dryRun: boolean;
      readonly persist: boolean;
      readonly batchesPlanned: number;
      readonly batchesSent: number;
      readonly recipientsEvaluated: number;
      readonly recipientsEligible: number;
      readonly recipientsSent: number;
      readonly recipientsDryRun: number;
      readonly recipientsSkippedSuppressed: number;
      readonly recipientsSkippedHygiene: number;
      readonly recipientsFailed: number;
      readonly nextCursor: string | null;
      readonly batchPlan: readonly BatchPlanItem[];
      readonly compliance: {
        readonly listUnsubscribe: true;
        readonly listUnsubscribePost: true;
        readonly postalAddressFooter: true;
      };
    };

interface CandidateRow {
  id: string;
  email: string;
  email_verified_at: string | null;
  resend_sync_status: string;
  reopted_in_at: string | null;
}

interface SuppressionRow {
  email_sha256: string;
  reason: string;
  created_at: string;
}

async function runStatementsBatched(db: D1Database, statements: readonly D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < statements.length; i += D1_BATCH_CHUNK_SIZE) {
    await db.batch(statements.slice(i, i + D1_BATCH_CHUNK_SIZE));
  }
}

/**
 * Selects eligible D1 community members for a newsletter campaign, enforces
 * append-only email_suppressions (allowing verified explicit re-opt-in strictly
 * newer than a non-bounce/non-complaint opt-out), builds RFC 8058 headers and
 * CAN-SPAM footers, and either records a zero-send dry run or dispatches
 * /emails/batch chunks when NEWSLETTER_LIVE_SEND_ENABLED === "1".
 */
export async function runNewsletterCampaignBatch(
  db: D1Database,
  env: Pick<Env, "RESEND_API_KEY" | "NEWSLETTER_UNSUBSCRIBE_SECRET" | "NEWSLETTER_FROM" | "NEWSLETTER_LIVE_SEND_ENABLED">,
  input: RunNewsletterCampaignInput,
): Promise<RunNewsletterCampaignResult> {
  const dryRun = input.dryRun !== false;
  const persist = input.persist !== false;

  // Hard $0 spend gate: live sends fail closed unless explicitly flipped.
  if (!dryRun && env.NEWSLETTER_LIVE_SEND_ENABLED !== "1") {
    return { ok: false, error: "live_send_disabled" };
  }
  const unsubscribeSecret = env.NEWSLETTER_UNSUBSCRIBE_SECRET;
  if (!unsubscribeSecret) {
    return { ok: false, error: "unavailable" };
  }
  if (!dryRun && !env.RESEND_API_KEY) {
    return { ok: false, error: "unavailable" };
  }

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const from = input.from || env.NEWSLETTER_FROM || NEWSLETTER_DEFAULT_FROM;
  const replyTo = input.replyTo || RESEND_REPLY_TO;
  const origin = input.origin || SITE_ORIGIN;
  const maxRecipients = Math.min(Math.max(1, Math.trunc(input.maxRecipients ?? 100)), 500);
  const batchSize = Math.min(Math.max(1, Math.trunc(input.batchSize ?? RESEND_BATCH_MAX_SIZE)), RESEND_BATCH_MAX_SIZE);
  const cohortFilter = input.cohort === "verified_only" ? "verified" : null;
  const cursor = input.cursor ?? null;

  // Anchor token expiry to the campaign's persisted created_at so retrying a
  // failed batch under the same Idempotency-Key produces byte-identical payloads.
  let campaignCreatedAtIso = nowIso;
  if (persist || !dryRun) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO newsletter_campaigns
           (id, subject, from_address, status, dry_run, target_count, sent_count, skipped_suppressed_count, failed_count, created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, NULL)`,
      )
      .bind(input.campaignId, input.subject, from, dryRun ? "dry_run" : "sending", dryRun ? 1 : 0, nowIso, nowIso)
      .run();
    const existingCamp = await db
      .prepare("SELECT created_at FROM newsletter_campaigns WHERE id = ?")
      .bind(input.campaignId)
      .first<{ created_at: string }>();
    if (existingCamp?.created_at) campaignCreatedAtIso = existingCamp.created_at;
  }
  const campaignCreatedMs = Date.parse(campaignCreatedAtIso);
  const expBaseS = Number.isFinite(campaignCreatedMs) ? Math.floor(campaignCreatedMs / 1000) : Math.floor(now.getTime() / 1000);
  const expS = expBaseS + UNSUBSCRIBE_TOKEN_TTL_S;

  const excludeSet = new Set((input.excludeEmailSha256 ?? []).map((h) => h.toLowerCase()));
  const allowlistSet = input.allowlistEmailSha256
    ? new Set(input.allowlistEmailSha256.map((h) => h.toLowerCase()))
    : null;

  const excludedStatuses = dryRun
    ? "('sent', 'queued', 'dry_run', 'skipped_suppressed')"
    : "('sent', 'queued', 'skipped_suppressed')";

  const candidatesRes = await db
    .prepare(
      `SELECT m.id, m.email, m.email_verified_at, m.resend_sync_status, p.reopted_in_at
       FROM community_members m
       JOIN member_preferences p ON p.member_id = m.id
       WHERE p.newsletter_opt_in = 1
         AND (? IS NULL OR m.email_verified_at IS NOT NULL)
         AND (? IS NULL OR m.id > ?)
         AND NOT EXISTS (
           SELECT 1 FROM newsletter_deliveries nd
           WHERE nd.campaign_id = ?
             AND nd.member_id = m.id
             AND nd.status IN ${excludedStatuses}
         )
       ORDER BY m.id ASC
       LIMIT ?`,
    )
    .bind(cohortFilter, cursor, cursor, input.campaignId, maxRecipients)
    .all<CandidateRow>();

  const candidates = candidatesRes.results ?? [];
  const nextCursor = candidates.length === maxRecipients ? candidates[candidates.length - 1]!.id : null;

  const prepared: Array<{ row: CandidateRow; emailNormalized: string; emailSha256: string }> = [];
  for (const row of candidates) {
    const emailNormalized = normalizeEmail(row.email);
    const emailSha256 = await sha256Hex(emailNormalized);
    prepared.push({ row, emailNormalized, emailSha256 });
  }

  const suppressionsByHash = new Map<string, SuppressionRow>();
  const uniqueHashes = [...new Set(prepared.map((p) => p.emailSha256))];
  for (let i = 0; i < uniqueHashes.length; i += D1_IN_CHUNK_SIZE) {
    const chunk = uniqueHashes.slice(i, i + D1_IN_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    const supRows = await db
      .prepare(
        `SELECT email_sha256, reason, created_at FROM email_suppressions WHERE email_sha256 IN (${placeholders})`,
      )
      .bind(...chunk)
      .all<SuppressionRow>();
    for (const sup of supRows.results ?? []) {
      suppressionsByHash.set(sup.email_sha256, sup);
    }
  }

  const eligible: Array<{ row: CandidateRow; emailNormalized: string; emailSha256: string }> = [];
  const suppressedSkipped: Array<{ row: CandidateRow; emailSha256: string }> = [];
  let recipientsSkippedHygiene = 0;

  for (const item of prepared) {
    if (allowlistSet && !allowlistSet.has(item.emailSha256)) {
      continue;
    }
    const sup = suppressionsByHash.get(item.emailSha256);
    if (sup) {
      const canHonorVerifiedReoptIn =
        item.row.email_verified_at !== null &&
        item.row.reopted_in_at !== null &&
        item.row.reopted_in_at > sup.created_at &&
        sup.reason !== "resend_bounced" &&
        sup.reason !== "resend_complained";
      if (!canHonorVerifiedReoptIn) {
        suppressedSkipped.push({ row: item.row, emailSha256: item.emailSha256 });
        continue;
      }
    }
    if (excludeSet.has(item.emailSha256)) {
      recipientsSkippedHygiene += 1;
      continue;
    }
    eligible.push(item);
  }

  const maxBatchRow = await db
    .prepare("SELECT COALESCE(MAX(batch_index), -1) AS max_idx FROM newsletter_deliveries WHERE campaign_id = ?")
    .bind(input.campaignId)
    .first<{ max_idx: number }>();
  let nextBatchIndex = (maxBatchRow?.max_idx ?? -1) + 1;

  // Reuse persisted batch_index + idempotency_key when retrying previously failed
  // deliveries so Resend deduplicates requests within its 24h idempotency window.
  const priorFailedByMember = new Map<string, { batchIndex: number; idempotencyKey: string }>();
  if (!dryRun && eligible.length > 0) {
    const eligibleIds = eligible.map((e) => e.row.id);
    for (let i = 0; i < eligibleIds.length; i += D1_IN_CHUNK_SIZE) {
      const chunkIds = eligibleIds.slice(i, i + D1_IN_CHUNK_SIZE);
      const placeholders = chunkIds.map(() => "?").join(", ");
      const failedRows = await db
        .prepare(
          `SELECT member_id, batch_index, idempotency_key
           FROM newsletter_deliveries
           WHERE campaign_id = ? AND status = 'failed' AND member_id IN (${placeholders})`,
        )
        .bind(input.campaignId, ...chunkIds)
        .all<{ member_id: string; batch_index: number; idempotency_key: string }>();
      for (const fr of failedRows.results ?? []) {
        priorFailedByMember.set(fr.member_id, {
          batchIndex: fr.batch_index,
          idempotencyKey: fr.idempotency_key,
        });
      }
    }
  }

  const groupedMembers: Array<{
    batchIndex: number;
    idempotencyKey: string;
    isRetry: boolean;
    members: typeof eligible;
  }> = [];
  const retryGroups = new Map<string, { batchIndex: number; idempotencyKey: string; members: typeof eligible }>();
  const freshEligible: typeof eligible = [];

  for (const item of eligible) {
    const prior = priorFailedByMember.get(item.row.id);
    if (prior) {
      let group = retryGroups.get(prior.idempotencyKey);
      if (!group) {
        group = { batchIndex: prior.batchIndex, idempotencyKey: prior.idempotencyKey, members: [] };
        retryGroups.set(prior.idempotencyKey, group);
      }
      group.members.push(item);
    } else {
      freshEligible.push(item);
    }
  }
  for (const g of retryGroups.values()) {
    g.members.sort((a, b) => (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0));
    groupedMembers.push({ ...g, isRetry: true });
  }
  for (let i = 0; i < freshEligible.length; i += batchSize) {
    const members = freshEligible.slice(i, i + batchSize);
    const batchIndex = nextBatchIndex++;
    groupedMembers.push({
      batchIndex,
      idempotencyKey: `newsletter/${input.campaignId}/batch-${batchIndex}`,
      isRetry: false,
      members,
    });
  }

  const chunks: Array<{
    batchIndex: number;
    idempotencyKey: string;
    isRetry: boolean;
    members: typeof eligible;
    payloads: ResendBatchEmailItem[];
  }> = [];

  for (const group of groupedMembers) {
    const payloads: ResendBatchEmailItem[] = [];
    for (const m of group.members) {
      const token = await signUnsubscribeToken(
        { memberId: m.row.id, emailSha256: m.emailSha256, exp: expS },
        unsubscribeSecret,
      );
      const unsubscribeUrl = buildUnsubscribeUrl(token, origin);
      const built = buildNewsletterEmail({
        subject: input.subject,
        text: input.text,
        html: input.html,
        unsubscribeUrl,
        preferencesUrl: `${origin.replace(/\/+$/, "")}/account/#preferences`,
      });
      payloads.push({
        from,
        to: [m.emailNormalized],
        reply_to: replyTo,
        subject: built.subject,
        text: built.text,
        html: built.html,
        headers: buildNewsletterHeaders(unsubscribeUrl),
        tags: [{ name: "campaign_id", value: input.campaignId }],
      });
    }
    chunks.push({
      batchIndex: group.batchIndex,
      idempotencyKey: group.idempotencyKey,
      isRetry: group.isRetry,
      members: group.members,
      payloads,
    });
  }

  const batchPlan: BatchPlanItem[] = chunks.map((c) => ({
    batchIndex: c.batchIndex,
    size: c.members.length,
    idempotencyKey: c.idempotencyKey,
  }));

  let batchesSent = 0;
  let recipientsSent = 0;
  let recipientsDryRun = 0;
  let recipientsFailed = 0;
  let halted = false;
  let extraSkippedSuppressed = 0;

  const syncCampaignStats = async (status: "dry_run" | "sending" | "sent" | "paused") => {
    const agg = await db
      .prepare(
        `SELECT
           COUNT(CASE WHEN status IN ('dry_run', 'queued', 'sent', 'failed', 'bounced', 'complained') THEN 1 END) AS target_count,
           COUNT(CASE WHEN status IN ('sent', 'bounced', 'complained') THEN 1 END) AS sent_count,
           COUNT(CASE WHEN status = 'skipped_suppressed' THEN 1 END) AS skipped_suppressed_count,
           COUNT(CASE WHEN status = 'failed' THEN 1 END) AS failed_count
         FROM newsletter_deliveries
         WHERE campaign_id = ?`,
      )
      .bind(input.campaignId)
      .first<{
        target_count: number;
        sent_count: number;
        skipped_suppressed_count: number;
        failed_count: number;
      }>();
    const targetCount = agg?.target_count ?? 0;
    const sentCount = agg?.sent_count ?? 0;
    const skippedCount = agg?.skipped_suppressed_count ?? 0;
    const failedCount = agg?.failed_count ?? 0;

    await db
      .prepare(
        `INSERT INTO newsletter_campaigns
           (id, subject, from_address, status, dry_run, target_count, sent_count, skipped_suppressed_count, failed_count, created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           dry_run = excluded.dry_run,
           target_count = excluded.target_count,
           sent_count = excluded.sent_count,
           skipped_suppressed_count = excluded.skipped_suppressed_count,
           failed_count = excluded.failed_count,
           updated_at = excluded.updated_at,
           completed_at = excluded.completed_at`,
      )
      .bind(
        input.campaignId,
        input.subject,
        from,
        status,
        dryRun ? 1 : 0,
        targetCount,
        sentCount,
        skippedCount,
        failedCount,
        nowIso,
        nowIso,
        status === "sent" ? nowIso : null,
      )
      .run();
  };

  const suppressedBatchIndex = (maxBatchRow?.max_idx ?? -1) + 1;

  if (dryRun) {
    recipientsDryRun = eligible.length;
    if (persist) {
      await syncCampaignStats("dry_run");
      const stmts: D1PreparedStatement[] = [];
      for (const s of suppressedSkipped) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO newsletter_deliveries
                 (campaign_id, member_id, email_sha256, batch_index, idempotency_key, status, resend_email_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, 'skipped_suppressed', NULL, ?, ?)
               ON CONFLICT(campaign_id, member_id) DO UPDATE SET
                 status = 'skipped_suppressed',
                 updated_at = excluded.updated_at`,
            )
            .bind(
              input.campaignId,
              s.row.id,
              s.emailSha256,
              suppressedBatchIndex,
              `newsletter/${input.campaignId}/suppressed`,
              nowIso,
              nowIso,
            ),
        );
      }
      for (const c of chunks) {
        for (const m of c.members) {
          stmts.push(
            db
              .prepare(
                `INSERT INTO newsletter_deliveries
                   (campaign_id, member_id, email_sha256, batch_index, idempotency_key, status, resend_email_id, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, 'dry_run', NULL, ?, ?)
                 ON CONFLICT(campaign_id, member_id) DO UPDATE SET
                   batch_index = excluded.batch_index,
                   idempotency_key = excluded.idempotency_key,
                   status = 'dry_run',
                   updated_at = excluded.updated_at`,
              )
              .bind(input.campaignId, m.row.id, m.emailSha256, c.batchIndex, c.idempotencyKey, nowIso, nowIso),
          );
        }
      }
      await runStatementsBatched(db, stmts);
      await syncCampaignStats("dry_run");
    }
  } else {
    await syncCampaignStats("sending");
    if (suppressedSkipped.length > 0) {
      const supStmts = suppressedSkipped.map((s) =>
        db
          .prepare(
            `INSERT INTO newsletter_deliveries
               (campaign_id, member_id, email_sha256, batch_index, idempotency_key, status, resend_email_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'skipped_suppressed', NULL, ?, ?)
             ON CONFLICT(campaign_id, member_id) DO UPDATE SET
               status = 'skipped_suppressed',
               updated_at = excluded.updated_at`,
          )
          .bind(
            input.campaignId,
            s.row.id,
            s.emailSha256,
            suppressedBatchIndex,
            `newsletter/${input.campaignId}/suppressed`,
            nowIso,
            nowIso,
          ),
      );
      await runStatementsBatched(db, supStmts);
    }

    for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
      const c = chunks[chunkIdx]!;
      let activeMembers = c.members;
      let activePayloads = c.payloads;

      // For subsequent batches in a multi-batch run, re-check consent and
      // suppressions immediately before claiming so an unsubscribe or bounce
      // webhook processed during an earlier batch stops the send.
      if (chunkIdx > 0 && activeMembers.length > 0) {
        const freshCheckIds = activeMembers.map((m) => m.row.id);
        const freshById = new Map<string, { email: string; email_verified_at: string | null; opt_in: number; reopted_in_at: string | null }>();
        for (let i = 0; i < freshCheckIds.length; i += D1_IN_CHUNK_SIZE) {
          const slice = freshCheckIds.slice(i, i + D1_IN_CHUNK_SIZE);
          const placeholders = slice.map(() => "?").join(", ");
          const rows = await db
            .prepare(
              `SELECT m.id, m.email, m.email_verified_at, COALESCE(p.newsletter_opt_in, 0) AS opt_in, p.reopted_in_at
               FROM community_members m
               LEFT JOIN member_preferences p ON p.member_id = m.id
               WHERE m.id IN (${placeholders})`,
            )
            .bind(...slice)
            .all<{ id: string; email: string; email_verified_at: string | null; opt_in: number; reopted_in_at: string | null }>();
          for (const r of rows.results ?? []) freshById.set(r.id, r);
        }
        const hashesToCheck = [...new Set(activeMembers.map((m) => m.emailSha256))];
        const freshSups = new Map<string, SuppressionRow>();
        for (let i = 0; i < hashesToCheck.length; i += D1_IN_CHUNK_SIZE) {
          const slice = hashesToCheck.slice(i, i + D1_IN_CHUNK_SIZE);
          const placeholders = slice.map(() => "?").join(", ");
          const rows = await db
            .prepare(`SELECT email_sha256, reason, created_at FROM email_suppressions WHERE email_sha256 IN (${placeholders})`)
            .bind(...slice)
            .all<SuppressionRow>();
          for (const r of rows.results ?? []) freshSups.set(r.email_sha256, r);
        }

        const stillMembers: typeof eligible = [];
        const stillPayloads: ResendBatchEmailItem[] = [];
        const droppedStmts: D1PreparedStatement[] = [];
        for (let i = 0; i < activeMembers.length; i++) {
          const m = activeMembers[i]!;
          const fresh = freshById.get(m.row.id);
          const emailChanged = !fresh || normalizeEmail(fresh.email) !== m.emailNormalized;
          const optedOut = !fresh || fresh.opt_in !== 1;
          const sup = freshSups.get(m.emailSha256);
          const supBlocked =
            Boolean(sup) &&
            !(
              fresh?.email_verified_at !== null &&
              fresh?.reopted_in_at !== null &&
              fresh!.reopted_in_at! > sup!.created_at &&
              sup!.reason !== "resend_bounced" &&
              sup!.reason !== "resend_complained"
            );
          if (emailChanged || optedOut || supBlocked) {
            extraSkippedSuppressed += 1;
            droppedStmts.push(
              db
                .prepare(
                  `INSERT INTO newsletter_deliveries
                     (campaign_id, member_id, email_sha256, batch_index, idempotency_key, status, resend_email_id, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, 'skipped_suppressed', NULL, ?, ?)
                   ON CONFLICT(campaign_id, member_id) DO UPDATE SET
                     status = 'skipped_suppressed',
                     updated_at = excluded.updated_at`,
                )
                .bind(
                  input.campaignId,
                  m.row.id,
                  m.emailSha256,
                  suppressedBatchIndex,
                  `newsletter/${input.campaignId}/suppressed`,
                  nowIso,
                  nowIso,
                ),
            );
          } else {
            stillMembers.push(m);
            stillPayloads.push(activePayloads[i]!);
          }
        }
        if (droppedStmts.length > 0) await runStatementsBatched(db, droppedStmts);
        activeMembers = stillMembers;
        activePayloads = stillPayloads;
        if (activeMembers.length === 0) continue;
      }

      // Only reuse a persisted retry Idempotency-Key when the claimed batch
      // membership matches the original failed batch verbatim; otherwise assign
      // a fresh key so Resend never returns 409 or replays mismatched email IDs.
      let batchIndex = c.batchIndex;
      let idempotencyKey = c.idempotencyKey;
      if (c.isRetry) {
        const origRow = await db
          .prepare("SELECT COUNT(*) AS n FROM newsletter_deliveries WHERE campaign_id = ? AND idempotency_key = ?")
          .bind(input.campaignId, c.idempotencyKey)
          .first<{ n: number }>();
        const origCount = origRow?.n ?? 0;
        if (origCount !== activeMembers.length) {
          batchIndex = nextBatchIndex++;
          idempotencyKey = `newsletter/${input.campaignId}/batch-${batchIndex}`;
        }
      }

      // Atomically claim 'queued' delivery rows BEFORE calling Resend so
      // concurrent requests cannot dispatch the same recipients twice.
      const claimedMembers: typeof eligible = [];
      const claimedPayloads: ResendBatchEmailItem[] = [];
      for (let i = 0; i < activeMembers.length; i += D1_BATCH_CHUNK_SIZE) {
        const sliceMembers = activeMembers.slice(i, i + D1_BATCH_CHUNK_SIZE);
        const claimStmts = sliceMembers.map((m) =>
          db
            .prepare(
              `INSERT INTO newsletter_deliveries
                 (campaign_id, member_id, email_sha256, batch_index, idempotency_key, status, resend_email_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, 'queued', NULL, ?, ?)
               ON CONFLICT(campaign_id, member_id) DO UPDATE SET
                 batch_index = excluded.batch_index,
                 idempotency_key = excluded.idempotency_key,
                 status = 'queued',
                 updated_at = excluded.updated_at
               WHERE newsletter_deliveries.status IN ('dry_run', 'failed')`,
            )
            .bind(input.campaignId, m.row.id, m.emailSha256, batchIndex, idempotencyKey, nowIso, nowIso),
        );
        const results = await db.batch(claimStmts);
        for (let j = 0; j < results.length; j++) {
          if ((results[j]?.meta?.changes ?? 0) > 0) {
            claimedMembers.push(sliceMembers[j]!);
            claimedPayloads.push(activePayloads[i + j]!);
          }
        }
      }
      if (claimedMembers.length === 0) continue;

      if (c.isRetry && claimedMembers.length !== activeMembers.length) {
        batchIndex = nextBatchIndex++;
        idempotencyKey = `newsletter/${input.campaignId}/batch-${batchIndex}`;
        const reassignStmts = claimedMembers.map((m) =>
          db
            .prepare(
              "UPDATE newsletter_deliveries SET batch_index = ?, idempotency_key = ?, updated_at = ? WHERE campaign_id = ? AND member_id = ? AND status = 'queued'",
            )
            .bind(batchIndex, idempotencyKey, nowIso, input.campaignId, m.row.id),
        );
        await runStatementsBatched(db, reassignStmts);
      }

      const sendRes = await sendResendEmailBatch(env.RESEND_API_KEY!, claimedPayloads, idempotencyKey);
      if (sendRes.outcome === "ok") {
        const sentStmts = claimedMembers.map((m, idx) =>
          db
            .prepare(
              `UPDATE newsletter_deliveries
               SET status = 'sent', resend_email_id = ?, updated_at = ?
               WHERE campaign_id = ? AND member_id = ? AND status = 'queued'`,
            )
            .bind(sendRes.ids[idx]!, nowIso, input.campaignId, m.row.id),
        );
        await runStatementsBatched(db, sentStmts);
        batchesSent += 1;
        recipientsSent += claimedMembers.length;
      } else {
        const failStmts = claimedMembers.map((m) =>
          db
            .prepare(
              `UPDATE newsletter_deliveries
               SET status = 'failed', updated_at = ?
               WHERE campaign_id = ? AND member_id = ? AND status = 'queued'`,
            )
            .bind(nowIso, input.campaignId, m.row.id),
        );
        await runStatementsBatched(db, failStmts);
        recipientsFailed += claimedMembers.length;
        halted = true;
        break;
      }
    }
    const finalStatus = halted ? "paused" : nextCursor !== null ? "sending" : "sent";
    await syncCampaignStats(finalStatus);
  }

  return {
    ok: true,
    campaignId: input.campaignId,
    dryRun,
    persist,
    batchesPlanned: chunks.length,
    batchesSent,
    recipientsEvaluated: candidates.length,
    recipientsEligible: eligible.length,
    recipientsSent,
    recipientsDryRun,
    recipientsSkippedSuppressed: suppressedSkipped.length + extraSkippedSuppressed,
    recipientsSkippedHygiene,
    recipientsFailed,
    nextCursor: halted ? cursor : nextCursor,
    batchPlan,
    compliance: {
      listUnsubscribe: true,
      listUnsubscribePost: true,
      postalAddressFooter: true,
    },
  };
}
