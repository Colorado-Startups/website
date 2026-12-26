import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import {
  CLIENT_LOGO_URLS,
  EXTRA_CLIENT_LOGO_URLS,
  PROVIDER_LOGO_URLS,
} from "../../../src/components/account/oauth-icons";

import {
  AI_COMMUNITY_PROVIDER_IDS,
  AI_DESKTOP_CLIENT_AUTH,
  AI_DESKTOP_CLIENT_IDS,
  FEATURED_PROVIDER_IDS,
  isOAuthProviderId,
  OAUTH_PROVIDER_IDS,
  OAUTH_PROVIDERS,
  resolveAiClientId,
} from "../../../src/lib/auth/oauth-catalog";

const REPO_ROOT = new URL("../../../../", import.meta.url);

describe("oauth-catalog", () => {
  it("features Hugging Face, Apple, and GitHub in order", () => {
    expect(FEATURED_PROVIDER_IDS).toEqual(["huggingface", "apple", "github"]);
    for (const id of FEATURED_PROVIDER_IDS) {
      expect(OAUTH_PROVIDERS[id].tier).toBe("featured");
    }
  });

  it("maintains exact 1:1 parity with data/ai-clients.yaml", () => {
    const raw = readFileSync(new URL("data/ai-clients.yaml", REPO_ROOT), "utf8");
    const parsed = parse(raw) as Array<{ id: string }>;
    const yamlIds = parsed.map((entry) => entry.id);

    expect(yamlIds).toEqual([...AI_DESKTOP_CLIENT_IDS]);
    expect(yamlIds).toHaveLength(20);
    expect(Object.keys(AI_DESKTOP_CLIENT_AUTH).sort()).toEqual([...yamlIds].sort());

    // Legacy aliases resolve to canonical IDs.
    expect(resolveAiClientId("claude-code")).toBe("claude");
    expect(resolveAiClientId("chatgpt")).toBe("openai");
    expect(resolveAiClientId("gemini")).toBe("antigravity");
    expect(resolveAiClientId("copilot")).toBe("m365-copilot");
    expect(resolveAiClientId("grok-build")).toBe("grok");
    expect(resolveAiClientId("bogus-client")).toBeNull();

    for (const id of AI_DESKTOP_CLIENT_IDS) {
      const mapping = AI_DESKTOP_CLIENT_AUTH[id];
      if (mapping.mode === "oauth") {
        expect(isOAuthProviderId(mapping.provider), id).toBe(true);
      } else {
        expect(mapping.guidance.length).toBeGreaterThan(20);
        expect(mapping.fallbackProviders.length).toBeGreaterThan(0);
        for (const fb of mapping.fallbackProviders) {
          expect(isOAuthProviderId(fb), `${id} fallback ${fb}`).toBe(true);
        }
      }
    }
  });

  it("includes CivitAI and all AI community providers", () => {
    expect(AI_COMMUNITY_PROVIDER_IDS).toContain("civitai");
    for (const id of AI_COMMUNITY_PROVIDER_IDS) {
      expect(OAUTH_PROVIDERS[id].tier).toBe("community");
      expect(isOAuthProviderId(id)).toBe(true);
    }
    expect(Object.keys(OAUTH_PROVIDERS).sort()).toEqual([...OAUTH_PROVIDER_IDS].sort());
  });

  it("maps every canonical AI client, companion client, and OAuth provider to an existing full-color SVG (no currentColor)", () => {
    const publicDir = new URL("site/public", REPO_ROOT).pathname;

    for (const id of AI_DESKTOP_CLIENT_IDS) {
      const url = CLIENT_LOGO_URLS[id];
      expect(url, id).toBe(`/art/clients/${id}.svg`);
      const fullPath = path.join(publicDir, url);
      expect(existsSync(fullPath), `${id} missing ${fullPath}`).toBe(true);
      const svg = readFileSync(fullPath, "utf8");
      expect(svg, `${id} should not rely on currentColor`).not.toContain("currentColor");
    }

    for (const [key, url] of Object.entries(EXTRA_CLIENT_LOGO_URLS)) {
      const fullPath = path.join(publicDir, url);
      expect(existsSync(fullPath), `${key} missing ${fullPath}`).toBe(true);
      const svg = readFileSync(fullPath, "utf8");
      expect(svg, `${key} should not rely on currentColor`).not.toContain("currentColor");
    }

    for (const id of OAUTH_PROVIDER_IDS) {
      const url = PROVIDER_LOGO_URLS[id];
      expect(url, id).toMatch(/^\/art\/(providers|clients)\/[a-z0-9-]+\.svg$/);
      const fullPath = path.join(publicDir, url);
      expect(existsSync(fullPath), `${id} missing ${fullPath}`).toBe(true);
      const svg = readFileSync(fullPath, "utf8");
      expect(svg, `${id} should not rely on currentColor`).not.toContain("currentColor");
    }
  });
});
