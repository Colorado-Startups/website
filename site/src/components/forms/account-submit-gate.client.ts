// Reusable account-gated UX controller for submission forms that require a
// signed-in, email-verified Colorado Startups community account.
// Guests see the Sign in / Create account gate with 0 Worker calls when
// cs_logged_in=1 is absent. Verified members unlock the form with their
// verified account email locked to readonly.

import {
  fetchSessionMe,
  type MicrosoftAccountType,
  type SessionMeResult,
} from "../../lib/auth/session-client";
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
  if (!(shell instanceof HTMLElement)) {
    return "guest";
  }
  const guestGate = shell.querySelector("[data-submit-guest-gate]");
  const unverifiedGate = shell.querySelector("[data-submit-unverified-gate]");
  const forms = [...shell.querySelectorAll<HTMLFormElement>("form[data-account-submit-form]")];
  const panels = [...shell.querySelectorAll<HTMLElement>("[data-account-submit-panel]")];
  const banners = [...shell.querySelectorAll<HTMLElement>("[data-submit-verified-banner]")];

  if (
    !(guestGate instanceof HTMLElement) ||
    !(unverifiedGate instanceof HTMLElement) ||
    forms.length === 0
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

  if (!member) {
    return "guest";
  }
  if (member.email_verified !== true) {
    guestGate.hidden = true;
    unverifiedGate.hidden = false;
    for (const form of forms) form.hidden = true;
    for (const panel of panels) panel.hidden = true;
    return "unverified";
  }

  guestGate.hidden = true;
  unverifiedGate.hidden = true;
  for (const form of forms) form.hidden = false;
  for (const panel of panels) panel.hidden = false;

  const email = typeof member.email === "string" ? member.email.trim() : "";
  for (const form of forms) {
    for (const fieldName of ["email", "submitter_email"]) {
      const input = form.elements.namedItem(fieldName);
      if (input instanceof HTMLInputElement && email) {
        input.value = email;
        input.readOnly = true;
      }
    }
  }
  for (const banner of banners) {
    if (email) {
      const note = banner.dataset.verifiedNote?.trim() ?? "";
      banner.textContent = note ? `Signed in as ${email}. ${note}` : `Signed in as ${email}.`;
    }
  }

  const hash = doc.defaultView?.location?.hash ?? "";
  const hasErrorParam = Boolean(
    new URLSearchParams(doc.defaultView?.location?.search ?? "").get("error"),
  );
  if (hash.length > 1 && !hasErrorParam) {
    let targetId = "";
    try {
      targetId = decodeURIComponent(hash.slice(1));
    } catch {
      targetId = "";
    }
    if (targetId) {
      const target = doc.getElementById(targetId);
      if (target && shell.contains(target) && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "auto", block: "start" });
      }
    }
  }

  return "verified";
}

const boundAuthLinkDocs = new WeakSet<EventTarget>();

export function buildProviderLinkHref(provider: string, nextPath: string): string {
  return `/api/auth/oauth/${encodeURIComponent(provider)}/start?intent=link&next=${encodeURIComponent(nextPath)}`;
}

export interface ResolveCalendarCtaHrefOpts {
  directHref: string;
  loginHref: string;
  requiredProvider?: string;
  nextPath?: string;
  loggedIn: boolean;
  linkedProviders?: readonly string[];
  configuredProviders?: Readonly<Record<string, boolean>>;
}

export function resolveCalendarCtaHref(opts: ResolveCalendarCtaHrefOpts): string {
  if (!opts.loggedIn) {
    return opts.loginHref || opts.directHref;
  }
  const provider = opts.requiredProvider?.trim() ?? "";
  if (
    provider &&
    opts.configuredProviders?.[provider] === true &&
    !(opts.linkedProviders ?? []).includes(provider)
  ) {
    return buildProviderLinkHref(provider, opts.nextPath?.trim() || "/event-calendar/");
  }
  return opts.directHref;
}

export interface AuthGatedSubmitLinksDeps {
  cookie?: string;
  win?: EventTarget | null;
  linkedProviders?: readonly string[];
  configuredProviders?: Readonly<Record<string, boolean>>;
  microsoftAccountType?: MicrosoftAccountType;
  fetchSessionMeFn?: () => Promise<SessionMeResult>;
}

/**
 * Rewrites submit and calendar subscribe CTA links carrying
 * `data-require-account-href` so guests without `cs_logged_in=1` go straight
 * to `/login/?next=...` with 0 Worker calls. For signed-in members, links that
 * also declare `data-require-provider` route to `?intent=link&next=...` when
 * that provider is configured and not yet linked, while already-linked
 * providers, unconfigured providers, and no-JS HTML keep the direct href.
 */
export function initAuthGatedSubmitLinks(
  doc: Document = document,
  deps: AuthGatedSubmitLinksDeps = {},
): number {
  const links = [...doc.querySelectorAll<HTMLAnchorElement>("a[data-require-account-href]")];
  if (links.length === 0) return 0;

  let linkedProviders: readonly string[] = deps.linkedProviders ?? [];
  let configuredProviders: Readonly<Record<string, boolean>> = deps.configuredProviders ?? {};
  let microsoftAccountType: MicrosoftAccountType = deps.microsoftAccountType ?? null;
  const hasExplicitProviderState =
    deps.linkedProviders !== undefined ||
    deps.configuredProviders !== undefined ||
    deps.microsoftAccountType !== undefined;

  const sync = (cookieOverride?: string) => {
    const loggedIn = hasLoggedInCookie(cookieOverride ?? doc.cookie ?? "");
    for (const a of links) {
      const loginHref = a.dataset.requireAccountHref?.trim() ?? "";
      if (!loginHref) continue;
      if (a.dataset.submitDirectHref === undefined) {
        a.dataset.submitDirectHref = a.getAttribute("href") ?? "";
      }
      if (a.dataset.submitDirectDownload === undefined && a.hasAttribute("download")) {
        a.dataset.submitDirectDownload = a.getAttribute("download") ?? "";
      }
      const directHref = a.dataset.submitDirectHref;
      const nextHref = resolveCalendarCtaHref({
        directHref,
        loginHref,
        requiredProvider: a.dataset.requireProvider,
        nextPath: a.dataset.requireProviderNext,
        loggedIn,
        linkedProviders,
        configuredProviders,
      });
      if (nextHref) {
        a.setAttribute("href", nextHref);
      }
      if (a.dataset.submitDirectDownload !== undefined) {
        if (nextHref === directHref) {
          a.setAttribute("download", a.dataset.submitDirectDownload);
        } else {
          a.removeAttribute("download");
        }
      }
      const outlookVariant = a.dataset.outlookVariant;
      if (outlookVariant === "work" || outlookVariant === "personal") {
        if (a.dataset.submitDirectLabel === undefined) {
          a.dataset.submitDirectLabel = a.textContent?.trim() ?? "";
        }
        const msGated =
          !loggedIn ||
          (configuredProviders.microsoft === true && !linkedProviders.includes("microsoft"));
        if (msGated) {
          if (outlookVariant === "work") {
            a.hidden = false;
            a.textContent = "Outlook";
          } else {
            a.hidden = true;
          }
        } else if (microsoftAccountType === "work") {
          a.hidden = outlookVariant !== "work";
          a.textContent = a.dataset.submitDirectLabel;
        } else if (microsoftAccountType === "personal") {
          a.hidden = outlookVariant !== "personal";
          a.textContent = a.dataset.submitDirectLabel;
        } else {
          a.hidden = false;
          a.textContent = a.dataset.submitDirectLabel;
        }
      }
    }
  };

  sync(deps.cookie);

  const needsProviderCheck = links.some((a) => Boolean(a.dataset.requireProvider?.trim()));
  let loadGeneration = 0;
  const loadProviders = (cookieOverride?: string) => {
    if (hasExplicitProviderState || !needsProviderCheck) return;
    const gen = ++loadGeneration;
    if (!hasLoggedInCookie(cookieOverride ?? doc.cookie ?? "")) {
      linkedProviders = [];
      configuredProviders = {};
      microsoftAccountType = null;
      return;
    }
    const loadFn = deps.fetchSessionMeFn ?? (() => fetchSessionMe());
    void loadFn().then((res) => {
      if (gen !== loadGeneration || !res.ok) return;
      if (!hasLoggedInCookie(cookieOverride ?? doc.cookie ?? "")) return;
      linkedProviders = res.linkedProviders ?? [];
      configuredProviders = res.configuredProviders ?? {};
      microsoftAccountType = res.microsoftAccountType ?? null;
      sync(cookieOverride);
    });
  };

  loadProviders(deps.cookie);

  const target = deps.win === undefined ? (typeof window !== "undefined" ? window : null) : deps.win;
  if (target && !boundAuthLinkDocs.has(target)) {
    boundAuthLinkDocs.add(target);
    target.addEventListener("cs:auth-state", () => {
      sync();
      loadProviders();
    });
  }

  return links.length;
}
