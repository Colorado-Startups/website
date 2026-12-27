// Client-side logic for /connect/:
// 1. Copy buttons with accessible status announcement and session-local progress hint.
// 2. Hugging Face-style connector pill switcher + Desktop App / CLI mode toggles
//    + optional "Show all 20 setup cards" toggle + ?client=<id> deep linking.
// 3. Dynamic Keeper Armory switching across URLs, CLI commands (including Hermes,
//    OpenHands, Copilot, Gemini CLI, VS Code, Goose CLI), AI setup prompts, plugin
//    commands, spotlight card, and the 5 tailored starter prompts.
// 4. Optional Community Account connect_mcp quest status & claim bar. Guests make
//    zero /api/quests/* requests (checked via cs_logged_in=1 cookie hint).
import { copyText } from "../kit/copy";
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
  `\\b(?:${KEEPER_ID_ALTERNATION})\\b(?=\\s+(?:(?:--url|--transport\\s+(?:http|streamable-http)(?:\\s+--url)?)\\s+)?https://coloradostartups\\.org/mcp)`,
  "g",
);
const PLUGIN_RE = new RegExp(
  `(/plugin install|claude plugin install)\\s+(?:colorado-startups|${KEEPER_PATH_ALTERNATION})@colorado-startups`,
  "g",
);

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
    `Use the ${serverLabel} MCP server at ${endpoint} (public, no key needed) to look things up.`,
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
  const picked = Object.hasOwn(KEEPER_BY_ID, id) ? KEEPER_BY_ID[id]! : KEEPERS[0]!;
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

export function applyVariantSelection(card: HTMLElement, mode: string): void {
  const buttons = [...card.querySelectorAll<HTMLButtonElement>("[data-variant-btn]")];
  const panels = [...card.querySelectorAll<HTMLElement>("[data-variant-panel]")];
  if (buttons.length === 0 || panels.length === 0) return;

  const hasMatch = panels.some((p) => p.dataset.variantPanel === mode);
  const resolved = hasMatch ? mode : (panels[0]?.dataset.variantPanel ?? "cli");

  for (const btn of buttons) {
    btn.setAttribute("aria-pressed", btn.dataset.variantBtn === resolved ? "true" : "false");
  }
  for (const panel of panels) {
    panel.hidden = panel.dataset.variantPanel !== resolved;
  }
  const docsLink = card.querySelector<HTMLAnchorElement>("[data-docs-link]");
  if (docsLink) {
    const primaryMode = buttons[0]?.dataset.variantBtn ?? "cli";
    const nextHref =
      resolved === primaryMode
        ? docsLink.dataset.primaryDocs
        : (docsLink.dataset.secondaryDocs ?? docsLink.dataset.primaryDocs);
    if (nextHref) docsLink.href = nextHref;
  }
}

export interface ConnectorSelectionOptions {
  pillId?: string;
  mode?: string;
}

export function applyConnectorSelection(
  root: Document | HTMLElement,
  clientId: string,
  options: ConnectorSelectionOptions = {},
): string | null {
  const cards = [...root.querySelectorAll<HTMLElement>("[data-client]")];
  const pills = [...root.querySelectorAll<HTMLButtonElement>("[data-connector-pill]")];
  if (cards.length === 0) return null;

  const stage = root.querySelector<HTMLElement>("[data-connector-stage]");
  if (stage) {
    stage.dataset.showAll = "false";
  }
  const showAllBtn = root.querySelector<HTMLButtonElement>("[data-show-all-clients]");
  if (showAllBtn) {
    showAllBtn.setAttribute("aria-expanded", "false");
    showAllBtn.textContent = "Show all 20 setup cards";
  }

  const targetCard = cards.find((c) => c.dataset.client === clientId) ?? cards[0]!;
  const resolvedClientId = targetCard.dataset.client ?? "hermes";

  for (const card of cards) {
    card.hidden = card !== targetCard;
  }

  const matchingPill =
    (options.pillId
      ? pills.find((p) => p.dataset.connectorPill === options.pillId)
      : undefined) ??
    (options.mode
      ? pills.find((p) => p.dataset.connectorClient === resolvedClientId && p.dataset.connectorMode === options.mode)
      : undefined) ??
    pills.find((p) => p.dataset.connectorClient === resolvedClientId);

  for (const pill of pills) {
    const active = matchingPill ? pill === matchingPill : pill.dataset.connectorClient === resolvedClientId;
    pill.setAttribute("aria-pressed", active ? "true" : "false");
  }

  const requestedMode = options.mode ?? matchingPill?.dataset.connectorMode;
  if (requestedMode) {
    applyVariantSelection(targetCard, requestedMode);
  }

  return resolvedClientId;
}

export type SurfaceFilter = "all" | "desktop" | "cli";

export function applySurfaceFilter(
  root: Document | HTMLElement,
  filter: SurfaceFilter,
): void {
  const filterBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-surface-filter]")];
  const pills = [...root.querySelectorAll<HTMLButtonElement>("[data-connector-pill]")];
  for (const btn of filterBtns) {
    btn.setAttribute("aria-pressed", btn.dataset.surfaceFilter === filter ? "true" : "false");
  }
  let activeVisible = false;
  let firstVisible: HTMLButtonElement | null = null;
  for (const pill of pills) {
    const show = filter === "all" || pill.dataset.surfaceKind === filter;
    pill.hidden = !show;
    if (show) {
      if (!firstVisible) firstVisible = pill;
      if (pill.getAttribute("aria-pressed") === "true") activeVisible = true;
    }
  }
  if (!activeVisible && firstVisible) {
    applyConnectorSelection(root, firstVisible.dataset.connectorClient ?? "hermes", {
      pillId: firstVisible.dataset.connectorPill,
      mode: firstVisible.dataset.connectorMode,
    });
  }
}

export function initConnectorSwitcher(doc: Document | HTMLElement = document): void {
  const pills = [...doc.querySelectorAll<HTMLButtonElement>("[data-connector-pill]")];
  const filterBtns = [...doc.querySelectorAll<HTMLButtonElement>("[data-surface-filter]")];
  const stage = doc.querySelector<HTMLElement>("[data-connector-stage]");
  const cards = [...doc.querySelectorAll<HTMLElement>("[data-client]")];
  const showAllBtn = doc.querySelector<HTMLButtonElement>("[data-show-all-clients]");
  const otherBtn = doc.querySelector<HTMLButtonElement>("[data-connector-other]");

  if (cards.length === 0) return;

  for (const btn of filterBtns) {
    btn.addEventListener("click", () => {
      const f = (btn.dataset.surfaceFilter as SurfaceFilter | undefined) ?? "all";
      applySurfaceFilter(doc, f);
    });
  }

  for (const pill of pills) {
    pill.addEventListener("click", () => {
      const clientId = pill.dataset.connectorClient ?? "hermes";
      applyConnectorSelection(doc, clientId, {
        pillId: pill.dataset.connectorPill,
        mode: pill.dataset.connectorMode,
      });
    });
  }

  for (const card of cards) {
    for (const btn of card.querySelectorAll<HTMLButtonElement>("[data-variant-btn]")) {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.variantBtn ?? "cli";
        applyVariantSelection(card, mode);
        const clientId = card.dataset.client;
        if (!clientId) return;
        const matchingPill = pills.find(
          (p) => p.dataset.connectorClient === clientId && p.dataset.connectorMode === mode,
        );
        if (matchingPill) {
          if (matchingPill.hidden) {
            applySurfaceFilter(doc, "all");
          }
          for (const pill of pills) {
            pill.setAttribute("aria-pressed", pill === matchingPill ? "true" : "false");
          }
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
      showAllBtn.textContent = next ? "Focus single setup card" : "Show all 20 setup cards";
      if (next) {
        for (const card of cards) card.hidden = false;
      } else {
        const activePill = pills.find((p) => p.getAttribute("aria-pressed") === "true");
        applyConnectorSelection(doc, activePill?.dataset.connectorClient ?? "hermes", {
          pillId: activePill?.dataset.connectorPill,
          mode: activePill?.dataset.connectorMode,
        });
      }
    });
  }

  if (otherBtn) {
    otherBtn.addEventListener("click", () => {
      const anySection =
        doc instanceof Document ? doc.getElementById("any-title") : doc.querySelector("#any-title");
      anySection?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (anySection instanceof HTMLElement) {
        anySection.setAttribute("tabindex", "-1");
        anySection.focus({ preventScroll: true });
      }
    });
  }

  // Deep-link support: ?client=<canonical-or-pill-id>
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("client")?.trim().toLowerCase() ?? "";
    if (requested) {
      const pillMatch = pills.find(
        (p) => p.dataset.connectorPill === requested || p.dataset.connectorClient === requested,
      );
      if (pillMatch) {
        applyConnectorSelection(doc, pillMatch.dataset.connectorClient ?? requested, {
          pillId: pillMatch.dataset.connectorPill,
          mode: pillMatch.dataset.connectorMode,
        });
      } else if (cards.some((c) => c.dataset.client === requested)) {
        applyConnectorSelection(doc, requested);
      }
    }
  }
}

export interface QuestDeps {
  cookie?: () => string;
  fetchImpl?: typeof fetch;
}

export async function initConnectQuest(root: HTMLElement, deps: QuestDeps = {}): Promise<void> {
  const getCookie = deps.cookie ?? (() => document.cookie);
  const fetchFn = deps.fetchImpl ?? fetch;

  const guestView = root.querySelector<HTMLElement>("[data-quest-guest]");
  const memberView = root.querySelector<HTMLElement>("[data-quest-member]");
  const completeView = root.querySelector<HTMLElement>("[data-quest-complete]");
  const claimBtn = root.querySelector<HTMLButtonElement>("[data-quest-claim]");
  const statusEl = root.querySelector<HTMLElement>("[data-quest-status]");

  const show = (mode: "guest" | "member" | "complete") => {
    if (guestView) guestView.hidden = mode !== "guest";
    if (memberView) memberView.hidden = mode !== "member";
    if (completeView) completeView.hidden = mode !== "complete";
  };

  if (!hasLoggedInCookie(getCookie())) {
    show("guest");
    return;
  }

  try {
    const res = await fetchFn("/api/quests/list", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (res.status === 401) {
      show("guest");
      return;
    }
    if (!res.ok) {
      show("guest");
      return;
    }
    const payload = (await res.json()) as {
      quests?: Array<{ quest_id?: string; completed?: boolean }>;
    };
    const alreadyDone = payload.quests?.some((q) => q.quest_id === "connect_mcp" && q.completed === true) ?? false;
    if (alreadyDone) {
      show("complete");
      return;
    }
    show("member");
  } catch {
    show("guest");
    return;
  }

  if (!claimBtn) return;
  claimBtn.addEventListener("click", async () => {
    claimBtn.disabled = true;
    if (statusEl) statusEl.textContent = "Recording quest...";
    try {
      const res = await fetchFn("/api/quests/complete", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ quest_id: "connect_mcp" }),
      });
      if (res.status === 401) {
        if (statusEl) statusEl.textContent = "Sign in to claim this quest.";
        show("guest");
        return;
      }
      if (res.status === 429) {
        if (statusEl) statusEl.textContent = "Too many attempts. Try again in a minute.";
        claimBtn.disabled = false;
        return;
      }
      if (!res.ok) {
        if (statusEl) statusEl.textContent = "Could not record quest right now. Try again shortly.";
        claimBtn.disabled = false;
        return;
      }
      if (statusEl) statusEl.textContent = "Connect your AI quest recorded.";
      show("complete");
    } catch {
      if (statusEl) statusEl.textContent = "Could not record quest right now. Try again shortly.";
      claimBtn.disabled = false;
    }
  });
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
}
