import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { readDist, sitemapPaths } from "../pages";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("/login/ and /account/ built pages", () => {
  it("both pages exist, are noindex with no canonical, and are excluded from the sitemap", () => {
    const sitemap = sitemapPaths();
    for (const [file, route] of [
      ["login/index.html", "/login/"],
      ["account/index.html", "/account/"],
    ] as const) {
      const doc = parse(readDist(file));
      expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content"), route).toBe("noindex");
      expect(doc.querySelector('link[rel="canonical"]'), route).toBeNull();
      expect(sitemap, route).not.toContain(route);
    }
  });

  it("renders all 9 accessible tabs and panels on /account/ with 23 current AI apps", async () => {
    const doc = parse(readDist("account/index.html"));
    const shell = doc.querySelector("[data-account-shell]");
    const guest = doc.querySelector("[data-account-guest]");
    expect(shell?.hasAttribute("hidden")).toBe(true);
    expect(guest?.hasAttribute("hidden")).toBe(false);

    const tabs = [...doc.querySelectorAll('[role="tab"]')];
    const panels = [...doc.querySelectorAll('[role="tabpanel"]')];
    expect(tabs).toHaveLength(9);
    expect(panels).toHaveLength(9);
    expect(tabs.map((t) => t.getAttribute("data-tab"))).toEqual([
      "settings",
      "security",
      "ai-apps",
      "preferences",
      "quests",
      "profile",
      "karma",
      "privacy",
      "claims",
    ]);

    const aiAppsPanel = doc.getElementById("panel-ai-apps")!;
    expect(aiAppsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain("Colorado is the Open State.");

    const aiAppCards = [...aiAppsPanel.querySelectorAll("[data-ai-app-card]")];
    expect(aiAppCards).toHaveLength(23);
    expect(aiAppCards.slice(0, 13).every((c) => c.getAttribute("data-ai-app-group") === "open")).toBe(true);
    expect(aiAppCards.slice(13).every((c) => c.getAttribute("data-ai-app-group") === "desktop")).toBe(true);
    expect(aiAppsPanel.querySelectorAll(".acct-ai-logo img")).toHaveLength(23);

    // Verified dual-surface apps expose both Desktop and CLI setup links.
    const hermesCard = aiAppsPanel.querySelector('[data-ai-app-card="hermes"]')!;
    expect(hermesCard.querySelector('a[href="/connect/?client=hermes&mode=desktop#setup"]')).not.toBeNull();
    expect(hermesCard.querySelector('a[href="/connect/?client=hermes&mode=cli#setup"]')).not.toBeNull();
    const janCard = aiAppsPanel.querySelector('[data-ai-app-card="jan"]')!;
    expect(janCard.querySelector('a[href="/connect/?client=jan&mode=cli#setup"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="grok"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="antigravity"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="gemini"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="mistral-vibe"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="kilo"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="cline"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="kiro"]')).not.toBeNull();

    document.documentElement.innerHTML = doc.documentElement.innerHTML;
    document.documentElement.setAttribute("lang", doc.documentElement.getAttribute("lang") ?? "en");
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("renders featured, 23 clean AI app tiles with real logos, communities, and email forms on /login/", async () => {
    const doc = parse(readDist("login/index.html"));

    const featured = [...doc.querySelectorAll('[data-oauth-group="featured"] [data-provider]')].map((el) =>
      el.getAttribute("data-provider"),
    );
    expect(featured).toEqual(["huggingface", "apple", "github"]);

    const aiAppGroup = doc.querySelector('[data-oauth-group="ai-apps"]')!;
    expect(aiAppGroup.querySelector("[data-open-state-banner]")?.textContent).toContain("Colorado is the Open State.");
    expect(aiAppGroup.querySelector("[data-login-app-search]")).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-login-surface-filter="all"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-login-surface-filter="open"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-login-surface-filter="desktop"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-login-surface-filter="cli"]')).not.toBeNull();

    const aiTiles = [...aiAppGroup.querySelectorAll(".oauth-tile")];
    expect(aiTiles).toHaveLength(23);
    expect(aiAppGroup.querySelectorAll(".oauth-tile img")).toHaveLength(23);
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="hermes"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="zed"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="claude"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="openai"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="gemini"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="antigravity"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="grok"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="github-copilot"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="m365-copilot"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="mistral-vibe"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="kilo"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="cline"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="kiro"]')).not.toBeNull();

    document.documentElement.innerHTML = doc.documentElement.innerHTML;
    document.documentElement.setAttribute("lang", doc.documentElement.getAttribute("lang") ?? "en");
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
