// Resend REST API client for the site Worker. Zero dependencies: uses native
// fetch with AbortSignal.timeout. Logs only HTTP statuses or error names so
// API keys, recipient addresses, rotating Slack invite URLs and response bodies
// never reach logs.

import { SITE_ORIGIN } from "./config";

export const RESEND_API = "https://api.resend.com";
export const RESEND_TIMEOUT_MS = 8000;
export const RESEND_USER_AGENT = "coloradostartups-site/1.0";
export const RESEND_DEFAULT_FROM = "Colorado Startups <forms@email.coloradostartups.org>";
export const RESEND_REPLY_TO = "info@coloradostartups.org";
export const RESEND_FREE_CONTACT_CAP = 950;
export const RESEND_CLAIM_LEASE_MS = 60_000;

export type ResendOutcome = "ok" | "invalid" | "unavailable" | "delivery";

// Maps a Resend HTTP status to what the visitor sees. 400 and 422 mean Resend
// rejected the payload or address. 401, 403 and 404 are configuration problems
// (API key, unverified domain or missing audience id) that a retry cannot fix.
// Everything else (409, 429, 5xx) is worth retrying later.
export function resendStatusOutcome(status: number): ResendOutcome {
  if (status >= 200 && status < 300) return "ok";
  if (status === 400 || status === 422) return "invalid";
  if (status === 401 || status === 403 || status === 404) return "unavailable";
  return "delivery";
}

// Checks that SLACK_INVITE_URL is a valid https:// Slack URL with a non-empty
// path and no whitespace or control characters.
export function isSafeSlackInviteUrl(raw: string | undefined): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\u0000-\u001f\u007f]/.test(trimmed)) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (host !== "slack.com" && !host.endsWith(".slack.com")) return false;
  return parsed.pathname.length > 1;
}

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function resendHeaders(apiKey: string): HeadersInit {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": RESEND_USER_AGENT,
  };
}

export interface ResendContactInput {
  email: string;
  firstName?: string;
  lastName?: string;
}

/**
 * Adds a contact to Resend Global Contacts and assigns it to the segment given
 * by audienceId (RESEND_AUDIENCE_ID holds the Resend Segment ID, formerly
 * Audience ID) with single opt-in (unsubscribed: false). Omits first_name and
 * last_name when not provided so an email-only sign-up never overwrites an
 * existing contact's name.
 */
export async function addResendContact(
  apiKey: string,
  audienceId: string,
  contact: ResendContactInput,
): Promise<ResendOutcome> {
  const body: Record<string, string | boolean | { id: string }[]> = {
    email: contact.email,
    unsubscribed: false,
    segments: [{ id: audienceId }],
  };
  if (contact.firstName) body.first_name = contact.firstName;
  if (contact.lastName) body.last_name = contact.lastName;

  try {
    const res = await fetch(`${RESEND_API}/contacts`, {
      method: "POST",
      headers: resendHeaders(apiKey),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const outcome = resendStatusOutcome(res.status);
    // Status only: Resend error bodies can echo the email address.
    if (outcome !== "ok") console.error(`resend contacts failed: HTTP ${res.status}`);
    return outcome;
  } catch (err) {
    console.error("resend contacts unreachable:", err instanceof Error ? err.name : "error");
    return "delivery";
  }
}

export interface ResendEmailInput {
  from?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}

/** Sends one transactional email via Resend. */
export async function sendResendEmail(apiKey: string, payload: ResendEmailInput): Promise<ResendOutcome> {
  try {
    const res = await fetch(`${RESEND_API}/emails`, {
      method: "POST",
      headers: resendHeaders(apiKey),
      body: JSON.stringify({
        from: payload.from || RESEND_DEFAULT_FROM,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        reply_to: payload.replyTo || RESEND_REPLY_TO,
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const outcome = resendStatusOutcome(res.status);
    // Status only: never log recipient email, invite URL or response body.
    if (outcome !== "ok") console.error(`resend emails failed: HTTP ${res.status}`);
    return outcome;
  } catch (err) {
    console.error("resend emails unreachable:", err instanceof Error ? err.name : "error");
    return "delivery";
  }
}

/** Builds the plain-text and escaped HTML email carrying the rotating Slack invite link. */
export function buildSlackInviteEmail(
  firstName: string,
  inviteUrl: string,
): { subject: string; text: string; html: string } {
  const safeName = firstName.trim() || "there";
  const cocUrl = `${SITE_ORIGIN}/code-of-conduct/`;
  const subject = "Your Colorado Startups Slack invite";
  const text = [
    `Hi ${safeName},`,
    "",
    "Welcome to Colorado Startups. You agreed to our Code of Conduct, Terms of Use and Privacy Policy.",
    "",
    "Use this invite link to join the Slack workspace:",
    inviteUrl,
    "",
    "This invite link rotates periodically. If it has expired, request a fresh link at:",
    `${SITE_ORIGIN}/join/slack/`,
    "",
    `Code of Conduct: ${cocUrl}`,
    `Questions or help: ${RESEND_REPLY_TO}`,
  ].join("\n");

  const htmlName = escapeHtml(safeName);
  const htmlInvite = escapeHtml(inviteUrl);
  const htmlCoc = escapeHtml(cocUrl);
  const htmlJoin = escapeHtml(`${SITE_ORIGIN}/join/slack/`);
  const htmlReply = escapeHtml(RESEND_REPLY_TO);
  const html = [
    `<p>Hi ${htmlName},</p>`,
    `<p>Welcome to Colorado Startups. You agreed to our Code of Conduct, Terms of Use and Privacy Policy.</p>`,
    `<p><a href="${htmlInvite}">Join the Colorado Startups Slack</a></p>`,
    `<p>If the button does not open, paste this link into your browser:<br>${htmlInvite}</p>`,
    `<p>This invite link rotates periodically. If it has expired, request a fresh link at <a href="${htmlJoin}">${htmlJoin}</a>.</p>`,
    `<p>Read the <a href="${htmlCoc}">Code of Conduct</a>. Questions or help: <a href="mailto:${htmlReply}">${htmlReply}</a>.</p>`,
  ].join("\n");

  return { subject, text, html };
}

export interface GuardedResendContactInput {
  memberId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  optedIn: boolean;
  allowVerifiedReoptIn?: boolean;
}

export type GuardedResendSyncStatus = "synced" | "cap_deferred" | "suppressed" | "skipped" | "error" | "failed";

function normalizeContactEmail(email: string): string {
  return email.replace(/[\r\n]+/g, " ").trim().toLowerCase();
}

async function emailSha256Hex(email: string): Promise<string> {
  const normalized = normalizeContactEmail(email);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Syncs a live opted-in community member to Resend Contacts behind the
 * $0 free-tier guard (RESEND_FREE_CONTACT_CAP = 950). Respects the
 * append-only email_suppressions table (unless allowVerifiedReoptIn is true
 * for a verified member explicitly re-opting in), atomically reserves a cap
 * slot in D1 before calling Resend, rolls back only newly reserved slots on
 * failure, preserves existing slots and prior statuses on error, and logs
 * counts or HTTP statuses only (never PII or response bodies).
 */
export async function syncResendContactGuarded(
  db: D1Database,
  env: Pick<Env, "RESEND_API_KEY" | "RESEND_AUDIENCE_ID">,
  input: GuardedResendContactInput,
  now: Date = new Date(),
): Promise<GuardedResendSyncStatus> {
  const nowIso = now.toISOString();
  if (!input.optedIn) {
    return "skipped";
  }

  const normalizedInput = normalizeContactEmail(input.email);
  const emailHash = await emailSha256Hex(normalizedInput);

  if (!input.allowVerifiedReoptIn) {
    const suppressed = await db
      .prepare("SELECT 1 AS hit FROM email_suppressions WHERE email_sha256 = ?")
      .bind(emailHash)
      .first<{ hit: number }>();
    if (suppressed) {
      await db
        .prepare("UPDATE community_members SET resend_sync_status = 'suppressed', updated_at = ? WHERE id = ?")
        .bind(nowIso, input.memberId)
        .run();
      return "suppressed";
    }
  }

  if (!env.RESEND_API_KEY || !env.RESEND_AUDIENCE_ID) {
    return "skipped";
  }

  await db
    .prepare("DELETE FROM resend_contact_slots WHERE status = 'reserving' AND claim_expires_at <= ?")
    .bind(nowIso)
    .run();

  const staleCutoffIso = new Date(now.getTime() - RESEND_CLAIM_LEASE_MS).toISOString();
  const current = await db
    .prepare(
      "SELECT resend_synced, resend_sync_status, resend_claim_expires_at, resend_slot_owner, updated_at FROM community_members WHERE id = ?",
    )
    .bind(input.memberId)
    .first<{
      resend_synced: number;
      resend_sync_status: string;
      resend_claim_expires_at: string | null;
      resend_slot_owner: string | null;
      updated_at: string;
    }>();
  const hasActiveLease =
    current?.resend_sync_status === "reserving" &&
    (current.resend_claim_expires_at !== null
      ? current.resend_claim_expires_at > nowIso
      : current.updated_at > staleCutoffIso);
  if (hasActiveLease) {
    // Another concurrent call holds an active reservation lease for this member.
    // Do not treat it as synced or issue a duplicate Resend request.
    return "cap_deferred";
  }
  const hasSlot = current?.resend_synced === 1;
  const previousStatus = current?.resend_sync_status ?? "synced";
  const claimToken = crypto.randomUUID();
  const leaseExpiresIso = new Date(now.getTime() + RESEND_CLAIM_LEASE_MS).toISOString();
  let heldClaimToken: string | null = null;
  let ownsNewSlot = false;

  const tryReserveFreshSlot = async (requireOptIn: boolean): Promise<GuardedResendSyncStatus | "reserved"> => {
    const reserve = requireOptIn
      ? await db
          .prepare(
            `UPDATE community_members
             SET resend_synced = 1,
                 resend_sync_status = 'reserving',
                 resend_claim_token = ?,
                 resend_claim_expires_at = ?,
                 resend_slot_owner = ?,
                 updated_at = ?
             WHERE id = ?
               AND resend_synced = 0
               AND LOWER(TRIM(email)) = ?
               AND ((SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots WHERE email_sha256 != ?)) < ?
               AND EXISTS (
                 SELECT 1 FROM member_preferences
                 WHERE member_id = ? AND newsletter_opt_in = 1
               )`,
          )
          .bind(
            claimToken,
            leaseExpiresIso,
            claimToken,
            nowIso,
            input.memberId,
            normalizedInput,
            emailHash,
            RESEND_FREE_CONTACT_CAP,
            input.memberId,
          )
          .run()
      : await db
          .prepare(
            `UPDATE community_members
             SET resend_synced = 1,
                 resend_sync_status = 'reserving',
                 resend_claim_token = ?,
                 resend_claim_expires_at = ?,
                 resend_slot_owner = ?,
                 updated_at = ?
             WHERE id = ?
               AND resend_synced = 0
               AND LOWER(TRIM(email)) = ?
               AND ((SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots WHERE email_sha256 != ?)) < ?`,
          )
          .bind(
            claimToken,
            leaseExpiresIso,
            claimToken,
            nowIso,
            input.memberId,
            normalizedInput,
            emailHash,
            RESEND_FREE_CONTACT_CAP,
          )
          .run();

    if ((reserve.meta.changes ?? 0) === 0) {
      const recheck = await db
        .prepare(
          `SELECT m.email, m.resend_synced, m.resend_sync_status, mp.newsletter_opt_in
           FROM community_members m
           LEFT JOIN member_preferences mp ON mp.member_id = m.id
           WHERE m.id = ?`,
        )
        .bind(input.memberId)
        .first<{ email: string; resend_synced: number; resend_sync_status: string; newsletter_opt_in: number | null }>();
      if (
        !recheck ||
        normalizeContactEmail(recheck.email) !== normalizedInput ||
        (requireOptIn && recheck.newsletter_opt_in !== 1)
      ) {
        return "suppressed";
      }
      if (recheck.resend_synced === 1) {
        return recheck.resend_sync_status === "synced" ? "synced" : "cap_deferred";
      }
      await db
        .prepare(
          "UPDATE community_members SET resend_sync_status = 'cap_deferred', updated_at = ? WHERE id = ? AND LOWER(TRIM(email)) = ? AND resend_synced = 0",
        )
        .bind(nowIso, input.memberId, normalizedInput)
        .run();
      const countRow = await db
        .prepare(
          "SELECT (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
        )
        .first<{ n: number }>();
      const syncedCount = countRow?.n ?? RESEND_FREE_CONTACT_CAP;
      // Count-only notice: never log email or member identifier.
      console.warn(`resend contact sync deferred at free cap: synced=${syncedCount} cap=${RESEND_FREE_CONTACT_CAP}`);
      return "cap_deferred";
    }
    heldClaimToken = claimToken;
    ownsNewSlot = true;
    return "reserved";
  };

  const handleClaimMiss = async (requireOptIn: boolean): Promise<GuardedResendSyncStatus | "reserved"> => {
    const after = await db
      .prepare(
        `SELECT m.email, m.resend_synced, m.resend_sync_status, mp.newsletter_opt_in
         FROM community_members m
         LEFT JOIN member_preferences mp ON mp.member_id = m.id
         WHERE m.id = ?`,
      )
      .bind(input.memberId)
      .first<{ email: string; resend_synced: number; resend_sync_status: string; newsletter_opt_in: number | null }>();
    if (!after || normalizeContactEmail(after.email) !== normalizedInput) {
      return "suppressed";
    }
    if (after.resend_sync_status === "synced") return "synced";
    if (after.resend_sync_status === "reserving") return "cap_deferred";
    if (
      after.resend_synced === 0 &&
      (requireOptIn ? after.newsletter_opt_in === 1 : after.newsletter_opt_in !== 0)
    ) {
      return await tryReserveFreshSlot(requireOptIn);
    }
    return "suppressed";
  };

  if (!hasSlot) {
    const reserved = await tryReserveFreshSlot(false);
    if (reserved !== "reserved") return reserved;
  } else if (previousStatus === "reserving") {
    const reclaim = await db
      .prepare(
        `UPDATE community_members
         SET resend_sync_status = 'reserving',
             resend_claim_token = ?,
             resend_claim_expires_at = ?,
             resend_slot_owner = NULL,
             updated_at = ?
         WHERE id = ?
           AND resend_synced = 1
           AND resend_sync_status = 'reserving'
           AND (
             (resend_claim_expires_at IS NOT NULL AND resend_claim_expires_at <= ?)
             OR (resend_claim_expires_at IS NULL AND updated_at <= ?)
           )
           AND LOWER(TRIM(email)) = ?
           AND NOT EXISTS (
             SELECT 1 FROM member_preferences
             WHERE member_id = ? AND newsletter_opt_in = 0
           )`,
      )
      .bind(
        claimToken,
        leaseExpiresIso,
        nowIso,
        input.memberId,
        nowIso,
        staleCutoffIso,
        normalizedInput,
        input.memberId,
      )
      .run();
    if ((reclaim.meta.changes ?? 0) === 0) {
      const recovered = await handleClaimMiss(false);
      if (recovered !== "reserved") return recovered;
    } else {
      heldClaimToken = claimToken;
      ownsNewSlot = false;
    }
  } else if (input.allowVerifiedReoptIn && previousStatus === "suppressed") {
    const claim = await db
      .prepare(
        `UPDATE community_members
         SET resend_sync_status = 'reserving',
             resend_claim_token = ?,
             resend_claim_expires_at = ?,
             resend_slot_owner = NULL,
             updated_at = ?
         WHERE id = ?
           AND resend_synced = 1
           AND resend_sync_status = 'suppressed'
           AND LOWER(TRIM(email)) = ?
           AND EXISTS (
             SELECT 1 FROM member_preferences
             WHERE member_id = ? AND newsletter_opt_in = 1
           )`,
      )
      .bind(claimToken, leaseExpiresIso, nowIso, input.memberId, normalizedInput, input.memberId)
      .run();
    if ((claim.meta.changes ?? 0) === 0) {
      const recovered = await handleClaimMiss(true);
      if (recovered !== "reserved") return recovered;
    } else {
      heldClaimToken = claimToken;
      ownsNewSlot = false;
    }
  } else if (previousStatus === "error" || previousStatus === "failed" || previousStatus === "pending") {
    const claim = await db
      .prepare(
        `UPDATE community_members
         SET resend_sync_status = 'reserving',
             resend_claim_token = ?,
             resend_claim_expires_at = ?,
             resend_slot_owner = NULL,
             updated_at = ?
         WHERE id = ?
           AND resend_synced = 1
           AND resend_sync_status = ?
           AND LOWER(TRIM(email)) = ?
           AND NOT EXISTS (
             SELECT 1 FROM member_preferences
             WHERE member_id = ? AND newsletter_opt_in = 0
           )`,
      )
      .bind(claimToken, leaseExpiresIso, nowIso, input.memberId, previousStatus, normalizedInput, input.memberId)
      .run();
    if ((claim.meta.changes ?? 0) === 0) {
      const recovered = await handleClaimMiss(false);
      if (recovered !== "reserved") return recovered;
    } else {
      heldClaimToken = claimToken;
      ownsNewSlot = false;
    }
  }

  const body: Record<string, string | boolean | { id: string }[]> = {
    email: normalizedInput,
    unsubscribed: false,
    segments: [{ id: env.RESEND_AUDIENCE_ID }],
  };
  if (input.firstName) body.first_name = input.firstName;
  if (input.lastName) body.last_name = input.lastName;

  const handleFailure = async (definitiveCreationFailure: boolean): Promise<GuardedResendSyncStatus> => {
    if (ownsNewSlot && heldClaimToken) {
      const rollback = await db
        .prepare(
          `UPDATE community_members
           SET resend_synced = 0,
               resend_sync_status = 'failed',
               resend_claim_token = NULL,
               resend_claim_expires_at = NULL,
               resend_slot_owner = NULL,
               updated_at = ?
           WHERE id = ?
             AND LOWER(TRIM(email)) = ?
             AND resend_sync_status = 'reserving'
             AND resend_claim_token = ?
             AND resend_slot_owner = ?`,
        )
        .bind(nowIso, input.memberId, normalizedInput, heldClaimToken, heldClaimToken)
        .run();
      if ((rollback.meta.changes ?? 0) === 0 && definitiveCreationFailure) {
        // Release the unconfirmed slot if this attempt still owns it, while
        // preserving any newer status (such as 'suppressed' from a concurrent opt-out).
        await db
          .prepare(
            `UPDATE community_members
             SET resend_synced = 0,
                 resend_slot_owner = NULL,
                 resend_claim_token = CASE WHEN resend_claim_token = ? THEN NULL ELSE resend_claim_token END,
                 resend_claim_expires_at = CASE WHEN resend_claim_token = ? THEN NULL ELSE resend_claim_expires_at END,
                 updated_at = ?
             WHERE id = ?
               AND LOWER(TRIM(email)) = ?
               AND resend_slot_owner = ?`,
          )
          .bind(heldClaimToken, heldClaimToken, nowIso, input.memberId, normalizedInput, heldClaimToken)
          .run();
      }
      return "failed";
    }
    if (heldClaimToken) {
      await db
        .prepare(
          `UPDATE community_members
           SET resend_synced = 1,
               resend_sync_status = 'error',
               resend_claim_token = NULL,
               resend_claim_expires_at = NULL,
               updated_at = ?
           WHERE id = ?
             AND LOWER(TRIM(email)) = ?
             AND resend_sync_status = 'reserving'
             AND resend_claim_token = ?`,
        )
        .bind(nowIso, input.memberId, normalizedInput, heldClaimToken)
        .run();
      return "error";
    }
    // Preserve already-allocated slot; keep 'synced' on refresh errors, else mark 'error' for retry.
    const nextStatus = previousStatus === "synced" ? "synced" : "error";
    await db
      .prepare(
        "UPDATE community_members SET resend_synced = 1, resend_sync_status = ?, updated_at = ? WHERE id = ? AND LOWER(TRIM(email)) = ? AND resend_sync_status != 'suppressed'",
      )
      .bind(nextStatus, nowIso, input.memberId, normalizedInput)
      .run();
    return "error";
  };

  try {
    const res = await fetch(`${RESEND_API}/contacts`, {
      method: "POST",
      headers: resendHeaders(env.RESEND_API_KEY),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const outcome = resendStatusOutcome(res.status);
    if (outcome !== "ok") {
      // Status only: Resend error bodies can echo the email address.
      console.error(`resend contacts failed: HTTP ${res.status}`);
      return await handleFailure(outcome === "invalid" || outcome === "unavailable");
    }
    let contactId: string | null = null;
    try {
      const data = (await res.json()) as { id?: unknown };
      if (typeof data?.id === "string" && data.id.length > 0 && data.id.length <= 128) {
        contactId = data.id;
      }
    } catch {
      contactId = null;
    }

    // Re-check latest member email, preference, and suppression state after the
    // provider call returns so a concurrent opt-out, email change, or account
    // delete never leaves the just-created contact subscribed.
    const latest = await db
      .prepare(
        `SELECT m.email, m.resend_sync_status, mp.newsletter_opt_in
         FROM community_members m
         LEFT JOIN member_preferences mp ON mp.member_id = m.id
         WHERE m.id = ?`,
      )
      .bind(input.memberId)
      .first<{
        email: string;
        resend_sync_status: string;
        newsletter_opt_in: number | null;
      }>();
    const latestSuppressed = !input.allowVerifiedReoptIn
      ? Boolean(
          await db
            .prepare("SELECT 1 AS hit FROM email_suppressions WHERE email_sha256 = ?")
            .bind(await emailSha256Hex(input.email))
            .first<{ hit: number }>(),
        )
      : false;

    const removeStaleContact = async (): Promise<void> => {
      const delOut = await deleteResendEmail(env, input.email);
      if (delOut === "ok") {
        await db.prepare("DELETE FROM resend_contact_slots WHERE email_sha256 = ?").bind(emailHash).run();
      } else if (delOut !== "skipped") {
        await unsubscribeResendEmail(env, input.email);
      }
    };

    const compensateUnsubscribe = async (): Promise<GuardedResendSyncStatus> => {
      const comp = await unsubscribeResendEmail(env, input.email);
      const nextStatus = comp === "ok" ? "suppressed" : "error";
      const claimGuard = heldClaimToken ?? "";
      const update = await db
        .prepare(
          `UPDATE community_members
           SET resend_synced = 1,
               resend_sync_status = ?,
               resend_claim_token = CASE WHEN resend_claim_token = ? THEN NULL ELSE resend_claim_token END,
               resend_claim_expires_at = CASE WHEN resend_claim_token = ? THEN NULL ELSE resend_claim_expires_at END,
               resend_slot_owner = NULL,
               updated_at = ?
           WHERE id = ?
             AND LOWER(TRIM(email)) = ?
             AND (resend_claim_token IS NULL OR resend_claim_token = ?)
             AND resend_sync_status != 'synced'`,
        )
        .bind(nextStatus, claimGuard, claimGuard, nowIso, input.memberId, normalizedInput, claimGuard)
        .run();
      if ((update.meta.changes ?? 0) === 0) {
        return "cap_deferred";
      }
      await db.prepare("DELETE FROM resend_contact_slots WHERE email_sha256 = ?").bind(emailHash).run();
      return nextStatus;
    };

    if (!latest || normalizeContactEmail(latest.email) !== normalizedInput) {
      await removeStaleContact();
      return "suppressed";
    }

    if (latest.newsletter_opt_in === 0 || latest.resend_sync_status === "suppressed" || latestSuppressed) {
      return await compensateUnsubscribe();
    }

    const finalUpdate = heldClaimToken
      ? await db
          .prepare(
            `UPDATE community_members
             SET resend_synced = 1,
                 resend_sync_status = 'synced',
                 resend_synced_at = ?,
                 resend_contact_id = COALESCE(?, resend_contact_id),
                 resend_claim_token = NULL,
                 resend_claim_expires_at = NULL,
                 resend_slot_owner = NULL,
                 updated_at = ?
             WHERE id = ?
               AND LOWER(TRIM(email)) = ?
               AND resend_sync_status = 'reserving'
               AND resend_claim_token = ?`,
          )
          .bind(nowIso, contactId, nowIso, input.memberId, normalizedInput, heldClaimToken)
          .run()
      : await db
          .prepare(
            `UPDATE community_members
             SET resend_synced = 1,
                 resend_sync_status = 'synced',
                 resend_synced_at = ?,
                 resend_contact_id = COALESCE(?, resend_contact_id),
                 resend_slot_owner = NULL,
                 updated_at = ?
             WHERE id = ? AND LOWER(TRIM(email)) = ? AND resend_sync_status != 'suppressed'`,
          )
          .bind(nowIso, contactId, nowIso, input.memberId, normalizedInput)
          .run();

    if ((finalUpdate.meta.changes ?? 0) === 0) {
      const afterMiss = await db
        .prepare(
          `SELECT m.email, m.resend_sync_status, mp.newsletter_opt_in
           FROM community_members m
           LEFT JOIN member_preferences mp ON mp.member_id = m.id
           WHERE m.id = ?`,
        )
        .bind(input.memberId)
        .first<{ email: string; resend_sync_status: string; newsletter_opt_in: number | null }>();
      if (!afterMiss || normalizeContactEmail(afterMiss.email) !== normalizedInput) {
        await removeStaleContact();
        return "suppressed";
      }
      if (afterMiss.resend_sync_status === "suppressed" || afterMiss.newsletter_opt_in === 0) {
        return await compensateUnsubscribe();
      }
      if (afterMiss.resend_sync_status === "synced") {
        return "synced";
      }
      // Another active attempt reclaimed an expired lease while still opted in.
      if (heldClaimToken) {
        await db
          .prepare(
            "UPDATE community_members SET resend_slot_owner = NULL, updated_at = ? WHERE id = ? AND LOWER(TRIM(email)) = ? AND resend_slot_owner = ?",
          )
          .bind(nowIso, input.memberId, normalizedInput, heldClaimToken)
          .run();
      }
      return "cap_deferred";
    }
    await db.prepare("DELETE FROM resend_contact_slots WHERE email_sha256 = ?").bind(emailHash).run();
    return "synced";
  } catch (err) {
    console.error("resend contacts unreachable:", err instanceof Error ? err.name : "error");
    return await handleFailure(false);
  }
}

export interface GuardedLegacyResendContactInput {
  email: string;
  firstName?: string;
  lastName?: string;
}

export interface LegacyResendContactResult {
  status: "synced" | "suppressed" | "in_progress" | "cap_deferred" | "skipped" | "failed";
  outcome: ResendOutcome | null;
}

/**
 * Syncs a legacy onboarding newsletter opt-in (/api/join, /api/subscribe,
 * /api/waitlist) behind the append-only email_suppressions ledger and the
 * shared D1 950-contact $0 free-tier cap without storing standalone raw email
 * addresses in D1 (website#543). Uses the PII-free hash-only
 * resend_contact_slots table so legacy slots share capacity with
 * community_members while preserving privacy and Founders Guild boundaries.
 */
export async function syncLegacyResendContactGuarded(
  db: D1Database,
  env: Pick<Env, "RESEND_API_KEY" | "RESEND_AUDIENCE_ID">,
  input: GuardedLegacyResendContactInput,
  now: Date = new Date(),
): Promise<LegacyResendContactResult> {
  if (!env.RESEND_API_KEY || !env.RESEND_AUDIENCE_ID) {
    return { status: "skipped", outcome: null };
  }
  const apiKey = env.RESEND_API_KEY;
  const audienceId = env.RESEND_AUDIENCE_ID;

  const normalized = normalizeContactEmail(input.email);
  const emailHash = await emailSha256Hex(normalized);
  const nowIso = now.toISOString();
  const leaseExpiresIso = new Date(now.getTime() + RESEND_CLAIM_LEASE_MS).toISOString();

  await db
    .prepare("DELETE FROM resend_contact_slots WHERE status = 'reserving' AND claim_expires_at <= ?")
    .bind(nowIso)
    .run();

  // Check global cap FIRST (before per-email suppression or existing-slot checks)
  // so /api/subscribe never reveals whether an address is suppressed or already
  // subscribed when the free-tier cap is exhausted.
  const capRow = await db
    .prepare(
      "SELECT (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
    )
    .first<{ n: number }>();
  const currentTotal = capRow?.n ?? 0;
  if (currentTotal >= RESEND_FREE_CONTACT_CAP) {
    console.warn(`resend contact sync deferred at free cap: synced=${currentTotal} cap=${RESEND_FREE_CONTACT_CAP}`);
    return { status: "cap_deferred", outcome: null };
  }

  const isSuppressed = async (): Promise<boolean> =>
    Boolean(
      await db
        .prepare("SELECT 1 AS hit FROM email_suppressions WHERE email_sha256 = ?")
        .bind(emailHash)
        .first<{ hit: number }>(),
    );

  if (await isSuppressed()) {
    return { status: "suppressed", outcome: null };
  }

  const refreshSyncedMember = async (): Promise<LegacyResendContactResult> => {
    const outcome = await addResendContact(apiKey, audienceId, {
      email: normalized,
      firstName: input.firstName,
      lastName: input.lastName,
    });
    if (outcome !== "ok") {
      return { status: "failed", outcome };
    }
    const latestMember = await db
      .prepare(
        `SELECT m.resend_sync_status, mp.newsletter_opt_in
         FROM community_members m
         LEFT JOIN member_preferences mp ON mp.member_id = m.id
         WHERE LOWER(TRIM(m.email)) = ?`,
      )
      .bind(normalized)
      .first<{ resend_sync_status: string; newsletter_opt_in: number | null }>();
    if (
      (await isSuppressed()) ||
      latestMember?.resend_sync_status === "suppressed" ||
      latestMember?.newsletter_opt_in === 0
    ) {
      const unsub = await unsubscribeResendEmail(env, normalized);
      if (unsub !== "ok" && unsub !== "skipped") {
        await db
          .prepare(
            `UPDATE community_members
             SET resend_sync_status = 'error', updated_at = ?
             WHERE LOWER(TRIM(email)) = ? AND resend_sync_status != 'synced'`,
          )
          .bind(nowIso, normalized)
          .run();
      }
      return { status: "suppressed", outcome: null };
    }
    return { status: "synced", outcome: "ok" };
  };

  const member = await db
    .prepare(
      `SELECT m.resend_synced, m.resend_sync_status, mp.newsletter_opt_in
       FROM community_members m
       LEFT JOIN member_preferences mp ON mp.member_id = m.id
       WHERE LOWER(TRIM(m.email)) = ?`,
    )
    .bind(normalized)
    .first<{ resend_synced: number; resend_sync_status: string; newsletter_opt_in: number | null }>();
  if (member) {
    if (member.resend_sync_status === "suppressed") {
      return { status: "suppressed", outcome: null };
    }
    if (member.resend_synced === 1) {
      if (member.newsletter_opt_in === 0) {
        return { status: "suppressed", outcome: null };
      }
      if (member.resend_sync_status === "reserving") {
        return { status: "in_progress", outcome: null };
      }
      return await refreshSyncedMember();
    }
  }

  const refreshExistingSlot = async (): Promise<LegacyResendContactResult> => {
    const outcome = await addResendContact(apiKey, audienceId, {
      email: normalized,
      firstName: input.firstName,
      lastName: input.lastName,
    });
    if (outcome !== "ok") {
      return { status: "failed", outcome };
    }
    if (await isSuppressed()) {
      const delOut = await deleteResendEmail(env, normalized);
      if (delOut === "ok" || delOut === "skipped") {
        await db.prepare("DELETE FROM resend_contact_slots WHERE email_sha256 = ?").bind(emailHash).run();
      } else {
        await unsubscribeResendEmail(env, normalized);
      }
      return { status: "suppressed", outcome: null };
    }
    await db
      .prepare("UPDATE resend_contact_slots SET updated_at = ? WHERE email_sha256 = ?")
      .bind(nowIso, emailHash)
      .run();
    return { status: "synced", outcome: "ok" };
  };

  const existingSlot = await db
    .prepare("SELECT status FROM resend_contact_slots WHERE email_sha256 = ?")
    .bind(emailHash)
    .first<{ status: string }>();
  if (existingSlot) {
    if (existingSlot.status === "reserving") {
      return { status: "in_progress", outcome: null };
    }
    return await refreshExistingSlot();
  }

  const claimToken = crypto.randomUUID();
  const reserve = await db
    .prepare(
      `INSERT INTO resend_contact_slots
         (email_sha256, status, claim_token, claim_expires_at, created_at, updated_at)
       SELECT ?, 'reserving', ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM resend_contact_slots WHERE email_sha256 = ?
       )
         AND NOT EXISTS (
           SELECT 1 FROM email_suppressions WHERE email_sha256 = ?
         )
         AND NOT EXISTS (
           SELECT 1 FROM community_members WHERE LOWER(TRIM(email)) = ? AND resend_synced = 1
         )
         AND (
           (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) +
           (SELECT COUNT(*) FROM resend_contact_slots)
         ) < ?`,
    )
    .bind(
      emailHash,
      claimToken,
      leaseExpiresIso,
      nowIso,
      nowIso,
      emailHash,
      emailHash,
      normalized,
      RESEND_FREE_CONTACT_CAP,
    )
    .run();

  if ((reserve.meta.changes ?? 0) === 0) {
    if (await isSuppressed()) {
      return { status: "suppressed", outcome: null };
    }
    const recheckSlot = await db
      .prepare("SELECT status FROM resend_contact_slots WHERE email_sha256 = ?")
      .bind(emailHash)
      .first<{ status: string }>();
    if (recheckSlot) {
      if (recheckSlot.status === "reserving") {
        return { status: "in_progress", outcome: null };
      }
      return await refreshExistingSlot();
    }
    const recheckMember = await db
      .prepare(
        `SELECT m.resend_synced, m.resend_sync_status, mp.newsletter_opt_in
         FROM community_members m
         LEFT JOIN member_preferences mp ON mp.member_id = m.id
         WHERE LOWER(TRIM(m.email)) = ?`,
      )
      .bind(normalized)
      .first<{ resend_synced: number; resend_sync_status: string; newsletter_opt_in: number | null }>();
    if (recheckMember?.resend_sync_status === "suppressed") {
      return { status: "suppressed", outcome: null };
    }
    if (recheckMember?.resend_synced === 1) {
      if (recheckMember.newsletter_opt_in === 0) {
        return { status: "suppressed", outcome: null };
      }
      if (recheckMember.resend_sync_status === "reserving") {
        return { status: "in_progress", outcome: null };
      }
      return await refreshSyncedMember();
    }
    const countRow = await db
      .prepare(
        "SELECT (SELECT COUNT(*) FROM community_members WHERE resend_synced = 1) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
      )
      .first<{ n: number }>();
    const syncedCount = countRow?.n ?? RESEND_FREE_CONTACT_CAP;
    console.warn(`resend contact sync deferred at free cap: synced=${syncedCount} cap=${RESEND_FREE_CONTACT_CAP}`);
    return { status: "cap_deferred", outcome: null };
  }

  const outcome = await addResendContact(apiKey, audienceId, {
    email: normalized,
    firstName: input.firstName,
    lastName: input.lastName,
  });
  if (outcome !== "ok") {
    await db
      .prepare("DELETE FROM resend_contact_slots WHERE email_sha256 = ? AND status = 'reserving' AND claim_token = ?")
      .bind(emailHash, claimToken)
      .run();
    return { status: "failed", outcome };
  }

  if (await isSuppressed()) {
    const delOut = await deleteResendEmail(env, normalized);
    if (delOut === "ok" || delOut === "skipped") {
      await db
        .prepare("DELETE FROM resend_contact_slots WHERE email_sha256 = ? AND status = 'reserving' AND claim_token = ?")
        .bind(emailHash, claimToken)
        .run();
    } else {
      await unsubscribeResendEmail(env, normalized);
      await db
        .prepare(
          "UPDATE resend_contact_slots SET status = 'synced', claim_token = NULL, claim_expires_at = NULL, updated_at = ? WHERE email_sha256 = ? AND status = 'reserving' AND claim_token = ?",
        )
        .bind(nowIso, emailHash, claimToken)
        .run();
    }
    return { status: "suppressed", outcome: null };
  }

  await db
    .prepare(
      "UPDATE resend_contact_slots SET status = 'synced', claim_token = NULL, claim_expires_at = NULL, updated_at = ? WHERE email_sha256 = ? AND status = 'reserving' AND claim_token = ?",
    )
    .bind(nowIso, emailHash, claimToken)
    .run();
  return { status: "synced", outcome: "ok" };
}

/**
 * Unsubscribes an email address in Resend Global Contacts without modifying D1.
 * Treats HTTP 404 as idempotent success. Logs only HTTP status or error name
 * (no PII).
 */
export async function unsubscribeResendEmail(
  env: Pick<Env, "RESEND_API_KEY">,
  email: string,
): Promise<ResendOutcome | "skipped"> {
  if (!env.RESEND_API_KEY) {
    return "skipped";
  }

  const target = normalizeContactEmail(email);

  try {
    const res = await fetch(`${RESEND_API}/contacts/${encodeURIComponent(target)}`, {
      method: "PATCH",
      headers: resendHeaders(env.RESEND_API_KEY),
      body: JSON.stringify({ unsubscribed: true }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    if (res.status === 404) {
      return "ok";
    }
    const outcome = resendStatusOutcome(res.status);
    if (outcome !== "ok") {
      // Status only: never log email, contact ID, or response body.
      console.error(`resend contact unsubscribe failed: HTTP ${res.status}`);
      return outcome;
    }
    return "ok";
  } catch (err) {
    console.error("resend contact unsubscribe unreachable:", err instanceof Error ? err.name : "error");
    return "delivery";
  }
}

/**
 * Deletes an email address from Resend Global Contacts without modifying D1.
 * Treats HTTP 404 as idempotent success. Logs only HTTP status or error name
 * (no PII).
 */
export async function deleteResendEmail(
  env: Pick<Env, "RESEND_API_KEY">,
  email: string,
): Promise<ResendOutcome | "skipped"> {
  if (!env.RESEND_API_KEY) {
    return "skipped";
  }

  const target = normalizeContactEmail(email);

  try {
    const res = await fetch(`${RESEND_API}/contacts/${encodeURIComponent(target)}`, {
      method: "DELETE",
      headers: resendHeaders(env.RESEND_API_KEY),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    if (res.status === 404) {
      return "ok";
    }
    if (res.status >= 200 && res.status < 300) {
      const text = await res.text();
      if (text.trim().length > 0) {
        try {
          const parsed = JSON.parse(text) as { deleted?: unknown };
          if (parsed && typeof parsed === "object" && "deleted" in parsed && parsed.deleted !== true) {
            console.error("resend contact delete unconfirmed: deleted!=true");
            return "delivery";
          }
        } catch {
          // Non-JSON 2xx body fails closed so proxy error pages cannot drop capacity.
          console.error("resend contact delete unconfirmed: invalid-json");
          return "delivery";
        }
      }
      return "ok";
    }
    const outcome = resendStatusOutcome(res.status);
    if (outcome !== "ok") {
      // Status only: never log email, contact ID, or response body.
      console.error(`resend contact delete failed: HTTP ${res.status}`);
      return outcome;
    }
    return "ok";
  } catch (err) {
    console.error("resend contact delete unreachable:", err instanceof Error ? err.name : "error");
    return "delivery";
  }
}

/**
 * Unsubscribes a community member in Resend Global Contacts by normalized
 * current email (never a potentially stale resend_contact_id after an email
 * change). Treats HTTP 404 as idempotent success. Persists 'suppressed' on
 * success or 'error' on failure for retry reconciliation. Logs only HTTP
 * status or error name (no PII).
 */
export async function unsubscribeResendContact(
  db: D1Database,
  env: Pick<Env, "RESEND_API_KEY">,
  input: { memberId: string; email: string },
  now: Date = new Date(),
): Promise<ResendOutcome | "skipped"> {
  if (!env.RESEND_API_KEY) {
    return "skipped";
  }

  const nowIso = now.toISOString();
  const normalizedInput = normalizeContactEmail(input.email);
  const markStatus = async (status: "suppressed" | "error") => {
    await db
      .prepare("UPDATE community_members SET resend_sync_status = ?, resend_claim_token = NULL, resend_claim_expires_at = NULL, updated_at = ? WHERE id = ? AND LOWER(TRIM(email)) = ?")
      .bind(status, nowIso, input.memberId, normalizedInput)
      .run();
  };

  try {
    const outcome = await unsubscribeResendEmail(env, input.email);
    await markStatus(outcome === "ok" ? "suppressed" : "error");
    return outcome;
  } catch (err) {
    console.error("resend contact unsubscribe status update failed:", err instanceof Error ? err.name : "error");
    await markStatus("error");
    return "delivery";
  }
}

/**
 * Retries up to 20 verified members whose Resend sync failed ('error' or
 * 'failed'), applying each member's latest newsletter_opt_in state. Deliberately
 * skips 'cap_deferred' rows so free-tier caps are never retried as errors.
 * Returns counts only (zero PII).
 */
export async function reconcilePendingResendPreferences(
  db: D1Database,
  env: Pick<Env, "RESEND_API_KEY" | "RESEND_AUDIENCE_ID">,
  now: Date = new Date(),
): Promise<{ synced: number; unsubscribed: number; deferred: number; failed: number }> {
  const counts = { synced: 0, unsubscribed: 0, deferred: 0, failed: 0 };
  if (!env.RESEND_API_KEY) {
    return counts;
  }

  const nowIso = now.toISOString();
  await db
    .prepare("DELETE FROM resend_contact_slots WHERE status = 'reserving' AND claim_expires_at <= ?")
    .bind(nowIso)
    .run();
  const staleCutoffIso = new Date(now.getTime() - RESEND_CLAIM_LEASE_MS).toISOString();
  const pending = await db
    .prepare(
      `SELECT m.id, m.email, mp.newsletter_opt_in
       FROM community_members m
       JOIN member_preferences mp ON mp.member_id = m.id
       WHERE m.email_verified_at IS NOT NULL
         AND (
           m.resend_sync_status IN ('error', 'failed')
           OR (
             m.resend_sync_status = 'reserving'
             AND (
               (m.resend_claim_expires_at IS NOT NULL AND m.resend_claim_expires_at <= ?)
               OR (m.resend_claim_expires_at IS NULL AND m.updated_at <= ?)
             )
           )
         )
       ORDER BY m.updated_at ASC
       LIMIT 20`,
    )
    .bind(nowIso, staleCutoffIso)
    .all<{ id: string; email: string; newsletter_opt_in: number }>();

  for (const row of pending.results ?? []) {
    if (row.newsletter_opt_in === 0) {
      const outcome = await unsubscribeResendContact(db, env, { memberId: row.id, email: row.email }, now);
      if (outcome === "ok") counts.unsubscribed += 1;
      else counts.failed += 1;
    } else if (row.newsletter_opt_in === 1 && env.RESEND_AUDIENCE_ID) {
      const status = await syncResendContactGuarded(
        db,
        env,
        { memberId: row.id, email: row.email, optedIn: true, allowVerifiedReoptIn: true },
        now,
      );
      if (status === "synced") counts.synced += 1;
      else if (status === "cap_deferred") counts.deferred += 1;
      else counts.failed += 1;
    }
  }

  return counts;
}

/** Builds an escaped plain-text and HTML email verification message. */
export function buildVerifyEmail(
  verifyUrl: string,
  displayName?: string,
): { subject: string; text: string; html: string } {
  const safeName = (displayName ?? "").trim() || "there";
  const subject = "Verify your Colorado Startups email";
  const text = [
    `Hi ${safeName},`,
    "",
    "Please verify your email address for your Colorado Startups account:",
    verifyUrl,
    "",
    "This link expires in 1 hour. If you did not create an account, you can ignore this email.",
    "",
    `Questions or help: ${RESEND_REPLY_TO}`,
  ].join("\n");
  const htmlName = escapeHtml(safeName);
  const htmlUrl = escapeHtml(verifyUrl);
  const htmlReply = escapeHtml(RESEND_REPLY_TO);
  const html = [
    `<p>Hi ${htmlName},</p>`,
    `<p>Please verify your email address for your Colorado Startups account:</p>`,
    `<p><a href="${htmlUrl}">Verify my email</a></p>`,
    `<p>If the button does not open, paste this link into your browser:<br>${htmlUrl}</p>`,
    `<p>This link expires in 1 hour. If you did not create an account, you can ignore this email.</p>`,
    `<p>Questions or help: <a href="mailto:${htmlReply}">${htmlReply}</a>.</p>`,
  ].join("\n");
  return { subject, text, html };
}

/** Builds an escaped plain-text and HTML magic sign-in email. */
export function buildMagicLoginEmail(
  loginUrl: string,
  displayName?: string,
): { subject: string; text: string; html: string } {
  const safeName = (displayName ?? "").trim() || "there";
  const subject = "Your Colorado Startups sign-in link";
  const text = [
    `Hi ${safeName},`,
    "",
    "Use this one-time link to sign in to your Colorado Startups account:",
    loginUrl,
    "",
    "This link expires in 1 hour. If you did not request it, you can ignore this email.",
    "",
    `Questions or help: ${RESEND_REPLY_TO}`,
  ].join("\n");
  const htmlName = escapeHtml(safeName);
  const htmlUrl = escapeHtml(loginUrl);
  const htmlReply = escapeHtml(RESEND_REPLY_TO);
  const html = [
    `<p>Hi ${htmlName},</p>`,
    `<p>Use this one-time link to sign in to your Colorado Startups account:</p>`,
    `<p><a href="${htmlUrl}">Sign in to Colorado Startups</a></p>`,
    `<p>If the button does not open, paste this link into your browser:<br>${htmlUrl}</p>`,
    `<p>This link expires in 1 hour. If you did not request it, you can ignore this email.</p>`,
    `<p>Questions or help: <a href="mailto:${htmlReply}">${htmlReply}</a>.</p>`,
  ].join("\n");
  return { subject, text, html };
}

/** Builds an escaped plain-text and HTML password reset email. */
export function buildPasswordResetEmail(
  resetUrl: string,
  displayName?: string,
): { subject: string; text: string; html: string } {
  const safeName = (displayName ?? "").trim() || "there";
  const subject = "Reset your Colorado Startups password";
  const text = [
    `Hi ${safeName},`,
    "",
    "Use this one-time link to reset your Colorado Startups password:",
    resetUrl,
    "",
    "This link expires in 1 hour. Resetting your password signs out all existing sessions.",
    "If you did not request a password reset, you can ignore this email.",
    "",
    `Questions or help: ${RESEND_REPLY_TO}`,
  ].join("\n");
  const htmlName = escapeHtml(safeName);
  const htmlUrl = escapeHtml(resetUrl);
  const htmlReply = escapeHtml(RESEND_REPLY_TO);
  const html = [
    `<p>Hi ${htmlName},</p>`,
    `<p>Use this one-time link to reset your Colorado Startups password:</p>`,
    `<p><a href="${htmlUrl}">Reset my password</a></p>`,
    `<p>If the button does not open, paste this link into your browser:<br>${htmlUrl}</p>`,
    `<p>This link expires in 1 hour. Resetting your password signs out all existing sessions.</p>`,
    `<p>If you did not request a password reset, you can ignore this email.</p>`,
    `<p>Questions or help: <a href="mailto:${htmlReply}">${htmlReply}</a>.</p>`,
  ].join("\n");
  return { subject, text, html };
}

/**
 * Syncs a newly verified member's saved newsletter opt-in to Resend Contacts
 * when resend_sync_status is not yet 'synced' and the email hash is not in
 * email_suppressions. Shared by /api/auth/verify and /api/auth/reset so a
 * password reset that verifies an email never strands a pending opt-in.
 */
export async function syncVerifiedNewsletterIfPending(
  db: D1Database,
  env: Pick<Env, "RESEND_API_KEY" | "RESEND_AUDIENCE_ID">,
  memberId: string,
  now: Date = new Date(),
): Promise<GuardedResendSyncStatus> {
  const member = await db
    .prepare(
      `SELECT m.email, m.display_name, m.resend_sync_status, p.newsletter_opt_in
       FROM community_members m
       LEFT JOIN member_preferences p ON p.member_id = m.id
       WHERE m.id = ?`,
    )
    .bind(memberId)
    .first<{
      email: string;
      display_name: string | null;
      resend_sync_status: string;
      newsletter_opt_in: number | null;
    }>();
  if (!member || member.newsletter_opt_in !== 1 || member.resend_sync_status === "synced") {
    return "skipped";
  }
  const emailHash = await emailSha256Hex(member.email);
  const suppressed = await db
    .prepare("SELECT 1 AS hit FROM email_suppressions WHERE email_sha256 = ?")
    .bind(emailHash)
    .first<{ hit: number }>();
  if (suppressed) {
    return "suppressed";
  }
  const firstName = member.display_name?.trim().split(/\s+/)[0] || undefined;
  return syncResendContactGuarded(
    db,
    env,
    { memberId, email: normalizeContactEmail(member.email), firstName, optedIn: true },
    now,
  );
}
