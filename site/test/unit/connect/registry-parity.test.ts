// Automated CI parity check verifying coloradostartups.org /connect data,
// OAuth catalog aliases, and locked Top 7 open/closed sets stay aligned with
// published @colorado-startups/ai-application-connectors/registry.
import {
  AI_CLIENTS,
  AI_CLIENT_IDS,
  FEATURED_CLOSED_CLIENT_IDS,
  FEATURED_OPEN_CLIENT_IDS,
  getClient,
  renderClientRecipe,
  resolveClientId,
  validateRegistry,
} from "@colorado-startups/ai-application-connectors/registry";
import {
  AI_CLIENTS as PQ_AI_CLIENTS,
  AI_CLIENT_IDS as PQ_AI_CLIENT_IDS,
  resolveAiClientId as resolvePqAiClientId,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import {
  CONNECT_FEATURED_CLOSED_IDS,
  CONNECT_FEATURED_OPEN_IDS,
  CONNECTOR_APPS,
} from "../../../src/components/connect/client-variants";
import {
  AI_DESKTOP_CLIENT_ALIASES,
  AI_DESKTOP_CLIENT_IDS,
  resolveAiClientId,
} from "../../../src/lib/auth/oauth-catalog";

interface YamlAiClient {
  id: string;
  group: "open" | "desktop";
  name: string;
  docs: string;
  read: string | Date;
}

const REPO_ROOT = new URL("../../../../", import.meta.url);

function formatYamlDate(value: string | Date): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
}

describe("ai-application-connectors registry parity", () => {
  it("validates the published 23-app registry and locked Top 7 open/closed counts", () => {
    const summary = validateRegistry();
    expect(summary.count).toBe(23);
    expect(summary.featuredOpenCount).toBe(7);
    expect(summary.featuredClosedCount).toBe(7);
  });

  it("matches data/ai-clients.yaml on ID, order, name, group, docs URL, and checkedAt date", () => {
    const raw = readFileSync(new URL("data/ai-clients.yaml", REPO_ROOT), "utf8");
    const yamlClients = parse(raw) as YamlAiClient[];

    expect(yamlClients).toHaveLength(AI_CLIENT_IDS.length);
    expect(yamlClients.map((client) => client.id)).toEqual([...AI_CLIENT_IDS]);

    for (let i = 0; i < AI_CLIENTS.length; i += 1) {
      const canonical = AI_CLIENTS[i]!;
      const yamlClient = yamlClients[i]!;
      const expectedGroup = canonical.localOpenWeight ? "open" : "desktop";

      expect(yamlClient.id, `id at index ${i}`).toBe(canonical.id);
      expect(yamlClient.name, `name for ${canonical.id}`).toBe(canonical.name);
      expect(yamlClient.group, `group for ${canonical.id}`).toBe(expectedGroup);
      expect(yamlClient.docs, `docs URL for ${canonical.id}`).toBe(canonical.docUrl);
      expect(formatYamlDate(yamlClient.read), `read date for ${canonical.id}`).toBe(canonical.checkedAt);
    }
  });

  it("matches oauth-catalog.ts IDs, all 56 aliases, and alias resolution", () => {
    expect([...AI_DESKTOP_CLIENT_IDS]).toEqual([...AI_CLIENT_IDS]);

    const expectedAliases: Record<string, string> = {};
    for (const client of AI_CLIENTS) {
      for (const alias of client.aliases) {
        expectedAliases[alias] = client.id;
      }
    }

    expect(Object.keys(expectedAliases)).toHaveLength(56);
    expect(AI_DESKTOP_CLIENT_ALIASES).toEqual(expectedAliases);

    for (const client of AI_CLIENTS) {
      expect(resolveAiClientId(client.id)).toBe(client.id);
      expect(resolveClientId(client.id)).toBe(client.id);
      for (const alias of client.aliases) {
        expect(resolveAiClientId(alias), `resolveAiClientId(${alias})`).toBe(client.id);
        expect(resolveClientId(alias), `resolveClientId(${alias})`).toBe(client.id);
      }
    }
  });

  it("matches client-variants.ts ordering, names, groups, and locked Top 7 open/closed sets", () => {
    expect(CONNECTOR_APPS).toHaveLength(AI_CLIENTS.length);
    expect(CONNECTOR_APPS.map((app) => app.id)).toEqual([...AI_CLIENT_IDS]);

    for (let i = 0; i < AI_CLIENTS.length; i += 1) {
      const canonical = AI_CLIENTS[i]!;
      const app = CONNECTOR_APPS[i]!;
      const expectedGroup = canonical.localOpenWeight ? "open" : "desktop";

      expect(app.name, `app name for ${canonical.id}`).toBe(canonical.name);
      expect(app.group, `app group for ${canonical.id}`).toBe(expectedGroup);
    }

    expect([...CONNECT_FEATURED_OPEN_IDS]).toEqual([...FEATURED_OPEN_CLIENT_IDS]);
    expect([...CONNECT_FEATURED_CLOSED_IDS]).toEqual([...FEATURED_CLOSED_CLIENT_IDS]);
  });

  it("matches published @colorado-startups/post-quantum-encrypted-logins/ai-connectors on all 23 apps and 56 aliases", () => {
    expect([...PQ_AI_CLIENT_IDS]).toEqual([...AI_CLIENT_IDS]);

    for (const canonical of AI_CLIENTS) {
      const pq = PQ_AI_CLIENTS[canonical.id as keyof typeof PQ_AI_CLIENTS];
      expect(pq, `missing ${canonical.id} in post-quantum-encrypted-logins`).toBeDefined();
      expect(pq.id, `id for ${canonical.id}`).toBe(canonical.id);
      expect(pq.name, `name for ${canonical.id}`).toBe(canonical.name);
      expect(pq.localOpenWeight, `localOpenWeight for ${canonical.id}`).toBe(canonical.localOpenWeight);
      expect(pq.docUrl, `docUrl for ${canonical.id}`).toBe(canonical.docUrl);
      expect([...pq.aliases], `aliases for ${canonical.id}`).toEqual([...canonical.aliases]);

      expect(resolvePqAiClientId(canonical.id), `resolvePqAiClientId(${canonical.id})`).toBe(
        resolveClientId(canonical.id),
      );
      for (const alias of canonical.aliases) {
        expect(resolvePqAiClientId(alias), `resolvePqAiClientId(${alias})`).toBe(
          resolveClientId(alias),
        );
      }
    }
  });

  it("renders Gemini httpUrl and Cline streamableHttp configs from v0.1.1", () => {
    const cfg = { slug: "demo", name: "Demo", mcpUrl: "https://demo.example.org/mcp" };

    expect(getClient("gemini")?.remoteConfigKind).toBe("geminiHttpUrl");
    const geminiConfig = JSON.parse(renderClientRecipe("gemini", cfg).remoteConfig);
    expect(geminiConfig).toEqual({ mcpServers: { demo: { httpUrl: cfg.mcpUrl } } });
    expect(Object.hasOwn(geminiConfig.mcpServers.demo, "url")).toBe(false);

    expect(getClient("cline")?.remoteConfigKind).toBe("clineStreamableHttp");
    const clineConfig = JSON.parse(renderClientRecipe("cline", cfg).remoteConfig);
    expect(clineConfig).toEqual({
      mcpServers: { demo: { type: "streamableHttp", url: cfg.mcpUrl } },
    });

    const clineDesktop = CONNECTOR_APPS.find((app) => app.id === "cline")?.surfaces.find(
      (surface) => surface.mode === "desktop",
    );
    expect(clineDesktop?.template).toContain("streamableHttp");
  });
});
