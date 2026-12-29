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
               AND ((SELECT COUNT(*) FROM community_members m WHERE m.resend_synced = 1 AND NOT EXISTS (SELECT 1 FROM resend_contact_slots s WHERE s.member_id = m.id)) + (SELECT COUNT(*) FROM resend_contact_slots WHERE email_sha256 != ?)) < ?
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
               AND ((SELECT COUNT(*) FROM community_members m WHERE m.resend_synced = 1 AND NOT EXISTS (SELECT 1 FROM resend_contact_slots s WHERE s.member_id = m.id)) + (SELECT COUNT(*) FROM resend_contact_slots WHERE email_sha256 != ?)) < ?`,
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
          "SELECT (SELECT COUNT(*) FROM community_members m WHERE m.resend_synced = 1 AND NOT EXISTS (SELECT 1 FROM resend_contact_slots s WHERE s.member_id = m.id)) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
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
      "SELECT (SELECT COUNT(*) FROM community_members m WHERE m.resend_synced = 1 AND NOT EXISTS (SELECT 1 FROM resend_contact_slots s WHERE s.member_id = m.id)) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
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
           (SELECT COUNT(*) FROM community_members m WHERE m.resend_synced = 1 AND NOT EXISTS (SELECT 1 FROM resend_contact_slots s WHERE s.member_id = m.id)) +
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
        "SELECT (SELECT COUNT(*) FROM community_members m WHERE m.resend_synced = 1 AND NOT EXISTS (SELECT 1 FROM resend_contact_slots s WHERE s.member_id = m.id)) + (SELECT COUNT(*) FROM resend_contact_slots) AS n",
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

const D1_BATCH_CHUNK_SIZE = 100;
const D1_IN_QUERY_CHUNK_SIZE = 50;

const UNLINKED_SYNCED_MEMBERS_SQL =
  "SELECT COUNT(*) AS n FROM community_members m " +
  "WHERE m.resend_synced = 1 " +
  "AND NOT EXISTS (SELECT 1 FROM resend_contact_slots s WHERE s.member_id = m.id)";

async function runStatementsBatched(
  db: D1Database,
  statements: readonly D1PreparedStatement[],
): Promise<D1Result[]> {
  if (statements.length === 0) return [];
  const results: D1Result[] = [];
  for (let i = 0; i < statements.length; i += D1_BATCH_CHUNK_SIZE) {
    const chunk = statements.slice(i, i + D1_BATCH_CHUNK_SIZE);
    const batchRes = await db.batch(chunk);
    results.push(...batchRes);
  }
  return results;
}

export interface ResendRemoteContactSummary {
  readonly id: string;
  readonly emailSha256: string;
  readonly unsubscribed: boolean;
  readonly createdAt: string | null;
}

export interface ListResendContactsOptions {
  readonly segmentId?: string;
  readonly pageSize?: number;
  readonly maxPages?: number;
}

export interface ListResendContactsResult {
  readonly outcome: ResendOutcome | "skipped";
  readonly status: number | null;
  readonly complete: boolean;
  readonly pagesFetched: number;
  readonly totalContacts: number;
  readonly unsubscribedCount: number;
  readonly contacts: readonly ResendRemoteContactSummary[];
}

export interface ResendCapacitySnapshot {
  readonly trackedSlots: number;
  readonly slotTableSynced: number;
  readonly slotTableReserving: number;
  readonly unlinkedSyncedMembers: number;
  readonly suppressionCount: number;
  readonly contactCap: number;
  readonly remainingBeforeCap: number;
}

export interface SeedResendInventoryOptions extends ListResendContactsOptions {
  readonly now?: Date;
  readonly recordUnsubscribedSuppressions?: boolean;
  readonly pruneMissing?: boolean;
}

export interface SeedResendInventoryResult {
  readonly outcome: ResendOutcome | "skipped";
  readonly status: number | null;
  readonly complete: boolean;
  readonly pagesFetched: number;
  readonly remoteContacts: number;
  readonly remoteUnsubscribed: number;
  readonly slotsInserted: number;
  readonly slotsUpdated: number;
  readonly slotsPruned: number;
  readonly suppressionsRecorded: number;
  readonly totalTrackedSlots: number;
  readonly remainingBeforeCap: number;
}

interface EphemeralRemoteContact extends ResendRemoteContactSummary {
  readonly emailNormalized: string;
}

async function fetchResendContactsInternal(
  apiKey: string | undefined,
  options: ListResendContactsOptions = {},
): Promise<Omit<ListResendContactsResult, "contacts"> & { contacts: EphemeralRemoteContact[] }> {
  const pageSize = options.pageSize ?? 100;
  const maxPages = options.maxPages ?? 100;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new RangeError("pageSize must be an integer between 1 and 100");
  }
  if (!Number.isSafeInteger(maxPages) || maxPages <= 0) {
    throw new RangeError("maxPages must be a positive safe integer");
  }
  if (!apiKey) {
    return {
      outcome: "skipped",
      status: null,
      complete: false,
      pagesFetched: 0,
      totalContacts: 0,
      unsubscribedCount: 0,
      contacts: [],
    };
  }

  const contacts: EphemeralRemoteContact[] = [];
  const seenHashes = new Set<string>();
  const seenCursors = new Set<string>();
  let unsubscribedCount = 0;
  let pagesFetched = 0;
  let after: string | null = null;
  let lastStatus: number | null = null;

  while (pagesFetched < maxPages) {
    const params = new URLSearchParams({ limit: String(pageSize) });
    if (options.segmentId) params.set("segment_id", options.segmentId);
    if (after) params.set("after", after);

    let res: Response;
    try {
      res = await fetch(`${RESEND_API}/contacts?${params.toString()}`, {
        method: "GET",
        headers: resendHeaders(apiKey),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      });
    } catch (err) {
      console.error("resend contacts list unreachable:", err instanceof Error ? err.name : "error");
      return {
        outcome: "delivery",
        status: null,
        complete: false,
        pagesFetched,
        totalContacts: contacts.length,
        unsubscribedCount,
        contacts,
      };
    }

    lastStatus = res.status;
    pagesFetched += 1;
    const outcome = resendStatusOutcome(res.status);
    if (outcome !== "ok") {
      console.error(`resend contacts list failed: HTTP ${res.status}`);
      return {
        outcome,
        status: res.status,
        complete: false,
        pagesFetched,
        totalContacts: contacts.length,
        unsubscribedCount,
        contacts,
      };
    }

    let payload: { data?: unknown; has_more?: unknown };
    try {
      payload = (await res.json()) as { data?: unknown; has_more?: unknown };
    } catch {
      console.error("resend contacts list invalid json");
      return {
        outcome: "delivery",
        status: res.status,
        complete: false,
        pagesFetched,
        totalContacts: contacts.length,
        unsubscribedCount,
        contacts,
      };
    }

    if (!payload || !Array.isArray(payload.data) || typeof payload.has_more !== "boolean") {
      console.error("resend contacts list malformed payload");
      return {
        outcome: "delivery",
        status: res.status,
        complete: false,
        pagesFetched,
        totalContacts: contacts.length,
        unsubscribedCount,
        contacts,
      };
    }

    let lastId: string | null = null;
    for (const rawItem of payload.data) {
      if (!rawItem || typeof rawItem !== "object") {
        console.error("resend contacts list malformed item");
        return {
          outcome: "delivery",
          status: res.status,
          complete: false,
          pagesFetched,
          totalContacts: contacts.length,
          unsubscribedCount,
          contacts,
        };
      }
      const item = rawItem as {
        id?: unknown;
        email?: unknown;
        unsubscribed?: unknown;
        created_at?: unknown;
      };
      const id = typeof item.id === "string" && item.id.length > 0 && item.id.length <= 128 ? item.id : null;
      const emailNormalized = typeof item.email === "string" ? normalizeContactEmail(item.email) : "";
      if (!id || !emailNormalized) {
        console.error("resend contacts list missing id or email");
        return {
          outcome: "delivery",
          status: res.status,
          complete: false,
          pagesFetched,
          totalContacts: contacts.length,
          unsubscribedCount,
          contacts,
        };
      }
      lastId = id;
      const emailSha256 = await emailSha256Hex(emailNormalized);
      if (seenHashes.has(emailSha256)) continue;
      seenHashes.add(emailSha256);
      const unsubscribed = item.unsubscribed === true;
      if (unsubscribed) unsubscribedCount += 1;
      contacts.push({
        id,
        emailSha256,
        emailNormalized,
        unsubscribed,
        createdAt: typeof item.created_at === "string" ? item.created_at : null,
      });
    }

    if (!payload.has_more) {
      return {
        outcome: "ok",
        status: res.status,
        complete: true,
        pagesFetched,
        totalContacts: contacts.length,
        unsubscribedCount,
        contacts,
      };
    }

    if (!lastId || seenCursors.has(lastId)) {
      console.error("resend contacts list stalled cursor");
      return {
        outcome: "delivery",
        status: res.status,
        complete: false,
        pagesFetched,
        totalContacts: contacts.length,
        unsubscribedCount,
        contacts,
      };
    }
    seenCursors.add(lastId);
    after = lastId;
  }

  return {
    outcome: "ok",
    status: lastStatus,
    complete: false,
    pagesFetched,
    totalContacts: contacts.length,
    unsubscribedCount,
    contacts,
  };
}

/**
 * Cursor-paginated, fail-closed listing of Resend Contacts returning SHA-256
 * hashes and counts only (zero raw email addresses returned or logged).
 */
export async function listResendContacts(
  apiKey: string | undefined,
  options: ListResendContactsOptions = {},
): Promise<ListResendContactsResult> {
  const result = await fetchResendContactsInternal(apiKey, options);
  return {
    outcome: result.outcome,
    status: result.status,
    complete: result.complete,
    pagesFetched: result.pagesFetched,
    totalContacts: result.totalContacts,
    unsubscribedCount: result.unsubscribedCount,
    contacts: result.contacts.map(({ id, emailSha256, unsubscribed, createdAt }) => ({
      id,
      emailSha256,
      unsubscribed,
      createdAt,
    })),
  };
}

/**
 * Backfills `community_members.email_normalized` using JS Unicode case-folding
 * (`normalizeContactEmail`) for rows where it is `NULL`. Uses cursor pagination
 * on `id` and batched D1 writes so concurrent updates cannot cause an early exit.
 */
export async function backfillMemberNormalizedEmails(
  db: D1Database,
  batchSize = 100,
): Promise<number> {
  if (!Number.isSafeInteger(batchSize) || batchSize <= 0) {
    throw new RangeError("batchSize must be a positive safe integer");
  }
  let total = 0;
  let lastId: string | null = null;
  for (;;) {
    const batch: D1Result<{ id: string; email: string }> =
      lastId === null
        ? await db
            .prepare("SELECT id, email FROM community_members WHERE email_normalized IS NULL ORDER BY id LIMIT ?")
            .bind(batchSize)
            .all<{ id: string; email: string }>()
        : await db
            .prepare(
              "SELECT id, email FROM community_members WHERE email_normalized IS NULL AND id > ? ORDER BY id LIMIT ?",
            )
            .bind(lastId, batchSize)
            .all<{ id: string; email: string }>();
    const rows = batch.results ?? [];
    if (rows.length === 0) break;
    const stmts: D1PreparedStatement[] = [];
    for (const row of rows) {
      stmts.push(
        db
          .prepare(
            "UPDATE community_members SET email_normalized = ? WHERE id = ? AND email = ? AND email_normalized IS NULL",
          )
          .bind(normalizeContactEmail(row.email), row.id, row.email),
      );
      lastId = row.id;
    }
    const results = await runStatementsBatched(db, stmts);
    for (const res of results) {
      if ((res.meta?.changes ?? 0) > 0) total += 1;
    }
    if (rows.length < batchSize) break;
  }
  return total;
}

/**
 * Returns a PII-free capacity snapshot across `resend_contact_slots` and any
 * unlinked `community_members` rows with `resend_synced = 1` (never
 * double-counting members already linked via `resend_contact_slots.member_id`).
 */
export async function getResendCapacitySnapshot(db: D1Database): Promise<ResendCapacitySnapshot> {
  const [slotSyncedRow, slotReservingRow, unlinkedRow, suppressionRow] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots WHERE status = 'synced'").first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots WHERE status = 'reserving'").first<{ n: number }>(),
    db.prepare(UNLINKED_SYNCED_MEMBERS_SQL).first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM email_suppressions").first<{ n: number }>(),
  ]);

  const slotTableSynced = slotSyncedRow?.n ?? 0;
  const slotTableReserving = slotReservingRow?.n ?? 0;
  const unlinkedSyncedMembers = unlinkedRow?.n ?? 0;
  const suppressionCount = suppressionRow?.n ?? 0;
  const trackedSlots = slotTableSynced + slotTableReserving + unlinkedSyncedMembers;
  const remainingBeforeCap = trackedSlots >= RESEND_FREE_CONTACT_CAP ? 0 : RESEND_FREE_CONTACT_CAP - trackedSlots;

  return {
    trackedSlots,
    slotTableSynced,
    slotTableReserving,
    unlinkedSyncedMembers,
    suppressionCount,
    contactCap: RESEND_FREE_CONTACT_CAP,
    remainingBeforeCap,
  };
}

/**
 * Seeds the member-lifecycle-independent `resend_contact_slots` ledger from
 * existing remote Resend Contacts (CFG-12). Stores SHA-256 hashes only (zero
 * raw emails persisted, returned, or logged), links matching `community_members`
 * IDs via indexed `email_normalized` lookups, records unsubscribed contacts in
 * `email_suppressions`, and prunes missing `synced` rows only when
 * `pruneMissing` is true on a complete global (non-segmented) listing using a
 * pre-listing snapshot watermark.
 */
export async function seedResendInventory(
  db: D1Database,
  env: Pick<Env, "RESEND_API_KEY">,
  opts: SeedResendInventoryOptions = {},
): Promise<SeedResendInventoryResult> {
  const now = opts.now ?? new Date();
  const seedStartedAtIso = now.toISOString();
  const recordUnsubscribed = opts.recordUnsubscribedSuppressions !== false;

  // Snapshot existing rows BEFORE listing Resend so rows created or promoted
  // while pagination is in flight are never erroneously pruned.
  const preExistingRows = await db
    .prepare("SELECT email_sha256, status, member_id, updated_at FROM resend_contact_slots")
    .all<{ email_sha256: string; status: string; member_id: string | null; updated_at: string }>();
  const preExisting = new Map<string, { status: string; memberId: string | null; updatedAt: string }>();
  for (const row of preExistingRows.results ?? []) {
    preExisting.set(row.email_sha256, {
      status: row.status,
      memberId: row.member_id,
      updatedAt: row.updated_at,
    });
  }

  const listed = await fetchResendContactsInternal(env.RESEND_API_KEY, opts);
  if (listed.outcome !== "ok") {
    const snapshot = await getResendCapacitySnapshot(db);
    return {
      outcome: listed.outcome,
      status: listed.status,
      complete: false,
      pagesFetched: listed.pagesFetched,
      remoteContacts: listed.totalContacts,
      remoteUnsubscribed: listed.unsubscribedCount,
      slotsInserted: 0,
      slotsUpdated: 0,
      slotsPruned: 0,
      suppressionsRecorded: 0,
      totalTrackedSlots: snapshot.trackedSlots,
      remainingBeforeCap: snapshot.remainingBeforeCap,
    };
  }

  await backfillMemberNormalizedEmails(db);

  // Match remote contacts strictly via indexed email_normalized IN (...) chunks
  // so 13k+ D1 rows are never full-scanned. Normalized emails stay strictly
  // ephemeral in local memory.
  const memberByHash = new Map<string, { id: string; emailNormalized: string }>();
  const hashByNormalized = new Map<string, string>();
  const normalizedKeys: string[] = [];
  for (const contact of listed.contacts) {
    if (!hashByNormalized.has(contact.emailNormalized)) {
      hashByNormalized.set(contact.emailNormalized, contact.emailSha256);
      normalizedKeys.push(contact.emailNormalized);
    }
  }
  for (let i = 0; i < normalizedKeys.length; i += D1_IN_QUERY_CHUNK_SIZE) {
    const chunk = normalizedKeys.slice(i, i + D1_IN_QUERY_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    const matched = await db
      .prepare(
        `SELECT id, email_normalized FROM community_members
         WHERE email_normalized IN (${placeholders})
           AND email_verified_at IS NOT NULL
         ORDER BY resend_synced DESC, id ASC`,
      )
      .bind(...chunk)
      .all<{ id: string; email_normalized: string }>();
    for (const row of matched.results ?? []) {
      const hash = hashByNormalized.get(row.email_normalized);
      if (hash && !memberByHash.has(hash)) {
        memberByHash.set(hash, { id: row.id, emailNormalized: row.email_normalized });
      }
    }
  }

  const remoteHashes = new Set<string>();
  const slotStatements: D1PreparedStatement[] = [];
  const suppressionStatements: D1PreparedStatement[] = [];
  let slotsInserted = 0;
  let slotsUpdated = 0;

  for (const contact of listed.contacts) {
    remoteHashes.add(contact.emailSha256);
    const matchedMember = memberByHash.get(contact.emailSha256);
    const prev = preExisting.get(contact.emailSha256);
    if (!prev) {
      if (matchedMember) {
        slotStatements.push(
          db
            .prepare(
              `INSERT INTO resend_contact_slots
                 (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at)
               VALUES (
                 ?,
                 'synced',
                 NULL,
                 NULL,
                 (SELECT id FROM community_members WHERE id = ? AND email_normalized = ? AND email_verified_at IS NOT NULL),
                 ?,
                 ?
               )
               ON CONFLICT(email_sha256) DO UPDATE SET
                 status = 'synced',
                 claim_token = NULL,
                 claim_expires_at = NULL,
                 member_id = excluded.member_id,
                 updated_at = CASE WHEN resend_contact_slots.updated_at < excluded.updated_at THEN excluded.updated_at ELSE resend_contact_slots.updated_at END`,
            )
            .bind(
              contact.emailSha256,
              matchedMember.id,
              matchedMember.emailNormalized,
              seedStartedAtIso,
              seedStartedAtIso,
            ),
        );
      } else {
        slotStatements.push(
          db
            .prepare(
              `INSERT INTO resend_contact_slots
                 (email_sha256, status, claim_token, claim_expires_at, member_id, created_at, updated_at)
               VALUES (?, 'synced', NULL, NULL, NULL, ?, ?)
               ON CONFLICT(email_sha256) DO UPDATE SET
                 status = 'synced',
                 claim_token = NULL,
                 claim_expires_at = NULL,
                 member_id = NULL,
                 updated_at = CASE WHEN resend_contact_slots.updated_at < excluded.updated_at THEN excluded.updated_at ELSE resend_contact_slots.updated_at END`,
            )
            .bind(contact.emailSha256, seedStartedAtIso, seedStartedAtIso),
        );
      }
      slotsInserted += 1;
    } else {
      if (matchedMember) {
        slotStatements.push(
          db
            .prepare(
              `UPDATE resend_contact_slots
               SET status = 'synced',
                   claim_token = NULL,
                   claim_expires_at = NULL,
                   member_id = (SELECT id FROM community_members WHERE id = ? AND email_normalized = ? AND email_verified_at IS NOT NULL),
                   updated_at = CASE WHEN updated_at < ? THEN ? ELSE updated_at END
               WHERE email_sha256 = ?`,
            )
            .bind(
              matchedMember.id,
              matchedMember.emailNormalized,
              seedStartedAtIso,
              seedStartedAtIso,
              contact.emailSha256,
            ),
        );
      } else {
        slotStatements.push(
          db
            .prepare(
              `UPDATE resend_contact_slots
               SET status = 'synced',
                   claim_token = NULL,
                   claim_expires_at = NULL,
                   member_id = NULL,
                   updated_at = CASE WHEN updated_at < ? THEN ? ELSE updated_at END
               WHERE email_sha256 = ?`,
            )
            .bind(seedStartedAtIso, seedStartedAtIso, contact.emailSha256),
        );
      }
      slotsUpdated += 1;
    }

    if (contact.unsubscribed && recordUnsubscribed) {
      suppressionStatements.push(
        db
          .prepare(
            "INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'resend_inventory_unsubscribed', ?) " +
              "ON CONFLICT(email_sha256) DO NOTHING",
          )
          .bind(contact.emailSha256, seedStartedAtIso),
      );
    }
  }

  await runStatementsBatched(db, slotStatements);
  const supResults = await runStatementsBatched(db, suppressionStatements);
  let suppressionsRecorded = 0;
  for (const supRes of supResults) {
    if ((supRes.meta?.changes ?? 0) > 0) suppressionsRecorded += 1;
  }

  let slotsPruned = 0;
  if (opts.pruneMissing === true && listed.complete === true && !opts.segmentId) {
    // Only look up member_id links for candidate prune rows so we avoid
    // scanning community_members.
    const pruneCandidates: Array<{ hash: string; memberId: string | null }> = [];
    for (const [hash, info] of preExisting.entries()) {
      if (info.status !== "synced" || info.updatedAt > seedStartedAtIso || remoteHashes.has(hash)) {
        continue;
      }
      pruneCandidates.push({ hash, memberId: info.memberId });
    }

    const expectedHashesByMemberId = new Map<string, Set<string>>();
    for (const candidate of pruneCandidates) {
      if (!candidate.memberId) continue;
      let hashes = expectedHashesByMemberId.get(candidate.memberId);
      if (!hashes) {
        hashes = new Set<string>();
        expectedHashesByMemberId.set(candidate.memberId, hashes);
      }
      hashes.add(candidate.hash);
    }

    const memberNormalizedByPair = new Map<string, string>();
    const pruneMemberIds = [...expectedHashesByMemberId.keys()];
    for (let i = 0; i < pruneMemberIds.length; i += D1_IN_QUERY_CHUNK_SIZE) {
      const chunk = pruneMemberIds.slice(i, i + D1_IN_QUERY_CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(", ");
      const rows = await db
        .prepare(`SELECT id, email_normalized FROM community_members WHERE id IN (${placeholders})`)
        .bind(...chunk)
        .all<{ id: string; email_normalized: string | null }>();
      for (const row of rows.results ?? []) {
        if (!row.email_normalized) continue;
        const rowHash = await emailSha256Hex(row.email_normalized);
        if (expectedHashesByMemberId.get(row.id)?.has(rowHash)) {
          memberNormalizedByPair.set(`${row.id}\0${rowHash}`, row.email_normalized);
        }
      }
    }

    let currentStmts: D1PreparedStatement[] = [];
    const deleteResultIndices: number[] = [];

    const flushPruneBatch = async (): Promise<void> => {
      if (currentStmts.length === 0) return;
      const results = await runStatementsBatched(db, currentStmts);
      for (const idx of deleteResultIndices) {
        if ((results[idx]?.meta?.changes ?? 0) > 0) slotsPruned += 1;
      }
      currentStmts = [];
      deleteResultIndices.length = 0;
    };

    for (const candidate of pruneCandidates) {
      const matchedNormalized = candidate.memberId
        ? memberNormalizedByPair.get(`${candidate.memberId}\0${candidate.hash}`)
        : undefined;
      const needed = candidate.memberId && matchedNormalized ? 2 : 1;
      if (currentStmts.length > 0 && currentStmts.length + needed > D1_BATCH_CHUNK_SIZE) {
        await flushPruneBatch();
      }
      if (candidate.memberId && matchedNormalized) {
        currentStmts.push(
          db
            .prepare(
              `UPDATE community_members
               SET resend_synced = 0,
                   resend_contact_id = NULL,
                   resend_claim_token = NULL,
                   resend_claim_expires_at = NULL,
                   resend_slot_owner = NULL,
                   resend_sync_status = CASE WHEN resend_sync_status = 'suppressed' THEN 'suppressed' ELSE 'pending' END,
                   updated_at = ?
               WHERE id = ?
                 AND email_normalized = ?
                 AND resend_synced = 1
                 AND resend_sync_status != 'reserving'
                 AND resend_claim_token IS NULL
                 AND (resend_synced_at IS NULL OR resend_synced_at <= ?)
                 AND EXISTS (
                   SELECT 1 FROM resend_contact_slots
                   WHERE email_sha256 = ? AND status = 'synced' AND updated_at <= ?
                 )`,
            )
            .bind(seedStartedAtIso, candidate.memberId, matchedNormalized, seedStartedAtIso, candidate.hash, seedStartedAtIso),
        );
        deleteResultIndices.push(currentStmts.length);
        currentStmts.push(
          db
            .prepare(
              `DELETE FROM resend_contact_slots
               WHERE email_sha256 = ?
                 AND status = 'synced'
                 AND updated_at <= ?
                 AND NOT EXISTS (
                   SELECT 1 FROM community_members
                   WHERE id = ?
                     AND email_normalized = ?
                     AND (resend_sync_status = 'reserving' OR resend_claim_token IS NOT NULL OR resend_synced_at > ?)
                 )`,
            )
            .bind(candidate.hash, seedStartedAtIso, candidate.memberId, matchedNormalized, seedStartedAtIso),
        );
      } else {
        deleteResultIndices.push(currentStmts.length);
        currentStmts.push(
          db
            .prepare(
              "DELETE FROM resend_contact_slots WHERE email_sha256 = ? AND status = 'synced' AND updated_at <= ?",
            )
            .bind(candidate.hash, seedStartedAtIso),
        );
      }
    }
    await flushPruneBatch();
  }

  const snapshot = await getResendCapacitySnapshot(db);
  return {
    outcome: "ok",
    status: listed.status,
    complete: listed.complete,
    pagesFetched: listed.pagesFetched,
    remoteContacts: listed.totalContacts,
    remoteUnsubscribed: listed.unsubscribedCount,
    slotsInserted,
    slotsUpdated,
    slotsPruned,
    suppressionsRecorded,
    totalTrackedSlots: snapshot.trackedSlots,
    remainingBeforeCap: snapshot.remainingBeforeCap,
  };
}
