// POST /api/subscribe: account-gated newsletter sign-up for email-verified
// Colorado Startups Community members only. Updates member_preferences in D1
// and syncs the verified session member's email into Resend Contacts behind
// the shared 950-contact free-tier cap (ignores any form-submitted email).

import {
  checkSameOriginCsrf,
  isEmailSuppressed,
  normalizeEmail,
  readSessionMember,
} from "../lib/auth";
import { errText } from "../lib/errors";
import {
  honeypotTripped,
  json,
  makeSafeReturnTo,
  readFormCapped,
  redirect,
  submittedTooFast,
  turnstileError,
} from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";
import { type ResendOutcome, resendStatusOutcome, syncResendContactGuarded } from "../lib/resend";

export { resendStatusOutcome, type ResendOutcome };

const PATH = "/api/subscribe";
const THANKS = "/newsletter/thanks/";
const MAX_BODY_BYTES = 8192;
const FORM_TYPES = /^(application\/x-www-form-urlencoded|multipart\/form-data)\b/i;

// Every page L1 places <NewsletterSignup> on. Errors return here.
export const RETURN_PATHS = ["/", "/newsletter/", "/community/"] as const;
const FALLBACK = "/newsletter/";
const safeReturnTo = makeSafeReturnTo(RETURN_PATHS, FALLBACK);

// Takes one newsletter sign-up form post. Answers 303: to the thanks page, or
// back to the page it came from with ?error=<reason>. A body that is not a
// form gets 415. Unauthenticated gets 401; unverified gets 403.
export async function handle(request: Request, env: Env): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (!FORM_TYPES.test(request.headers.get("Content-Type") ?? "")) {
    return json({ error: "invalid" }, 415);
  }

  const url = new URL(request.url);
  if (await isRateLimited(env.FORM_RATE_LIMIT, webKey(request, PATH))) {
    return redirect(url, FALLBACK, "ratelimit");
  }

  const sessionMember = await readSessionMember(env.DB, request);
  if (!sessionMember) {
    return json({ error: "auth_required" }, 401);
  }
  if (sessionMember.email_verified_at === null) {
    return json({ error: "verification_required" }, 403);
  }

  if (await isRateLimited(env.FORM_RATE_LIMIT, `member:${sessionMember.id}:${PATH}`)) {
    return redirect(url, FALLBACK, "ratelimit");
  }

  const form = await readFormCapped(request, MAX_BODY_BYTES);
  if (!form) {
    return redirect(url, FALLBACK, "invalid");
  }
  const returnTo = safeReturnTo(form.get("return_to"));
  if (honeypotTripped(form)) {
    return redirect(url, THANKS);
  }
  if (submittedTooFast(form)) {
    return redirect(url, returnTo, "verification");
  }

  // Without Resend there is no list, and without the Turnstile secret there is
  // no bot check. Both are configuration faults on our side, hence "unavailable".
  if (!env.RESEND_API_KEY || !env.RESEND_AUDIENCE_ID || !env.TURNSTILE_SECRET_KEY) {
    return redirect(url, returnTo, "unavailable");
  }

  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);

  const email = normalizeEmail(sessionMember.email);
  const now = new Date();
  const nowIso = now.toISOString();

  try {
    const suppressed = await isEmailSuppressed(env.DB, email);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO member_preferences
           (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, reopted_in_at, updated_at)
         VALUES (?, 1, 0, 0, 'private', ?, ?)
         ON CONFLICT(member_id) DO UPDATE SET
           newsletter_opt_in = 1,
           reopted_in_at = COALESCE(excluded.reopted_in_at, member_preferences.reopted_in_at),
           updated_at = excluded.updated_at`,
      ).bind(sessionMember.id, suppressed ? nowIso : null, nowIso),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at)
         VALUES (?, 'newsletter_subscribe', NULL, ?)`,
      ).bind(sessionMember.id, nowIso),
    ]);
  } catch (err) {
    console.error("subscribe: prefs update failed:", errText(err));
    return redirect(url, returnTo, "delivery");
  }

  let status;
  try {
    const firstName = sessionMember.display_name?.trim().split(/\s+/)[0] || undefined;
    status = await syncResendContactGuarded(
      env.DB,
      env,
      {
        memberId: sessionMember.id,
        email,
        firstName,
        optedIn: true,
        allowVerifiedReoptIn: true,
      },
      now,
    );
  } catch (err) {
    console.error("subscribe: guard failed:", errText(err));
    return redirect(url, returnTo, "delivery");
  }

  if (status === "synced") {
    return redirect(url, THANKS);
  }
  if (status === "cap_deferred" || status === "skipped") {
    return redirect(url, returnTo, "unavailable");
  }
  return redirect(url, returnTo, "delivery");
}
