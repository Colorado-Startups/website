import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { SLACK_LINK } from "@cs/guildalf";
import type { Surface } from "@cs/webseidon/nav";

import { buildRegionConnectCards, buildRegionPrompts, CONNECT_CLIENT_IDS, CONNECT_GROUPS } from "../src/connect-clients.ts";
import {
  buildRegionNav,
  COLYMPUS_URL,
  ECONOMIC_DEVELOPMENT_URL,
  FOUNDERS_GUILD_URL,
  isEntryCurrent,
  isRegionNavGroup,
  type RegionNavItem,
} from "../src/nav.ts";
import { REGION_QUEST_HUBS, regionQuestEntry } from "../src/quests.ts";
import { ASK_KEY_STORE, opensSearchDialog, readSearchKeyOn, saveSearchKeyOn } from "../src/scripts/search-dialog.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const contract = JSON.parse(readFileSync(join(ROOT, "sites/contract.json"), "utf8")) as {
  surfaces: Surface[];
  requiredNavLinks?: { id: string; label: string; mainHref: string; regionHref: string }[];
};

function flattenNav(entries: ReturnType<typeof buildRegionNav>): RegionNavItem[] {
  return entries.flatMap((entry) => (isRegionNavGroup(entry) ? [...entry.items] : [entry]));
}

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...collectFiles(full));
    else out.push(full);
  }
  return out;
}

test("buildRegionNav produces 5 centered top-level slots with all 11 contract surfaces intact", () => {
  const entries = buildRegionNav(contract.surfaces, [{ id: "about", label: "About", href: "/about/" }]);
  assert.deepEqual(
    entries.map((e) => e.label),
    ["Regions", "Leaderboards", "Resources", "Events", "Community"],
  );
  assert.equal(entries.some((e) => e.label.toLowerCase().includes("colympus")), false);

  const links = flattenNav(entries);
  for (const surface of contract.surfaces) {
    const match = links.find((l) => l.label.toLowerCase() === surface.label.toLowerCase());
    assert.ok(match, `missing contract nav label "${surface.label}"`);
    assert.ok(surface.paths.includes(match.href), `nav href "${match.href}" not in contract paths for "${surface.label}"`);
  }

  assert.ok(links.some((l) => l.href === "/about/" && l.label === "About"));
  assert.ok(links.some((l) => l.href === SLACK_LINK && l.label === "Join Slack"));
  assert.ok(links.some((l) => l.href === FOUNDERS_GUILD_URL && l.label === "Founders Guild"));

  assert.equal(ECONOMIC_DEVELOPMENT_URL, "https://coloradostartups.org/economic-development/");
  const leaderboardsGroup = entries.find((e) => e.label === "Leaderboards")!;
  assert.equal(isRegionNavGroup(leaderboardsGroup), true);
  if (isRegionNavGroup(leaderboardsGroup)) {
    assert.deepEqual(
      leaderboardsGroup.items.map((item) => item.label),
      [
        "Startups",
        "Investors",
        "Angels",
        "Sponsors",
        "Mentors",
        "Agencies",
        "Contributors",
        "All Leaderboards",
      ],
    );
  }
  for (const required of contract.requiredNavLinks ?? []) {
    const match = links.find((l) => l.label === required.label && l.href === required.regionHref);
    assert.ok(match, `missing required nav link "${required.label}" -> "${required.regionHref}"`);
  }

  // Active state checks including /ai/ alias for Connect your AI.
  const communityEntry = entries.find((e) => e.label === "Community")!;
  assert.equal(isEntryCurrent(communityEntry, "/ai/"), true);
  assert.equal(isEntryCurrent(communityEntry, "/connect/"), true);

  // Clashing extraLinks still throw via @cs/webseidon/nav mainNav().
  assert.throws(
    () => buildRegionNav(contract.surfaces, [{ id: "bad", label: "Events", href: "/bad/" }]),
    /Events/,
  );
  assert.throws(
    () => buildRegionNav(contract.surfaces, [{ id: "bad", label: "Bad", href: "/map/" }]),
    /\/map\//,
  );
});

test("regionQuestEntry covers all 10 regional hub surfaces with portraits and Hero Agent disclosures", () => {
  assert.equal(REGION_QUEST_HUBS.length, 10);
  for (const hub of REGION_QUEST_HUBS) {
    const entry = regionQuestEntry(hub, "Photon Mountain");
    assert.match(entry.portraitSrc, /^https:\/\/coloradostartups\.org\/art\/brand\/[a-z0-9-]+-720\.webp$/);
    assert.match(entry.portraitSrcset, /720w.*1280w/);
    assert.match(entry.portraitAlt, /Hero Agent in Colympus/);
    assert.match(entry.disclosure, /is a Hero Agent in Colympus\.$/);
    assert.match(entry.ctaHref, /^https:\/\/coloradostartups\.org\/[a-z0-9-]+\/$/);
    assert.equal(entry.questLine.includes("Founder Game"), false);
    assert.equal(entry.questTitle.includes("\u2014"), false);
    assert.equal(entry.questLine.includes("\u2014"), false);
  }
});

test("regional Connect AI matches all 37 approved clients from data/ai-clients.yaml with zero Open in Claude links", () => {
  const yamlRaw = readFileSync(join(ROOT, "data/ai-clients.yaml"), "utf8");
  const yamlIds = [...yamlRaw.matchAll(/^- id:\s*([a-z0-9-]+)\s*$/gm)].map((m) => m[1]);
  assert.deepEqual([...CONNECT_CLIENT_IDS], yamlIds);
  assert.equal(yamlIds.length, 37);

  const cards = buildRegionConnectCards({
    id: "photon-mountain",
    name: "Photon Mountain",
    domain: "photonmountain.co",
  });
  assert.deepEqual(
    cards.map((c) => c.id),
    yamlIds,
  );
  const expectedEndpoint = "https://photonmountain.co/mcp";
  const yamlEfforts = [...yamlRaw.matchAll(/^\s+effort:\s*(one-command|one-prompt)\s*$/gm)].map((m) => m[1]);
  assert.deepEqual(
    cards.map((c) => c.effort),
    yamlEfforts,
  );
  assert.deepEqual(
    CONNECT_GROUPS.map((g) => [g.id, g.title]),
    [
      ["open", "Light Side · Open Models & Open Data"],
      ["desktop", "Dark Side · Closed Models & Closed Data"],
    ],
  );
  assert.equal(cards.find((c) => c.id === "zed")?.group, "open");
  assert.equal(cards.find((c) => c.id === "boodlebox"), undefined);
  assert.equal(cards.find((c) => c.id === "grok")?.name, "Grok Build");
  assert.equal(cards.find((c) => c.id === "grok-chat")?.name, "Grok");
  assert.equal(cards.filter((c) => c.effort === "one-command").length, 18);
  assert.equal(cards.filter((c) => c.effort === "one-prompt").length, 19);

  const promptIdsWithoutServerId = new Set(["continue", "cherry-studio", "openai", "m365-copilot", "grok-chat", "perplexity"]);
  for (const card of cards) {
    const blob = JSON.stringify(card);
    assert.equal(/claude\.ai\/new|Open in Claude/i.test(blob), false, `${card.id} contains Claude-only launch link`);
    assert.equal("steps" in card, false, `${card.id} must not ship manual steps`);
    assert.equal("configJson" in card || "configYaml" in card || "configToml" in card, false, `${card.id} must not ship raw config`);
    if (card.effort === "one-command") {
      assert.ok(card.command, `${card.id} missing command`);
      const commandUrls = card.command.match(/https?:\/\/[^\s),"]+/g) ?? [];
      assert.ok(
        commandUrls.length > 0 && commandUrls.every((u) => new URL(u).href === expectedEndpoint),
        `${card.id} command endpoint mismatch`,
      );
    } else {
      assert.ok(card.prompt, `${card.id} missing prompt`);
      const promptUrls = card.prompt.match(/https:\/\/[^\s),"]+/g) ?? [];
      assert.ok(
        promptUrls.length > 0 && promptUrls.every((u) => new URL(u).href === expectedEndpoint),
        `${card.id} prompt endpoint mismatch`,
      );
      assert.ok(card.prompt.includes("Photon Mountain"), `${card.id} prompt missing site name`);
      if (!promptIdsWithoutServerId.has(card.id)) {
        assert.ok(card.prompt.includes("photon-mountain"), `${card.id} prompt missing server id`);
      }
    }
  }

  const prompts = buildRegionPrompts({ name: "Photon Mountain", region: "photon-mountain" });
  assert.equal(prompts.length, 5);
  for (const prompt of prompts) {
    assert.ok(prompt.includes("Photon Mountain"));
    assert.equal(prompt.includes("Founder Game"), false);
  }
});

test("search dialog shortcut helpers honor modifiers, typing targets, and WCAG 2.1.4 opt-out", () => {
  const memory = new Map<string, string>();
  const store = () => ({
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => void memory.set(k, v),
  });

  assert.equal(readSearchKeyOn(store), true);
  saveSearchKeyOn(store, false);
  assert.equal(memory.get(ASK_KEY_STORE), "off");
  assert.equal(readSearchKeyOn(store), false);
  saveSearchKeyOn(store, true);
  assert.equal(readSearchKeyOn(store), true);

  assert.equal(
    opensSearchDialog({
      key: "/",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
      defaultPrevented: false,
      target: null,
    }),
    true,
  );
  assert.equal(
    opensSearchDialog({
      key: "/",
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      isComposing: false,
      defaultPrevented: false,
      target: null,
    }),
    false,
  );
  assert.equal(
    opensSearchDialog({
      key: "k",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
      defaultPrevented: false,
      target: null,
    }),
    false,
  );

  const searchDialog = readFileSync(join(ROOT, "region/src/components/SearchDialog.astro"), "utf8");
  assert.ok(searchDialog.includes("Keyboard shortcut: press"));
  assert.ok(searchDialog.includes('aria-describedby="search-dialog-key-hint"'));
  assert.ok(searchDialog.includes("Press the slash key on your keyboard"));

  const searchButton = readFileSync(join(ROOT, "region/src/components/SearchButton.astro"), "utf8");
  assert.ok(searchButton.includes('title="Search (keyboard shortcut: press /)"'));
});

test("regional sources enforce Colympus CTA, /join/slack/, zero Founder Game, zero Open in Claude, zero em dashes, and CSP img-src", () => {
  const headers = readFileSync(join(ROOT, "region/public/_headers"), "utf8");
  assert.match(headers, /img-src 'self' data: blob: https:\/\/coloradostartups\.org;/);

  const layout = readFileSync(join(ROOT, "region/src/layouts/RegionLayout.astro"), "utf8");
  assert.match(layout, /Download Colympus/);
  assert.equal(COLYMPUS_URL, "https://coloradostartups.org/colympus/");
  assert.equal(SLACK_LINK, "https://coloradostartups.org/join/slack/");

  const files = [
    ...collectFiles(join(ROOT, "region/src")),
    ...collectFiles(join(ROOT, "packages/guildalf/src")),
    ...collectFiles(join(ROOT, "packages/webseidon/src")),
    join(ROOT, "site/src/pages/search/index.astro"),
  ];
  for (const file of files) {
    const content = readFileSync(file, "utf8");
    assert.equal(content.includes("Founder Game"), false, `${file} contains "Founder Game"`);
    assert.equal(/Open in Claude|claude\.ai\/new/i.test(content), false, `${file} contains Claude-only launch link`);
    assert.equal(content.includes("coloradostartups.org/slack/"), false, `${file} contains legacy /slack/ URL`);
    assert.equal(content.includes("\u2014"), false, `${file} contains em dash`);
    assert.equal(content.includes(" \u2013 "), false, `${file} contains spaced en dash`);
  }
});

test("regional ConnectAi prevents 375px mobile overflow and carries Jedidiah Openah alt text", () => {
  const connectAi = readFileSync(join(ROOT, "region/src/components/ConnectAi.astro"), "utf8");
  assert.ok(connectAi.includes("grid-template-columns: minmax(0, 1fr);"));
  assert.ok(connectAi.includes("overflow-wrap: anywhere;"));
  assert.ok(connectAi.includes("white-space: pre-wrap;"));
  assert.ok(connectAi.includes("Ray Sunwalker (Jedidiah Openah)"));
  assert.equal(/jedidiah openus/i.test(connectAi), false);
});
