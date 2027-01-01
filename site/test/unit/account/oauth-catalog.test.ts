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
  AI_DESKTOP_CLIENT_IDS,
  COMMUNITY_LOGIN_PROVIDER_IDS,
  isOAuthProviderId,
  OAUTH_PROVIDER_IDS,
  OAUTH_PROVIDERS,
  OPEN_CORE_PROVIDER_IDS,
  resolveAiClientId,
  STANDARD_IDENTITY_PROVIDER_IDS,
} from "../../../src/lib/auth/oauth-catalog";
import { listSiteAiClients } from "../../../worker/routes/auth/ai-apps";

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
  it("puts the Open Core 7 primary providers first in impact order", () => {
    expect(OPEN_CORE_PROVIDER_IDS).toEqual([
      "huggingface",
      "github",
      "civitai",
      "gitlab",
      "orcid",
      "bluesky",
      "discord",
    ]);
    for (const id of OPEN_CORE_PROVIDER_IDS) {
      expect(OAUTH_PROVIDERS[id].tier).toBe("open-core");
    }
    expect(OPEN_CORE_PROVIDER_IDS.indexOf("bluesky")).toBeLessThan(
      OPEN_CORE_PROVIDER_IDS.indexOf("discord"),
    );
  });

  it("keeps 6 standard identity providers secondary in privacy order and excludes claude, chatgpt, and x from community login", () => {
    expect(STANDARD_IDENTITY_PROVIDER_IDS).toEqual([
      "apple",
      "slack",
      "microsoft",
      "kaggle",
      "google",
      "linkedin",
    ]);
    for (const id of STANDARD_IDENTITY_PROVIDER_IDS) {
      expect(OAUTH_PROVIDERS[id].tier).toBe("standard");
    }
    expect(COMMUNITY_LOGIN_PROVIDER_IDS).toHaveLength(13);
    expect(COMMUNITY_LOGIN_PROVIDER_IDS).toEqual([
      ...OPEN_CORE_PROVIDER_IDS,
      ...STANDARD_IDENTITY_PROVIDER_IDS,
    ]);
    expect(COMMUNITY_LOGIN_PROVIDER_IDS).not.toContain("claude");
    expect(COMMUNITY_LOGIN_PROVIDER_IDS).not.toContain("chatgpt");
    expect(COMMUNITY_LOGIN_PROVIDER_IDS).not.toContain("x");
    expect(isOAuthProviderId("x")).toBe(false);
    expect(OAUTH_PROVIDERS.claude.tier).toBe("ai-app");
    expect(OAUTH_PROVIDERS.chatgpt.tier).toBe("ai-app");
    expect(Object.keys(OAUTH_PROVIDERS).sort()).toEqual([...OAUTH_PROVIDER_IDS].sort());
  });

  it("maintains exact 1:1 parity with data/ai-clients.yaml (37 canonical Q4 2026 families)", () => {
    const raw = readFileSync(new URL("data/ai-clients.yaml", REPO_ROOT), "utf8");
    const parsed = parse(raw) as Array<{ id: string }>;
    const yamlIds = parsed.map((entry) => entry.id);

    expect(yamlIds).toEqual([...AI_DESKTOP_CLIENT_IDS]);
    expect(yamlIds).toHaveLength(37);
    expect(yamlIds).not.toContain("boodlebox");

    // Split and legacy aliases resolve cleanly without colliding.
    expect(resolveAiClientId("chatgpt")).toBe("openai");
    expect(resolveAiClientId("codex")).toBe("codex");
    expect(resolveAiClientId("codex-desktop")).toBe("codex");
    expect(resolveAiClientId("codex-cli")).toBe("codex");
    expect(resolveAiClientId("grok")).toBe("grok");
    expect(resolveAiClientId("grok-build")).toBe("grok");
    expect(resolveAiClientId("cursor")).toBe("grok");
    expect(resolveAiClientId("cursor-ide")).toBe("grok");
    expect(resolveAiClientId("grok-cli")).toBe("grok");
    expect(resolveAiClientId("grok-chat")).toBe("grok-chat");
    expect(resolveAiClientId("grok-web")).toBe("grok-chat");
    expect(resolveAiClientId("grok-desktop")).toBe("grok-chat");
    expect(resolveAiClientId("windsurf")).toBe("antigravity");
    expect(resolveAiClientId("agy")).toBe("antigravity");
    expect(resolveAiClientId("dsh")).toBe("deepseek-harness");
    expect(resolveAiClientId("openwebui")).toBe("open-webui");
    expect(resolveAiClientId("qwen")).toBe("qwen-code");
    expect(resolveAiClientId("kimi")).toBe("kimi-code");
    expect(resolveAiClientId("kimi-cli")).toBe("kimi-code");
    expect(resolveAiClientId("continuedev")).toBe("continue");
    expect(resolveAiClientId("cherrystudio")).toBe("cherry-studio");
    expect(resolveAiClientId("paperclipai")).toBe("paperclip");
    expect(resolveAiClientId("jetbrains")).toBe("jetbrains-ai");
    expect(resolveAiClientId("junie")).toBe("jetbrains-ai");
    expect(resolveAiClientId("intellij")).toBe("jetbrains-ai");
    expect(resolveAiClientId("pycharm")).toBe("jetbrains-ai");
    expect(resolveAiClientId("trae-ide")).toBe("trae");
    expect(resolveAiClientId("raycast-ai")).toBe("raycast");
    expect(resolveAiClientId("warp-terminal")).toBe("warp");
    expect(resolveAiClientId("perplexity-ai")).toBe("perplexity");
    expect(resolveAiClientId("comet")).toBe("perplexity");
    expect(resolveAiClientId("gemini-cli")).toBe("gemini");
    expect(resolveAiClientId("vibe")).toBe("mistral-vibe");
    expect(resolveAiClientId("kilocode")).toBe("kilo");
    expect(resolveAiClientId("cline-cli")).toBe("cline");
    expect(resolveAiClientId("kiro-cli")).toBe("kiro");
    expect(resolveAiClientId("claude-code")).toBe("claude");
    expect(resolveAiClientId("jan-cli")).toBe("jan");
    expect(resolveAiClientId("copilot")).toBe("m365-copilot");
    expect(resolveAiClientId("microsoft-copilot")).toBe("m365-copilot");
    expect(resolveAiClientId("wiqd")).toBe("m365-copilot");
    expect(resolveAiClientId("vscode")).toBe("github-copilot");
    expect(resolveAiClientId("github-copilot-desktop")).toBe("github-copilot");
    expect(resolveAiClientId("boodlebox")).toBeNull();
    expect(resolveAiClientId("bogus-client")).toBeNull();

    // Upstream generic registry may carry optional X OAuth metadata for external adopters,
    // but coloradostartups.org excludes pay-per-use X OAuth from its supported providers.
    const siteClients = listSiteAiClients();
    expect(siteClients).toHaveLength(37);
    const grok = siteClients.find((client) => client.id === "grok");
    const grokChat = siteClients.find((client) => client.id === "grok-chat");
    expect(grok?.name).toBe("Grok Build");
    expect(grokChat?.name).toBe("Grok");
    expect(grok?.recommendedOAuthProvider).toBeNull();
    expect(grokChat?.recommendedOAuthProvider).toBeNull();
    for (const client of siteClients) {
      if (client.recommendedOAuthProvider !== null) {
        expect(isOAuthProviderId(client.recommendedOAuthProvider), client.id).toBe(true);
      }
      for (const fallback of client.fallbackOAuthProviders) {
        expect(isOAuthProviderId(fallback), `${client.id}:${fallback}`).toBe(true);
      }
    }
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
