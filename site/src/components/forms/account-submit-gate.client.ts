// Reusable account-gated UX controller for submission forms that require a
// signed-in, email-verified Colorado Startups community account.
// Guests see the Sign in / Create account gate with 0 Worker calls when
// cs_logged_in=1 is absent. Verified members unlock the form with their
// verified account email locked to readonly.

import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";

export type AccountSubmitGateState = "guest" | "unverified" | "verified";

export interface AccountSubmitGateDeps {
  cookie?: string;
  fetchFn?: typeof fetch;
  clearCookieFn?: () => void;
}

interface SafeMemberSummary {
  email?: string;
  email_verified?: boolean;
}

export async function initAccountSubmitGate(
  doc: Document = document,
  deps: AccountSubmitGateDeps = {},
): Promise<AccountSubmitGateState> {
  const shell = doc.querySelector("[data-account-submit-shell]");
  const guestGate = doc.querySelector("[data-submit-guest-gate]");
  const unverifiedGate = doc.querySelector("[data-submit-unverified-gate]");
  const form = doc.querySelector("form[data-account-submit-form]");
  const banner = doc.querySelector("[data-submit-verified-banner]");

  if (
    !(shell instanceof HTMLElement) ||
    !(guestGate instanceof HTMLElement) ||
    !(unverifiedGate instanceof HTMLElement) ||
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

  let member: SafeMemberSummary | null = null;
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
    const data = (await res.json()) as { member?: SafeMemberSummary };
    member = data?.member ?? null;
  } catch {
    return "guest";
  }

  if (!member || member.email_verified !== true) {
    guestGate.hidden = true;
    unverifiedGate.hidden = false;
    form.hidden = true;
    return "unverified";
  }

  guestGate.hidden = true;
  unverifiedGate.hidden = true;
  form.hidden = false;

  const email = typeof member.email === "string" ? member.email.trim() : "";
  for (const fieldName of ["email", "submitter_email"]) {
    const input = form.elements.namedItem(fieldName);
    if (input instanceof HTMLInputElement && email) {
      input.value = email;
      input.readOnly = true;
    }
  }
  if (banner instanceof HTMLElement && email) {
    const note = banner.dataset.verifiedNote?.trim() ?? "";
    banner.textContent = note ? `Signed in as ${email}. ${note}` : `Signed in as ${email}.`;
  }

  return "verified";
}
