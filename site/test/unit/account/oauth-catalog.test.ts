import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

function assertValidLogoAsset(publicDir: string, label: string, url: string): void {
  expect(url, label).toMatch(/^\/art\/(providers|clients)\/[a-z0-9-]+\.(svg|png|webp)$/);
  const fullPath = path.join(publicDir, url);
  expect(existsSync(fullPath), `${label} missing ${fullPath}`).toBe(true);
  if (url.endsWith(".svg")) {
    const svg = readFileSync(fullPath, "utf8");
    expect(svg, `${label} should not rely on currentColor`).not.toContain("currentColor");
    expect(svg, `${label} should declare viewBox`).toContain("viewBox");
    expect(svg, `${label} must not embed <script>`).not.toMatch(/<script/i);
  }
}

describe("oauth-catalog", () => {
  it("features Hugging Face, Apple, and GitHub in order", () => {
    expect(FEATURED_PROVIDER_IDS).toEqual(["huggingface", "apple", "github"]);
    for (const id of FEATURED_PROVIDER_IDS) {
      expect(OAUTH_PROVIDERS[id].tier).toBe("featured");
    }
  });

  it("maintains exact 1:1 parity with data/ai-clients.yaml (23 canonical 2026 families)", () => {
    const raw = readFileSync(new URL("data/ai-clients.yaml", REPO_ROOT), "utf8");
    const parsed = parse(raw) as Array<{ id: string }>;
    const yamlIds = parsed.map((entry) => entry.id);

    expect(yamlIds).toEqual([...AI_DESKTOP_CLIENT_IDS]);
    expect(yamlIds).toHaveLength(23);
    expect(Object.keys(AI_DESKTOP_CLIENT_AUTH).sort()).toEqual([...yamlIds].sort());

    // Legacy 2025/2026 aliases resolve cleanly to latest canonical IDs.
    expect(resolveAiClientId("cursor")).toBe("grok");
    expect(resolveAiClientId("cursor-ide")).toBe("grok");
    expect(resolveAiClientId("grok-build")).toBe("grok");
    expect(resolveAiClientId("windsurf")).toBe("antigravity");
    expect(resolveAiClientId("agy")).toBe("antigravity");
    expect(resolveAiClientId("gemini")).toBe("gemini");
    expect(resolveAiClientId("gemini-cli")).toBe("gemini");
    expect(resolveAiClientId("gemini-desktop")).toBe("gemini");
    expect(resolveAiClientId("vibe")).toBe("mistral-vibe");
    expect(resolveAiClientId("mistral")).toBe("mistral-vibe");
    expect(resolveAiClientId("kilocode")).toBe("kilo");
    expect(resolveAiClientId("kilo-cli")).toBe("kilo");
    expect(resolveAiClientId("cline-cli")).toBe("cline");
    expect(resolveAiClientId("kiro-cli")).toBe("kiro");
    expect(resolveAiClientId("claude-code")).toBe("claude");
    expect(resolveAiClientId("chatgpt")).toBe("openai");
    expect(resolveAiClientId("codex")).toBe("openai");
    expect(resolveAiClientId("codex-desktop")).toBe("openai");
    expect(resolveAiClientId("jan-cli")).toBe("jan");
    expect(resolveAiClientId("copilot")).toBe("m365-copilot");
    expect(resolveAiClientId("microsoft-copilot")).toBe("m365-copilot");
    expect(resolveAiClientId("wiqd")).toBe("m365-copilot");
    expect(resolveAiClientId("vscode")).toBe("github-copilot");
    expect(resolveAiClientId("github-copilot-desktop")).toBe("github-copilot");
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

  it("orders Open Core AI community providers with Bluesky before Discord and removes X OAuth", () => {
    expect(AI_COMMUNITY_PROVIDER_IDS).toEqual([
      "civitai",
      "gitlab",
      "orcid",
      "bluesky",
      "discord",
      "kaggle",
      "linkedin",
      "slack",
    ]);
    expect(AI_COMMUNITY_PROVIDER_IDS.indexOf("bluesky")).toBeLessThan(
      AI_COMMUNITY_PROVIDER_IDS.indexOf("discord"),
    );
    expect(isOAuthProviderId("x")).toBe(false);
    expect(AI_DESKTOP_CLIENT_AUTH.grok.mode).toBe("mcp-guided");
    for (const id of AI_COMMUNITY_PROVIDER_IDS) {
      expect(OAUTH_PROVIDERS[id].tier).toBe("community");
      expect(isOAuthProviderId(id)).toBe(true);
    }
    expect(Object.keys(OAUTH_PROVIDERS).sort()).toEqual([...OAUTH_PROVIDER_IDS].sort());
  });

  it("maps every canonical AI client, companion surface, and OAuth provider to a valid local logo (.svg/.png/.webp)", () => {
    const publicDir = fileURLToPath(new URL("site/public", REPO_ROOT));

    for (const id of AI_DESKTOP_CLIENT_IDS) {
      assertValidLogoAsset(publicDir, id, CLIENT_LOGO_URLS[id]);
    }
    for (const [key, url] of Object.entries(EXTRA_CLIENT_LOGO_URLS)) {
      assertValidLogoAsset(publicDir, key, url);
    }
    for (const id of OAUTH_PROVIDER_IDS) {
      assertValidLogoAsset(publicDir, id, PROVIDER_LOGO_URLS[id]);
    }
  });
});
