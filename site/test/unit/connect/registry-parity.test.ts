// Automated CI parity check verifying coloradostartups.org /connect data,
// Q4 2026 rankings YAML, OAuth catalog aliases, universal prompt-first setup,
// and locked Top 7 open/closed sets stay aligned across the 37-app catalog.
import {
  AI_CLIENTS,
  getClient,
  renderClientRecipe,
} from "@colorado-startups/ai-application-connectors/registry";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import {
  CONNECT_FEATURED_CLOSED_IDS,
  CONNECT_FEATURED_OPEN_IDS,
  CONNECTOR_APPS,
} from "../../../src/components/connect/client-variants";
import {
  AI_DESKTOP_CLIENT_IDS,
  resolveAiClientId,
} from "../../../src/lib/auth/oauth-catalog";
import { listSiteAiClients } from "../../../worker/routes/auth/ai-apps";

interface YamlAiClient {
  id: string;
  group: "open" | "desktop";
  name: string;
  docs: string;
  read: string | Date;
  prompt?: string;
  desktop_prompt?: string;
}

interface RankingsYaml {
  lightSide: Array<{ id: string; rank: number; name: string; featured: boolean }>;
  darkSide: Array<{ id: string; rank: number; name: string; featured: boolean }>;
}

const REPO_ROOT = new URL("../../../../", import.meta.url);

describe("Q4 2026 37-app AI catalog parity", () => {
  it("matches data/ai-clients.yaml, oauth-catalog.ts, client-variants.ts, and listSiteAiClients() 1:1", () => {
    const raw = readFileSync(new URL("data/ai-clients.yaml", REPO_ROOT), "utf8");
    const yamlClients = parse(raw) as YamlAiClient[];
    const siteClients = listSiteAiClients();

    expect(AI_DESKTOP_CLIENT_IDS).toHaveLength(37);
    expect(yamlClients).toHaveLength(37);
    expect(CONNECTOR_APPS).toHaveLength(37);
    expect(siteClients).toHaveLength(37);

    expect(yamlClients.map((c) => c.id)).toEqual([...AI_DESKTOP_CLIENT_IDS]);
    expect(CONNECTOR_APPS.map((a) => a.id)).toEqual([...AI_DESKTOP_CLIENT_IDS]);
    expect(siteClients.map((c) => c.id)).toEqual([...AI_DESKTOP_CLIENT_IDS]);

    expect(CONNECTOR_APPS.slice(0, 21).every((a) => a.group === "open")).toBe(true);
    expect(CONNECTOR_APPS.slice(21).every((a) => a.group === "desktop")).toBe(true);

    for (let i = 0; i < 37; i += 1) {
      const yaml = yamlClients[i]!;
      const app = CONNECTOR_APPS[i]!;
      const site = siteClients[i]!;

      expect(app.name, `name for ${yaml.id}`).toBe(yaml.name);
      expect(site.name, `site name for ${yaml.id}`).toBe(yaml.name);
      expect(app.group, `group for ${yaml.id}`).toBe(yaml.group);
      expect(site.localOpenWeight, `openWeight for ${yaml.id}`).toBe(yaml.group === "open");
      expect(app.name, `no & in ${yaml.id}`).not.toContain("&");
      expect(app.name, `no / in ${yaml.id}`).not.toContain("/");
      expect(app.surfaceSummary, `no IDE in ${yaml.id}`).not.toMatch(/\bIDE\b/i);
      expect(yaml.desktop_prompt ?? yaml.prompt, `prompt for ${yaml.id}`).toBeTruthy();
      expect(resolveAiClientId(yaml.id), `resolve ${yaml.id}`).toBe(yaml.id);

      // Every single app defaults to a one-paste AI self-setup prompt.
      const defaultSurface = app.surfaces.find((s) => s.mode === app.defaultMode)!;
      expect(defaultSurface, `default surface for ${yaml.id}`).toBeDefined();
      expect(defaultSurface.surfaceKind, `default surfaceKind for ${yaml.id}`).toBe("desktop");
      expect(defaultSurface.kind, `prompt-first kind for ${yaml.id}`).toBe("prompt");
      expect(defaultSurface.copyLabel, `Copy prompt label for ${yaml.id}`).toBe("Copy prompt");
    }
  });

  it("matches data/ai-app-rankings.yaml order, names, and Top 7 featured flags", () => {
    const raw = readFileSync(new URL("data/ai-app-rankings.yaml", REPO_ROOT), "utf8");
    const rankings = parse(raw) as RankingsYaml;

    expect(rankings.lightSide).toHaveLength(21);
    expect(rankings.darkSide).toHaveLength(16);

    const openIds = CONNECTOR_APPS.filter((a) => a.group === "open").map((a) => a.id);
    const closedIds = CONNECTOR_APPS.filter((a) => a.group === "desktop").map((a) => a.id);
    expect(rankings.lightSide.map((r) => r.id)).toEqual(openIds);
    expect(rankings.darkSide.map((r) => r.id)).toEqual(closedIds);

    expect([...CONNECT_FEATURED_OPEN_IDS]).toEqual([
      "opencode",
      "zed",
      "deepseek-harness",
      "cline",
      "open-webui",
      "goose",
      "hermes",
    ]);
    expect([...CONNECT_FEATURED_CLOSED_IDS]).toEqual([
      "openai",
      "gemini",
      "claude",
      "codex",
      "github-copilot",
      "m365-copilot",
      "grok-chat",
    ]);

    expect(rankings.lightSide.filter((r) => r.featured).map((r) => r.id)).toEqual([
      ...CONNECT_FEATURED_OPEN_IDS,
    ]);
    expect(rankings.darkSide.filter((r) => r.featured).map((r) => r.id)).toEqual([
      ...CONNECT_FEATURED_CLOSED_IDS,
    ]);
  });

  it("retains upstream compatibility for the 22 shared apps and Cline streamableHttp / Gemini httpUrl configs", () => {
    const cfg = { slug: "demo", name: "Demo", mcpUrl: "https://demo.example.org/mcp" };

    // All upstream apps except retired boodlebox remain in the 37-app catalog.
    const retainedUpstream = AI_CLIENTS.filter((c) => c.id !== "boodlebox");
    expect(retainedUpstream).toHaveLength(22);
    for (const c of retainedUpstream) {
      expect(AI_DESKTOP_CLIENT_IDS, `retained ${c.id}`).toContain(c.id);
    }

    expect(getClient("gemini")?.remoteConfigKind).toBe("geminiHttpUrl");
    const geminiConfig = JSON.parse(renderClientRecipe("gemini", cfg).remoteConfig);
    expect(geminiConfig).toEqual({ mcpServers: { demo: { httpUrl: cfg.mcpUrl } } });
    expect(Object.hasOwn(geminiConfig.mcpServers.demo, "url")).toBe(false);

    expect(getClient("cline")?.remoteConfigKind).toBe("clineStreamableHttp");
    const clineDesktop = CONNECTOR_APPS.find((app) => app.id === "cline")?.surfaces.find(
      (surface) => surface.mode === "desktop",
    );
    expect(clineDesktop?.template).toContain("streamableHttp");
  });
});
