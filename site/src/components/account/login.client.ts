// Client controller for /login/. Gated by cs_logged_in=1 so anonymous
// visitors make 0 /api/auth/me or Worker calls.
// Uses instanceof narrowing for clean astro check alongside workers-types.

import { getProviderLabel, isValidAiClientId } from "../../lib/auth/oauth-catalog";
import { syncGuestQuestsToAccount } from "../../lib/community/guest-quests";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";
import {
  buildAccountUrl,
  sanitizeAccountDestination,
  sanitizeReturnPath,
} from "./account-tabs";

type LoginMode = "password" | "magic" | "signup" | "reset" | "oauth-complete";

const MODE_SET = new Set<LoginMode>(["password", "magic", "signup", "reset", "oauth-complete"]);
const MCP_PREF_KEY = "cs_mcp_ai_choice";

const ERROR_TEXT: Record<string, string> = {
  invalid: "Please check your entries and try again.",
  invalid_credentials: "That email or password did not match an account with password sign-in.",
  invalid_token: "Your sign-in session expired. Please start again with your provider.",
  conflict: "An account with this email already exists. Try signing in or request a 1-click email link.",
  "rate-limit": "Too many attempts right now. Wait a minute and try again.",
  unavailable: "Sign-in is temporarily unavailable. Try again in a moment.",
  forbidden: "This request could not be verified. Reload the page and try again.",
  network: "Could not reach the server. Check your connection and try again.",
};

interface McpGuidedMeta {
  id: string;
  name: string;
  guidance: string;
  fallbackProviders: string[];
}

function oauthErrorMessage(code: string, provider: string | null): string {
  const label = getProviderLabel(provider);
  switch (code) {
    case "provider_unavailable":
      return `${label} sign-in is not enabled on this environment yet. Use a 1-click email link, password, or another configured provider.`;
    case "access_denied":
      return `${label} sign-in was canceled before finishing.`;
    case "state_invalid":
      return "Your sign-in request expired or could not be verified. Please try again.";
    case "exchange_failed":
      return `Could not finish signing in with ${label}. Please try again or use a 1-click email link.`;
    case "verify_existing_account":
      return "An unverified password account already uses that email. Verify your email or sign in with your password first, then link your provider inside Account Settings.";
    case "session_required":
      return "Sign in first to link another account in Account Settings.";
    case "rate-limit":
      return ERROR_TEXT["rate-limit"]!;
    default:
      return ERROR_TEXT.unavailable!;
  }
}

function showStatus(el: HTMLElement | null, message: string | null, kind: "ok" | "error" = "ok"): void {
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

function wirePasswordToggles(root: Element | Document): void {
  for (const node of root.querySelectorAll("[data-toggle-password]")) {
    if (!(node instanceof HTMLButtonElement)) continue;
    node.addEventListener("click", () => {
      const targetId = node.getAttribute("aria-controls");
      if (!targetId) return;
      const input = document.getElementById(targetId);
      if (!(input instanceof HTMLInputElement)) return;
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      node.setAttribute("aria-pressed", String(!showing));
      node.textContent = showing ? "Show" : "Hide";
    });
  }
}

export interface InitLoginPageDeps {
  navigate?: (url: string) => void;
  replace?: (url: string) => void;
}

function syncOAuthIntentLinks(
  root: HTMLElement,
  intent: "login" | "signup",
  destination: { tab?: string | null; claim?: string | null; target?: string | null; next?: string | null } = {},
): void {
  for (const node of root.querySelectorAll("[data-oauth-link], [data-mcp-fallback]")) {
    if (!(node instanceof HTMLAnchorElement)) continue;
    try {
      const url = new URL(node.href, window.location.origin);
      url.searchParams.set("intent", intent);
      if (destination.tab) url.searchParams.set("tab", destination.tab);
      if (destination.claim) {
        url.searchParams.set("claim", destination.claim);
        if (destination.target) url.searchParams.set("target", destination.target);
      }
      if (destination.next) url.searchParams.set("next", destination.next);
      else url.searchParams.delete("next");
      node.href = `${url.pathname}${url.search}`;
    } catch {
      // Leave link intact if malformed.
    }
  }
}

function saveMcpPreference(clientId: string): void {
  if (!isValidAiClientId(clientId)) return;
  try {
    window.localStorage.setItem(MCP_PREF_KEY, clientId);
  } catch {
    // Ignore storage restrictions.
  }
}

export function initLoginPage(deps: InitLoginPageDeps = {}): void {
  const root = document.querySelector("[data-login-page]");
  if (!(root instanceof HTMLElement)) return;

  const navigate = deps.navigate ?? ((url: string) => window.location.assign(url));
  const replace = deps.replace ?? ((url: string) => window.location.replace(url));

  wirePasswordToggles(root);

  for (const node of root.querySelectorAll("[data-oauth-link][data-ai-client]")) {
    if (!(node instanceof HTMLAnchorElement)) continue;
    node.addEventListener("click", () => {
      const clientId = node.dataset.aiClient;
      if (clientId) saveMcpPreference(clientId);
    });
  }

  const bannerNode = root.querySelector("[data-login-banner]");
  const banner = bannerNode instanceof HTMLElement ? bannerNode : null;
  const params = new URLSearchParams(window.location.search);
  const safeNext = sanitizeReturnPath(params.get("next"));
  const destinationParams = sanitizeAccountDestination({
    tab: params.get("tab"),
    claim: params.get("claim"),
    target: params.get("target"),
  });
  const { tab: tabParam, claim: claimParam, target: targetParam } = destinationParams;
  const accountDestination = safeNext ?? buildAccountUrl(destinationParams);

  const oauthError = params.get("oauth_error");
  const oauthProvider = params.get("provider");
  if (oauthError) {
    showStatus(banner, oauthErrorMessage(oauthError, oauthProvider), "error");
  } else if (params.get("deleted") === "1") {
    showStatus(banner, "Your account and sessions have been deleted.", "ok");
  } else if (params.get("signed_out") === "1") {
    showStatus(banner, "You have been signed out.", "ok");
  }

  // Only probe /api/auth/me when the client-readable presence cookie is set.
  if (hasLoggedInCookie()) {
    fetch("/api/auth/me", { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then((res) => {
        if (res.ok) {
          replace(accountDestination);
          return;
        }
        if (res.status === 401) {
          clearLoggedInCookie();
          showStatus(banner, "Your session expired. Sign in again below.", "error");
        }
      })
      .catch(() => {
        // Leave login form usable on transient offline error.
      });
  }

  const modeButtons: HTMLButtonElement[] = [];
  for (const node of root.querySelectorAll("[data-mode-btn]")) {
    if (node instanceof HTMLButtonElement) modeButtons.push(node);
  }
  const modePanels: HTMLElement[] = [];
  for (const node of root.querySelectorAll("[data-mode-panel]")) {
    if (node instanceof HTMLElement) modePanels.push(node);
  }

  let currentMode: LoginMode = "password";

  const setMode = (mode: LoginMode, focusHeading = false) => {
    currentMode = mode;
    for (const btn of modeButtons) {
      const active = btn.dataset.modeBtn === mode;
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
    let activePanel: HTMLElement | null = null;
    for (const panel of modePanels) {
      const active = panel.dataset.modePanel === mode;
      panel.hidden = !active;
      if (active) activePanel = panel;
    }
    syncOAuthIntentLinks(root, mode === "signup" ? "signup" : "login", {
      ...destinationParams,
      next: safeNext,
    });
    if (focusHeading && activePanel) {
      const heading = activePanel.querySelector("h2");
      if (heading instanceof HTMLElement) heading.focus();
    }
  };

  const requestedMode = params.get("mode") as LoginMode | null;
  if (requestedMode && MODE_SET.has(requestedMode)) {
    setMode(requestedMode, requestedMode === "oauth-complete");
  } else {
    setMode("password", false);
  }

  const oauthCompleteNote = root.querySelector("[data-oauth-complete-note]");
  if (requestedMode === "oauth-complete" && oauthProvider && oauthCompleteNote instanceof HTMLElement) {
    oauthCompleteNote.textContent = `${getProviderLabel(oauthProvider)} did not share a verified email address. Add an email below to finish creating your community account.`;
  }

  for (const btn of modeButtons) {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.modeBtn as LoginMode | undefined;
      if (mode && MODE_SET.has(mode)) setMode(mode, false);
    });
  }

  for (const node of root.querySelectorAll("[data-switch-mode]")) {
    if (!(node instanceof HTMLButtonElement)) continue;
    node.addEventListener("click", () => {
      const mode = node.dataset.switchMode as LoginMode | undefined;
      if (mode && MODE_SET.has(mode)) setMode(mode, true);
    });
  }

  // Wire MCP-guided AI desktop app disclosure panel.
  const mcpPanel = root.querySelector("[data-mcp-app-panel]");
  const mcpTitle = root.querySelector("[data-mcp-app-title]");
  const mcpGuidance = root.querySelector("[data-mcp-app-guidance]");
  const mcpClose = root.querySelector("[data-mcp-app-close]");
  const mcpEmailBtn = root.querySelector("[data-mcp-email-btn]");
  const mcpConnectLink = root.querySelector("[data-mcp-connect-link]");
  const mcpButtons: HTMLButtonElement[] = [];
  for (const node of root.querySelectorAll("[data-mcp-app-btn]")) {
    if (node instanceof HTMLButtonElement) mcpButtons.push(node);
  }

  let mcpMeta: Record<string, McpGuidedMeta> = {};
  if (mcpPanel instanceof HTMLElement && mcpPanel.dataset.mcpAppMeta) {
    try {
      mcpMeta = JSON.parse(mcpPanel.dataset.mcpAppMeta) as Record<string, McpGuidedMeta>;
    } catch {
      mcpMeta = {};
    }
  }

  let activeMcpClient: string | null = null;

  const closeMcpPanel = (returnFocus = false) => {
    const prev = activeMcpClient;
    activeMcpClient = null;
    for (const btn of mcpButtons) {
      btn.setAttribute("aria-expanded", "false");
    }
    if (mcpPanel instanceof HTMLElement) {
      mcpPanel.hidden = true;
    }
    if (returnFocus && prev) {
      const prevBtn = mcpButtons.find((b) => b.dataset.mcpAppBtn === prev);
      prevBtn?.focus();
    }
  };

  const openMcpPanel = (clientId: string, focusTitle = true) => {
    const meta = mcpMeta[clientId];
    if (!meta || !(mcpPanel instanceof HTMLElement)) return;
    activeMcpClient = clientId;
    saveMcpPreference(clientId);

    for (const btn of mcpButtons) {
      btn.setAttribute("aria-expanded", btn.dataset.mcpAppBtn === clientId ? "true" : "false");
    }
    if (mcpTitle instanceof HTMLElement) {
      mcpTitle.textContent = `Sign in for ${meta.name}`;
    }
    if (mcpGuidance instanceof HTMLElement) {
      mcpGuidance.textContent = meta.guidance;
    }
    for (const node of mcpPanel.querySelectorAll("[data-mcp-fallback]")) {
      if (!(node instanceof HTMLAnchorElement)) continue;
      const provider = node.dataset.mcpFallback;
      if (!provider) continue;
      const q = new URLSearchParams({
        client: clientId,
        intent: currentMode === "signup" ? "signup" : "login",
      });
      if (tabParam) q.set("tab", tabParam);
      if (claimParam) {
        q.set("claim", claimParam);
        if (targetParam) q.set("target", targetParam);
      }
      if (safeNext) q.set("next", safeNext);
      node.href = `/api/auth/oauth/${provider}/start?${q.toString()}`;
    }
    if (mcpConnectLink instanceof HTMLAnchorElement) {
      mcpConnectLink.href = `/connect/#${encodeURIComponent(clientId)}`;
    }
    mcpPanel.hidden = false;
    if (focusTitle && mcpTitle instanceof HTMLElement) {
      mcpTitle.focus();
    }
  };

  for (const btn of mcpButtons) {
    btn.addEventListener("click", () => {
      const clientId = btn.dataset.mcpAppBtn;
      if (!clientId) return;
      if (activeMcpClient === clientId) {
        closeMcpPanel(false);
        return;
      }
      openMcpPanel(clientId, true);
    });
  }

  mcpClose?.addEventListener("click", () => {
    closeMcpPanel(true);
  });

  mcpEmailBtn?.addEventListener("click", () => {
    if (activeMcpClient) saveMcpPreference(activeMcpClient);
    setMode("magic", true);
  });

  const requestedClient = params.get("client")?.trim() ?? "";
  if (requestedClient && isValidAiClientId(requestedClient)) {
    saveMcpPreference(requestedClient);
    if (Object.hasOwn(mcpMeta, requestedClient)) {
      openMcpPanel(requestedClient, false);
    }
  }

  const postAuthJson = async (
    form: HTMLFormElement,
    url: string,
    payload: Record<string, unknown>,
    statusEl: HTMLElement | null,
    onSuccess: (data: Record<string, unknown>) => Promise<void> | void,
    busyLabel: string,
  ) => {
    const submitNode = form.querySelector('button[type="submit"]');
    const submitBtn = submitNode instanceof HTMLButtonElement ? submitNode : null;
    const prevLabel = submitBtn?.textContent ?? "";
    showStatus(statusEl, null);
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.setAttribute("aria-busy", "true");
      submitBtn.textContent = busyLabel;
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      let data: Record<string, unknown> = {};
      try {
        data = (await res.json()) as Record<string, unknown>;
      } catch {
        data = {};
      }
      if (res.ok) {
        await onSuccess(data);
        return;
      }
      const code = typeof data.error === "string" ? data.error : "unavailable";
      showStatus(statusEl, ERROR_TEXT[code] ?? ERROR_TEXT.unavailable, "error");
      statusEl?.focus();
    } catch {
      showStatus(statusEl, ERROR_TEXT.network, "error");
      statusEl?.focus();
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.removeAttribute("aria-busy");
        submitBtn.textContent = prevLabel;
      }
    }
  };

  const pwForm = root.querySelector("[data-form='password']");
  if (pwForm instanceof HTMLFormElement) {
    const statusEl = pwForm.querySelector("[data-form-status]");
    pwForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(pwForm);
      const email = String(fd.get("email") ?? "").trim();
      const password = String(fd.get("password") ?? "");
      void postAuthJson(
        pwForm,
        "/api/auth/login",
        { email, password, mode: "password" },
        statusEl instanceof HTMLElement ? statusEl : null,
        async () => {
          await syncGuestQuestsToAccount({ email, ignoreCookieHint: true });
          navigate(accountDestination);
        },
        "Signing in...",
      );
    });
  }

  const magicForm = root.querySelector("[data-form='magic']");
  if (magicForm instanceof HTMLFormElement) {
    const statusEl = magicForm.querySelector("[data-form-status]");
    magicForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(magicForm);
      const email = String(fd.get("email") ?? "").trim();
      void postAuthJson(
        magicForm,
        "/api/auth/login",
        {
          email,
          mode: "magic",
          ...(tabParam ? { tab: tabParam } : {}),
          ...(claimParam ? { claim: claimParam } : {}),
          ...(targetParam ? { target: targetParam } : {}),
          ...(safeNext ? { next: safeNext } : {}),
        },
        statusEl instanceof HTMLElement ? statusEl : null,
        () => {
          showStatus(
            statusEl instanceof HTMLElement ? statusEl : null,
            "If an account exists for that email, we sent a one-time sign-in link.",
            "ok",
          );
          magicForm.reset();
        },
        "Sending link...",
      );
    });
  }

  const resetForm = root.querySelector("[data-form='reset']");
  if (resetForm instanceof HTMLFormElement) {
    const statusEl = resetForm.querySelector("[data-form-status]");
    resetForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(resetForm);
      const email = String(fd.get("email") ?? "").trim();
      void postAuthJson(
        resetForm,
        "/api/auth/reset",
        { email },
        statusEl instanceof HTMLElement ? statusEl : null,
        () => {
          showStatus(
            statusEl instanceof HTMLElement ? statusEl : null,
            "If an account exists for that email, we sent a password reset link.",
            "ok",
          );
          resetForm.reset();
        },
        "Sending reset link...",
      );
    });
  }

  const signupForm = root.querySelector("[data-form='signup']");
  if (signupForm instanceof HTMLFormElement) {
    const statusEl = signupForm.querySelector("[data-form-status]");
    signupForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(signupForm);
      const displayName = String(fd.get("display_name") ?? "").trim();
      const email = String(fd.get("email") ?? "").trim();
      const password = String(fd.get("password") ?? "");
      if (password.length < 10) {
        showStatus(
          statusEl instanceof HTMLElement ? statusEl : null,
          "Password must be at least 10 characters.",
          "error",
        );
        return;
      }
      void postAuthJson(
        signupForm,
        "/api/auth/signup",
        {
          display_name: displayName || undefined,
          email,
          password,
          newsletter_opt_in: fd.has("newsletter_opt_in"),
          consent_terms: fd.has("consent_terms"),
          consent_privacy: fd.has("consent_privacy"),
          ...(tabParam ? { tab: tabParam } : {}),
          ...(claimParam ? { claim: claimParam } : {}),
          ...(targetParam ? { target: targetParam } : {}),
          ...(safeNext ? { next: safeNext } : {}),
        },
        statusEl instanceof HTMLElement ? statusEl : null,
        async () => {
          await syncGuestQuestsToAccount({ email, ignoreCookieHint: true });
          navigate(accountDestination);
        },
        "Creating account...",
      );
    });
  }

  const oauthCompleteForm = root.querySelector("[data-form='oauth-complete']");
  if (oauthCompleteForm instanceof HTMLFormElement) {
    const statusEl = oauthCompleteForm.querySelector("[data-form-status]");
    oauthCompleteForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(oauthCompleteForm);
      const displayName = String(fd.get("display_name") ?? "").trim();
      const email = String(fd.get("email") ?? "").trim();
      void postAuthJson(
        oauthCompleteForm,
        "/api/auth/oauth/complete",
        {
          display_name: displayName || undefined,
          email,
          newsletter_opt_in: fd.has("newsletter_opt_in"),
          consent_terms: fd.has("consent_terms"),
          consent_privacy: fd.has("consent_privacy"),
        },
        statusEl instanceof HTMLElement ? statusEl : null,
        async (data) => {
          const aiClient = typeof data.ai_client === "string" ? data.ai_client : null;
          if (aiClient) saveMcpPreference(aiClient);
          if (email) await syncGuestQuestsToAccount({ email, ignoreCookieHint: true });
          const serverNext = sanitizeReturnPath(typeof data.next === "string" ? data.next : null);
          if (serverNext) {
            const nextUrl = new URL(serverNext, window.location.origin);
            if (aiClient && nextUrl.pathname.startsWith("/account/")) {
              nextUrl.searchParams.set("ai_client", aiClient);
            }
            navigate(`${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
            return;
          }
          const nextUrl = new URL(accountDestination, window.location.origin);
          if (aiClient && nextUrl.pathname.startsWith("/account/")) nextUrl.searchParams.set("ai_client", aiClient);
          navigate(`${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
        },
        "Completing sign-up...",
      );
    });
  }
}
