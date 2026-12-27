// Client controller for /oauth/authorize/ (OAuth 2.1 + CIMD consent page).
// Gated strictly on cs_logged_in=1 so anonymous visitors redirect straight to
// /login/?next=... with 0 /api/auth/* or /api/ai-oauth/* calls.
// Uses pure DOM APIs (zero innerHTML, zero Zod runtime).

import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";

interface AuthorizePreviewPayload {
  ok?: boolean;
  error?: string;
  error_redirect_url?: string;
  client?: {
    client_id: string;
    client_name: string;
    client_host: string | null;
    client_uri: string | null;
    is_cimd: boolean;
    ai_client_id: string | null;
  };
  redirect_uri?: string;
  scopes?: string[];
  resource?: string;
  state?: string;
  member?: {
    email: string;
    display_name: string | null;
  };
}

interface AuthorizeApprovePayload {
  ok?: boolean;
  error?: string;
  callback_url?: string;
}

const SCOPE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  "mcp:read": "Read Colorado Startups MCP resources and member-scoped read views.",
  "mcp:tools": "Run Colorado Startups MCP tools on your behalf.",
  "mcp:write": "Submit member actions through MCP tools when you ask it to.",
  "profile:read": "Read your basic community profile name and email status.",
};

const ERROR_TEXT: Readonly<Record<string, string>> = {
  invalid_request: "This authorization request is missing required OAuth parameters.",
  unsupported_response_type: "Only OAuth 2.1 authorization code requests (response_type=code) are supported.",
  invalid_client: "This AI app client ID is not registered.",
  invalid_client_metadata: "The app's Client ID Metadata Document failed security validation.",
  cimd_fetch_failed: "Could not retrieve the app's Client ID Metadata Document right now.",
  invalid_redirect_uri: "The requested callback redirect URI does not match this app's metadata.",
  invalid_pkce: "A valid PKCE S256 code challenge is required.",
  invalid_scope: "One or more requested scopes are not allowed for this app.",
  invalid_ai_client: "That AI app identifier is not recognized.",
  invalid_resource: "The requested MCP resource URL is not served by this site.",
  client_capacity_exceeded: "Too many client registrations are active right now. Try again shortly.",
  "rate-limit": "Too many authorization attempts right now. Wait a minute and try again.",
  forbidden: "This request could not be verified. Reload the page and try again.",
  network: "Could not reach the server. Check your connection and try again.",
  unavailable: "Authorization is temporarily unavailable. Try again in a moment.",
};

function asEl(node: unknown): HTMLElement | null {
  return node instanceof HTMLElement ? node : null;
}

function asBtn(node: unknown): HTMLButtonElement | null {
  return node instanceof HTMLButtonElement ? node : null;
}

function asAnchor(node: unknown): HTMLAnchorElement | null {
  return node instanceof HTMLAnchorElement ? node : null;
}

function buildLoginRedirect(): string {
  const current = `${window.location.pathname}${window.location.search}`;
  return `/login/?next=${encodeURIComponent(current)}`;
}

export interface InitOAuthAuthorizeDeps {
  navigate?: (url: string) => void;
  replace?: (url: string) => void;
}

export function initOAuthAuthorizePage(deps: InitOAuthAuthorizeDeps = {}): void {
  const root = document.querySelector("[data-oauth-authorize-page]");
  if (!(root instanceof HTMLElement)) return;

  const navigate = deps.navigate ?? ((url: string) => window.location.assign(url));
  const replace = deps.replace ?? ((url: string) => window.location.replace(url));

  // Preserve 0 anonymous API calls: redirect immediately without probing the Worker.
  if (!hasLoggedInCookie()) {
    replace(buildLoginRedirect());
    return;
  }

  const loadingEl = asEl(root.querySelector("[data-authz-loading]"));
  const errorEl = asEl(root.querySelector("[data-authz-error]"));
  const unverifiedEl = asEl(root.querySelector("[data-authz-unverified]"));
  const detailsEl = asEl(root.querySelector("[data-authz-details]"));
  const clientNameEl = asEl(root.querySelector("[data-authz-client-name]"));
  const trustBadgeEl = asEl(root.querySelector("[data-authz-trust-badge]"));
  const memberEl = asEl(root.querySelector("[data-authz-member]"));
  const clientIdEl = asEl(root.querySelector("[data-authz-client-id]"));
  const clientUriRow = asEl(root.querySelector("[data-authz-client-uri-row]"));
  const clientUriLink = asAnchor(root.querySelector("[data-authz-client-uri]"));
  const redirectUriEl = asEl(root.querySelector("[data-authz-redirect-uri]"));
  const resourceEl = asEl(root.querySelector("[data-authz-resource]"));
  const scopeListEl = root.querySelector("[data-authz-scope-list]");
  const approveBtn = asBtn(root.querySelector("[data-authz-approve]"));
  const denyBtn = asBtn(root.querySelector("[data-authz-deny]"));
  const redirectingEl = asEl(root.querySelector("[data-authz-redirecting]"));
  const fallbackLink = asAnchor(root.querySelector("[data-authz-fallback-link]"));

  const showError = (codeOrMessage: string, isRaw = false) => {
    if (loadingEl) loadingEl.hidden = true;
    if (detailsEl) detailsEl.hidden = true;
    if (errorEl) {
      errorEl.textContent = isRaw ? codeOrMessage : (ERROR_TEXT[codeOrMessage] ?? ERROR_TEXT.unavailable!);
      errorEl.dataset.kind = "error";
      errorEl.hidden = false;
      errorEl.focus();
    }
    if (approveBtn) approveBtn.disabled = true;
    if (denyBtn) denyBtn.disabled = true;
  };

  const search = window.location.search;
  const params = new URLSearchParams(search);

  void (async () => {
    let res: Response;
    try {
      res = await fetch(`/api/ai-oauth/authorize${search}`, {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
    } catch {
      showError("network");
      return;
    }

    if (res.status === 401) {
      clearLoggedInCookie();
      replace(buildLoginRedirect());
      return;
    }

    let data: AuthorizePreviewPayload = {};
    try {
      data = (await res.json()) as AuthorizePreviewPayload;
    } catch {
      data = {};
    }

    if (res.status === 403 && data.error === "email_unverified") {
      if (loadingEl) loadingEl.hidden = true;
      if (unverifiedEl) unverifiedEl.hidden = false;
      return;
    }

    if (!res.ok || !data.ok || !data.client || !data.redirect_uri || !data.scopes || !data.resource) {
      if (data.error_redirect_url) {
        replace(data.error_redirect_url);
        return;
      }
      showError(data.error ?? "unavailable");
      return;
    }

    const validatedClient = data.client;
    const validatedRedirectUri = data.redirect_uri;
    const validatedScopes = data.scopes;
    const validatedResource = data.resource;
    const validatedState = data.state;

    if (loadingEl) loadingEl.hidden = true;
    if (clientNameEl) clientNameEl.textContent = validatedClient.client_name;
    if (trustBadgeEl) {
      trustBadgeEl.textContent =
        validatedClient.is_cimd && validatedClient.client_host
          ? `Verified client metadata: ${validatedClient.client_host}`
          : "Registered MCP client";
    }
    if (memberEl) {
      const displayName = data.member?.display_name?.trim();
      const email = data.member?.email ?? "";
      memberEl.textContent = displayName ? `${displayName} (${email})` : email;
    }
    if (clientIdEl) clientIdEl.textContent = validatedClient.client_id;
    if (clientUriRow && clientUriLink) {
      if (validatedClient.client_uri && validatedClient.client_uri.startsWith("https://")) {
        clientUriLink.href = validatedClient.client_uri;
        clientUriLink.textContent = validatedClient.client_uri;
        clientUriRow.hidden = false;
      } else {
        clientUriRow.hidden = true;
      }
    }
    if (redirectUriEl) redirectUriEl.textContent = validatedRedirectUri;
    if (resourceEl) resourceEl.textContent = validatedResource;
    if (scopeListEl instanceof HTMLUListElement) {
      const items = validatedScopes.map((scope) => {
        const li = document.createElement("li");
        const code = document.createElement("code");
        code.textContent = scope;
        li.appendChild(code);
        const desc = SCOPE_DESCRIPTIONS[scope];
        if (desc) {
          li.appendChild(document.createTextNode(`: ${desc}`));
        }
        return li;
      });
      scopeListEl.replaceChildren(...items);
    }

    if (detailsEl) detailsEl.hidden = false;

    denyBtn?.addEventListener("click", () => {
      try {
        const deniedUrl = new URL(validatedRedirectUri);
        deniedUrl.searchParams.set("error", "access_denied");
        if (validatedState !== undefined) {
          deniedUrl.searchParams.set("state", validatedState);
        }
        navigate(deniedUrl.toString());
      } catch {
        showError("invalid_redirect_uri");
      }
    });

    approveBtn?.addEventListener("click", async () => {
      if (approveBtn) {
        approveBtn.disabled = true;
        approveBtn.setAttribute("aria-busy", "true");
        approveBtn.textContent = "Approving...";
      }
      if (denyBtn) denyBtn.disabled = true;
      if (errorEl) errorEl.hidden = true;

      const codeChallenge = params.get("code_challenge") ?? "";
      const codeChallengeMethod = params.get("code_challenge_method") ?? "S256";
      const aiClientId = params.get("ai_client_id") ?? undefined;

      try {
        const approveRes = await fetch("/api/ai-oauth/authorize", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            response_type: "code",
            client_id: validatedClient.client_id,
            redirect_uri: validatedRedirectUri,
            code_challenge: codeChallenge,
            code_challenge_method: codeChallengeMethod,
            scopes: validatedScopes,
            resource: validatedResource,
            ...(validatedState !== undefined ? { state: validatedState } : {}),
            ...(aiClientId ? { ai_client_id: aiClientId } : {}),
          }),
        });

        let approveData: AuthorizeApprovePayload = {};
        try {
          approveData = (await approveRes.json()) as AuthorizeApprovePayload;
        } catch {
          approveData = {};
        }

        if (approveRes.status === 401) {
          clearLoggedInCookie();
          replace(buildLoginRedirect());
          return;
        }

        if (!approveRes.ok || !approveData.ok || !approveData.callback_url) {
          if (approveBtn) {
            approveBtn.disabled = false;
            approveBtn.removeAttribute("aria-busy");
            approveBtn.textContent = "Approve connection";
          }
          if (denyBtn) denyBtn.disabled = false;
          if (errorEl) {
            errorEl.textContent = ERROR_TEXT[approveData.error ?? "unavailable"] ?? ERROR_TEXT.unavailable!;
            errorEl.dataset.kind = "error";
            errorEl.hidden = false;
            errorEl.focus();
          }
          return;
        }

        if (fallbackLink) fallbackLink.href = approveData.callback_url;
        if (redirectingEl) redirectingEl.hidden = false;
        navigate(approveData.callback_url);
      } catch {
        if (approveBtn) {
          approveBtn.disabled = false;
          approveBtn.removeAttribute("aria-busy");
          approveBtn.textContent = "Approve connection";
        }
        if (denyBtn) denyBtn.disabled = false;
        if (errorEl) {
          errorEl.textContent = ERROR_TEXT.network!;
          errorEl.dataset.kind = "error";
          errorEl.hidden = false;
          errorEl.focus();
        }
      }
    });
  })();
}
