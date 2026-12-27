// Client behavior for <NewsletterSignup>. Bundled as an external file, because
// the CSP is script-src 'self' with no inline scripts.
//
// 1. Stamps "ts" with the load time; the Worker refuses posts under 3 s old.
// 2. Shows the message for ?error=<code>, only on the form whose return path
//    is this page, so a second form elsewhere on the page stays quiet. Codes
//    outside the known list are ignored, so nothing from the URL reaches a
//    selector.
// 3. With that message, sends newsletter_submit with ok false (step M1c),
//    only right after the post, so a reload counts nothing. The thanks page
//    sends ok true (form-status.ts).

import { stampLoadTime, trackRejected } from "../forms/form-status";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";
import { newsletterCopy, type NewsletterErrorCode } from "./copy";

export type NewsletterAuthState = "guest" | "unverified" | "subscribed" | "ready";

export interface NewsletterAuthDeps {
  cookie?: string;
  fetchFn?: typeof fetch;
  clearCookieFn?: () => void;
}

const isKnownCode = (value: string | null): value is NewsletterErrorCode =>
  value !== null && Object.hasOwn(newsletterCopy.errors, value);

/** `referrer` and `navType` default to this page's; a test passes its own. */
export function initNewsletterForms(
  doc: Document,
  loc: Pick<Location, "origin" | "pathname" | "search">,
  referrer: string = doc.referrer,
  navType?: string,
): void {
  const error = new URLSearchParams(loc.search).get("error");
  for (const form of doc.querySelectorAll<HTMLFormElement>("form[data-newsletter]")) {
    stampLoadTime(form);

    if (!isKnownCode(error) || form.dataset.returnTo !== loc.pathname) continue;
    const message = form.querySelector<HTMLElement>(`[data-error="${error}"]`);
    if (!message) continue;
    message.hidden = false;
    form.querySelector<HTMLInputElement>('input[name="email"]')?.setAttribute("aria-invalid", "true");
    trackRejected(form, referrer, loc, navType);
  }
}

/**
 * Hydrates <NewsletterSignup> auth gates. Strictly gated on cs_logged_in=1 so
 * anonymous visitors make 0 Worker calls.
 */
export async function initNewsletterAuth(
  doc: Document = document,
  deps: NewsletterAuthDeps = {},
): Promise<NewsletterAuthState> {
  const shell = doc.querySelector("[data-newsletter-shell]");
  const guestGate = doc.querySelector("[data-newsletter-guest-gate]");
  const unverifiedGate = doc.querySelector("[data-newsletter-unverified-gate]");
  const subscribedPanel = doc.querySelector("[data-newsletter-subscribed]");
  const form = doc.querySelector("form[data-newsletter]");
  const emailDisplay = doc.querySelector("[data-newsletter-email-display]");

  if (
    !(shell instanceof HTMLElement) ||
    !(guestGate instanceof HTMLElement) ||
    !(unverifiedGate instanceof HTMLElement) ||
    !(subscribedPanel instanceof HTMLElement) ||
    !(form instanceof HTMLFormElement)
  ) {
    return "guest";
  }

  const cookie = deps.cookie ?? doc.cookie ?? "";
  if (!hasLoggedInCookie(cookie)) {
    return "guest";
  }

  const fetchImpl = deps.fetchFn ?? fetch;
  const clearCookie = deps.clearCookieFn ?? clearLoggedInCookie;

  let email = "";
  let verified = false;
  try {
    const res = await fetchImpl("/api/auth/me", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (res.status === 401) {
      clearCookie();
      return "guest";
    }
    if (!res.ok) return "guest";
    const data = (await res.json()) as { member?: { email?: string; email_verified?: boolean } };
    email = typeof data?.member?.email === "string" ? data.member.email.trim() : "";
    verified = data?.member?.email_verified === true;
  } catch {
    return "guest";
  }

  if (!verified) {
    guestGate.hidden = true;
    unverifiedGate.hidden = false;
    subscribedPanel.hidden = true;
    form.hidden = true;
    return "unverified";
  }

  const emailInput = form.elements.namedItem("email");
  if (emailInput instanceof HTMLInputElement && email) {
    emailInput.value = email;
    emailInput.readOnly = true;
  }
  if (emailDisplay instanceof HTMLElement && email) {
    emailDisplay.textContent = `Subscribing as ${email} (verified community account).`;
  }

  let alreadySubscribed = false;
  try {
    const prefsRes = await fetchImpl("/api/account/preferences", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (prefsRes.ok) {
      const prefsData = (await prefsRes.json()) as {
        preferences?: { newsletter_opt_in?: boolean; resend_sync_status?: string };
      };
      // Only confirm subscription when Resend enrollment actually synced; cap_deferred/error/failed/pending stay retryable.
      alreadySubscribed =
        prefsData?.preferences?.newsletter_opt_in === true &&
        prefsData?.preferences?.resend_sync_status === "synced";
    }
  } catch {
    // Default to showing the form if preferences check fails.
  }

  guestGate.hidden = true;
  unverifiedGate.hidden = true;
  if (alreadySubscribed) {
    subscribedPanel.hidden = false;
    form.hidden = true;
    return "subscribed";
  }

  subscribedPanel.hidden = true;
  form.hidden = false;
  return "ready";
}
