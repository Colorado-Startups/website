// Client controller for /login/. Gated by cs_logged_in=1 so anonymous
// visitors make 0 /api/auth/me or Worker calls.
// Uses instanceof narrowing for clean astro check alongside workers-types.

import { getProviderLabel, resolveAiClientId } from "../../lib/auth/oauth-catalog";
import {
  isWebAuthnSupported,
  parseRequestOptions,
  serializeAuthenticationCredential,
  signalUnknownCredentialSafe,
} from "../../lib/auth/webauthn-client";
import { syncGuestQuestsToAccount } from "../../lib/community/guest-quests";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";
import {
  buildAccountUrl,
  sanitizeAccountDestination,
  sanitizeReturnPath,
} from "./account-tabs";

type LoginMode = "password" | "magic" | "signup" | "reset" | "oauth-complete" | "mfa";

// Keep "mfa" out of URL-addressable modes: it requires a live cs_mfa_pending cookie.
const URL_MODE_SET = new Set<LoginMode>(["password", "magic", "signup", "reset", "oauth-complete"]);
const MCP_PREF_KEY = "cs_mcp_ai_choice";

const ERROR_TEXT: Record<string, string> = {
  invalid: "Please check your entries and try again.",
  invalid_credentials: "That email or password did not match an account with password sign-in.",
  invalid_code: "That code did not match. Try again or use a recovery code.",
  invalid_challenge: "Your passkey sign-in request expired. Please try again.",
  not_enrolled: "Two-factor authentication is not active for this account.",
  SIGN_COUNT_REPLAY: "This passkey could not be verified. Sign in with another method and check your security settings.",
  POST_QUANTUM_REQUIRED: "A post-quantum passkey is required for this sign-in.",
  unauthorized: "Your verification session expired. Sign in with your password again.",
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
  desktopMode?: string | null;
  cliMode?: string | null;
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
  destination: {
    tab?: string | null;
    claim?: string | null;
    target?: string | null;
    entity_kind?: string | null;
    next?: string | null;
  } = {},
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
        if (destination.entity_kind) url.searchParams.set("entity_kind", destination.entity_kind);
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
  const canonical = resolveAiClientId(clientId);
  if (!canonical) return;
  try {
    window.localStorage.setItem(MCP_PREF_KEY, canonical);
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
    entity_kind: params.get("entity_kind"),
  });
  const {
    tab: tabParam,
    claim: claimParam,
    target: targetParam,
    entity_kind: entityKindParam,
  } = destinationParams;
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
  let mfaPendingEmail = "";
  const mfaTotpFormNode = root.querySelector("[data-form='mfa-totp']");
  const mfaTotpForm = mfaTotpFormNode instanceof HTMLFormElement ? mfaTotpFormNode : null;
  const mfaRecoveryFormNode = root.querySelector("[data-form='mfa-recovery']");
  const mfaRecoveryForm = mfaRecoveryFormNode instanceof HTMLFormElement ? mfaRecoveryFormNode : null;
  const mfaSubtitle = root.querySelector("[data-mfa-subtitle]");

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
  if (requestedMode && URL_MODE_SET.has(requestedMode)) {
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
      if (mode && URL_MODE_SET.has(mode)) setMode(mode, false);
    });
  }

  for (const node of root.querySelectorAll("[data-switch-mode]")) {
    if (!(node instanceof HTMLButtonElement)) continue;
    node.addEventListener("click", () => {
      const mode = node.dataset.switchMode as LoginMode | undefined;
      if (mode && URL_MODE_SET.has(mode)) {
        if (currentMode === "mfa") {
          mfaPendingEmail = "";
          mfaTotpForm?.reset();
          mfaRecoveryForm?.reset();
        }
        setMode(mode, true);
      }
    });
  }

  // Wire MCP-guided AI desktop app disclosure panel.
  const mcpPanel = root.querySelector("[data-mcp-app-panel]");
  const mcpTitle = root.querySelector("[data-mcp-app-title]");
  const mcpGuidance = root.querySelector("[data-mcp-app-guidance]");
  const mcpClose = root.querySelector("[data-mcp-app-close]");
  const mcpEmailBtn = root.querySelector("[data-mcp-email-btn]");
  const mcpConnectLink = root.querySelector("[data-mcp-connect-link]");
  const mcpConnectCliLink = root.querySelector("[data-mcp-connect-cli-link]");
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

  // Wire search + category/surface filter on /login/.
  const searchInputNode = root.querySelector("[data-login-app-search]");
  const searchInput = searchInputNode instanceof HTMLInputElement ? searchInputNode : null;
  const emptyMsgNode = root.querySelector("[data-login-app-empty]");
  const emptyMsg = emptyMsgNode instanceof HTMLElement ? emptyMsgNode : null;
  const surfaceFilterBtns: HTMLButtonElement[] = [];
  for (const node of root.querySelectorAll("[data-login-surface-filter]")) {
    if (node instanceof HTMLButtonElement) surfaceFilterBtns.push(node);
  }
  const pillItems: HTMLElement[] = [];
  for (const node of root.querySelectorAll("[data-login-pill-item]")) {
    if (node instanceof HTMLElement) pillItems.push(node);
  }
  const groupContainers: HTMLElement[] = [];
  for (const node of root.querySelectorAll("[data-login-app-group]")) {
    if (node instanceof HTMLElement) groupContainers.push(node);
  }

  let activeFilter = "all";
  const applyLoginFilters = () => {
    const q = (searchInput?.value ?? "").trim().toLowerCase();
    let visible = 0;
    for (const item of pillItems) {
      const kinds = (item.dataset.surfaceKinds ?? "").split(",");
      const matchesFilter =
        activeFilter === "all" ||
        (activeFilter === "open" ? item.dataset.appGroup === "open" : kinds.includes(activeFilter));
      const haystack = (item.dataset.searchText ?? item.textContent ?? "").toLowerCase();
      const matchesSearch = !q || haystack.includes(q);
      const show = matchesFilter && matchesSearch;
      item.hidden = !show;
      if (show) visible += 1;
    }
    for (const group of groupContainers) {
      const hasVisible = [...group.querySelectorAll("[data-login-pill-item]")].some(
        (el) => el instanceof HTMLElement && !el.hidden,
      );
      group.hidden = !hasVisible;
    }
    if (emptyMsg) emptyMsg.hidden = visible > 0;
    if (activeMcpClient) {
      const activeBtn = mcpButtons.find((b) => b.dataset.mcpAppBtn === activeMcpClient);
      const activeItem = activeBtn?.closest("[data-login-pill-item]");
      if (activeItem instanceof HTMLElement && activeItem.hidden) {
        closeMcpPanel(false);
      }
    }
  };

  for (const btn of surfaceFilterBtns) {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.loginSurfaceFilter ?? "all";
      for (const b of surfaceFilterBtns) {
        b.setAttribute("aria-pressed", b === btn ? "true" : "false");
      }
      applyLoginFilters();
    });
  }
  searchInput?.addEventListener("input", applyLoginFilters);

  const closeMcpPanel = (returnFocus = false) => {
    const prevClient = activeMcpClient;
    activeMcpClient = null;
    for (const btn of mcpButtons) {
      btn.setAttribute("aria-expanded", "false");
    }
    if (mcpPanel instanceof HTMLElement) {
      mcpPanel.hidden = true;
    }
    if (returnFocus && prevClient) {
      const prevBtn = mcpButtons.find((b) => b.dataset.mcpAppBtn === prevClient);
      prevBtn?.focus();
    }
  };

  const openMcpPanel = (clientId: string, focusTitle = true) => {
    const canonical = resolveAiClientId(clientId);
    const meta = canonical ? mcpMeta[canonical] : undefined;
    if (!canonical || !meta || !(mcpPanel instanceof HTMLElement)) return;
    activeMcpClient = canonical;
    saveMcpPreference(canonical);

    for (const btn of mcpButtons) {
      btn.setAttribute("aria-expanded", btn.dataset.mcpAppBtn === canonical ? "true" : "false");
    }
    if (mcpTitle instanceof HTMLElement) {
      mcpTitle.textContent = `Sign in for ${meta.name}`;
    }
    if (mcpGuidance instanceof HTMLElement) {
      mcpGuidance.textContent = meta.guidance;
    }
    const allowedProviders = meta.fallbackProviders?.length
      ? meta.fallbackProviders
      : ["github", "huggingface", "google"];
    for (const node of mcpPanel.querySelectorAll("[data-mcp-fallback]")) {
      if (!(node instanceof HTMLAnchorElement)) continue;
      const provider = node.dataset.mcpFallback;
      if (!provider) continue;
      node.hidden = !allowedProviders.includes(provider);
      const q = new URLSearchParams({
        client: canonical,
        intent: currentMode === "signup" ? "signup" : "login",
      });
      if (tabParam) q.set("tab", tabParam);
      if (claimParam) {
        q.set("claim", claimParam);
        if (targetParam) q.set("target", targetParam);
        if (entityKindParam) q.set("entity_kind", entityKindParam);
      }
      if (safeNext) q.set("next", safeNext);
      node.href = `/api/auth/oauth/${provider}/start?${q.toString()}`;
    }
    if (mcpConnectLink instanceof HTMLAnchorElement) {
      const modeQuery = meta.desktopMode ? `&mode=${encodeURIComponent(meta.desktopMode)}` : "";
      mcpConnectLink.href = `/connect/?client=${encodeURIComponent(canonical)}${modeQuery}#setup`;
      mcpConnectLink.textContent = meta.desktopMode
        ? `${meta.name} Desktop setup guide`
        : `Open ${meta.name} setup guide`;
    }
    if (mcpConnectCliLink instanceof HTMLAnchorElement) {
      if (meta.cliMode) {
        mcpConnectCliLink.hidden = false;
        mcpConnectCliLink.href = `/connect/?client=${encodeURIComponent(canonical)}&mode=${encodeURIComponent(meta.cliMode)}#setup`;
        mcpConnectCliLink.textContent = `${meta.name} CLI setup`;
      } else {
        mcpConnectCliLink.hidden = true;
      }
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
      if (activeMcpClient && activeMcpClient === clientId) {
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

  const requestedClient = resolveAiClientId(params.get("client"));
  if (requestedClient) {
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

  // Wire Passkey sign-in button strictly on user click (0 anonymous requests on load).
  const passkeyWrapNode = root.querySelector("[data-passkey-login-wrap]");
  const passkeyWrap = passkeyWrapNode instanceof HTMLElement ? passkeyWrapNode : null;
  const passkeyBtnNode = root.querySelector("[data-passkey-login-btn]");
  const passkeyBtn = passkeyBtnNode instanceof HTMLButtonElement ? passkeyBtnNode : null;
  const passkeyStatusNode = root.querySelector("[data-passkey-login-status]");
  const passkeyStatus = passkeyStatusNode instanceof HTMLElement ? passkeyStatusNode : null;

  if (passkeyWrap && !isWebAuthnSupported()) {
    passkeyWrap.hidden = true;
  } else if (passkeyBtn) {
    const passkeyLabelNode = passkeyBtn.querySelector("span");
    const defaultLabel = passkeyLabelNode?.textContent ?? "Sign in with a passkey";
    passkeyBtn.addEventListener("click", async () => {
      showStatus(passkeyStatus, null);
      passkeyBtn.disabled = true;
      passkeyBtn.setAttribute("aria-busy", "true");
      if (passkeyLabelNode) passkeyLabelNode.textContent = "Waiting for passkey...";
      try {
        const optRes = await fetch("/api/auth/passkey/authenticate/options", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({}),
        });
        let optData: { options?: Record<string, unknown>; error?: string } = {};
        try {
          optData = (await optRes.json()) as { options?: Record<string, unknown>; error?: string };
        } catch {
          optData = {};
        }
        if (!optRes.ok || !optData.options) {
          showStatus(passkeyStatus, ERROR_TEXT[optData.error ?? "unavailable"] ?? ERROR_TEXT.unavailable, "error");
          passkeyStatus?.focus();
          return;
        }

        const rawOptions = optData.options;
        const challenge = typeof rawOptions.challenge === "string" ? rawOptions.challenge : "";
        const optRpId = typeof rawOptions.rpId === "string" ? rawOptions.rpId : null;
        const publicKey = parseRequestOptions(rawOptions);

        let cred: Credential | null = null;
        try {
          cred = await navigator.credentials.get({ publicKey });
        } catch (err) {
          const name = err instanceof Error ? err.name : "";
          if (name === "NotAllowedError" || name === "AbortError") {
            return;
          }
          if (name === "SecurityError") {
            showStatus(passkeyStatus, "Passkey sign-in requires a matching HTTPS origin.", "error");
          } else {
            showStatus(passkeyStatus, "Could not read a passkey from this device.", "error");
          }
          passkeyStatus?.focus();
          return;
        }

        if (!cred || typeof (cred as PublicKeyCredential).response === "undefined") {
          showStatus(passkeyStatus, "No passkey response was returned.", "error");
          passkeyStatus?.focus();
          return;
        }

        const encoded = serializeAuthenticationCredential(cred as PublicKeyCredential);
        const verifyRes = await fetch("/api/auth/passkey/authenticate/verify", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ challenge, response: encoded }),
        });
        let verifyData: { ok?: boolean; error?: string; member?: { email?: string } } = {};
        try {
          verifyData = (await verifyRes.json()) as { ok?: boolean; error?: string; member?: { email?: string } };
        } catch {
          verifyData = {};
        }
        if (!verifyRes.ok) {
          // Worker returns 401 on unknown passkeys to avoid credential enumeration.
          // Keep Signal API sync for explicit 404 responses if ever returned.
          if (verifyRes.status === 404) {
            await signalUnknownCredentialSafe(optRpId, encoded.id);
          }
          const code = typeof verifyData.error === "string" ? verifyData.error : "unavailable";
          showStatus(passkeyStatus, ERROR_TEXT[code] ?? ERROR_TEXT.unavailable, "error");
          passkeyStatus?.focus();
          return;
        }

        const memberEmail = verifyData.member?.email;
        if (memberEmail) {
          await syncGuestQuestsToAccount({ email: memberEmail, ignoreCookieHint: true });
        }
        navigate(accountDestination);
      } catch {
        showStatus(passkeyStatus, ERROR_TEXT.network, "error");
        passkeyStatus?.focus();
      } finally {
        passkeyBtn.disabled = false;
        passkeyBtn.removeAttribute("aria-busy");
        if (passkeyLabelNode) passkeyLabelNode.textContent = defaultLabel;
      }
    });
  }

  // Wire MFA step-up panel (TOTP authenticator code & single-use recovery code).
  const setMfaSubmode = (method: "totp" | "recovery") => {
    const useRecovery = method === "recovery";
    if (mfaTotpForm) {
      mfaTotpForm.hidden = useRecovery;
      const st = mfaTotpForm.querySelector("[data-form-status]");
      if (st instanceof HTMLElement) showStatus(st, null);
    }
    if (mfaRecoveryForm) {
      mfaRecoveryForm.hidden = !useRecovery;
      const st = mfaRecoveryForm.querySelector("[data-form-status]");
      if (st instanceof HTMLElement) showStatus(st, null);
    }
    if (mfaSubtitle instanceof HTMLElement) {
      mfaSubtitle.textContent = useRecovery
        ? "Enter one of your single-use recovery codes to finish signing in."
        : "Enter the 6-digit code from your authenticator app to finish signing in.";
    }
    const targetInput = useRecovery
      ? mfaRecoveryForm?.querySelector('input[name="code"]')
      : mfaTotpForm?.querySelector('input[name="code"]');
    if (targetInput instanceof HTMLInputElement) targetInput.focus();
  };

  for (const node of root.querySelectorAll("[data-mfa-switch]")) {
    if (!(node instanceof HTMLButtonElement)) continue;
    node.addEventListener("click", () => {
      const next = node.dataset.mfaSwitch === "recovery" ? "recovery" : "totp";
      setMfaSubmode(next);
    });
  }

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
        async (data) => {
          if (data.mode === "mfa_required" || data.mfa_required === true) {
            mfaPendingEmail = email;
            mfaTotpForm?.reset();
            mfaRecoveryForm?.reset();
            setMode("mfa", false);
            setMfaSubmode("totp");
            return;
          }
          await syncGuestQuestsToAccount({ email, ignoreCookieHint: true });
          navigate(accountDestination);
        },
        "Signing in...",
      );
    });
  }

  if (mfaTotpForm) {
    const statusEl = mfaTotpForm.querySelector("[data-form-status]");
    mfaTotpForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(mfaTotpForm);
      const code = String(fd.get("code") ?? "").trim();
      void postAuthJson(
        mfaTotpForm,
        "/api/auth/totp/verify",
        { code },
        statusEl instanceof HTMLElement ? statusEl : null,
        async (data) => {
          const member = data.member as { email?: string } | undefined;
          const email = member?.email ?? mfaPendingEmail;
          if (email) await syncGuestQuestsToAccount({ email, ignoreCookieHint: true });
          navigate(accountDestination);
        },
        "Verifying...",
      );
    });
  }

  if (mfaRecoveryForm) {
    const statusEl = mfaRecoveryForm.querySelector("[data-form-status]");
    mfaRecoveryForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(mfaRecoveryForm);
      const code = String(fd.get("code") ?? "").trim();
      void postAuthJson(
        mfaRecoveryForm,
        "/api/auth/recovery-codes/verify",
        { code },
        statusEl instanceof HTMLElement ? statusEl : null,
        async (data) => {
          const member = data.member as { email?: string } | undefined;
          const email = member?.email ?? mfaPendingEmail;
          if (email) await syncGuestQuestsToAccount({ email, ignoreCookieHint: true });
          navigate(accountDestination);
        },
        "Verifying...",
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
          ...(entityKindParam ? { entity_kind: entityKindParam } : {}),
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
          ...(entityKindParam ? { entity_kind: entityKindParam } : {}),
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
