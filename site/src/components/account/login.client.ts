// Client controller for /login/. Gated by cs_logged_in=1 so anonymous
// visitors make 0 /api/auth/me or Worker calls.
// Uses instanceof narrowing for clean astro check alongside workers-types.

import { syncGuestQuestsToAccount } from "../../lib/community/guest-quests";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";
import { accountDestinationForTab } from "./account-tabs";

type LoginMode = "password" | "magic" | "signup" | "reset";

const MODE_SET = new Set<LoginMode>(["password", "magic", "signup", "reset"]);

const ERROR_TEXT: Record<string, string> = {
  invalid: "Please check your entries and try again.",
  invalid_credentials: "That email or password did not match an account with password sign-in.",
  conflict: "An account with this email already exists. Try signing in or request a 1-click email link.",
  "rate-limit": "Too many attempts right now. Wait a minute and try again.",
  unavailable: "Sign-in is temporarily unavailable. Try again in a moment.",
  forbidden: "This request could not be verified. Reload the page and try again.",
  network: "Could not reach the server. Check your connection and try again.",
};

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

export function initLoginPage(deps: InitLoginPageDeps = {}): void {
  const root = document.querySelector("[data-login-page]");
  if (!(root instanceof HTMLElement)) return;

  const navigate = deps.navigate ?? ((url: string) => window.location.assign(url));
  const replace = deps.replace ?? ((url: string) => window.location.replace(url));

  wirePasswordToggles(root);

  const bannerNode = root.querySelector("[data-login-banner]");
  const banner = bannerNode instanceof HTMLElement ? bannerNode : null;
  const params = new URLSearchParams(window.location.search);
  const accountDestination = accountDestinationForTab(params.get("tab"));

  if (params.get("deleted") === "1") {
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

  const setMode = (mode: LoginMode, focusHeading = false) => {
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
    if (focusHeading && activePanel) {
      const heading = activePanel.querySelector("h2");
      if (heading instanceof HTMLElement) heading.focus();
    }
  };

  const requestedMode = params.get("mode") as LoginMode | null;
  if (requestedMode && MODE_SET.has(requestedMode)) {
    setMode(requestedMode, false);
  } else {
    setMode("password", false);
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
        { email, mode: "magic" },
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
}
