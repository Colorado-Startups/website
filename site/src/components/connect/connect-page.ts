// Client-side logic for /connect/:
// 1. Copy buttons with accessible status announcement and session-local progress hint.
// 2. Calm master-detail AI App Explorer & Setup Workbench: instant search (including
//    legacy names like Cursor and Windsurf), category/surface filters, context-smart
//    Desktop/CLI tab selection, dynamic brand logo switching, ?client= / ?mode=
//    deep-linking, and optional "Show all 14 setup cards" overview toggle.
// 3. Dynamic Keeper Armory switching across URLs, CLI commands, AI setup prompts,
//    plugin commands, spotlight card, and the 5 tailored starter prompts.
// 4. Optional Community Account connect_mcp quest status & claim bar. Guests make
//    zero /api/quests/* requests (checked via cs_logged_in=1 cookie hint).
import { isValidAiClientId, resolveAiClientId } from "../../lib/auth/oauth-catalog";
import { fetchSessionMe, fetchSessionQuests } from "../../lib/auth/session-client";
import { clearLoggedInCookie } from "../ui/header/account-slot";
import { copyText } from "../kit/copy";
import { CONNECTOR_APP_BY_ID, type ConnectorAppDef, type ConnectorFilter } from "./client-variants";
import { initDuelArena } from "./duel-arena.client";
import { KEEPER_BY_ID, KEEPERS, type ConnectKeeper } from "./keepers-data";

export const SITE_ORIGIN = "https://coloradostartups.org";
const KEEPER_ID_ALTERNATION = KEEPERS.map((k) => k.id).join("|");
const KEEPER_PATH_ALTERNATION = KEEPERS.filter((k) => k.id !== "coloradostartups")
  .map((k) => k.id)
  .join("|");

const ENDPOINT_RE = new RegExp(
  `https://coloradostartups\\.org/mcp(?:/(?:${KEEPER_PATH_ALTERNATION}))?`,
  "g",
);
const CMD_KEY_RE = new RegExp(
  `\\b(?:${KEEPER_ID_ALTERNATION})\\b(?=\\s+(?:(?:--url|--type\\s+(?:http|remote)(?:\\s+--url)?|--transport\\s+(?:http|streamable-http)(?:\\s+--url)?)\\s+)?https://coloradostartups\\.org/mcp)`,
  "g",
);
const PLUGIN_RE = new RegExp(
  `(/plugin install|claude plugin install)\\s+(?:colorado-startups|${KEEPER_PATH_ALTERNATION})@colorado-startups`,
  "g",
);

export type SurfaceFilter = ConnectorFilter;

export function keeperEndpoint(keeper: Pick<ConnectKeeper, "path">): string {
  return `${SITE_ORIGIN}${keeper.path}`;
}

export function replaceKeeperInCommand(command: string, keeper: Pick<ConnectKeeper, "id" | "path">): string {
  const endpoint = keeperEndpoint(keeper);
  return command.replace(ENDPOINT_RE, endpoint).replace(CMD_KEY_RE, keeper.id);
}

export function renderKeeperPrompt(
  template: string,
  keeper: Pick<ConnectKeeper, "id" | "name" | "path">,
): string {
  const endpoint = keeperEndpoint(keeper);
  const serverLabel = keeper.id === "coloradostartups" ? "Colorado Startups" : keeper.name;
  return template.replaceAll("{url}", endpoint).replaceAll("{id}", keeper.id).replaceAll("{name}", serverLabel);
}

export function replaceKeeperInPlugin(pluginText: string, keeperId: string): string {
  const pluginId = keeperId === "coloradostartups" ? "colorado-startups" : keeperId;
  return pluginText.replace(PLUGIN_RE, (_, prefix: string) => `${prefix} ${pluginId}@colorado-startups`);
}

export function buildKeeperPrompt(keeper: Pick<ConnectKeeper, "id" | "name" | "path">, question: string): string {
  const endpoint = keeperEndpoint(keeper);
  const serverLabel = keeper.id === "coloradostartups" ? "Colorado Startups" : keeper.name;
  const page = new URL("/connect/", SITE_ORIGIN).href;
  return [
    `I'm reading "Connect your AI" (${page}) on Colorado Startups.`,
    `Use the ${serverLabel} MCP server at ${endpoint} (requires a free Colorado Startups account via OAuth 2.1) to look things up.`,
    question.trim(),
    "Name the Colorado Startups pages you used.",
  ].join(" ");
}

export function hasLoggedInCookie(cookieHeader: string): boolean {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .some((part) => part === "cs_logged_in=1");
}

export function applyKeeperSelection(
  root: Document | HTMLElement,
  id: string,
  options: { updateHash?: boolean } = {},
): ConnectKeeper {
  const pickerLinks = [...root.querySelectorAll<HTMLAnchorElement>("[data-keeper]")];
  const resolvedId = id === "resourzeus" ? "knowstor" : id;
  const picked = Object.hasOwn(KEEPER_BY_ID, resolvedId) ? KEEPER_BY_ID[resolvedId]! : KEEPERS[0]!;
  const endpoint = keeperEndpoint(picked);
  const pluginId = picked.id;

  for (const link of pickerLinks) {
    if (link.dataset.keeper === picked.id) {
      link.setAttribute("aria-current", "true");
      const details = link.closest("details");
      if (details) details.open = true;
    } else {
      link.removeAttribute("aria-current");
    }
  }

  for (const el of root.querySelectorAll<HTMLElement>("#mcp-url, #mcp-url-any")) {
    el.textContent = endpoint;
  }
  for (const el of root.querySelectorAll<HTMLElement>('[id^="cmd-"]')) {
    if (el.dataset.variantTemplate) {
      el.textContent = renderKeeperPrompt(el.dataset.variantTemplate, picked);
    } else if (el.textContent) {
      el.textContent = replaceKeeperInCommand(el.textContent, picked);
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('[id^="prompt-"]')) {
    if (el.dataset.promptTemplate) {
      el.textContent = renderKeeperPrompt(el.dataset.promptTemplate, picked);
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-variant-template]")) {
    if (el.dataset.variantTemplate) {
      el.textContent = renderKeeperPrompt(el.dataset.variantTemplate, picked);
    }
  }
  const hasPlugin = picked.hasPlugin !== false;
  for (const el of root.querySelectorAll<HTMLElement>('[id^="plugin-"]')) {
    if (hasPlugin && el.textContent) el.textContent = replaceKeeperInPlugin(el.textContent, pluginId);
  }
  for (const row of root.querySelectorAll<HTMLElement>("[data-plugin-row]")) {
    row.hidden = !hasPlugin;
  }
  for (const row of root.querySelectorAll<HTMLElement>("[data-skill-row]")) {
    row.hidden = picked.id !== "coloradostartups";
  }

  const panel = root.querySelector<HTMLElement>("[data-keeper-panel]");
  if (panel) {
    const heading = panel.querySelector<HTMLElement>("h2");
    if (heading) heading.textContent = `${picked.name} MCP`;
    const role = panel.querySelector<HTMLElement>("[data-keeper-role]");
    if (role) role.textContent = picked.role;
    const summary = panel.querySelector<HTMLElement>("[data-keeper-summary]");
    if (summary) summary.textContent = picked.summary;
    const disclosure = panel.querySelector<HTMLElement>("[data-keeper-disclosure]");
    if (disclosure) disclosure.textContent = picked.disclosure;
    const avatar = panel.querySelector<HTMLElement>("[data-keeper-avatar]");
    if (avatar) avatar.style.setProperty("--keeper-avatar-url", `url("${picked.avatar}")`);
    const repo = panel.querySelector<HTMLAnchorElement>("[data-keeper-repo]");
    if (repo) repo.href = picked.repo;
    const board = panel.querySelector<HTMLAnchorElement>("[data-keeper-board]");
    if (board) board.href = picked.board;
  }

  const askRows = [...root.querySelectorAll<HTMLElement>("[data-asks] [data-ask-ai]")];
  askRows.forEach((row, index) => {
    const question = picked.asks[index];
    if (!question) return;
    const title = row.querySelector<HTMLElement>("h3");
    if (title) title.textContent = question;
    const promptField = row.querySelector<HTMLTextAreaElement>("textarea[data-ask-prompt]");
    if (promptField) promptField.textContent = promptField.value = buildKeeperPrompt(picked, question);
  });

  if (options.updateHash && typeof history !== "undefined") {
    history.replaceState(null, "", `#${picked.id}`);
  }

  return picked;
}

export function syncOpenStatePoles(
  root: Document | HTMLElement,
  side: "light" | "dark",
): void {
  const banner = root.querySelector<HTMLElement>("[data-open-state-banner]");
  if (!banner) return;
  banner.dataset.activeSide = side;
  for (const pole of banner.querySelectorAll<HTMLButtonElement>("[data-open-state-pole]")) {
    pole.setAttribute("aria-pressed", pole.dataset.openStatePole === side ? "true" : "false");
  }
}

export function applyVariantSelection(card: HTMLElement, mode: string): void {
  const buttons = [...card.querySelectorAll<HTMLButtonElement>("[data-variant-btn]")];
  const panels = [...card.querySelectorAll<HTMLElement>("[data-variant-panel]")];
  if (panels.length === 0) return;

  const hasMatch = panels.some((p) => p.dataset.variantPanel === mode);
  const resolved = hasMatch ? mode : (panels[0]?.dataset.variantPanel ?? "desktop");

  let activeBtn: HTMLButtonElement | undefined;
  for (const btn of buttons) {
    const active = btn.dataset.variantBtn === resolved;
    btn.setAttribute("aria-pressed", active ? "true" : "false");
    if (active) activeBtn = btn;
  }
  for (const panel of panels) {
    panel.hidden = panel.dataset.variantPanel !== resolved;
  }

  const cardLogo = card.querySelector<HTMLImageElement>("[data-card-logo]");
  if (cardLogo && activeBtn?.dataset.variantLogo) {
    cardLogo.src = activeBtn.dataset.variantLogo;
  }

  const docsLink = card.querySelector<HTMLAnchorElement>("[data-docs-link]");
  if (docsLink && activeBtn?.dataset.variantDocs) {
    docsLink.href = activeBtn.dataset.variantDocs;
  }
}

function focusSectionHeading(el: HTMLElement | null): void {
  if (!el) return;
  el.scrollIntoView?.({ behavior: "smooth", block: "start" });
  el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}

function renderDeeplinkCard(
  root: Document | HTMLElement,
  slot: HTMLElement,
  app: ConnectorAppDef,
  mode?: string,
): void {
  const doc = slot.ownerDocument;
  const activeKeeperId =
    root.querySelector<HTMLAnchorElement>('[data-keeper][aria-current="true"]')?.dataset.keeper ?? "coloradostartups";
  const activeKeeper = Object.hasOwn(KEEPER_BY_ID, activeKeeperId) ? KEEPER_BY_ID[activeKeeperId]! : KEEPERS[0]!;
  const resolvedMode = mode && app.surfaces.some((s) => s.mode === mode) ? mode : app.defaultMode;
  const defaultSurface = app.surfaces.find((s) => s.mode === resolvedMode) ?? app.surfaces[0]!;

  slot.replaceChildren();

  const head = doc.createElement("div");
  head.className = "connect-card__head";

  const titleWrap = doc.createElement("div");
  titleWrap.className = "connect-card__title-wrap";

  const logoFrame = doc.createElement("span");
  logoFrame.className = "brand-icon-frame brand-icon-frame--lg";
  logoFrame.setAttribute("aria-hidden", "true");
  const logoImg = doc.createElement("img");
  logoImg.src = defaultSurface.logo;
  logoImg.alt = "";
  logoImg.width = 28;
  logoImg.height = 28;
  logoImg.decoding = "async";
  logoImg.dataset.cardLogo = "";
  logoFrame.appendChild(logoImg);

  const titles = doc.createElement("div");
  titles.className = "connect-card__titles";
  const heading = doc.createElement("h3");
  heading.textContent = app.name;
  const tagline = doc.createElement("p");
  tagline.className = "meta connect-card__surface";
  tagline.textContent = app.tagline;
  titles.appendChild(heading);
  titles.appendChild(tagline);

  titleWrap.appendChild(logoFrame);
  titleWrap.appendChild(titles);

  const docsLink = doc.createElement("a");
  docsLink.className = "connect-card__docs";
  docsLink.href = defaultSurface.docsUrl;
  docsLink.dataset.docsLink = "";
  docsLink.target = "_blank";
  docsLink.rel = "noopener noreferrer";
  docsLink.textContent = "Docs ↗";

  head.appendChild(titleWrap);
  head.appendChild(docsLink);
  slot.appendChild(head);

  if (app.surfaces.length > 1) {
    const tabs = doc.createElement("div");
    tabs.className = "workbench-tabs";
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", `${app.name} setup surface`);
    for (const surface of app.surfaces) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "workbench-tab";
      btn.dataset.variantBtn = surface.mode;
      btn.dataset.surfaceKind = surface.surfaceKind;
      btn.dataset.variantLogo = surface.logo;
      btn.dataset.variantDocs = surface.docsUrl;
      btn.setAttribute("aria-pressed", surface.mode === resolvedMode ? "true" : "false");
      const icon = doc.createElement("img");
      icon.src = surface.logo;
      icon.alt = "";
      icon.width = 16;
      icon.height = 16;
      icon.decoding = "async";
      icon.setAttribute("aria-hidden", "true");
      const span = doc.createElement("span");
      span.textContent = surface.shortLabel;
      btn.appendChild(icon);
      btn.appendChild(span);
      btn.addEventListener("click", () => applyVariantSelection(slot, surface.mode));
      tabs.appendChild(btn);
    }
    slot.appendChild(tabs);
  }

  for (const surface of app.surfaces) {
    const panel = doc.createElement("div");
    panel.className = "connect-variant-panel";
    panel.dataset.variantPanel = surface.mode;
    panel.hidden = surface.mode !== resolvedMode;

    const hint = doc.createElement("p");
    hint.className = "meta connect-prompt-hint";
    hint.textContent = surface.hint;

    const pre = doc.createElement("pre");
    pre.className = surface.kind === "prompt" ? "connect-code connect-code--prompt" : "connect-code";
    const code = doc.createElement("code");
    code.dataset.variantTemplate = surface.template;
    code.textContent = renderKeeperPrompt(surface.template, activeKeeper);
    pre.appendChild(code);

    const cta = doc.createElement("div");
    cta.className = "connect-card__cta";
    const copyBtn = doc.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn--gold";
    copyBtn.dataset.ready = "";
    copyBtn.textContent = surface.copyLabel;
    copyBtn.addEventListener("click", async () => {
      const ok = await copyText(code.textContent ?? "", doc.defaultView?.navigator.clipboard);
      if (!ok) {
        const range = doc.createRange();
        range.selectNodeContents(code);
        const selection = doc.defaultView?.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      const status = doc.querySelector<HTMLElement>("[data-copy-status]");
      const localProgress = doc.querySelector<HTMLElement>("[data-quest-local-progress]");
      if (status) {
        status.textContent = ok
          ? "Copied."
          : "Your browser blocked the copy. The text is selected; copy it from the keyboard.";
      }
      if (ok && localProgress) localProgress.hidden = false;
      copyBtn.textContent = ok ? "Copied" : "Copy blocked";
      setTimeout(() => {
        copyBtn.textContent = surface.copyLabel;
      }, 2000);
    });
    cta.appendChild(copyBtn);

    panel.appendChild(hint);
    panel.appendChild(pre);
    panel.appendChild(cta);
    if (surface.note) {
      const note = doc.createElement("p");
      note.className = "meta";
      note.textContent = surface.note;
      panel.appendChild(note);
    }
    slot.appendChild(panel);
  }

  slot.hidden = false;
  applyVariantSelection(slot, resolvedMode);
  focusSectionHeading(heading);
}

export interface ConnectorSelectionOptions {
  mode?: string;
  preferSurfaceKind?: "desktop" | "cli";
  scrollIntoView?: boolean;
  scrollToAnyOnMissing?: boolean;
}

export function applyConnectorSelection(
  root: Document | HTMLElement,
  clientId: string,
  options: ConnectorSelectionOptions = {},
): string | null {
  const cards = [...root.querySelectorAll<HTMLElement>("[data-client]")];
  const tiles = [...root.querySelectorAll<HTMLButtonElement>("[data-connector-tile]")];
  if (cards.length === 0) return null;

  const canonical = resolveAiClientId(clientId) ?? clientId;
  const matchedCard = cards.find((c) => c.dataset.client === canonical);

  if (!matchedCard && options.scrollToAnyOnMissing) {
    const deeplinkSlot = root.querySelector<HTMLElement>("[data-deeplink-card]");
    if (deeplinkSlot && isValidAiClientId(canonical)) {
      const app = CONNECTOR_APP_BY_ID[canonical];
      deeplinkSlot.dataset.appGroup = app.group;
      syncOpenStatePoles(root, app.group === "desktop" ? "dark" : "light");
      syncConnectGateSelection(root, canonical, options.mode);
      renderDeeplinkCard(root, deeplinkSlot, app, options.mode);
      return canonical;
    }
    const anySection =
      root instanceof Document ? root.getElementById("any-title") : root.querySelector<HTMLElement>("#any-title");
    focusSectionHeading(anySection);
    return null;
  }

  const stage = root.querySelector<HTMLElement>("[data-connector-stage]");
  if (stage) {
    stage.dataset.showAll = "false";
  }
  const showAllBtn = root.querySelector<HTMLButtonElement>("[data-show-all-clients]");
  if (showAllBtn) {
    showAllBtn.setAttribute("aria-expanded", "false");
    showAllBtn.textContent = `Show all ${cards.length} setup cards`;
  }

  const targetCard = matchedCard ?? cards[0]!;
  const resolvedClientId = targetCard.dataset.client ?? "opencode";

  for (const card of cards) {
    card.hidden = card !== targetCard;
  }

  for (const tile of tiles) {
    tile.setAttribute("aria-pressed", tile.dataset.connectorTile === resolvedClientId ? "true" : "false");
  }

  syncOpenStatePoles(root, targetCard.dataset.appGroup === "desktop" ? "dark" : "light");
  syncConnectGateSelection(root, resolvedClientId, options.mode);

  if (options.mode) {
    applyVariantSelection(targetCard, options.mode);
  } else if (options.preferSurfaceKind) {
    const surfaceBtn = targetCard.querySelector<HTMLButtonElement>(
      `[data-variant-btn][data-surface-kind="${options.preferSurfaceKind}"]`,
    );
    if (surfaceBtn?.dataset.variantBtn) {
      applyVariantSelection(targetCard, surfaceBtn.dataset.variantBtn);
    }
  } else {
    const defaultMode = targetCard.dataset.defaultMode;
    if (defaultMode) applyVariantSelection(targetCard, defaultMode);
  }

  if (options.scrollIntoView && typeof window !== "undefined" && window.matchMedia?.("(max-width: 63.99rem)").matches) {
    targetCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return resolvedClientId;
}

function tileMatchesFilter(tile: HTMLButtonElement, filter: SurfaceFilter): boolean {
  if (filter === "all") return true;
  if (filter === "open") return tile.dataset.appGroup === "open";
  if (filter === "colorado") return tile.dataset.colorado === "true";
  const kinds = (tile.dataset.surfaceKinds ?? "").split(",").map((s) => s.trim());
  return kinds.includes(filter);
}

export function applyExplorerFilters(
  root: Document | HTMLElement,
  filter: SurfaceFilter,
  query = "",
): number {
  const filterBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-surface-filter]")];
  const tiles = [...root.querySelectorAll<HTMLButtonElement>("[data-connector-tile]")];
  const otherTile = root.querySelector<HTMLButtonElement>("[data-connector-other]");
  const groups = [...root.querySelectorAll<HTMLElement>("[data-explorer-group]")];
  const emptyEl = root.querySelector<HTMLElement>("[data-explorer-empty]");
  const statusEl = root.querySelector<HTMLElement>("[data-connector-search-status]");

  const cleanQuery = query.trim().toLowerCase();

  for (const btn of filterBtns) {
    btn.setAttribute("aria-pressed", btn.dataset.surfaceFilter === filter ? "true" : "false");
  }

  let visibleCount = 0;
  let activeVisible = false;
  let firstVisible: HTMLButtonElement | null = null;

  for (const tile of tiles) {
    const matchesFilter = tileMatchesFilter(tile, filter);
    const haystack = (tile.dataset.searchText ?? tile.textContent ?? "").toLowerCase();
    const matchesQuery = !cleanQuery || haystack.includes(cleanQuery);
    const show = matchesFilter && matchesQuery;
    tile.hidden = !show;
    if (show) {
      visibleCount += 1;
      if (!firstVisible) firstVisible = tile;
      if (tile.getAttribute("aria-pressed") === "true") activeVisible = true;
    }
  }

  if (otherTile) {
    otherTile.hidden = Boolean(cleanQuery) || (filter !== "all" && filter !== "desktop" && filter !== "cli");
  }

  for (const group of groups) {
    const hasVisibleTile = [...group.querySelectorAll<HTMLButtonElement>("[data-connector-tile]")].some(
      (t) => !t.hidden,
    );
    const hasVisibleOther = otherTile && group.contains(otherTile) && !otherTile.hidden;
    group.hidden = !hasVisibleTile && !hasVisibleOther;
  }

  if (emptyEl) {
    emptyEl.hidden = visibleCount > 0;
  }
  if (statusEl) {
    statusEl.textContent = cleanQuery
      ? `${visibleCount} ${visibleCount === 1 ? "app matches" : "apps match"} "${query.trim()}".`
      : `Showing ${visibleCount} ${visibleCount === 1 ? "app" : "apps"}.`;
  }

  const preferSurfaceKind = filter === "cli" || filter === "desktop" ? filter : undefined;
  if (!activeVisible && firstVisible) {
    applyConnectorSelection(root, firstVisible.dataset.connectorTile ?? "opencode", {
      preferSurfaceKind,
    });
  } else if (activeVisible && preferSurfaceKind) {
    const activeTile = tiles.find((t) => t.getAttribute("aria-pressed") === "true");
    if (activeTile?.dataset.connectorTile) {
      applyConnectorSelection(root, activeTile.dataset.connectorTile, {
        preferSurfaceKind,
      });
    }
  }

  return visibleCount;
}

export function applySurfaceFilter(root: Document | HTMLElement, filter: SurfaceFilter): void {
  const searchInput = root.querySelector<HTMLInputElement>("[data-connector-search]");
  applyExplorerFilters(root, filter, searchInput?.value ?? "");
}

function inferDeepLink(rawClient: string, rawMode: string): { clientId: string; mode?: string } | null {
  const clean = rawClient.trim().toLowerCase();
  if (!clean) return null;

  let mode: string | undefined = rawMode.trim().toLowerCase() || undefined;
  if (!mode) {
    if (clean === "vscode" || clean === "copilot-vscode") {
      mode = "vscode";
    } else if (
      clean === "gemini-cli" ||
      clean === "github-copilot" ||
      clean === "copilot-cli" ||
      clean.endsWith("-cli") ||
      clean === "claude-code" ||
      clean === "codex-cli" ||
      clean === "grok-cli"
    ) {
      mode = "cli";
    } else if (
      clean === "codex" ||
      clean === "codex-desktop" ||
      clean === "grok-chat" ||
      clean === "grok-web" ||
      clean === "grok-desktop" ||
      clean === "grok" ||
      clean === "grok-build" ||
      clean === "cursor" ||
      clean === "cursor-ide" ||
      clean === "github-copilot-desktop" ||
      clean === "chatgpt" ||
      clean.endsWith("-desktop")
    ) {
      mode = "desktop";
    }
  }

  const canonical = resolveAiClientId(clean);
  if (!canonical) return null;
  return { clientId: canonical, mode };
}

export function initConnectorSwitcher(doc: Document | HTMLElement = document): void {
  const tiles = [...doc.querySelectorAll<HTMLButtonElement>("[data-connector-tile]")];
  const filterBtns = [...doc.querySelectorAll<HTMLButtonElement>("[data-surface-filter]")];
  const searchInput = doc.querySelector<HTMLInputElement>("[data-connector-search]");
  const resetBtn = doc.querySelector<HTMLButtonElement>("[data-explorer-reset]");
  const stage = doc.querySelector<HTMLElement>("[data-connector-stage]");
  const cards = [...doc.querySelectorAll<HTMLElement>("[data-client]")];
  const showAllBtn = doc.querySelector<HTMLButtonElement>("[data-show-all-clients]");
  const otherBtn = doc.querySelector<HTMLButtonElement>("[data-connector-other]");

  if (cards.length === 0) return;

  let currentFilter: SurfaceFilter = "all";

  for (const btn of filterBtns) {
    btn.addEventListener("click", () => {
      currentFilter = (btn.dataset.surfaceFilter as SurfaceFilter | undefined) ?? "all";
      applyExplorerFilters(doc, currentFilter, searchInput?.value ?? "");
    });
  }

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      applyExplorerFilters(doc, currentFilter, searchInput.value);
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      currentFilter = "all";
      if (searchInput) searchInput.value = "";
      applyExplorerFilters(doc, "all", "");
      searchInput?.focus();
    });
  }

  for (const tile of tiles) {
    tile.addEventListener("click", () => {
      const clientId = tile.dataset.connectorTile ?? "opencode";
      const preferSurfaceKind =
        currentFilter === "cli" || currentFilter === "desktop" ? currentFilter : undefined;
      applyConnectorSelection(doc, clientId, {
        preferSurfaceKind,
        scrollIntoView: true,
      });
    });
  }

  for (const card of cards) {
    for (const btn of card.querySelectorAll<HTMLButtonElement>("[data-variant-btn]")) {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.variantBtn ?? "desktop";
        applyVariantSelection(card, mode);
      });
    }
    for (const nudgeBtn of card.querySelectorAll<HTMLButtonElement>("button[data-switch-light]")) {
      nudgeBtn.addEventListener("click", () => {
        const targetId = nudgeBtn.dataset.switchLight || "opencode";
        const targetTile = tiles.find((t) => t.dataset.connectorTile === targetId);
        if (targetTile?.hidden) {
          currentFilter = "all";
          if (searchInput) searchInput.value = "";
          applyExplorerFilters(doc, "all", "");
        }
        const preferSurfaceKind =
          currentFilter === "cli" || currentFilter === "desktop" ? currentFilter : undefined;
        const resolved = applyConnectorSelection(doc, targetId, {
          preferSurfaceKind,
          scrollIntoView: true,
        });
        if (resolved) {
          const isNarrow =
            typeof window !== "undefined" && Boolean(window.matchMedia?.("(max-width: 63.99rem)").matches);
          tiles.find((t) => t.dataset.connectorTile === resolved)?.focus({ preventScroll: isNarrow });
        }
      });
    }
  }

  if (showAllBtn && stage) {
    showAllBtn.addEventListener("click", () => {
      const showingAll = stage.dataset.showAll === "true";
      const next = !showingAll;
      stage.dataset.showAll = String(next);
      showAllBtn.setAttribute("aria-expanded", String(next));
      showAllBtn.textContent = next ? "Focus single setup card" : `Show all ${cards.length} setup cards`;
      if (next) {
        for (const card of cards) card.hidden = false;
      } else {
        const activeTile = tiles.find((t) => t.getAttribute("aria-pressed") === "true");
        applyConnectorSelection(doc, activeTile?.dataset.connectorTile ?? "opencode");
      }
    });
  }

  if (otherBtn) {
    otherBtn.addEventListener("click", () => {
      const anySection =
        doc instanceof Document ? doc.getElementById("any-title") : doc.querySelector<HTMLElement>("#any-title");
      focusSectionHeading(anySection);
    });
  }

  // Deep-link support: ?client=<canonical-or-legacy-alias>&mode=<desktop|cli|codex-desktop>
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const link = inferDeepLink(params.get("client") ?? "", params.get("mode") ?? "");
    if (link) {
      applyConnectorSelection(doc, link.clientId, { mode: link.mode, scrollToAnyOnMissing: true });
    }
  }
}

export interface QuestDeps {
  cookie?: () => string;
  fetchImpl?: typeof fetch;
}

export async function initConnectQuest(root: HTMLElement, deps: QuestDeps = {}): Promise<void> {
  const getCookie = deps.cookie ?? (() => document.cookie);

  const guestView = root.querySelector<HTMLElement>("[data-quest-guest]");
  const memberView = root.querySelector<HTMLElement>("[data-quest-member]");
  const completeView = root.querySelector<HTMLElement>("[data-quest-complete]");

  const show = (mode: "guest" | "member" | "complete") => {
    if (guestView) guestView.hidden = mode !== "guest";
    if (memberView) memberView.hidden = mode !== "member";
    if (completeView) completeView.hidden = mode !== "complete";
  };

  if (!hasLoggedInCookie(getCookie())) {
    show("guest");
    return;
  }

  const questsRes = await fetchSessionQuests({
    cookie: deps.cookie ? getCookie() : undefined,
    fetchImpl: deps.fetchImpl,
  });
  if (questsRes.status === 401) {
    if (!deps.cookie) clearLoggedInCookie();
    show("guest");
    return;
  }
  if (!questsRes.ok) {
    show("guest");
    return;
  }
  const alreadyDone = questsRes.quests.some((q) => q.quest_id === "connect_mcp" && q.completed === true);
  show(alreadyDone ? "complete" : "member");
}

export function initConnectPage(doc: Document = document): void {
  const status = doc.querySelector<HTMLElement>("[data-copy-status]");
  const localProgress = doc.querySelector<HTMLElement>("[data-quest-local-progress]");

  const markCopiedInSession = () => {
    if (!localProgress) return;
    localProgress.hidden = false;
  };

  for (const button of doc.querySelectorAll<HTMLButtonElement>("button[data-copy]")) {
    const label = button.textContent ?? "";
    button.dataset.ready = "";
    button.addEventListener("click", async () => {
      const target = doc.getElementById(button.dataset.copy ?? "");
      const ok = await copyText(target?.textContent ?? "", navigator.clipboard);
      if (!ok && target) {
        const range = doc.createRange();
        range.selectNodeContents(target);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      const message = ok ? "Copied." : "Your browser blocked the copy. The text is selected; copy it from the keyboard.";
      button.textContent = ok ? "Copied" : "Copy blocked";
      if (status) status.textContent = message;
      if (ok) markCopiedInSession();
      setTimeout(() => {
        button.textContent = label;
      }, 2000);
    });
  }

  initConnectorSwitcher(doc);
  for (const poleBtn of doc.querySelectorAll<HTMLButtonElement>("[data-open-state-pole]")) {
    poleBtn.addEventListener("click", () => {
      const side = poleBtn.dataset.openStatePole === "dark" ? "dark" : "light";
      syncOpenStatePoles(doc, side);
    });
  }
  initDuelArena(doc);

  const pickerLinks = [...doc.querySelectorAll<HTMLAnchorElement>("[data-keeper]")];
  for (const link of pickerLinks) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      applyKeeperSelection(doc, link.dataset.keeper ?? "coloradostartups", { updateHash: true });
    });
  }
  applyKeeperSelection(doc, location.hash.slice(1) || "coloradostartups", { updateHash: false });

  const questRoot = doc.querySelector<HTMLElement>("[data-connect-quest]");
  if (questRoot) void initConnectQuest(questRoot);
  void initConnectAuthGate(doc);
}

export function syncConnectGateSelection(
  root: Document | HTMLElement,
  clientId: string,
  mode?: string,
): void {
  const canonical = resolveAiClientId(clientId) ?? clientId;
  const app = isValidAiClientId(canonical) ? CONNECTOR_APP_BY_ID[canonical] : undefined;
  const modeParam = mode && mode.trim() ? `&mode=${encodeURIComponent(mode.trim())}` : "";
  const nextPath = app ? `/connect/?client=${encodeURIComponent(canonical)}${modeParam}#setup` : "/connect/";
  const signupHref = `/login/?mode=signup&next=${encodeURIComponent(nextPath)}`;
  const loginHref = `/login/?next=${encodeURIComponent(nextPath)}`;

  const gateRoot = root.querySelector<HTMLElement>("[data-connect-gate-workbench]") ?? root;
  for (const nameEl of gateRoot.querySelectorAll<HTMLElement>("[data-connect-gate-app-name]")) {
    nameEl.textContent = app?.name ?? "your AI app";
  }
  for (const link of gateRoot.querySelectorAll<HTMLAnchorElement>("[data-connect-gate-signup]")) {
    link.href = signupHref;
  }
  for (const link of gateRoot.querySelectorAll<HTMLAnchorElement>("[data-connect-gate-login]")) {
    link.href = loginHref;
  }
}

export interface ConnectAuthGateDeps {
  cookie?: string;
  fetchSessionMeFn?: () => Promise<{ ok: boolean; status: number; member: { email_verified?: boolean } | null }>;
  clearCookieFn?: () => void;
  win?: EventTarget | null;
}

const boundConnectGateTargets = new WeakSet<EventTarget>();

export async function initConnectAuthGate(
  doc: Document = document,
  deps: ConnectAuthGateDeps = {},
): Promise<"guest" | "unverified" | "verified"> {
  const guestGates = [...doc.querySelectorAll<HTMLElement>("[data-connect-guest-gate]")];
  const unverifiedGates = [...doc.querySelectorAll<HTMLElement>("[data-connect-unverified-gate]")];
  const unlockedBlocks = [...doc.querySelectorAll<HTMLElement>("[data-connect-auth-unlocked]")];
  const showAllBtn = doc.querySelector<HTMLButtonElement>("[data-show-all-clients]");

  const applyView = (state: "guest" | "unverified" | "verified") => {
    for (const el of guestGates) el.hidden = state !== "guest";
    for (const el of unverifiedGates) el.hidden = state !== "unverified";
    for (const el of unlockedBlocks) el.hidden = state !== "verified";
    if (showAllBtn) showAllBtn.hidden = state !== "verified";
  };

  if (guestGates.length === 0 && unlockedBlocks.length === 0) return "guest";

  const evaluate = async (): Promise<"guest" | "unverified" | "verified"> => {
    const cookie = deps.cookie ?? doc.cookie ?? "";
    if (!hasLoggedInCookie(cookie)) {
      applyView("guest");
      return "guest";
    }
    const fetchFn = deps.fetchSessionMeFn ?? (() => fetchSessionMe());
    try {
      const res = await fetchFn();
      if (res.status === 401) {
        (deps.clearCookieFn ?? clearLoggedInCookie)();
        applyView("guest");
        return "guest";
      }
      if (!res.ok || !res.member) {
        applyView("guest");
        return "guest";
      }
      const nextState = res.member.email_verified === true ? "verified" : "unverified";
      applyView(nextState);
      return nextState;
    } catch {
      applyView("guest");
      return "guest";
    }
  };

  const target = deps.win === undefined ? (typeof window !== "undefined" ? window : null) : deps.win;
  if (target && !boundConnectGateTargets.has(target)) {
    boundConnectGateTargets.add(target);
    target.addEventListener("cs:auth-state", (event) => {
      const detail = (event as CustomEvent<{ loggedIn?: boolean }>).detail;
      if (detail?.loggedIn === false) {
        applyView("guest");
        return;
      }
      void evaluate();
    });
  }

  return evaluate();
}
