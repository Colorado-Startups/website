// Account-gated UX controller for SlackJoinForm.astro.
// Guests see the Sign in / Create account gate with 0 Worker calls when
// cs_logged_in=1 is absent. Verified members unlock the form with their
// verified account email locked to readonly and profile fields pre-filled.

import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";

export type SlackJoinAuthState = "guest" | "unverified" | "verified";

export interface SlackJoinAuthDeps {
  cookie?: string;
  fetchFn?: typeof fetch;
  clearCookieFn?: () => void;
}

interface SafeMemberSummary {
  email?: string;
  email_verified?: boolean;
  display_name?: string | null;
  linkedin_url?: string | null;
  role?: string | null;
}

export async function initSlackJoinAuth(
  doc: Document = document,
  deps: SlackJoinAuthDeps = {},
): Promise<SlackJoinAuthState> {
  const shell = doc.querySelector("[data-slack-join-shell]");
  const guestGate = doc.querySelector("[data-slack-guest-gate]");
  const unverifiedGate = doc.querySelector("[data-slack-unverified-gate]");
  const form = doc.querySelector("form[data-join-form]");
  const banner = doc.querySelector("[data-slack-verified-banner]");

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
  const emailInput = form.elements.namedItem("email");
  if (emailInput instanceof HTMLInputElement && email) {
    emailInput.value = email;
    emailInput.readOnly = true;
  }
  if (banner instanceof HTMLElement && email) {
    banner.textContent = `Signed in as ${email}. Your Slack invite will be emailed to this verified address.`;
  }

  // Pre-fill empty fields only so a restored error draft is preserved.
  if (typeof member.display_name === "string" && member.display_name.trim()) {
    const parts = member.display_name.trim().split(/\s+/);
    const firstInput = form.elements.namedItem("first_name");
    const lastInput = form.elements.namedItem("last_name");
    if (firstInput instanceof HTMLInputElement && !firstInput.value) {
      firstInput.value = parts[0] ?? "";
    }
    if (lastInput instanceof HTMLInputElement && !lastInput.value && parts.length > 1) {
      lastInput.value = parts.slice(1).join(" ");
    }
  }

  if (typeof member.linkedin_url === "string" && member.linkedin_url.trim()) {
    const liInput = form.elements.namedItem("linkedin");
    if (liInput instanceof HTMLInputElement && !liInput.value) {
      liInput.value = member.linkedin_url.trim();
    }
  }

  if (typeof member.role === "string" && member.role.trim()) {
    const roleSelect = form.elements.namedItem("describes");
    if (
      roleSelect instanceof HTMLSelectElement &&
      !roleSelect.value &&
      [...roleSelect.options].some((opt) => opt.value === member.role)
    ) {
      roleSelect.value = member.role;
    }
  }

  return "verified";
}
