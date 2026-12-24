// POST /api/community/join: unified community onboarding endpoint.
// Supports both application/json (JS progressive enhancement & API callers) and
// application/x-www-form-urlencoded / multipart/form-data (no-JS HTML fallback).
// Runs CSRF check, rate limit, Turnstile verification, consent check,
// append-only suppression check, D1 member upsert (separate from
// founders_waitlist), guarded Resend Contacts sync (RESEND_FREE_CONTACT_CAP = 950),
// optional Slack invite email, account password setup or 1-click magic-link
// claim email to /account/, and completes the join_community quest.
// Never logs emails, names, tokens, URLs, passwords, or Slack invite URLs.

import {
  COMMUNITY_CONSENT_VERSION,
  checkSameOriginCsrf,
  createAuthToken,
  hashPassword,
  isEmailSuppressed,
  isValidEmail,
  isValidQuestId,
  normalizeEmail,
  readJsonCapped,
} from "../lib/auth";
import { FIELD_LIMITS, SITE_ORIGIN } from "../lib/config";
import { errText } from "../lib/errors";
import { type FormError, json, readFormCapped, redirect } from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";
import {
  buildMagicLoginEmail,
  buildSlackInviteEmail,
  buildVerifyEmail,
  isSafeSlackInviteUrl,
  sendResendEmail,
  syncResendContactGuarded,
} from "../lib/resend";
import { verifyTurnstile } from "../lib/turnstile";
import { singleLine } from "../lib/validate";
import {
  CommunityJoinPayloadSchema,
  normalizeLinkedInUrl,
  normalizeWebsiteUrl,
  parseCommunityJoinFormData,
  resolveCanonicalRegion,
} from "../../src/lib/community/join-schema";

const ROUTE_PATH = "/api/community/join";
const NEUTRAL_RESPONSE = { ok: true, status: "accepted" } as const;

function isFormRequest(request: Request): boolean {
  const ct = (request.headers.get("Content-Type") ?? "").toLowerCase();
  return ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data");
}

function formRedirect(request: Request, error?: FormError): Response {
  const url = new URL(request.url);
  if (error) {
    const target = new URL("/", url.origin);
    target.searchParams.set("join_error", error);
    return new Response(null, { status: 303, headers: { Location: target.toString() } });
  }
  const target = new URL("/", url.origin);
  target.searchParams.set("join", "ok");
  return new Response(null, { status: 303, headers: { Location: target.toString() } });
}

function respondError(request: Request, isForm: boolean, status: number, error: string): Response {
  if (isForm) {
    const mapped: FormError =
      error === "rate-limit"
        ? "ratelimit"
        : error === "verification" || error === "forbidden"
          ? "verification"
          : error === "unavailable"
            ? "unavailable"
            : "invalid";
    return formRedirect(request, mapped);
  }
  const extra = status === 429 ? { "Retry-After": "60" } : undefined;
  return json({ error }, status, extra);
}

function respondSuccess(request: Request, isForm: boolean): Response {
  if (isForm) return redirect(new URL(request.url), "/?join=ok");
  return json(NEUTRAL_RESPONSE, 200);
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const isForm = isFormRequest(request);

  if (!checkSameOriginCsrf(request)) {
    return respondError(request, isForm, 403, "forbidden");
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return respondError(request, isForm, 429, "rate-limit");
  }

  let parsedData: ReturnType<typeof CommunityJoinPayloadSchema.safeParse>;
  if (isForm) {
    const form = await readFormCapped(request);
    if (!form) return respondError(request, true, 400, "invalid");
    // Honeypot field: return neutral success without storing or emailing.
    if (String(form.get("website_hp") ?? "").length > 0) {
      return formRedirect(request);
    }
    parsedData = parseCommunityJoinFormData(form);
  } else {
    const body = await readJsonCapped(request);
    if (!body.ok) return respondError(request, false, 400, "invalid");
    if (
      body.data &&
      typeof body.data === "object" &&
      "website_hp" in body.data &&
      typeof (body.data as Record<string, unknown>).website_hp === "string" &&
      ((body.data as Record<string, unknown>).website_hp as string).length > 0
    ) {
      return respondSuccess(request, false);
    }
    parsedData = CommunityJoinPayloadSchema.safeParse(body.data);
  }

  if (!parsedData.success) {
    return respondError(request, isForm, 400, "invalid");
  }

  const data = parsedData.data;
  const email = normalizeEmail(data.email);
  if (!isValidEmail(email)) return respondError(request, isForm, 400, "invalid");

  const firstName = singleLine(data.first_name);
  if (!firstName) return respondError(request, isForm, 400, "invalid");
  const lastName = data.last_name ? singleLine(data.last_name) || "" : "";
  const displayName = lastName ? `${firstName} ${lastName}`.slice(0, FIELD_LIMITS.name) : firstName;

  const company = data.company ? singleLine(data.company).slice(0, FIELD_LIMITS.name) || null : null;
  const role = data.role ?? null;
  const region = resolveCanonicalRegion(data);
  const linkedinUrl = data.linkedin_url ? normalizeLinkedInUrl(data.linkedin_url) : null;
  const websiteUrl = data.website_url ? normalizeWebsiteUrl(data.website_url) : null;

  const sourceChannel = data.source_channel
    ? singleLine(data.source_channel).replace(/[^a-z0-9_-]/gi, "_").toLowerCase().slice(0, 64) || "community_join"
    : "community_join";
  const sourceDetail = data.source_detail ? singleLine(data.source_detail).slice(0, 120) || null : null;
  const turnstileToken = data.turnstileToken ?? data.turnstile_token ?? data["cf-turnstile-response"] ?? "";
  if (!turnstileToken) return respondError(request, isForm, 400, "invalid");

  if (!env.TURNSTILE_SECRET_KEY) {
    return respondError(request, isForm, 503, "unavailable");
  }
  const human = await verifyTurnstile(
    turnstileToken,
    env.TURNSTILE_SECRET_KEY,
    request.headers.get("CF-Connecting-IP"),
  );
  if (!human) {
    return respondError(request, isForm, 403, "verification");
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const suppressed = await isEmailSuppressed(env.DB, email);
  const wantNewsletter = data.newsletter_opt_in === true && !suppressed;
  const rawPassword = data.password;
  const hasPassword = typeof rawPassword === "string" && rawPassword.length > 0;

  let memberId: string;
  try {
    const existing = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();

    // Never overwrite an existing member's profile, password, consent, or
    // preferences from an unauthenticated join submission. Return neutral answer.
    if (existing) {
      return respondSuccess(request, isForm);
    }

    let passwordHash: string | null = null;
    if (hasPassword) {
      if (!env.PASSWORD_PEPPER) {
        return respondError(request, isForm, 503, "unavailable");
      }
      passwordHash = await hashPassword(rawPassword, env.PASSWORD_PEPPER);
    }

    memberId = crypto.randomUUID();
    const extraQuestIds = [
      ...new Set(
        (data.completed_quests ?? []).filter((q) => q !== "join_community" && isValidQuestId(q)),
      ),
    ];
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO community_members
           (id, email, password_hash, display_name, company, role, region, website_url, linkedin_url, consent_terms_at, consent_privacy_at, consent_version, resend_sync_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        memberId,
        email,
        passwordHash,
        displayName,
        company,
        role,
        region,
        websiteUrl,
        linkedinUrl,
        nowIso,
        nowIso,
        COMMUNITY_CONSENT_VERSION,
        suppressed ? "suppressed" : "pending",
        nowIso,
        nowIso,
      ),
      env.DB.prepare(
        `INSERT INTO member_preferences
           (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
         VALUES (?, ?, 0, 0, 'private', ?)`,
      ).bind(memberId, wantNewsletter ? 1 : 0, nowIso),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at)
         VALUES (?, ?, ?, ?)`,
      ).bind(memberId, sourceChannel, sourceDetail, nowIso),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
         VALUES (?, 'join_community', ?)`,
      ).bind(memberId, nowIso),
      ...extraQuestIds.map((questId) =>
        env.DB.prepare(
          `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
           VALUES (?, ?, ?)`,
        ).bind(memberId, questId, nowIso),
      ),
    ]);
  } catch (err) {
    if (/UNIQUE constraint/i.test(errText(err))) {
      return respondSuccess(request, isForm);
    }
    console.error("community join db failed:", errText(err));
    return respondError(request, isForm, 503, "unavailable");
  }

  if (wantNewsletter) {
    await syncResendContactGuarded(
      env.DB,
      env,
      {
        memberId,
        email,
        firstName,
        lastName: lastName || undefined,
        optedIn: true,
      },
      now,
    );
  }

  if (!suppressed && env.RESEND_API_KEY) {
    try {
      if (hasPassword) {
        const verify = await createAuthToken(env.DB, memberId, "verify_email", undefined, now);
        const verifyUrl = `${SITE_ORIGIN}/account/?verify=${encodeURIComponent(verify.token)}`;
        const verifyMsg = buildVerifyEmail(verifyUrl, displayName);
        await sendResendEmail(env.RESEND_API_KEY, {
          from: env.RESEND_FROM,
          to: email,
          ...verifyMsg,
        });
      } else {
        const magic = await createAuthToken(env.DB, memberId, "magic_login", undefined, now);
        const loginUrl = `${SITE_ORIGIN}/account/?magic=${encodeURIComponent(magic.token)}`;
        const magicMsg = buildMagicLoginEmail(loginUrl, displayName);
        await sendResendEmail(env.RESEND_API_KEY, {
          from: env.RESEND_FROM,
          to: email,
          ...magicMsg,
        });
      }
    } catch (err) {
      console.error("community join auth email failed:", errText(err));
    }
  }

  if (data.join_slack === true && !suppressed && env.RESEND_API_KEY && isSafeSlackInviteUrl(env.SLACK_INVITE_URL)) {
    const inviteEmail = buildSlackInviteEmail(firstName, env.SLACK_INVITE_URL.trim());
    await sendResendEmail(env.RESEND_API_KEY, {
      from: env.RESEND_FROM,
      to: email,
      ...inviteEmail,
    });
  }

  return respondSuccess(request, isForm);
}
