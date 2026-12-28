// Client controller for the 9-tab /account/ portal.
// Gated strictly on cs_logged_in=1 (unless redeeming a one-time ?verify=,
// ?magic=, or ?reset= email link), so anonymous visitors trigger 0 Worker calls.
// Zero zod/three imports; uses instanceof narrowing for clean astro check.

import { getProviderLabel, resolveAiClientId } from "../../lib/auth/oauth-catalog";
import { syncGuestQuestsToAccount } from "../../lib/community/guest-quests";
import { FOUNDERS_GUILD_QUEST, GENERAL_QUESTS, MAIN_QUESTS } from "../../lib/community/quests-catalog";
import { normalizeLinkedInUrl, normalizeWebsiteUrl } from "../../lib/community/url-normalize";
import { fanRatePathFor } from "../../lib/leaderboard/fan-rating-paths";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";
import {
  initAccountTabs,
  loginHrefFromAccountLocation,
  sanitizeAccountTab,
  sanitizeClaimDirectory,
  sanitizeClaimEntityKind,
  sanitizeReturnPath,
} from "./account-tabs";
import { initAiAppsTab } from "./ai-apps-tab.client";
import { initSecurityTab } from "./security-tab.client";

const MCP_PREF_KEY = "cs_mcp_ai_choice";
const GENERAL_QUEST_TOTAL = GENERAL_QUESTS.length;

interface SafeMember {
  id: string;
  email: string;
  display_name: string | null;
  company: string | null;
  role: string | null;
  region: string | null;
  bio: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  email_verified: boolean;
  email_verified_at: string | null;
  has_password: boolean;
  created_at: string;
  last_login_at: string | null;
}

interface LinkedProvider {
  id: string;
  provider: string;
  username: string | null;
  email: string | null;
  email_verified: boolean;
  ai_client_id: string | null;
  created_at: string;
  last_used_at: string | null;
}

interface SettingsPayload {
  email: string;
  display_name: string | null;
  profile_visibility: string;
  has_password: boolean;
  email_verified: boolean;
  email_verified_at: string | null;
  resend_sync_status: string;
  created_at: string;
  last_login_at: string | null;
}

interface PreferencesPayload {
  newsletter_opt_in: boolean;
  product_updates_opt_in: boolean;
  events_opt_in: boolean;
  profile_visibility: string;
  reopted_in_at: string | null;
  suppressed: boolean;
  updated_at: string;
}

interface QuestEntry {
  quest_id: string;
  completed: boolean;
  completed_at: string | null;
}

interface SessionEntry {
  session_id: string;
  is_current: boolean;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
}

interface ActivityPayload {
  email_verified?: boolean;
  ratings: Array<{
    edition: string;
    target_type: string;
    target_id: string;
    weighted_score: number;
    created_at: string;
    updated_at?: string;
    archived?: boolean;
  }>;
  event_submissions: Array<{
    title: string;
    start_iso: string;
    region: string;
    status: string;
    created_at: string;
  }>;
  resource_suggestions: Array<{
    name: string;
    status: string;
    created_at: string;
  }>;
  sources: Array<{
    source_channel: string;
    recorded_at: string;
  }>;
}

interface CertQuestion {
  id: string;
  pillar: string;
  prompt: string;
  options: Array<{ id: string; label: string }>;
}

interface CertPayload {
  cert_version: string;
  email_verified: boolean;
  certified: boolean;
  certification: {
    cert_version: string;
    score: number;
    passed: boolean;
    attested_at: string;
  } | null;
  questions: CertQuestion[];
}

interface ProfileClaimEntry {
  id: string;
  directory_type: string;
  entity_kind: string;
  target_id: string | null;
  display_name: string;
  website_url: string | null;
  linkedin_url: string | null;
  role_title: string;
  status: string;
  verification_method: string;
  cert_version: string;
  attested_at: string;
  verified_at: string | null;
  dispute_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface ClaimEditEntry {
  id: string;
  claim_id: string;
  payload: Record<string, unknown> | null;
  status: string;
  created_at: string;
  reviewed_at: string | null;
}

interface ClaimsPayload {
  cert_version: string;
  email_verified: boolean;
  certified: boolean;
  claims: ProfileClaimEntry[];
  edit_requests: ClaimEditEntry[];
}

interface McpClientSpec {
  id: string;
  group: string;
  name: string;
  command?: string;
  prompt?: string;
  promptHint?: string;
  note?: string;
}

const US_STATE_CODES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN",
  "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV",
  "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN",
  "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
]);

const CO_REGION_IDS = new Set([
  "photon-mountain",
  "fluxon-ridge",
  "plasma-prairie",
  "neuron-basin",
  "graviton-upland",
  "therma-mesa",
  "zeolite-plateau",
  "elsewhere-co",
]);

const ERROR_TEXT: Record<string, string> = {
  invalid: "Please check your entries and try again.",
  invalid_credentials: "Current password did not match.",
  invalid_token: "This link is invalid, expired, or has already been used.",
  conflict: "That email address is already registered to another account.",
  verification_required: "Verify your email address before continuing.",
  certification_required: "Pass the 5-question Steward Certification above before submitting a claim.",
  linkedin_required: "Enter a valid https://linkedin.com profile URL for Tier 2 manual review.",
  claim_not_verified: "Only verified claims can submit edit requests.",
  "rate-limit": "Too many requests right now. Wait a minute and try again.",
  unavailable: "This action is temporarily unavailable. Try again shortly.",
  forbidden: "This request could not be verified. Reload the page and try again.",
  unauthorized: "Your session expired. Sign in again to continue.",
  last_login_method: "Add a password, verify your email, or link another sign-in provider before disconnecting this one.",
  not_found: "That connected provider was already removed.",
  network: "Could not reach the server. Check your connection and try again.",
};

function asHtml(node: unknown): HTMLElement | null {
  return node instanceof HTMLElement ? node : null;
}

function asInput(node: unknown): HTMLInputElement | null {
  return node instanceof HTMLInputElement ? node : null;
}

function asSelect(node: unknown): HTMLSelectElement | null {
  return node instanceof HTMLSelectElement ? node : null;
}

function asTextarea(node: unknown): HTMLTextAreaElement | null {
  return node instanceof HTMLTextAreaElement ? node : null;
}

function asButton(node: unknown): HTMLButtonElement | null {
  return node instanceof HTMLButtonElement ? node : null;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "None";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  try {
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

function showFeedback(el: HTMLElement | null, message: string | null, kind: "ok" | "error" = "ok"): void {
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    delete el.dataset.kind;
    return;
  }
  el.textContent = message;
  el.dataset.kind = kind;
  el.hidden = false;
}

function splitRegion(region: string | null): {
  place_type: string;
  colorado_region: string;
  us_state: string;
  country: string;
} {
  const empty = { place_type: "", colorado_region: "", us_state: "", country: "" };
  if (!region) return empty;
  if (CO_REGION_IDS.has(region)) {
    return { place_type: "colorado", colorado_region: region, us_state: "", country: "" };
  }
  if (region.startsWith("us:")) {
    const code = region.slice(3).toUpperCase();
    if (US_STATE_CODES.has(code)) {
      return { place_type: "us_state", colorado_region: "", us_state: code, country: "" };
    }
  }
  if (region.startsWith("intl:")) {
    const country = region.slice(5).trim();
    if (country) {
      return { place_type: "international", colorado_region: "", us_state: "", country };
    }
  }
  return empty;
}

function composeRegion(fd: FormData): string | null {
  const placeType = String(fd.get("place_type") ?? "");
  if (placeType === "colorado") {
    const val = String(fd.get("colorado_region") ?? "").trim();
    return val || null;
  }
  if (placeType === "us_state") {
    const code = String(fd.get("us_state") ?? "").trim().toUpperCase();
    return code ? `us:${code}` : null;
  }
  if (placeType === "international") {
    const country = String(fd.get("country") ?? "").trim();
    return country ? `intl:${country}`.slice(0, 80) : null;
  }
  return null;
}

function wirePasswordToggles(root: Element | Document): void {
  for (const node of root.querySelectorAll("[data-toggle-password]")) {
    const btn = asButton(node);
    if (!btn) continue;
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("aria-controls");
      if (!targetId) return;
      const input = document.getElementById(targetId);
      if (!(input instanceof HTMLInputElement)) return;
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      btn.setAttribute("aria-pressed", String(!showing));
      btn.textContent = showing ? "Show" : "Hide";
    });
  }
}

async function apiJson<T>(
  url: string,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  try {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(url, { credentials: "same-origin", ...init, headers });
    let data = {} as T & { error?: string };
    try {
      data = (await res.json()) as T & { error?: string };
    } catch {
      data = {} as T & { error?: string };
    }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "network" } as T & { error?: string } };
  }
}

export function initAccountPortal(): void {
  const root = asHtml(document.querySelector("[data-account-portal]"));
  if (!root) return;

  const initialNextPath = sanitizeReturnPath(new URLSearchParams(window.location.search).get("next"));
  let securityTab: ReturnType<typeof initSecurityTab> | null = null;
  let aiAppsTab: ReturnType<typeof initAiAppsTab> | null = null;
  const tabsCtrl = initAccountTabs(root, {
    onChange: (id, prevId) => {
      if (prevId === "security" && id !== "security") {
        securityTab?.hideSensitive();
      }
      if (prevId === "ai-apps" && id !== "ai-apps") {
        aiAppsTab?.hideSensitive();
      }
    },
  });
  wirePasswordToggles(root);
  securityTab = initSecurityTab(root, { apiJson, formatDate, showFeedback });
  aiAppsTab = initAiAppsTab(root, { apiJson, formatDate, showFeedback });

  const guestView = asHtml(root.querySelector("[data-account-guest]"));
  const syncGuestLoginHref = () => {
    if (!guestView) return;
    const loginLink = guestView.querySelector("[data-guest-login-link]");
    if (loginLink instanceof HTMLAnchorElement) {
      loginLink.setAttribute("href", loginHrefFromAccountLocation(window.location.search, window.location.hash));
    }
    const magicLink = guestView.querySelector("[data-guest-magic-link]");
    if (magicLink instanceof HTMLAnchorElement) {
      magicLink.setAttribute(
        "href",
        loginHrefFromAccountLocation(window.location.search, window.location.hash, { mode: "magic" }),
      );
    }
  };
  syncGuestLoginHref();
  window.addEventListener("hashchange", syncGuestLoginHref);
  const guestNotice = asHtml(root.querySelector("[data-guest-notice]"));
  const tokenFlow = asHtml(root.querySelector("[data-account-token-flow]"));
  const tokenStatus = asHtml(root.querySelector("[data-token-status]"));
  const tokenLoginLink = asHtml(root.querySelector("[data-token-login-link]"));
  const resetFormNode = root.querySelector("[data-form='token-reset']");
  const resetForm = resetFormNode instanceof HTMLFormElement ? resetFormNode : null;
  const resetStatus = asHtml(root.querySelector("[data-reset-status]"));
  const shell = asHtml(root.querySelector("[data-account-shell]"));

  const memberNameEl = asHtml(root.querySelector("[data-member-name]"));
  const memberEmailEl = asHtml(root.querySelector("[data-member-email]"));
  const memberVerifiedEl = asHtml(root.querySelector("[data-member-verified]"));
  const signOutBtn = asButton(root.querySelector("[data-sign-out]"));

  let currentMember: SafeMember | null = null;
  let currentHasPassword = false;
  let loadedPrefs: PreferencesPayload | null = null;

  const updateHeaderSummary = (member: {
    display_name: string | null;
    email: string;
    email_verified: boolean;
  }) => {
    if (memberNameEl) memberNameEl.textContent = member.display_name || member.email;
    if (memberEmailEl) memberEmailEl.textContent = member.email;
    if (memberVerifiedEl) {
      memberVerifiedEl.textContent = member.email_verified ? "Verified email" : "Email unverified";
      memberVerifiedEl.className = member.email_verified
        ? "hall-badge hall-badge--pine"
        : "hall-badge hall-badge--gold";
    }
  };

  const applySettingsUi = (s: SettingsPayload) => {
    currentHasPassword = s.has_password;
    updateHeaderSummary(s);

    const verifiedBadge = asHtml(root.querySelector("[data-settings-verified-badge]"));
    if (verifiedBadge) {
      verifiedBadge.textContent = s.email_verified ? "Email verified" : "Email unverified";
      verifiedBadge.className = s.email_verified
        ? "hall-badge hall-badge--pine"
        : "hall-badge hall-badge--gold";
    }
    const pwBadge = asHtml(root.querySelector("[data-settings-password-badge]"));
    if (pwBadge) {
      pwBadge.textContent = s.has_password ? "Password enabled" : "Magic-link only (no password yet)";
      pwBadge.className = s.has_password ? "hall-badge hall-badge--sky" : "hall-badge";
    }
    const createdEl = asHtml(root.querySelector("[data-settings-created]"));
    if (createdEl) createdEl.textContent = formatDate(s.created_at);
    const lastLoginEl = asHtml(root.querySelector("[data-settings-last-login]"));
    if (lastLoginEl) lastLoginEl.textContent = formatDate(s.last_login_at);
    const resendRow = asHtml(root.querySelector("[data-settings-resend-row]"));
    if (resendRow) resendRow.hidden = s.email_verified;

    const currentEmailEl = asHtml(root.querySelector("[data-settings-current-email]"));
    if (currentEmailEl) currentEmailEl.textContent = s.email;

    const nameInput = asInput(document.getElementById("acct-settings-name"));
    if (nameInput) nameInput.value = s.display_name ?? "";
    const profNameInput = asInput(document.getElementById("prof-name"));
    if (profNameInput) profNameInput.value = s.display_name ?? "";
    const visSelect = asSelect(document.getElementById("acct-settings-visibility"));
    if (visSelect) visSelect.value = s.profile_visibility || "private";

    const curPwEmailWrap = asHtml(root.querySelector("[data-current-pw-email-wrap]"));
    const curPwEmailInput = asInput(document.getElementById("acct-email-current-pw"));
    if (curPwEmailWrap) curPwEmailWrap.hidden = !s.has_password;
    if (curPwEmailInput) curPwEmailInput.required = s.has_password;

    const curPwPassWrap = asHtml(root.querySelector("[data-current-pw-pass-wrap]"));
    const curPwPassInput = asInput(document.getElementById("acct-pw-current"));
    if (curPwPassWrap) curPwPassWrap.hidden = !s.has_password;
    if (curPwPassInput) curPwPassInput.required = s.has_password;

    const pwHeading = asHtml(root.querySelector("[data-password-heading]"));
    const pwSubmit = asButton(root.querySelector("[data-password-submit]"));
    if (pwHeading) pwHeading.textContent = s.has_password ? "Change password" : "Set a password";
    if (pwSubmit) pwSubmit.textContent = s.has_password ? "Update password" : "Set password";
  };

  const applyPrefsUi = (p: PreferencesPayload) => {
    loadedPrefs = p;
    const newsletter = asInput(document.getElementById("pref-newsletter"));
    const product = asInput(document.getElementById("pref-product"));
    const events = asInput(document.getElementById("pref-events"));
    if (newsletter) newsletter.checked = p.newsletter_opt_in;
    if (product) product.checked = p.product_updates_opt_in;
    if (events) events.checked = p.events_opt_in;
    const note = asHtml(root.querySelector("[data-prefs-suppression-note]"));
    if (note) note.hidden = !p.suppressed;
  };

  const applyProfileUi = (m: Partial<SafeMember>) => {
    const nameInput = asInput(document.getElementById("prof-name"));
    const roleSelect = asSelect(document.getElementById("prof-role"));
    const companyInput = asInput(document.getElementById("prof-company"));
    const websiteInput = asInput(document.getElementById("prof-website"));
    const linkedinInput = asInput(document.getElementById("prof-linkedin"));
    const bioInput = asTextarea(document.getElementById("prof-bio"));
    const placeSelect = asSelect(root.querySelector("[data-prof-place-type]"));
    const coSelect = asSelect(root.querySelector("[data-prof-place-co]"));
    const usSelect = asSelect(root.querySelector("[data-prof-place-us]"));
    const intlInput = asInput(root.querySelector("[data-prof-place-intl]"));

    if (nameInput && m.display_name !== undefined) nameInput.value = m.display_name ?? "";
    const settingsNameInput = asInput(document.getElementById("acct-settings-name"));
    if (settingsNameInput && m.display_name !== undefined) settingsNameInput.value = m.display_name ?? "";
    if (roleSelect && m.role !== undefined) roleSelect.value = m.role ?? "";
    if (companyInput && m.company !== undefined) companyInput.value = m.company ?? "";
    if (websiteInput && m.website_url !== undefined) websiteInput.value = m.website_url ?? "";
    if (linkedinInput && m.linkedin_url !== undefined) linkedinInput.value = m.linkedin_url ?? "";
    if (bioInput && m.bio !== undefined) bioInput.value = m.bio ?? "";

    if (m.region !== undefined) {
      const parsed = splitRegion(m.region);
      if (placeSelect) placeSelect.value = parsed.place_type;
      if (coSelect) coSelect.value = parsed.colorado_region;
      if (usSelect) usSelect.value = parsed.us_state;
      if (intlInput) intlInput.value = parsed.country;
      syncProfilePlace();
    }
  };

  const syncProfilePlace = () => {
    const placeSelect = asSelect(root.querySelector("[data-prof-place-type]"));
    const val = placeSelect?.value ?? "";
    const groups: Array<[string, string, boolean]> = [
      ["colorado", "[data-prof-place-co]", val === "colorado"],
      ["us_state", "[data-prof-place-us]", val === "us_state"],
      ["international", "[data-prof-place-intl]", val === "international"],
    ];
    for (const [key, sel, active] of groups) {
      const wrap = asHtml(root.querySelector(`[data-prof-place-wrap="${key}"]`));
      const field = root.querySelector(sel);
      if (wrap) wrap.hidden = !active;
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) {
        field.disabled = !active;
      }
    }
  };

  const applyQuestsUi = (quests: QuestEntry[]) => {
    const map = new Map<string, QuestEntry>();
    for (const q of quests) map.set(q.quest_id, q);

    const completedSet = new Set(quests.filter((q) => q.completed).map((q) => q.quest_id));
    const mainDone = MAIN_QUESTS.filter((q) => completedSet.has(q.id)).length;
    const nextMainQuestId = MAIN_QUESTS.find((q) => !completedSet.has(q.id))?.id ?? null;

    let generalDone = 0;
    for (const q of quests) {
      if (q.completed && q.quest_id !== FOUNDERS_GUILD_QUEST.id) generalDone += 1;

      const card = asHtml(root.querySelector(`[data-quest-card="${q.quest_id}"]`));
      const badge = asHtml(root.querySelector(`[data-quest-badge="${q.quest_id}"]`));
      const dateEl = asHtml(root.querySelector(`[data-quest-date="${q.quest_id}"]`));
      const btn = asButton(root.querySelector(`[data-complete-quest="${q.quest_id}"]`));
      const isNextMain = q.quest_id === nextMainQuestId;

      if (card) {
        if (isNextMain) card.dataset.questNext = "true";
        else delete card.dataset.questNext;
      }

      if (badge) {
        if (q.completed) {
          badge.textContent = "Completed";
          badge.className = "hall-badge hall-badge--pine";
        } else if (isNextMain) {
          badge.textContent = "Next Quest";
          badge.className = "hall-badge hall-badge--gold";
        } else {
          badge.textContent = q.quest_id === FOUNDERS_GUILD_QUEST.id ? "Not completed" : "Available";
          badge.className = "hall-badge";
        }
      }
      if (dateEl) {
        if (q.completed && q.completed_at) {
          dateEl.textContent = `Completed ${formatDate(q.completed_at)}`;
          dateEl.hidden = false;
        } else {
          dateEl.hidden = true;
        }
      }
      if (btn && q.completed) {
        btn.disabled = true;
        btn.textContent = "Completed";
      }
    }

    const summary = asHtml(root.querySelector("[data-quests-summary]"));
    const mainSummary = asHtml(root.querySelector("[data-main-quests-summary]"));
    const pctEl = asHtml(root.querySelector("[data-quests-pct]"));
    const bar = asHtml(root.querySelector("[data-quests-bar]"));
    const fill = asHtml(root.querySelector("[data-quests-fill]"));
    const pct = Math.round((generalDone / GENERAL_QUEST_TOTAL) * 100);

    if (summary) summary.textContent = `${generalDone} of ${GENERAL_QUEST_TOTAL} general community quests completed`;
    if (mainSummary) mainSummary.textContent = `Main Storyline: ${mainDone} of ${MAIN_QUESTS.length}`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (bar) bar.setAttribute("aria-valuenow", String(generalDone));
    if (fill) fill.style.width = `${pct}%`;
  };

  const renderEmpty = (container: HTMLElement | null, text: string) => {
    if (!container) return;
    container.replaceChildren();
    const p = document.createElement("p");
    p.className = "meta";
    p.textContent = text;
    container.appendChild(p);
  };

  const applyActivityUi = (activity: ActivityPayload) => {
    const unverifiedHint =
      activity.email_verified === false
        ? "Verify your email address on Account Settings to view activity linked to your email."
        : null;
    const ratingsWrap = asHtml(root.querySelector("[data-activity-ratings]"));
    if (ratingsWrap) {
      if (unverifiedHint) {
        renderEmpty(ratingsWrap, unverifiedHint);
      } else if (activity.ratings.length === 0) {
        renderEmpty(ratingsWrap, "No verified ratings recorded for your account yet.");
      } else {
        const ul = document.createElement("ul");
        ul.className = "acct-list";
        for (const r of activity.ratings) {
          const li = document.createElement("li");
          li.className = "acct-session-row";
          const info = document.createElement("div");
          info.className = "acct-session-info";
          const strong = document.createElement("strong");
          strong.textContent = `${r.target_type}: ${r.target_id}`;
          const meta = document.createElement("span");
          meta.className = "meta";
          meta.textContent = `Score ${r.weighted_score.toFixed(1)} · ${r.edition} · ${formatDate(r.updated_at ?? r.created_at)}`;
          info.appendChild(strong);
          info.appendChild(meta);
          li.appendChild(info);
          if (r.archived) {
            const archivedNote = document.createElement("span");
            archivedNote.className = "meta";
            archivedNote.textContent = "Archived (no longer listed)";
            li.appendChild(archivedNote);
          } else {
            const editLink = document.createElement("a");
            editLink.className = "btn btn--stone";
            editLink.href = `${fanRatePathFor(r.target_type)}?target=${encodeURIComponent(r.target_id)}#rate-karma`;
            editLink.textContent = "Edit rating";
            li.appendChild(editLink);
          }
          ul.appendChild(li);
        }
        ratingsWrap.replaceChildren(ul);
      }
    }

    const eventsWrap = asHtml(root.querySelector("[data-activity-events]"));
    if (eventsWrap) {
      if (unverifiedHint) {
        renderEmpty(eventsWrap, unverifiedHint);
      } else if (activity.event_submissions.length === 0) {
        renderEmpty(eventsWrap, "No event submissions recorded for this email yet.");
      } else {
        const ul = document.createElement("ul");
        ul.className = "acct-list";
        for (const ev of activity.event_submissions) {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          strong.textContent = ev.title;
          const meta = document.createElement("span");
          meta.className = "meta";
          meta.textContent = `${ev.region} · ${ev.status} · ${formatDate(ev.start_iso)}`;
          li.appendChild(strong);
          li.appendChild(meta);
          ul.appendChild(li);
        }
        eventsWrap.replaceChildren(ul);
      }
    }

    const resWrap = asHtml(root.querySelector("[data-activity-resources]"));
    if (resWrap) {
      if (unverifiedHint) {
        renderEmpty(resWrap, unverifiedHint);
      } else if (activity.resource_suggestions.length === 0) {
        renderEmpty(resWrap, "No resource suggestions recorded for this email yet.");
      } else {
        const ul = document.createElement("ul");
        ul.className = "acct-list";
        for (const rs of activity.resource_suggestions) {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          strong.textContent = rs.name;
          const meta = document.createElement("span");
          meta.className = "meta";
          meta.textContent = `${rs.status} · ${formatDate(rs.created_at)}`;
          li.appendChild(strong);
          li.appendChild(meta);
          ul.appendChild(li);
        }
        resWrap.replaceChildren(ul);
      }
    }

    const srcWrap = asHtml(root.querySelector("[data-activity-sources]"));
    if (srcWrap) {
      if (activity.sources.length === 0) {
        renderEmpty(srcWrap, "No onboarding sources recorded yet.");
      } else {
        const ul = document.createElement("ul");
        ul.className = "acct-list";
        for (const src of activity.sources) {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          strong.textContent = src.source_channel.replaceAll("_", " ");
          const meta = document.createElement("span");
          meta.className = "meta";
          meta.textContent = formatDate(src.recorded_at);
          li.appendChild(strong);
          li.appendChild(meta);
          ul.appendChild(li);
        }
        srcWrap.replaceChildren(ul);
      }
    }
  };

  const applySessionsUi = (sessions: SessionEntry[]) => {
    const listWrap = asHtml(root.querySelector("[data-sessions-list]"));
    if (!listWrap) return;
    if (sessions.length === 0) {
      renderEmpty(listWrap, "No active sessions found.");
      return;
    }
    const ul = document.createElement("ul");
    ul.className = "acct-list";
    for (const s of sessions) {
      const li = document.createElement("li");
      li.className = "acct-session-row";

      const info = document.createElement("div");
      info.className = "acct-session-info";
      const title = document.createElement("strong");
      title.textContent = s.is_current ? "Current browser session" : `Session ${s.session_id.slice(0, 6)}`;
      const meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = `Started ${formatDate(s.created_at)} · Last active ${formatDate(s.last_seen_at)} · Expires ${formatDate(s.expires_at)}`;
      info.appendChild(title);
      info.appendChild(meta);

      const revokeBtn = document.createElement("button");
      revokeBtn.type = "button";
      revokeBtn.className = "btn btn--stone";
      revokeBtn.textContent = s.is_current ? "Sign out" : "Revoke";
      revokeBtn.addEventListener("click", async () => {
        const sessionsStatus = asHtml(root.querySelector("[data-sessions-status]"));
        revokeBtn.disabled = true;
        const res = await apiJson<{ ok: boolean; signed_out?: boolean }>("/api/account/sessions", {
          method: "POST",
          body: JSON.stringify({ action: "revoke", session_id: s.session_id }),
        });
        if (!res.ok) {
          revokeBtn.disabled = false;
          showFeedback(sessionsStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
          return;
        }
        if (res.data.signed_out) {
          clearLoggedInCookie();
          window.location.assign("/login/?signed_out=1");
          return;
        }
        showFeedback(sessionsStatus, "Session revoked.", "ok");
        const next = await apiJson<{ sessions: SessionEntry[] }>("/api/account/sessions");
        if (next.ok && Array.isArray(next.data.sessions)) applySessionsUi(next.data.sessions);
      });

      li.appendChild(info);
      li.appendChild(revokeBtn);
      ul.appendChild(li);
    }
    listWrap.replaceChildren(ul);
  };

  const renderLinkedProviders = (providers: LinkedProvider[]) => {
    const listWrap = asHtml(root.querySelector("[data-oauth-linked-list]"));
    if (!listWrap) return;
    if (providers.length === 0) {
      const p = document.createElement("p");
      p.className = "meta";
      p.textContent = "No connected sign-in providers yet.";
      listWrap.replaceChildren(p);
      return;
    }
    const ul = document.createElement("ul");
    ul.className = "acct-oauth-linked-ul";
    ul.setAttribute("role", "list");
    for (const item of providers) {
      const li = document.createElement("li");
      li.className = "acct-oauth-linked-item";

      const info = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = getProviderLabel(item.provider);
      info.appendChild(title);

      const meta = document.createElement("span");
      meta.className = "meta";
      const details: string[] = [];
      if (item.username) details.push(`@${item.username}`);
      if (item.email) details.push(item.email);
      if (item.ai_client_id) details.push(`MCP: ${item.ai_client_id}`);
      details.push(`Added ${formatDate(item.created_at)}`);
      meta.textContent = ` · ${details.join(" · ")}`;
      info.appendChild(meta);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn--stone";
      btn.textContent = "Disconnect";
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const oauthStatus = asHtml(root.querySelector("[data-oauth-settings-status]"));
        const res = await apiJson<{ ok: boolean }>("/api/account/oauth/unlink", {
          method: "POST",
          body: JSON.stringify({ identity_id: item.id }),
        });
        btn.disabled = false;
        if (!res.ok) {
          showFeedback(oauthStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
          return;
        }
        showFeedback(oauthStatus, `${getProviderLabel(item.provider)} disconnected.`, "ok");
        const refreshed = await apiJson<{ settings: SettingsPayload; linked_providers?: LinkedProvider[] }>(
          "/api/account/settings",
        );
        if (refreshed.ok && refreshed.data.settings) applySettingsUi(refreshed.data.settings);
        if (refreshed.ok && Array.isArray(refreshed.data.linked_providers)) {
          renderLinkedProviders(refreshed.data.linked_providers);
        }
      });

      li.appendChild(info);
      li.appendChild(btn);
      ul.appendChild(li);
    }
    listWrap.replaceChildren(ul);
  };

  const applyClaimsUi = (certData: CertPayload | null, claimsData: ClaimsPayload | null) => {
    const emailVerified = claimsData?.email_verified ?? certData?.email_verified ?? false;
    const certified = claimsData?.certified ?? certData?.certified ?? false;

    const emailBadge = asHtml(root.querySelector("[data-claims-email-badge]"));
    if (emailBadge) {
      emailBadge.textContent = emailVerified ? "Email verified" : "Email unverified";
      emailBadge.className = emailVerified ? "hall-badge hall-badge--pine" : "hall-badge hall-badge--gold";
    }
    const certBadge = asHtml(root.querySelector("[data-claims-cert-badge]"));
    if (certBadge) {
      certBadge.textContent = certified ? "Steward Certified" : "Certification required";
      certBadge.className = certified ? "hall-badge hall-badge--pine" : "hall-badge";
    }

    const certComplete = asHtml(root.querySelector("[data-cert-complete]"));
    const certFormEl = root.querySelector("[data-form='steward-cert']");
    const certForm = certFormEl instanceof HTMLFormElement ? certFormEl : null;
    const certVersionEl = asHtml(root.querySelector("[data-cert-version]"));
    const certScoreEl = asHtml(root.querySelector("[data-cert-score]"));
    const certDateEl = asHtml(root.querySelector("[data-cert-date]"));
    const certQuestionsWrap = asHtml(root.querySelector("[data-cert-questions]"));
    const certGateNote = asHtml(root.querySelector("[data-claim-gate-note]"));
    const certSubmitBtn = asButton(root.querySelector("[data-cert-submit]"));
    const claimSubmitBtn = asButton(root.querySelector("[data-claim-submit]"));
    if (certSubmitBtn) {
      certSubmitBtn.disabled = !emailVerified;
    }

    if (certified && certData?.certification) {
      if (certComplete) certComplete.hidden = false;
      if (certForm) certForm.hidden = true;
      if (certVersionEl) certVersionEl.textContent = certData.certification.cert_version;
      if (certScoreEl) certScoreEl.textContent = `${certData.certification.score}/5`;
      if (certDateEl) certDateEl.textContent = formatDate(certData.certification.attested_at);
    } else if (certData) {
      if (certComplete) certComplete.hidden = true;
      if (certForm) {
        certForm.hidden = false;
        certForm.dataset.certVersion = certData.cert_version;
      }
      if (certQuestionsWrap && certQuestionsWrap.childElementCount === 0) {
        const frag = document.createDocumentFragment();
        certData.questions.forEach((q, idx) => {
          const fieldset = document.createElement("fieldset");
          fieldset.className = "acct-cert-q";
          const legend = document.createElement("legend");
          legend.textContent = `${idx + 1}. ${q.pillar}: ${q.prompt}`;
          fieldset.appendChild(legend);
          for (const opt of q.options) {
            const label = document.createElement("label");
            label.className = "check";
            const radio = document.createElement("input");
            radio.type = "radio";
            radio.name = `q_${q.id}`;
            radio.value = opt.id;
            radio.required = true;
            const span = document.createElement("span");
            span.textContent = opt.label;
            label.appendChild(radio);
            label.appendChild(span);
            fieldset.appendChild(label);
          }
          frag.appendChild(fieldset);
        });
        certQuestionsWrap.replaceChildren(frag);
      }
    }

    if (certGateNote) {
      if (!emailVerified) {
        certGateNote.textContent = "Verify your email address on Account Settings before claiming a profile.";
      } else if (!certified) {
        certGateNote.textContent = "Pass Step 1 (Steward Certification) above to unlock profile claiming.";
      } else {
        certGateNote.textContent = "You are Steward Certified. Claims are matched against verified work domains or sent for Tier 2 manual review.";
      }
    }
    if (claimSubmitBtn) {
      claimSubmitBtn.disabled = !(emailVerified && certified);
    }

    const claimsListWrap = asHtml(root.querySelector("[data-claims-list]"));
    const claims = claimsData?.claims ?? [];
    if (claimsListWrap) {
      if (claims.length === 0) {
        renderEmpty(claimsListWrap, "No profile claims submitted yet.");
      } else {
        const wrap = document.createElement("div");
        wrap.className = "acct-list";
        for (const c of claims) {
          const card = document.createElement("article");
          card.className = "acct-claim-card";

          const head = document.createElement("div");
          head.className = "acct-claim-head";
          const title = document.createElement("strong");
          title.textContent = `${c.display_name} (${c.directory_type})`;
          const badge = document.createElement("span");
          badge.className =
            c.status === "verified"
              ? "hall-badge hall-badge--pine"
              : c.status === "disputed" || c.status === "pending"
                ? "hall-badge hall-badge--gold"
                : "hall-badge";
          badge.textContent = c.status;
          head.appendChild(title);
          head.appendChild(badge);
          card.appendChild(head);

          const meta = document.createElement("span");
          meta.className = "meta";
          const targetPart = c.target_id && c.directory_type !== "startuper" ? `Target: ${c.target_id} · ` : "";
          meta.textContent = `${c.entity_kind} · ${targetPart}Role: ${c.role_title} · Method: ${c.verification_method.replaceAll("_", " ")} · Updated ${formatDate(c.updated_at)}`;
          card.appendChild(meta);

          if (c.status !== "revoked") {
            const actions = document.createElement("div");
            actions.className = "btn-row";

            let editForm: HTMLFormElement | null = null;
            if (c.status === "verified") {
              const editToggle = document.createElement("button");
              editToggle.type = "button";
              editToggle.className = "btn btn--stone";
              editToggle.textContent = "Request edit";
              actions.appendChild(editToggle);

              editForm = document.createElement("form");
              editForm.className = "acct-claim-edit-form";
              editForm.hidden = true;
              const descField = document.createElement("textarea");
              descField.name = "description";
              descField.rows = 2;
              descField.maxLength = 220;
              descField.placeholder = "Updated short description (max 220 chars)";
              const noteField = document.createElement("input");
              noteField.type = "text";
              noteField.name = "note";
              noteField.maxLength = 500;
              noteField.placeholder = "First-party source or note for maintainers";
              const submitEdit = document.createElement("button");
              submitEdit.type = "submit";
              submitEdit.className = "btn btn--gold";
              submitEdit.textContent = "Send edit request";
              editForm.appendChild(descField);
              editForm.appendChild(noteField);
              editForm.appendChild(submitEdit);

              editToggle.addEventListener("click", () => {
                if (editForm) editForm.hidden = !editForm.hidden;
              });
              editForm.addEventListener("submit", async (ev) => {
                ev.preventDefault();
                const claimsStatusEl = asHtml(root.querySelector("[data-claims-status]"));
                const fd = new FormData(editForm!);
                const description = String(fd.get("description") ?? "").trim();
                const note = String(fd.get("note") ?? "").trim();
                if (!description && !note) {
                  showFeedback(claimsStatusEl, "Enter a description update or note before submitting.", "error");
                  return;
                }
                const payload: Record<string, string> = {};
                if (description) payload.description = description;
                if (note) payload.note = note;
                const res = await apiJson<{ ok: boolean }>("/api/claims", {
                  method: "PATCH",
                  body: JSON.stringify({ action: "request_edit", claim_id: c.id, payload }),
                });
                if (!res.ok) {
                  showFeedback(claimsStatusEl, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
                  return;
                }
                showFeedback(claimsStatusEl, "Edit request submitted for review.", "ok");
                await refreshClaimsTab();
              });
            }

            const unclaimBtn = document.createElement("button");
            unclaimBtn.type = "button";
            unclaimBtn.className = "btn btn--quiet";
            unclaimBtn.textContent = "Unclaim";
            unclaimBtn.addEventListener("click", async () => {
              const claimsStatusEl = asHtml(root.querySelector("[data-claims-status]"));
              unclaimBtn.disabled = true;
              const res = await apiJson<{ ok: boolean }>("/api/claims", {
                method: "PATCH",
                body: JSON.stringify({ action: "unclaim", claim_id: c.id }),
              });
              if (!res.ok) {
                unclaimBtn.disabled = false;
                showFeedback(claimsStatusEl, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
                return;
              }
              showFeedback(claimsStatusEl, "Profile unclaimed.", "ok");
              await refreshClaimsTab();
            });
            actions.appendChild(unclaimBtn);
            card.appendChild(actions);
            if (editForm) card.appendChild(editForm);
          }

          wrap.appendChild(card);
        }
        claimsListWrap.replaceChildren(wrap);
      }
    }

    const editsWrap = asHtml(root.querySelector("[data-claim-edits-list]"));
    const edits = claimsData?.edit_requests ?? [];
    if (editsWrap) {
      if (edits.length === 0) {
        renderEmpty(editsWrap, "No edit requests yet.");
      } else {
        const ul = document.createElement("ul");
        ul.className = "acct-list";
        for (const e of edits) {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          strong.textContent = `Edit ${e.id.slice(0, 8)} · ${e.status}`;
          const meta = document.createElement("span");
          meta.className = "meta";
          meta.textContent = `Submitted ${formatDate(e.created_at)}`;
          li.appendChild(strong);
          li.appendChild(meta);
          ul.appendChild(li);
        }
        editsWrap.replaceChildren(ul);
      }
    }
  };

  const refreshClaimsTab = async () => {
    const [certRes, claimsRes] = await Promise.all([
      apiJson<CertPayload>("/api/claims/certification"),
      apiJson<ClaimsPayload>("/api/claims"),
    ]);
    applyClaimsUi(certRes.ok ? certRes.data : null, claimsRes.ok ? claimsRes.data : null);
  };

  const hydrateAllTabs = async () => {
    const [settingsRes, prefsRes, profileRes, questsRes, activityRes, sessionsRes, certRes, claimsRes] = await Promise.all([
      apiJson<{ settings: SettingsPayload; linked_providers?: LinkedProvider[] }>("/api/account/settings"),
      apiJson<{ preferences: PreferencesPayload }>("/api/account/preferences"),
      apiJson<{ profile: Partial<SafeMember> }>("/api/account/profile"),
      apiJson<{ quests: QuestEntry[] }>("/api/quests/list"),
      apiJson<{ activity: ActivityPayload }>("/api/account/activity"),
      apiJson<{ sessions: SessionEntry[] }>("/api/account/sessions"),
      apiJson<CertPayload>("/api/claims/certification"),
      apiJson<ClaimsPayload>("/api/claims"),
    ]);

    if (settingsRes.ok && settingsRes.data.settings) applySettingsUi(settingsRes.data.settings);
    if (settingsRes.ok && Array.isArray(settingsRes.data.linked_providers)) {
      renderLinkedProviders(settingsRes.data.linked_providers);
    }
    if (prefsRes.ok && prefsRes.data.preferences) applyPrefsUi(prefsRes.data.preferences);
    if (profileRes.ok && profileRes.data.profile) applyProfileUi(profileRes.data.profile);
    if (questsRes.ok && Array.isArray(questsRes.data.quests)) applyQuestsUi(questsRes.data.quests);
    if (activityRes.ok && activityRes.data.activity) applyActivityUi(activityRes.data.activity);
    if (sessionsRes.ok && Array.isArray(sessionsRes.data.sessions)) applySessionsUi(sessionsRes.data.sessions);
    applyClaimsUi(certRes.ok ? certRes.data : null, claimsRes.ok ? claimsRes.data : null);
    const verifiedForSecurity = settingsRes.ok && settingsRes.data.settings
      ? settingsRes.data.settings.email_verified
      : (currentMember?.email_verified ?? false);
    await Promise.all([
      securityTab.hydrate({ email_verified: verifiedForSecurity }),
      aiAppsTab.hydrate({ email_verified: verifiedForSecurity }),
    ]);
  };

  const revealPortal = async (member: SafeMember) => {
    currentMember = member;
    currentHasPassword = member.has_password;
    if (guestView) guestView.hidden = true;
    if (shell) shell.hidden = false;
    updateHeaderSummary(member);
    applyProfileUi(member);
    await syncGuestQuestsToAccount({ email: member.email, ignoreCookieHint: true });
    await hydrateAllTabs();
  };

  // Wire MCP AI-of-choice selector & copy buttons (client-only localStorage).
  const mcpWrap = asHtml(root.querySelector("[data-mcp-prefs]"));
  if (mcpWrap) {
    let clients: McpClientSpec[] = [];
    try {
      clients = JSON.parse(mcpWrap.dataset.mcpClients ?? "[]") as McpClientSpec[];
    } catch {
      clients = [];
    }
    const select = asSelect(mcpWrap.querySelector("[data-mcp-select]"));
    const cmdWrap = asHtml(mcpWrap.querySelector("[data-mcp-cmd-wrap]"));
    const cmdLabel = asHtml(mcpWrap.querySelector("[data-mcp-cmd-label]"));
    const cmdEl = asHtml(mcpWrap.querySelector("[data-mcp-command]"));
    const copyCmdBtn = asButton(mcpWrap.querySelector("[data-copy-command]"));
    const noteEl = asHtml(mcpWrap.querySelector("[data-mcp-note]"));
    const mcpStatus = asHtml(mcpWrap.querySelector("[data-mcp-status]"));

    const renderClient = (id: string) => {
      const client = clients.find((c) => c.id === id) ?? clients[0];
      if (!client) return;
      if (cmdWrap && cmdEl && copyCmdBtn) {
        if (client.command) {
          if (cmdLabel) cmdLabel.textContent = "Setup command";
          cmdEl.textContent = client.command;
          delete cmdEl.dataset.promptMode;
          copyCmdBtn.textContent = "Copy command";
          copyCmdBtn.dataset.copyText = client.command;
          cmdWrap.hidden = false;
        } else if (client.prompt) {
          if (cmdLabel) cmdLabel.textContent = client.promptHint || "AI setup prompt";
          cmdEl.textContent = client.prompt;
          cmdEl.dataset.promptMode = "true";
          copyCmdBtn.textContent = "Copy prompt";
          copyCmdBtn.dataset.copyText = client.prompt;
          cmdWrap.hidden = false;
        } else {
          cmdWrap.hidden = true;
        }
      }
      if (noteEl) noteEl.textContent = client.note ?? "";
    };

    try {
      const saved = resolveAiClientId(window.localStorage.getItem(MCP_PREF_KEY));
      if (saved && select && clients.some((c) => c.id === saved)) {
        select.value = saved;
      }
    } catch {
      // Ignore storage restrictions.
    }
    if (select) {
      renderClient(select.value);
      select.addEventListener("change", () => {
        renderClient(select.value);
        try {
          window.localStorage.setItem(MCP_PREF_KEY, select.value);
        } catch {
          // Ignore storage restrictions.
        }
      });
    }

    for (const node of mcpWrap.querySelectorAll("[data-copy-text], [data-copy-command]")) {
      const btn = asButton(node);
      if (!btn) continue;
      btn.addEventListener("click", async () => {
        const text = btn.dataset.copyText ?? "";
        if (!text) return;
        try {
          await navigator.clipboard.writeText(text);
          showFeedback(mcpStatus, "Copied to clipboard.", "ok");
        } catch {
          showFeedback(mcpStatus, "Copy failed. Select the text and copy manually.", "error");
        }
      });
    }
  }

  // Wire Sign out button.
  signOutBtn?.addEventListener("click", async () => {
    signOutBtn.disabled = true;
    await apiJson("/api/auth/logout", { method: "POST" });
    clearLoggedInCookie();
    window.location.assign("/login/?signed_out=1");
  });

  // Wire Tab 1: Settings forms & resend verification.
  const settingsStatus = asHtml(root.querySelector("[data-settings-status]"));
  const resendBtn = asButton(root.querySelector("[data-resend-verify]"));
  resendBtn?.addEventListener("click", async () => {
    resendBtn.disabled = true;
    const res = await apiJson<{ settings: SettingsPayload; verification_sent?: boolean }>("/api/account/settings", {
      method: "PATCH",
      body: JSON.stringify({
        resend_verification: true,
        ...(initialNextPath ? { next: initialNextPath } : {}),
      }),
    });
    resendBtn.disabled = false;
    if (!res.ok) {
      showFeedback(settingsStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
      return;
    }
    if (res.data.settings) applySettingsUi(res.data.settings);
    if (res.data.verification_sent) {
      showFeedback(settingsStatus, "Verification email sent. Check your inbox.", "ok");
    } else {
      showFeedback(
        settingsStatus,
        "Verification email could not be sent right now. Please try again shortly.",
        "error",
      );
    }
  });

  const settingsGeneralForm = root.querySelector("[data-form='settings-general']");
  if (settingsGeneralForm instanceof HTMLFormElement) {
    settingsGeneralForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const fd = new FormData(settingsGeneralForm);
      const res = await apiJson<{ settings: SettingsPayload }>("/api/account/settings", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: String(fd.get("display_name") ?? ""),
          profile_visibility: String(fd.get("profile_visibility") ?? "private"),
        }),
      });
      if (!res.ok) {
        showFeedback(settingsStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
        return;
      }
      if (res.data.settings) {
        applySettingsUi(res.data.settings);
        void securityTab.syncUserDetails(
          res.data.settings.email,
          res.data.settings.display_name ?? res.data.settings.email,
        );
      }
      showFeedback(settingsStatus, "Settings saved.", "ok");
    });
  }

  const settingsEmailForm = root.querySelector("[data-form='settings-email']");
  if (settingsEmailForm instanceof HTMLFormElement) {
    const emailSubmit = asButton(settingsEmailForm.querySelector('button[type="submit"]'));
    let emailSubmitting = false;
    settingsEmailForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (emailSubmitting) return;
      emailSubmitting = true;
      if (emailSubmit) emailSubmit.disabled = true;
      try {
        const fd = new FormData(settingsEmailForm);
        const payload: Record<string, unknown> = { new_email: String(fd.get("new_email") ?? "").trim() };
        const curPw = String(fd.get("current_password") ?? "");
        if (currentHasPassword && curPw) payload.current_password = curPw;
        const res = await apiJson<{
          settings: SettingsPayload;
          verification_sent?: boolean;
          pending_email?: string;
        }>("/api/account/settings", {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          showFeedback(settingsStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
          return;
        }
        settingsEmailForm.reset();
        if (res.data.settings) applySettingsUi(res.data.settings);
        if (res.data.verification_sent) {
          showFeedback(
            settingsStatus,
            `Verification link sent to ${res.data.pending_email ?? "your new email"}. Your current email stays active until you confirm it.`,
            "ok",
          );
        } else {
          showFeedback(
            settingsStatus,
            "Could not send the verification email right now. Your current email has not been changed.",
            "error",
          );
        }
      } finally {
        emailSubmitting = false;
        if (emailSubmit) emailSubmit.disabled = false;
      }
    });
  }

  const settingsPwForm = root.querySelector("[data-form='settings-password']");
  if (settingsPwForm instanceof HTMLFormElement) {
    settingsPwForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const fd = new FormData(settingsPwForm);
      const newPw = String(fd.get("new_password") ?? "");
      if (newPw.length < 10) {
        showFeedback(settingsStatus, "New password must be at least 10 characters.", "error");
        return;
      }
      const payload: Record<string, unknown> = { new_password: newPw };
      const curPw = String(fd.get("current_password") ?? "");
      if (currentHasPassword && curPw) payload.current_password = curPw;
      const res = await apiJson<{ settings: SettingsPayload }>("/api/account/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        showFeedback(settingsStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
        return;
      }
      settingsPwForm.reset();
      if (res.data.settings) applySettingsUi(res.data.settings);
      showFeedback(settingsStatus, "Password saved and other sessions signed out.", "ok");
      const sessionsRes = await apiJson<{ sessions: SessionEntry[] }>("/api/account/sessions");
      if (sessionsRes.ok && Array.isArray(sessionsRes.data.sessions)) applySessionsUi(sessionsRes.data.sessions);
    });
  }

  // Wire Tab 2: Preferences form.
  const prefsForm = root.querySelector("[data-form='preferences']");
  const prefsStatus = asHtml(root.querySelector("[data-prefs-status]"));
  if (prefsForm instanceof HTMLFormElement) {
    prefsForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!loadedPrefs) {
        showFeedback(prefsStatus, "Preferences are still loading. Try again in a moment.", "error");
        return;
      }
      const newsletter = asInput(document.getElementById("pref-newsletter"))?.checked ?? false;
      const product = asInput(document.getElementById("pref-product"))?.checked ?? false;
      const events = asInput(document.getElementById("pref-events"))?.checked ?? false;
      const payload: Record<string, boolean> = {
        product_updates_opt_in: product,
        events_opt_in: events,
      };
      // Only send newsletter_opt_in when changed so unrelated saves never trigger suppression.
      if (newsletter !== loadedPrefs.newsletter_opt_in) {
        payload.newsletter_opt_in = newsletter;
      }
      const res = await apiJson<{ preferences: PreferencesPayload }>("/api/account/preferences", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        showFeedback(prefsStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
        return;
      }
      if (res.data.preferences) applyPrefsUi(res.data.preferences);
      showFeedback(prefsStatus, "Preferences saved.", "ok");
    });
  }

  // Wire Quest completion buttons (Tab 2 & Tab 3).
  const questsStatus = asHtml(root.querySelector("[data-quests-status]"));
  const mcpStatus = asHtml(root.querySelector("[data-mcp-status]"));
  for (const node of root.querySelectorAll("[data-complete-quest]")) {
    const btn = asButton(node);
    if (!btn) continue;
    btn.addEventListener("click", async () => {
      const questId = btn.dataset.completeQuest;
      if (!questId) return;
      btn.disabled = true;
      const res = await apiJson<{ ok: boolean }>("/api/quests/complete", {
        method: "POST",
        body: JSON.stringify({ quest_id: questId }),
      });
      if (!res.ok) {
        btn.disabled = false;
        const msg = ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable;
        showFeedback(btn.closest("[data-mcp-prefs]") ? mcpStatus : questsStatus, msg, "error");
        return;
      }
      const listRes = await apiJson<{ quests: QuestEntry[] }>("/api/quests/list");
      if (listRes.ok && Array.isArray(listRes.data.quests)) applyQuestsUi(listRes.data.quests);
      showFeedback(
        btn.closest("[data-mcp-prefs]") ? mcpStatus : questsStatus,
        "Quest marked complete.",
        "ok",
      );
    });
  }

  // Wire Tab 4: Profile & Region form.
  const profPlaceSelect = asSelect(root.querySelector("[data-prof-place-type]"));
  profPlaceSelect?.addEventListener("change", syncProfilePlace);
  syncProfilePlace();

  const profileForm = root.querySelector("[data-form='profile']");
  const profileStatus = asHtml(root.querySelector("[data-profile-status]"));
  if (profileForm instanceof HTMLFormElement) {
    profileForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const fd = new FormData(profileForm);
      const rawWebsite = String(fd.get("website_url") ?? "").trim();
      const rawLinkedin = String(fd.get("linkedin_url") ?? "").trim();
      const websiteNorm = rawWebsite ? normalizeWebsiteUrl(rawWebsite) : null;
      const linkedinNorm = rawLinkedin ? normalizeLinkedInUrl(rawLinkedin) : null;

      if (rawWebsite && !websiteNorm) {
        showFeedback(profileStatus, "Enter a valid http(s) company website URL or leave it blank.", "error");
        return;
      }
      if (rawLinkedin && !linkedinNorm) {
        showFeedback(profileStatus, "Enter a valid linkedin.com profile link or leave it blank.", "error");
        return;
      }

      const res = await apiJson<{ profile: Partial<SafeMember> }>("/api/account/profile", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: String(fd.get("display_name") ?? "").trim() || null,
          role: String(fd.get("role") ?? "").trim() || null,
          company: String(fd.get("company") ?? "").trim() || null,
          website_url: websiteNorm,
          linkedin_url: linkedinNorm,
          region: composeRegion(fd),
          bio: String(fd.get("bio") ?? "").trim() || null,
        }),
      });
      if (!res.ok) {
        showFeedback(profileStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
        return;
      }
      if (res.data.profile) {
        applyProfileUi(res.data.profile);
        if (currentMember) {
          currentMember = { ...currentMember, ...res.data.profile };
          updateHeaderSummary(currentMember);
        }
      }
      showFeedback(profileStatus, "Profile saved.", "ok");
    });
  }

  // Wire Tab 6: Revoke other sessions & native delete confirmation <dialog>.
  const revokeOthersBtn = asButton(root.querySelector("[data-revoke-others]"));
  const sessionsStatus = asHtml(root.querySelector("[data-sessions-status]"));
  revokeOthersBtn?.addEventListener("click", async () => {
    revokeOthersBtn.disabled = true;
    const res = await apiJson<{ revoked_count: number }>("/api/account/sessions", {
      method: "POST",
      body: JSON.stringify({ action: "revoke_others" }),
    });
    revokeOthersBtn.disabled = false;
    if (!res.ok) {
      showFeedback(sessionsStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
      return;
    }
    showFeedback(sessionsStatus, `Signed out ${res.data.revoked_count ?? 0} other session(s).`, "ok");
    const listRes = await apiJson<{ sessions: SessionEntry[] }>("/api/account/sessions");
    if (listRes.ok && Array.isArray(listRes.data.sessions)) applySessionsUi(listRes.data.sessions);
  });

  const deleteDialogNode = document.getElementById("delete-account-dialog");
  const deleteDialog = deleteDialogNode instanceof HTMLDialogElement ? deleteDialogNode : null;
  const deleteOpenBtn = asButton(root.querySelector("[data-delete-open]"));
  const deleteConfirmBtn = asButton(root.querySelector("[data-delete-confirm]"));
  const deleteSuppressBox = asInput(root.querySelector("[data-delete-suppress]"));
  const deleteStatus = asHtml(root.querySelector("[data-delete-status]"));

  deleteOpenBtn?.addEventListener("click", () => {
    showFeedback(deleteStatus, null);
    if (deleteDialog && typeof deleteDialog.showModal === "function") {
      deleteDialog.showModal();
    }
  });

  deleteConfirmBtn?.addEventListener("click", async () => {
    deleteConfirmBtn.disabled = true;
    showFeedback(deleteStatus, null);
    const res = await apiJson<{ ok: boolean; deleted?: boolean }>("/api/account/delete", {
      method: "POST",
      body: JSON.stringify({ suppress_email: deleteSuppressBox?.checked ?? true }),
    });
    if (!res.ok) {
      deleteConfirmBtn.disabled = false;
      showFeedback(deleteStatus, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
      return;
    }
    clearLoggedInCookie();
    window.location.assign("/login/?deleted=1");
  });

  // Wire Tab 7: Steward Certification, Claim creation, and ?claim=&target= pre-fill.
  const claimDirSelect = asSelect(document.getElementById("claim-directory-type"));
  const claimKindSelect = asSelect(document.getElementById("claim-entity-kind"));
  const claimTargetWrap = asHtml(root.querySelector("[data-claim-target-wrap]"));
  const claimTargetInput = asInput(document.getElementById("claim-target-id"));
  const syncClaimFormFields = () => {
    const dir = claimDirSelect?.value ?? "startuper";
    const isStartuper = dir === "startuper";
    if (claimTargetWrap) claimTargetWrap.hidden = isStartuper;
    if (claimTargetInput) claimTargetInput.disabled = isStartuper;
    if (isStartuper && claimKindSelect) {
      claimKindSelect.value = "individual";
    } else if (!isStartuper && claimKindSelect && claimKindSelect.value === "individual" && dir === "economic-development") {
      claimKindSelect.value = "organization";
    } else if (!isStartuper && claimKindSelect && claimKindSelect.value === "individual" && (dir === "startup" || dir === "sponsor")) {
      claimKindSelect.value = "organization";
    }
  };
  claimDirSelect?.addEventListener("change", syncClaimFormFields);
  const initialParams = new URLSearchParams(window.location.search);
  const prefillClaim = initialParams.get("claim");
  const prefillTarget = initialParams.get("target");
  const prefillEntityKind = initialParams.get("entity_kind");
  if (prefillClaim && claimDirSelect && [...claimDirSelect.options].some((o) => o.value === prefillClaim)) {
    claimDirSelect.value = prefillClaim;
    if (claimTargetInput && prefillTarget && prefillClaim !== "startuper") {
      claimTargetInput.value = prefillTarget;
    }
    if (claimKindSelect) {
      const safeKind = sanitizeClaimEntityKind(prefillEntityKind);
      if (prefillClaim === "startuper") {
        claimKindSelect.value = "individual";
      } else if (safeKind) {
        claimKindSelect.value = safeKind;
      }
    }
    tabsCtrl?.selectTab("claims", { focus: false, updateHash: false });
  }
  syncClaimFormFields();

  const certFormNode = root.querySelector("[data-form='steward-cert']");
  const certStatusEl = asHtml(root.querySelector("[data-cert-status]"));
  if (certFormNode instanceof HTMLFormElement) {
    certFormNode.addEventListener("submit", async (event) => {
      event.preventDefault();
      const fd = new FormData(certFormNode);
      const answers: Record<string, string> = {};
      for (const [k, v] of fd.entries()) {
        if (k.startsWith("q_")) answers[k.slice(2)] = String(v);
      }
      const res = await apiJson<{
        ok: boolean;
        passed?: boolean;
        score?: number;
        total?: number;
        explanations?: Array<{ pillar: string; explanation: string }>;
      }>("/api/claims/certification", {
        method: "POST",
        body: JSON.stringify({
          cert_version: certFormNode.dataset.certVersion ?? "2026-12-24",
          answers,
          attested: true,
        }),
      });
      if (!res.ok) {
        showFeedback(certStatusEl, ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
        return;
      }
      if (!res.data.passed) {
        const missedText = (res.data.explanations ?? []).map((e) => `${e.pillar}: ${e.explanation}`).join(" ");
        showFeedback(
          certStatusEl,
          `Score ${res.data.score ?? 0}/${res.data.total ?? 5}. Pass all 5 to unlock claiming. ${missedText}`,
          "error",
        );
        return;
      }
      showFeedback(certStatusEl, "Steward Certification passed (5/5)! You can now submit a claim below.", "ok");
      await refreshClaimsTab();
      const questsRes = await apiJson<{ quests: QuestEntry[] }>("/api/quests/list");
      if (questsRes.ok && Array.isArray(questsRes.data.quests)) applyQuestsUi(questsRes.data.quests);
    });
  }

  const claimCreateForm = root.querySelector("[data-form='claim-create']");
  const claimsStatusEl = asHtml(root.querySelector("[data-claims-status]"));
  if (claimCreateForm instanceof HTMLFormElement) {
    const submitBtn = asButton(claimCreateForm.querySelector("[data-claim-submit]"));
    let claimSubmitting = false;
    claimCreateForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (claimSubmitting) return;
      const fd = new FormData(claimCreateForm);
      const directoryType = String(fd.get("directory_type") ?? "startuper");
      const rawWebsite = String(fd.get("website_url") ?? "").trim();
      const rawLinkedin = String(fd.get("linkedin_url") ?? "").trim();
      const websiteNorm = rawWebsite ? normalizeWebsiteUrl(rawWebsite) : null;
      const linkedinNorm = rawLinkedin ? normalizeLinkedInUrl(rawLinkedin) : null;

      if (rawWebsite && !websiteNorm) {
        showFeedback(claimsStatusEl, "Enter a valid http(s) website URL or leave it blank.", "error");
        return;
      }
      if (rawLinkedin && !linkedinNorm) {
        showFeedback(claimsStatusEl, "Enter a valid https://linkedin.com profile URL or leave it blank.", "error");
        return;
      }

      const targetId = directoryType === "startuper" ? null : String(fd.get("target_id") ?? "").trim() || null;
      const disputeReason = String(fd.get("dispute_reason") ?? "").trim() || null;

      claimSubmitting = true;
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await apiJson<{ ok: boolean; status?: string }>("/api/claims", {
          method: "POST",
          body: JSON.stringify({
            directory_type: directoryType,
            entity_kind: String(fd.get("entity_kind") ?? "organization"),
            target_id: targetId,
            display_name: String(fd.get("display_name") ?? "").trim(),
            role_title: String(fd.get("role_title") ?? "").trim(),
            website_url: websiteNorm,
            linkedin_url: linkedinNorm,
            dispute_reason: disputeReason,
            attested: true,
          }),
        });
        if (!res.ok) {
          const msg =
            res.data.error === "conflict"
              ? "You already have an active claim for this profile, or another conflicting claim exists."
              : (ERROR_TEXT[res.data.error ?? "unavailable"] ?? ERROR_TEXT.unavailable);
          showFeedback(claimsStatusEl, msg, "error");
          return;
        }
        claimCreateForm.reset();
        syncClaimFormFields();
        const statusMsg =
          res.data.status === "verified"
            ? "Claim verified immediately! Your Steward badge is now active."
            : res.data.status === "disputed"
              ? "Competing claim recorded as disputed without overwriting the existing steward."
              : "Claim submitted for Tier 2 manual review.";
        showFeedback(claimsStatusEl, statusMsg, "ok");
        await refreshClaimsTab();
        const questsRes = await apiJson<{ quests: QuestEntry[] }>("/api/quests/list");
        if (questsRes.ok && Array.isArray(questsRes.data.quests)) applyQuestsUi(questsRes.data.quests);
      } finally {
        claimSubmitting = false;
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  // Handle one-time email token and OAuth status query params (?verify=, ?magic=, ?reset=, ?new_email=, ?sig=).
  const params = new URLSearchParams(window.location.search);
  const aiClientParam = resolveAiClientId(params.get("ai_client"));
  if (aiClientParam) {
    try {
      window.localStorage.setItem(MCP_PREF_KEY, aiClientParam);
    } catch {
      // Ignore storage restrictions.
    }
  }
  const linkedParam = params.get("linked");
  const welcomeParam = params.get("welcome");
  const oauthErrorParam = params.get("oauth_error");
  const oauthProviderParam = params.get("provider");
  const oauthBannerStatus = asHtml(root.querySelector("[data-oauth-settings-status]"));
  if (linkedParam) {
    showFeedback(oauthBannerStatus, `${getProviderLabel(linkedParam)} connected to your account.`, "ok");
  } else if (welcomeParam === "oauth" && oauthProviderParam) {
    showFeedback(
      settingsStatus,
      `Welcome! Your account was created with ${getProviderLabel(oauthProviderParam)}.`,
      "ok",
    );
  } else if (oauthErrorParam) {
    const msg =
      oauthErrorParam === "already_linked"
        ? `That ${getProviderLabel(oauthProviderParam)} account is already connected to another member account.`
        : oauthErrorParam === "provider_unavailable"
          ? `${getProviderLabel(oauthProviderParam)} is not configured on this environment yet.`
          : oauthErrorParam === "access_denied"
            ? `${getProviderLabel(oauthProviderParam)} connection was canceled.`
            : "Could not connect that provider. Please try again.";
    showFeedback(oauthBannerStatus, msg, "error");
  }
  const verifyToken = params.get("verify");
  const magicToken = params.get("magic");
  const resetToken = params.get("reset");
  const pendingNewEmail = params.get("new_email");
  const pendingEmailSig = params.get("sig");
  const nextAfterVerify = initialNextPath;

  if (verifyToken || magicToken || resetToken) {
    try {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    } catch {
      // Ignore history restrictions.
    }

    if (guestView) guestView.hidden = true;
    if (tokenFlow) tokenFlow.hidden = false;

    if (resetToken) {
      showFeedback(tokenStatus, "Enter a new password (10+ characters) below.", "ok");
      if (resetForm) {
        resetForm.hidden = false;
        resetForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          const fd = new FormData(resetForm);
          const newPw = String(fd.get("password") ?? "");
          if (newPw.length < 10) {
            showFeedback(resetStatus, "Password must be at least 10 characters.", "error");
            return;
          }
          const res = await apiJson<{ ok: boolean }>("/api/auth/reset", {
            method: "POST",
            body: JSON.stringify({ token: resetToken, password: newPw }),
          });
          if (!res.ok) {
            showFeedback(
              resetStatus,
              ERROR_TEXT[res.data.error ?? "invalid_token"] ?? ERROR_TEXT.invalid_token,
              "error",
            );
            return;
          }
          clearLoggedInCookie();
          resetForm.hidden = true;
          showFeedback(
            tokenStatus,
            "Your password has been updated and old sessions have been signed out. Sign in with your new password.",
            "ok",
          );
          if (tokenLoginLink) tokenLoginLink.hidden = false;
        });
      }
      return;
    }

    const token = verifyToken ?? magicToken ?? "";
    const purpose = verifyToken ? "verify_email" : "magic_login";
    showFeedback(tokenStatus, "Checking your one-time link...", "ok");

    const verifyPayload: Record<string, unknown> = { token, purpose };
    if (verifyToken && pendingNewEmail && pendingEmailSig) {
      verifyPayload.new_email = pendingNewEmail;
      verifyPayload.sig = pendingEmailSig;
    }

    void apiJson<{ ok: boolean; member: SafeMember }>("/api/auth/verify", {
      method: "POST",
      body: JSON.stringify(verifyPayload),
    }).then(async (res) => {
      if (!res.ok || !res.data.member) {
        showFeedback(
          tokenStatus,
          ERROR_TEXT[res.data.error ?? "invalid_token"] ?? ERROR_TEXT.invalid_token,
          "error",
        );
        if (tokenLoginLink) tokenLoginLink.hidden = false;
        return;
      }
      const note = !res.data.member.has_password
        ? "Email verified and signed in! You can optionally set a password in Account Settings below."
        : purpose === "verify_email"
          ? "Email verified! Welcome to your Colorado Startups account."
          : "Signed in with your one-time link.";
      showFeedback(tokenStatus, note, "ok");
      if (nextAfterVerify && !nextAfterVerify.startsWith("/account/") && res.data.member.email_verified) {
        await syncGuestQuestsToAccount({ email: res.data.member.email, ignoreCookieHint: true });
        window.location.assign(nextAfterVerify);
        return;
      }
      const hasRequestedDestination = Boolean(
        sanitizeClaimDirectory(prefillClaim) || sanitizeAccountTab(window.location.hash),
      );
      if (!res.data.member.has_password && !hasRequestedDestination) {
        tabsCtrl?.selectTab("settings", { focus: false, updateHash: false });
      }
      await revealPortal(res.data.member);
    });
    return;
  }

  // Strictly gated hydration: 0 Worker calls for anonymous visitors.
  if (!hasLoggedInCookie()) {
    return;
  }

  void apiJson<{ member: SafeMember }>("/api/auth/me").then(async (res) => {
    if (!res.ok || !res.data.member) {
      if (res.status === 401) {
        clearLoggedInCookie();
        showFeedback(guestNotice, "Your session has expired. Please sign in again.", "error");
      }
      return;
    }
    await revealPortal(res.data.member);
  });
}
