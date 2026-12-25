// POST /api/subscribe: newsletter sign-up into Resend Contacts with single opt-in.
//
// Pipeline (worker/lib/forms.ts order): formIntake (rate limit, form content
// type, parse, honeypot, speed check), Resend and Turnstile configured?,
// validate, turnstileError, Resend Contacts, 303 to /newsletter/thanks/.
// The site never stores the raw address in D1. Resend holds the list, while
// email_suppressions and the hash-only resend_contact_slots ledger enforce
// opt-out suppressions and the shared 950-contact free-tier cap.
//
// A new address and an address already on the list get the same answer, so
// the form never reveals who is subscribed.

import { FIELD_LIMITS } from "../lib/config";
import { errText } from "../lib/errors";
import { formIntake, json, makeSafeReturnTo, redirect, turnstileError } from "../lib/forms";
import { type ResendOutcome, resendStatusOutcome, syncLegacyResendContactGuarded } from "../lib/resend";
import { isPlausibleEmail, singleLine } from "../lib/validate";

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
// form gets 415.
export async function handle(request: Request, env: Env): Promise<Response> {
  const intake = await formIntake(request, env, {
    path: PATH,
    formPath: FALLBACK,
    thanksPath: THANKS,
    returnTo: (form) => safeReturnTo(form.get("return_to")),
    maxBytes: MAX_BODY_BYTES,
    // The sign-up form always posts form data. Anything else is a script, not
    // a visitor, so it gets a plain 415 instead of a redirect to a page.
    beforeBody: (req) =>
      FORM_TYPES.test(req.headers.get("Content-Type") ?? "") ? null : json({ error: "invalid" }, 415),
  });
  if (intake instanceof Response) return intake;
  const { url, form, returnTo } = intake;

  // Without Resend there is no list, and without the Turnstile secret there is
  // no bot check. Both are configuration faults on our side, hence "unavailable".
  if (!env.RESEND_API_KEY || !env.RESEND_AUDIENCE_ID || !env.TURNSTILE_SECRET_KEY) {
    return redirect(url, returnTo, "unavailable");
  }

  const email = singleLine(String(form.get("email") ?? "")).toLowerCase();
  if (email.length > FIELD_LIMITS.email || !isPlausibleEmail(email)) {
    return redirect(url, returnTo, "invalid");
  }

  const botCheck = await turnstileError(form, request, env);
  if (botCheck) return redirect(url, returnTo, botCheck);

  let result;
  try {
    result = await syncLegacyResendContactGuarded(env.DB, env, { email });
  } catch (err) {
    console.error("subscribe: guard failed:", errText(err));
    return redirect(url, returnTo, "delivery");
  }
  if (result.status === "synced" || result.status === "suppressed" || result.status === "in_progress") {
    return redirect(url, THANKS);
  }
  if (result.status === "cap_deferred" || result.status === "skipped") {
    return redirect(url, returnTo, "unavailable");
  }
  return redirect(url, returnTo, result.outcome && result.outcome !== "ok" ? result.outcome : "delivery");
}
