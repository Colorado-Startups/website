// POST /api/community/join: account-gated community onboarding endpoint for
// signed-in, email-verified Colorado Startups Community members only.
// Supports both application/json (JS progressive enhancement & API callers) and
// application/x-www-form-urlencoded / multipart/form-data (no-JS HTML fallback).
// Runs CSRF check, IP rate limit, verified session auth, per-member rate limit,
// Turnstile verification, consent check, profile update in D1 (separate from
// founders_waitlist), optional member_preferences + guarded Resend Contacts
// sync (RESEND_FREE_CONTACT_CAP = 950), optional Slack invite email strictly
// to the verified session member's email, and completes the join_community quest.
// Never logs emails, names, tokens, URLs, or Slack invite URLs.

import {
  COMMUNITY_CONSENT_VERSION,
  checkSameOriginCsrf,
  isEmailSuppressed,
  normalizeEmail,
  readJsonCapped,
  readSessionMember,
} from "../lib/auth";
import { FIELD_LIMITS } from "../lib/config";
import { errText } from "../lib/errors";
import { type FormError, json, readFormCapped, redirect } from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";
import {
  buildSlackInviteEmail,
  isSafeSlackInviteUrl,
  sendResendEmail,
  syncResendContactGuarded,
} from "../lib/resend";
import { verifyTurnstile } from "../lib/turnstile";
import { singleLine } from "../lib/validate";
import { forwardServerEvent } from "./e";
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
    if (error === "auth_required") {
      return redirect(new URL(request.url), "/login/?next=%2F%23join");
    }
    if (error === "verification_required") {
      return redirect(new URL(request.url), "/account/?next=%2F%23join#settings");
    }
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

export async function handle(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const isForm = isFormRequest(request);

  if (!checkSameOriginCsrf(request)) {
    return respondError(request, isForm, 403, "forbidden");
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return respondError(request, isForm, 429, "rate-limit");
  }

  const sessionMember = await readSessionMember(env.DB, request);
  if (!sessionMember) {
    return respondError(request, isForm, 401, "auth_required");
  }
  if (sessionMember.email_verified_at === null) {
    return respondError(request, isForm, 403, "verification_required");
  }

  if (await isRateLimited(env.AUTH_RATE_LIMIT, `member:${sessionMember.id}:${ROUTE_PATH}`)) {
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
  const email = normalizeEmail(sessionMember.email);
  const firstName = singleLine(data.first_name);
  if (!firstName) return respondError(request, isForm, 400, "invalid");
  const lastName = data.last_name ? singleLine(data.last_name) || "" : "";
  const displayName = lastName ? `${firstName} ${lastName}`.slice(0, FIELD_LIMITS.name) : firstName;

  const hasCompany = data.company !== undefined;
  const company =
    typeof data.company === "string"
      ? singleLine(data.company).slice(0, FIELD_LIMITS.name) || null
      : data.company === null
        ? null
        : undefined;
  const role = data.role ?? null;
  const region = resolveCanonicalRegion(data);
  const hasLinkedin = data.linkedin_url !== undefined;
  const linkedinUrl =
    typeof data.linkedin_url === "string"
      ? normalizeLinkedInUrl(data.linkedin_url)
      : data.linkedin_url === null
        ? null
        : undefined;
  const hasWebsite = data.website_url !== undefined;
  const websiteUrl =
    typeof data.website_url === "string"
      ? normalizeWebsiteUrl(data.website_url)
      : data.website_url === null
        ? null
        : undefined;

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

  if (data.join_slack === true && (!env.RESEND_API_KEY || !isSafeSlackInviteUrl(env.SLACK_INVITE_URL))) {
    return respondError(request, isForm, 503, "unavailable");
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const memberId = sessionMember.id;
  const wantNewsletter = data.newsletter_opt_in === true;

  let joinQuestInserted = false;
  let profileQuestInserted = false;

  try {
    const suppressed = wantNewsletter ? await isEmailSuppressed(env.DB, email) : false;

    const memberSets: string[] = [
      "display_name = ?",
      "role = COALESCE(?, role)",
      "region = COALESCE(?, region)",
      "consent_terms_at = ?",
      "consent_privacy_at = ?",
      "consent_version = ?",
      "updated_at = ?",
    ];
    const memberBinds: Array<string | null> = [
      displayName,
      role,
      region,
      nowIso,
      nowIso,
      COMMUNITY_CONSENT_VERSION,
      nowIso,
    ];
    if (hasCompany) {
      memberSets.push("company = ?");
      memberBinds.push(company ?? null);
    }
    if (hasWebsite) {
      memberSets.push("website_url = ?");
      memberBinds.push(websiteUrl ?? null);
    }
    if (hasLinkedin) {
      memberSets.push("linkedin_url = ?");
      memberBinds.push(linkedinUrl ?? null);
    }
    memberBinds.push(memberId);

    const statements: D1PreparedStatement[] = [
      env.DB.prepare(`UPDATE community_members SET ${memberSets.join(", ")} WHERE id = ?`).bind(...memberBinds),
      wantNewsletter
        ? env.DB.prepare(
            `INSERT INTO member_preferences
               (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, reopted_in_at, updated_at)
             VALUES (?, 1, 0, 0, 'private', ?, ?)
             ON CONFLICT(member_id) DO UPDATE SET
               newsletter_opt_in = 1,
               reopted_in_at = COALESCE(excluded.reopted_in_at, member_preferences.reopted_in_at),
               updated_at = excluded.updated_at`,
          ).bind(memberId, suppressed ? nowIso : null, nowIso)
        : env.DB.prepare(
            `INSERT OR IGNORE INTO member_preferences
               (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
             VALUES (?, 0, 0, 0, 'private', ?)`,
          ).bind(memberId, nowIso),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at)
         VALUES (?, ?, ?, ?)`,
      ).bind(memberId, sourceChannel, sourceDetail, nowIso),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
         VALUES (?, 'join_community', ?)`,
      ).bind(memberId, nowIso),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
         VALUES (?, 'complete_profile', ?)`,
      ).bind(memberId, nowIso),
    ];

    const batchResults = await env.DB.batch(statements);
    joinQuestInserted = (batchResults[3]?.meta?.changes ?? 0) > 0;
    profileQuestInserted = (batchResults[4]?.meta?.changes ?? 0) > 0;
  } catch (err) {
    console.error("community join db failed:", errText(err));
    return respondError(request, isForm, 503, "unavailable");
  }

  // Emit first-time quest_complete right after D1 commits so a later email 503
  // cannot permanently drop completions that INSERT OR IGNORE will skip on retry.
  if (joinQuestInserted) {
    forwardServerEvent(request, env, ctx, "quest_complete", { where: "community-join", quest: "join_community" }, now);
  }
  if (profileQuestInserted) {
    forwardServerEvent(request, env, ctx, "quest_complete", { where: "community-join", quest: "complete_profile" }, now);
  }

  if (wantNewsletter) {
    try {
      await syncResendContactGuarded(
        env.DB,
        env,
        {
          memberId,
          email,
          firstName,
          lastName: lastName || undefined,
          optedIn: true,
          allowVerifiedReoptIn: true,
        },
        now,
      );
    } catch (err) {
      console.error("community join resend sync failed:", errText(err));
    }
  }

  if (data.join_slack === true && env.RESEND_API_KEY && isSafeSlackInviteUrl(env.SLACK_INVITE_URL)) {
    const inviteEmail = buildSlackInviteEmail(firstName, env.SLACK_INVITE_URL.trim());
    const sent = await sendResendEmail(env.RESEND_API_KEY, {
      from: env.RESEND_FROM,
      to: email,
      ...inviteEmail,
    });
    if (sent !== "ok") {
      return respondError(request, isForm, 503, "unavailable");
    }
  }

  forwardServerEvent(request, env, ctx, "signup_step", { where: "community-join", step: "onboarding_done" }, now);

  return respondSuccess(request, isForm);
}
