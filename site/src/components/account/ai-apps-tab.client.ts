// Client controller for /account/#ai-apps (Connected AI Apps Hub, WEB-2B).
// Hydrated strictly inside the authenticated account portal shell so anonymous
// visitors make 0 /api/auth/* calls. Uses DOM APIs only (zero innerHTML).

import { resolveAiClientId } from "../../lib/auth/oauth-catalog";
import { CLIENT_LOGO_URLS } from "./oauth-icons";
import type { SecurityApiJsonFn } from "./security-tab.client";

export interface SafeAiAppGrant {
  id: string;
  ai_client_id: string | null;
  client_id: string | null;
  label: string | null;
  link_method: "oauth21_dcr" | "pairing_code";
  scopes: string[];
  resource: string | null;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
  access_expires_at: string;
  revoked_at: string | null;
}

interface AiGrantsPayload {
  grants?: SafeAiAppGrant[];
}

interface PairingCreatePayload {
  ok?: boolean;
  pairing_code?: string;
  ai_client_id?: string;
  scopes?: string[];
  expires_at?: string;
}

interface RevokePayload {
  ok?: boolean;
  revoked?: number;
}

export interface AiAppsTabDeps {
  apiJson: SecurityApiJsonFn;
  formatDate: (iso: string | null | undefined) => string;
  showFeedback: (el: HTMLElement | null, message: string | null, kind?: "ok" | "error") => void;
}

export interface AiAppsTabController {
  hydrate(member: { email_verified: boolean }): Promise<void>;
  hideSensitive(): void;
}

type FilterMode = "all" | "open" | "desktop" | "connected";

const AI_APP_ERRORS: Record<string, string> = {
  invalid_request: "Please check your selection and try again.",
  invalid_ai_client: "That AI app is not recognized.",
  email_unverified: "Verify your email address on Account Settings before pairing an AI app.",
  "rate-limit": "Too many attempts right now. Wait a minute and try again.",
  forbidden: "This request could not be verified. Reload the page and try again.",
  unauthorized: "Your session expired. Sign in again to continue.",
  unavailable: "Connected AI Apps are temporarily unavailable.",
  network: "Could not reach the server. Check your connection and try again.",
};

function asHtml(node: unknown): HTMLElement | null {
  return node instanceof HTMLElement ? node : null;
}

function asButton(node: unknown): HTMLButtonElement | null {
  return node instanceof HTMLButtonElement ? node : null;
}

function asInput(node: unknown): HTMLInputElement | null {
  return node instanceof HTMLInputElement ? node : null;
}

function asDialog(node: unknown): HTMLDialogElement | null {
  return node instanceof HTMLDialogElement ? node : null;
}

function errMsg(code: string | undefined): string {
  return AI_APP_ERRORS[code ?? "unavailable"] ?? AI_APP_ERRORS.unavailable!;
}

async function copyValue(value: string): Promise<boolean> {
  if (!value) return false;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below.
    }
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = typeof document.execCommand === "function" ? document.execCommand("copy") : false;
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function initAiAppsTab(root: HTMLElement, deps: AiAppsTabDeps): AiAppsTabController {
  const { apiJson, formatDate, showFeedback } = deps;

  const section = asHtml(root.querySelector("[data-ai-apps-section]"));
  if (!section) {
    return {
      hydrate: async () => {},
      hideSensitive: () => {},
    };
  }

  let clientNames: Record<string, string> = {};
  try {
    const raw = section.dataset.aiClientNames ?? "{}";
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      clientNames = parsed as Record<string, string>;
    }
  } catch {
    clientNames = {};
  }

  const labelFor = (id: string | null | undefined): string => {
    if (!id) return "AI app";
    return Object.hasOwn(clientNames, id) ? clientNames[id]! : id;
  };

  const alignmentBadge = asHtml(section.querySelector("[data-ai-apps-alignment-badge]"));
  const connectedBadge = asHtml(section.querySelector("[data-ai-apps-connected-badge]"));
  const verifyNote = asHtml(section.querySelector("[data-ai-apps-verify-note]"));
  const statusEl = asHtml(section.querySelector("[data-ai-apps-status]"));
  const revokeAllOpenBtn = asButton(section.querySelector("[data-ai-apps-revoke-all-open]"));
  const grantsList = asHtml(section.querySelector("[data-ai-apps-grants-list]"));
  const emptyFilterEl = asHtml(section.querySelector("[data-ai-apps-empty-filter]"));
  const filterBtns = [...section.querySelectorAll("[data-ai-apps-filter]")].filter(
    (node): node is HTMLButtonElement => node instanceof HTMLButtonElement,
  );
  const groupWraps = [...section.querySelectorAll("[data-ai-apps-group]")].filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  );
  const cards = [...section.querySelectorAll("[data-ai-app-card]")].filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  );
  const groupByClientId = new Map<string, string>(
    cards
      .map((card) => [card.dataset.aiAppCard ?? "", card.dataset.aiAppGroup ?? ""] as const)
      .filter(([id]) => id.length > 0),
  );

  // Pairing dialog elements.
  const pairDialog = asDialog(section.querySelector("#ai-app-pair-dialog"));
  const pairTitle = asHtml(section.querySelector("[data-ai-pair-title]"));
  const pairAppNameEl = asHtml(section.querySelector("[data-ai-pair-app-name]"));
  const pairStatus = asHtml(section.querySelector("[data-ai-pair-status]"));
  const pairFormNode = section.querySelector('form[data-form="ai-app-pair"]');
  const pairForm = pairFormNode instanceof HTMLFormElement ? pairFormNode : null;
  const pairLabelInput = asInput(section.querySelector("#ai-pair-label"));
  const pairSubmitBtn = asButton(section.querySelector("[data-ai-pair-submit]"));
  const pairCancelBtn = asButton(section.querySelector("[data-ai-pair-cancel]"));
  const pairResult = asHtml(section.querySelector("[data-ai-pair-result]"));
  const pairCodeEl = asHtml(section.querySelector("[data-ai-pair-code]"));
  const pairCopyBtn = asButton(section.querySelector("[data-ai-pair-copy]"));
  const pairExpiresEl = asHtml(section.querySelector("[data-ai-pair-expires]"));
  const pairDoneBtn = asButton(section.querySelector("[data-ai-pair-done]"));

  // Revoke-all dialog elements.
  const revokeAllDialog = asDialog(section.querySelector("#ai-app-revoke-all-dialog"));
  const revokeAllStatus = asHtml(section.querySelector("[data-ai-revoke-all-status]"));
  const revokeAllCancelBtn = asButton(section.querySelector("[data-ai-revoke-all-cancel]"));
  const revokeAllConfirmBtn = asButton(section.querySelector("[data-ai-revoke-all-confirm]"));

  let emailVerified = false;
  let activeFilter: FilterMode = "all";
  let currentGrants: SafeAiAppGrant[] = [];
  let activePairClientId: string | null = null;
  let activePairCode = "";
  let pairReqId = 0;

  const clearPairingCode = () => {
    pairReqId += 1;
    activePairCode = "";
    if (pairCodeEl) pairCodeEl.textContent = "";
    if (pairExpiresEl) pairExpiresEl.textContent = "";
    if (pairResult) pairResult.hidden = true;
    if (pairForm) pairForm.hidden = false;
    if (pairSubmitBtn) pairSubmitBtn.disabled = false;
    if (pairCopyBtn) pairCopyBtn.textContent = "Copy code";
    showFeedback(pairStatus, null);
  };

  const hideSensitive = () => {
    clearPairingCode();
    activePairClientId = null;
    if (pairDialog?.open) pairDialog.close();
  };

  const applyFilter = (mode: FilterMode) => {
    activeFilter = mode;
    for (const btn of filterBtns) {
      btn.setAttribute("aria-pressed", btn.dataset.aiAppsFilter === mode ? "true" : "false");
    }

    let visibleTotal = 0;
    for (const card of cards) {
      const group = card.dataset.aiAppGroup ?? "";
      const isConnected = card.dataset.aiAppConnected === "true";
      const show =
        mode === "all" ||
        (mode === "open" && group === "open") ||
        (mode === "desktop" && group === "desktop") ||
        (mode === "connected" && isConnected);
      card.hidden = !show;
      if (show) visibleTotal += 1;
    }

    for (const wrap of groupWraps) {
      const hasVisible = [...wrap.querySelectorAll("[data-ai-app-card]")].some(
        (node) => node instanceof HTMLElement && !node.hidden,
      );
      wrap.hidden = !hasVisible;
    }

    if (emptyFilterEl) emptyFilterEl.hidden = visibleTotal > 0;
  };

  const renderGrants = (grants: SafeAiAppGrant[]) => {
    currentGrants = grants;
    const connectedIds = new Set(
      grants
        .map((g) => (typeof g.ai_client_id === "string" ? (resolveAiClientId(g.ai_client_id) ?? g.ai_client_id) : ""))
        .filter((id): id is string => id.length > 0),
    );
    const totalCount = grants.length;

    if (alignmentBadge) {
      let hasLight = false;
      let hasDark = false;
      for (const id of connectedIds) {
        const group = groupByClientId.get(id);
        if (group === "open") hasLight = true;
        else if (group === "desktop") hasDark = true;
      }
      if (hasLight && hasDark) {
        alignmentBadge.textContent = "Force Alignment: Balanced (Light & Dark)";
        alignmentBadge.dataset.forceAlignment = "balanced";
        alignmentBadge.className = "hall-badge hall-badge--sky";
      } else if (hasLight) {
        alignmentBadge.textContent = "Force Alignment: Light Side";
        alignmentBadge.dataset.forceAlignment = "light";
        alignmentBadge.className = "hall-badge hall-badge--gold";
      } else if (hasDark) {
        alignmentBadge.textContent = "Force Alignment: Dark Side";
        alignmentBadge.dataset.forceAlignment = "dark";
        alignmentBadge.className = "hall-badge hall-badge--fire";
      } else {
        alignmentBadge.textContent = "Force Alignment: Unaligned";
        alignmentBadge.dataset.forceAlignment = "unaligned";
        alignmentBadge.className = "hall-badge";
      }
    }
    if (connectedBadge) {
      connectedBadge.textContent = `${totalCount} connected`;
      connectedBadge.className = totalCount > 0 ? "hall-badge hall-badge--pine" : "hall-badge";
    }
    if (revokeAllOpenBtn) revokeAllOpenBtn.hidden = totalCount === 0;

    const connectedFilterBtn = filterBtns.find((b) => b.dataset.aiAppsFilter === "connected");
    if (connectedFilterBtn) {
      connectedFilterBtn.textContent = `Connected (${connectedIds.size})`;
    }

    for (const card of cards) {
      const id = card.dataset.aiAppCard ?? "";
      const isConnected = connectedIds.has(id);
      card.dataset.aiAppConnected = isConnected ? "true" : "false";
      const badge = asHtml(card.querySelector("[data-ai-app-connected-badge]"));
      if (badge) badge.hidden = !isConnected;
      const revokeBtn = asButton(card.querySelector("[data-ai-app-revoke]"));
      if (revokeBtn) revokeBtn.hidden = !isConnected;
      const pairBtn = asButton(card.querySelector("[data-ai-app-pair]"));
      if (pairBtn) pairBtn.disabled = !emailVerified;
    }

    if (grantsList) {
      if (grants.length === 0) {
        const p = document.createElement("p");
        p.className = "meta";
        p.textContent = "No AI apps are currently paired to your account.";
        grantsList.replaceChildren(p);
      } else {
        const ul = document.createElement("ul");
        ul.className = "acct-list";
        for (const grant of grants) {
          const li = document.createElement("li");
          li.className = "acct-session-row";

          const main = document.createElement("div");
          main.className = "acct-oauth-linked-main";

          const canonicalId = resolveAiClientId(grant.ai_client_id);
          if (canonicalId) {
            const tile = document.createElement("span");
            tile.className = "acct-ai-logo";
            tile.setAttribute("aria-hidden", "true");
            const img = document.createElement("img");
            img.src = CLIENT_LOGO_URLS[canonicalId];
            img.alt = "";
            img.width = 20;
            img.height = 20;
            img.decoding = "async";
            tile.appendChild(img);
            main.appendChild(tile);
          }

          const info = document.createElement("div");
          info.className = "acct-session-info";
          const title = document.createElement("strong");
          const isCimd = typeof grant.client_id === "string" && grant.client_id.startsWith("https://");
          let appName = labelFor(grant.ai_client_id);
          if (!grant.ai_client_id && grant.client_id) {
            if (isCimd) {
              try {
                appName = new URL(grant.client_id).hostname;
              } catch {
                appName = grant.client_id;
              }
            } else {
              appName = grant.client_id;
            }
          }
          title.textContent = grant.label ? `${appName}: ${grant.label}` : appName;
          const meta = document.createElement("span");
          meta.className = "meta";
          const methodLabel =
            grant.link_method === "pairing_code"
              ? "Pairing code"
              : isCimd
                ? "OAuth 2.1 CIMD"
                : "OAuth 2.1 DCR";
          const scopeLabel = grant.scopes.length > 0 ? grant.scopes.join(", ") : "mcp:read";
          const lastUsed = grant.last_used_at ? ` · Last used ${formatDate(grant.last_used_at)}` : "";
          const clientRef = !grant.ai_client_id && isCimd && grant.client_id ? ` · ${grant.client_id}` : "";
          meta.textContent = `${methodLabel} · ${scopeLabel} · Paired ${formatDate(grant.created_at)}${lastUsed}${clientRef}`;
          info.appendChild(title);
          info.appendChild(meta);

          const revokeBtn = document.createElement("button");
          revokeBtn.type = "button";
          revokeBtn.className = "btn btn--stone acct-danger-btn";
          revokeBtn.textContent = "Revoke";
          revokeBtn.dataset.grantRevokeId = grant.id;
          revokeBtn.addEventListener("click", () => {
            void revokeSelection({ grant_id: grant.id }, revokeBtn, `Disconnected ${appName}.`);
          });

          main.appendChild(info);
          li.appendChild(main);
          li.appendChild(revokeBtn);
          ul.appendChild(li);
        }
        grantsList.replaceChildren(ul);
      }
    }

    applyFilter(activeFilter);
  };

  const refreshGrants = async (): Promise<void> => {
    const res = await apiJson<AiGrantsPayload>("/api/auth/ai-apps/grants");
    if (!res.ok) {
      showFeedback(statusEl, errMsg(res.data.error), "error");
      if (grantsList) {
        const p = document.createElement("p");
        p.className = "meta";
        p.textContent = "Could not load connected AI apps right now.";
        grantsList.replaceChildren(p);
      }
      return;
    }
    renderGrants(Array.isArray(res.data.grants) ? res.data.grants : []);
  };

  const revokeSelection = async (
    body: { grant_id: string } | { ai_client_id: string } | { revoke_all: true },
    triggerBtn: HTMLButtonElement | null,
    successMessage: string,
    feedbackEl: HTMLElement | null = statusEl,
  ): Promise<boolean> => {
    if (triggerBtn) triggerBtn.disabled = true;
    showFeedback(feedbackEl, null);
    try {
      const res = await apiJson<RevokePayload>("/api/auth/ai-apps/grants/revoke", {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        showFeedback(feedbackEl, errMsg(res.data.error), "error");
        return false;
      }
      showFeedback(statusEl, successMessage, "ok");
      await refreshGrants();
      return true;
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
    }
  };

  // Wire filter pills.
  for (const btn of filterBtns) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.aiAppsFilter;
      if (next === "all" || next === "open" || next === "desktop" || next === "connected") {
        applyFilter(next);
      }
    });
  }

  // Wire per-card Pair & Revoke buttons.
  for (const card of cards) {
    const clientId = card.dataset.aiAppCard ?? "";
    const pairBtn = asButton(card.querySelector("[data-ai-app-pair]"));
    const revokeBtn = asButton(card.querySelector("[data-ai-app-revoke]"));

    pairBtn?.addEventListener("click", () => {
      if (!emailVerified) {
        showFeedback(statusEl, AI_APP_ERRORS.email_unverified!, "error");
        return;
      }
      activePairClientId = clientId;
      clearPairingCode();
      const name = pairBtn.dataset.aiAppName || labelFor(clientId);
      if (pairTitle) pairTitle.textContent = `Pair ${name}`;
      if (pairAppNameEl) pairAppNameEl.textContent = name;
      if (pairLabelInput) pairLabelInput.value = "";
      pairDialog?.showModal();
    });

    revokeBtn?.addEventListener("click", () => {
      const name = labelFor(clientId);
      void revokeSelection({ ai_client_id: clientId }, revokeBtn, `Disconnected ${name}.`);
    });
  }

  // Wire pairing dialog.
  pairDialog?.addEventListener("close", () => {
    clearPairingCode();
    activePairClientId = null;
  });
  pairCancelBtn?.addEventListener("click", () => pairDialog?.close());
  pairDoneBtn?.addEventListener("click", () => pairDialog?.close());

  pairCopyBtn?.addEventListener("click", async () => {
    const ok = await copyValue(activePairCode);
    pairCopyBtn.textContent = ok ? "Copied" : "Copy blocked";
    showFeedback(
      pairStatus,
      ok ? "Pairing code copied. It will only be shown once." : "Copy blocked by your browser. Select the code and copy manually.",
      ok ? "ok" : "error",
    );
  });

  pairForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!activePairClientId) return;
    if (pairSubmitBtn) pairSubmitBtn.disabled = true;
    showFeedback(pairStatus, null);
    const reqId = ++pairReqId;

    try {
      const label = pairLabelInput?.value.trim() ?? "";
      const payload: Record<string, unknown> = { ai_client_id: activePairClientId };
      if (label.length > 0) payload.label = label;

      const res = await apiJson<PairingCreatePayload>("/api/auth/ai-apps/pairing/create", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (reqId !== pairReqId) return;
      if (!res.ok || !res.data.pairing_code) {
        showFeedback(pairStatus, errMsg(res.data.error), "error");
        return;
      }

      activePairCode = res.data.pairing_code;
      if (pairCodeEl) pairCodeEl.textContent = activePairCode;
      if (pairExpiresEl) {
        pairExpiresEl.textContent = res.data.expires_at
          ? `Expires ${formatDate(res.data.expires_at)}. Single-use only.`
          : "Single-use only.";
      }
      if (pairForm) pairForm.hidden = true;
      if (pairResult) pairResult.hidden = false;
      showFeedback(pairStatus, "Pairing code created. Copy it now before closing.", "ok");
    } finally {
      if (pairSubmitBtn && reqId === pairReqId) pairSubmitBtn.disabled = false;
    }
  });

  // Wire revoke-all confirmation dialog.
  revokeAllOpenBtn?.addEventListener("click", () => {
    showFeedback(revokeAllStatus, null);
    revokeAllDialog?.showModal();
  });
  revokeAllCancelBtn?.addEventListener("click", () => revokeAllDialog?.close());
  revokeAllConfirmBtn?.addEventListener("click", async () => {
    const count = currentGrants.length;
    const ok = await revokeSelection(
      { revoke_all: true },
      revokeAllConfirmBtn,
      `Revoked ${count} connected AI app${count === 1 ? "" : "s"}.`,
      revokeAllStatus,
    );
    if (ok) revokeAllDialog?.close();
  });

  return {
    hydrate: async (member) => {
      emailVerified = member.email_verified;
      if (verifyNote) verifyNote.hidden = emailVerified;
      for (const card of cards) {
        const pairBtn = asButton(card.querySelector("[data-ai-app-pair]"));
        if (pairBtn) pairBtn.disabled = !emailVerified;
      }
      await refreshGrants();
    },
    hideSensitive,
  };
}
