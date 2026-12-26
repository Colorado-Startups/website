// Client-side logic for /connect/:
// 1. Copy buttons with accessible status announcement and session-local progress hint.
// 2. Dynamic Keeper Armory switching across URLs, CLI commands (including Hermes and
//    OpenHands --transport http), YAML/JSON configs, plugin commands, spotlight card,
//    and the 5 tailored starter prompts.
// 3. Optional Community Account connect_mcp quest status & claim bar. Guests make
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
const JSON_KEY_RE = new RegExp(`"(?:${KEEPER_ID_ALTERNATION})":\\s*\\{`, "g");
const YAML_KEY_RE = new RegExp(`^(\\s*)(?:${KEEPER_ID_ALTERNATION}):\\s*$`, "gm");
const YAML_NAME_RE = new RegExp(`^(\\s*name:\\s*)(?:${KEEPER_ID_ALTERNATION})\\s*$`, "gm");
const TOML_KEY_RE = new RegExp(`^\\[mcp_servers\\.(?:${KEEPER_ID_ALTERNATION})\\]$`, "gm");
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

export function replaceKeeperInConfig(config: string, keeper: Pick<ConnectKeeper, "id" | "path">): string {
  const endpoint = keeperEndpoint(keeper);
  return config
    .replace(ENDPOINT_RE, endpoint)
    .replace(JSON_KEY_RE, `"${keeper.id}": {`)
    .replace(YAML_KEY_RE, `$1${keeper.id}:`)
    .replace(YAML_NAME_RE, `$1${keeper.id}`)
    .replace(TOML_KEY_RE, `[mcp_servers.${keeper.id}]`);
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
    if (link.dataset.keeper === picked.id) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }

  for (const el of root.querySelectorAll<HTMLElement>("#mcp-url, #mcp-url-any")) {
    el.textContent = endpoint;
  }
  for (const el of root.querySelectorAll<HTMLElement>('[id^="cmd-"]')) {
    if (el.textContent) el.textContent = replaceKeeperInCommand(el.textContent, picked);
  }
  for (const el of root.querySelectorAll<HTMLElement>('[id^="cfg-"]')) {
    if (el.textContent) el.textContent = replaceKeeperInConfig(el.textContent, picked);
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
      if (statusEl) statusEl.textContent = "Connect MCP quest recorded.";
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
