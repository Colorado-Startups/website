// Pure DOM renderer for linked OAuth / OIDC sign-in providers in /account/#settings.
// Uses DOM creation APIs only (zero innerHTML, zero Zod imports) so client chunks stay lean and safe.

import { getProviderLabel, isOAuthProviderId } from "../../lib/auth/oauth-catalog";
import { PROVIDER_LOGO_URLS } from "./oauth-icons";

export interface LinkedProviderItem {
  id: string;
  provider: string;
  username: string | null;
  email: string | null;
  email_verified: boolean;
  ai_client_id: string | null;
  created_at: string;
  last_used_at: string | null;
}

export interface RenderLinkedProvidersOptions {
  formatDate: (iso: string | null | undefined) => string;
  onDisconnect: (item: LinkedProviderItem, btn: HTMLButtonElement) => Promise<void> | void;
}

export function renderLinkedProvidersUi(
  root: HTMLElement,
  providers: LinkedProviderItem[],
  opts: RenderLinkedProvidersOptions,
): void {
  const listWrap = root.querySelector("[data-oauth-linked-list]");
  if (listWrap instanceof HTMLElement) {
    if (providers.length === 0) {
      const p = document.createElement("p");
      p.className = "meta";
      p.textContent = "No connected sign-in providers yet.";
      listWrap.replaceChildren(p);
    } else {
      const ul = document.createElement("ul");
      ul.className = "acct-oauth-linked-ul";
      ul.setAttribute("role", "list");

      for (const item of providers) {
        const li = document.createElement("li");
        li.className = "acct-oauth-linked-item";

        const main = document.createElement("div");
        main.className = "acct-oauth-linked-main";

        if (isOAuthProviderId(item.provider)) {
          const tile = document.createElement("span");
          tile.className = "acct-oauth-logo-tile acct-oauth-logo-tile--lg";
          tile.setAttribute("aria-hidden", "true");
          const img = document.createElement("img");
          img.src = PROVIDER_LOGO_URLS[item.provider];
          img.alt = "";
          img.width = 22;
          img.height = 22;
          img.decoding = "async";
          tile.appendChild(img);
          main.appendChild(tile);
        }

        const info = document.createElement("div");
        info.className = "acct-oauth-linked-info";

        const titleRow = document.createElement("div");
        titleRow.className = "acct-oauth-linked-title";

        const title = document.createElement("strong");
        title.textContent = getProviderLabel(item.provider);
        titleRow.appendChild(title);

        const connectedBadge = document.createElement("span");
        connectedBadge.className = "hall-badge hall-badge--pine";
        connectedBadge.textContent = "Connected";
        titleRow.appendChild(connectedBadge);

        if (item.ai_client_id) {
          const mcpBadge = document.createElement("span");
          mcpBadge.className = "hall-badge hall-badge--sky";
          mcpBadge.textContent = `MCP: ${item.ai_client_id}`;
          titleRow.appendChild(mcpBadge);
        }

        info.appendChild(titleRow);

        const meta = document.createElement("span");
        meta.className = "meta";
        const details: string[] = [];
        if (item.username) details.push(`@${item.username}`);
        if (item.email) details.push(item.email);
        details.push(`Added ${opts.formatDate(item.created_at)}`);
        meta.textContent = details.join(" · ");
        info.appendChild(meta);

        main.appendChild(info);

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn--stone acct-danger-btn";
        btn.textContent = "Disconnect";
        btn.addEventListener("click", () => {
          void opts.onDisconnect(item, btn);
        });

        li.appendChild(main);
        li.appendChild(btn);
        ul.appendChild(li);
      }

      listWrap.replaceChildren(ul);
    }
  }

  const cardWrap = root.querySelector("[data-oauth-settings-card]");
  const scope = cardWrap instanceof HTMLElement ? cardWrap : root;
  const linkedSet = new Set(providers.map((p) => p.provider));

  for (const node of scope.querySelectorAll("a[data-oauth-provider]")) {
    if (!(node instanceof HTMLAnchorElement)) continue;
    const pid = node.dataset.oauthProvider ?? "";
    const label = getProviderLabel(pid);
    const connected = linkedSet.has(pid);

    node.dataset.oauthConnected = connected ? "true" : "false";
    node.setAttribute(
      "aria-label",
      connected ? `Link another ${label} account (already connected)` : `Link ${label}`,
    );

    const badge = node.querySelector("[data-oauth-state-badge]");
    if (!(badge instanceof HTMLElement)) continue;

    if (node.classList.contains("acct-oauth-primary-btn")) {
      badge.textContent = connected ? "Connected" : "Link";
      badge.className = connected
        ? "hall-badge hall-badge--pine acct-oauth-state-badge"
        : "hall-badge acct-oauth-state-badge";
    } else {
      badge.hidden = !connected;
      badge.textContent = "Connected";
    }
  }
}
