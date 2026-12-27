import { readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { QUEST_CATALOG } from "../../../src/lib/community/quests-catalog";
import { DIST_DIR, readDist, sitemapPaths } from "../pages";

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
    for (const p of panels) {
      const labelId = p.getAttribute("aria-labelledby");
      expect(labelId).toBeTruthy();
      expect(doc.getElementById(labelId!)).not.toBeNull();
    }

    // Discloses Hero Agents in the Quests tab matching QUEST_CATALOG (#545).
    const keepers = [...new Set(QUEST_CATALOG.map((q) => q.keeper))];
    const expectedKeepersText = `${keepers.slice(0, -1).join(", ")}, and ${keepers[keepers.length - 1]}`;
    const questsNote = doc.querySelector("#panel-quests .ai-note")?.textContent?.replace(/\s+/g, " ").trim();
    expect(questsNote).toBe(`Quest keepers (${expectedKeepersText}) are Hero Agents.`);
    expect(questsNote).not.toContain("Assistwen");

    // Native modal confirmation dialogs have no redundant role/aria-modal.
    for (const dialogId of [
      "delete-account-dialog",
      "delete-passkey-dialog",
      "disable-totp-dialog",
      "regen-recovery-dialog",
      "ai-app-pair-dialog",
      "ai-app-revoke-all-dialog",
    ]) {
      const dlg = doc.getElementById(dialogId);
      expect(dlg?.tagName, dialogId).toBe("DIALOG");
      expect(dlg?.hasAttribute("role"), dialogId).toBe(false);
      expect(dlg?.hasAttribute("aria-modal"), dialogId).toBe(false);
    }

    const aiAppsPanel = doc.getElementById("panel-ai-apps")!;
    expect(aiAppsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain("Colorado is the Open State.");
    expect(aiAppsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain("Open Weight Models");
    expect(aiAppsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain("Open Source Training Data");

    const aiAppCards = [...aiAppsPanel.querySelectorAll("[data-ai-app-card]")];
    expect(aiAppCards).toHaveLength(23);
    expect(aiAppCards.slice(0, 13).every((c) => c.getAttribute("data-ai-app-group") === "open")).toBe(true);
    expect(aiAppCards.slice(13).every((c) => c.getAttribute("data-ai-app-group") === "desktop")).toBe(true);
    expect(aiAppsPanel.querySelectorAll(".acct-ai-logo img")).toHaveLength(23);
    expect(aiAppsPanel.querySelectorAll(".acct-ai-app-card svg")).toHaveLength(0);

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
    expect(aiAppsPanel.querySelector("#ai-app-revoke-all-dialog [data-ai-revoke-all-cancel]")?.hasAttribute("autofocus")).toBe(true);

    // Security panel includes passkey, TOTP, and recovery code controls.
    const securityPanel = doc.getElementById("panel-security");
    expect(securityPanel?.querySelector('form[data-form="passkey-register"]')).not.toBeNull();
    expect(securityPanel?.querySelector('form[data-form="totp-confirm"] input[autocomplete="one-time-code"]')).not.toBeNull();
    expect(securityPanel?.querySelector("[data-recovery-codes-box]")).not.toBeNull();

    // Header includes Log in control and Join CTA (/community/ fallback).
    expect(doc.querySelector("header [data-account-link]")?.getAttribute("href")).toBe("/login/");
    expect(doc.querySelector("header a.cta")?.getAttribute("href")).toBe("/community/");
    expect(doc.querySelector("header a.cta")?.textContent?.trim()).toBe("Join");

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
    expect(aiAppGroup.querySelector("[data-open-state-banner]")?.textContent).toContain("Open Weight Models");
    expect(aiAppGroup.querySelector("[data-open-state-banner]")?.textContent).toContain("Open Source Training Data");
    expect(aiAppGroup.querySelector("[data-login-app-search]")).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-login-surface-filter="all"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-login-surface-filter="open"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-login-surface-filter="desktop"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-login-surface-filter="cli"]')).not.toBeNull();

    const aiTiles = [...aiAppGroup.querySelectorAll(".oauth-tile")];
    expect(aiTiles).toHaveLength(23);
    expect(aiAppGroup.querySelectorAll(".oauth-tile img")).toHaveLength(23);
    expect(aiAppGroup.querySelectorAll(".oauth-tile svg")).toHaveLength(0);
    expect(doc.querySelectorAll('[data-oauth-group="featured"] .oauth-logo img, [data-oauth-group="featured"] .oauth-logo')).toHaveLength(3);
    expect(doc.querySelectorAll('[data-oauth-group="communities"] .oauth-logo img, [data-oauth-group="communities"] .oauth-logo')).toHaveLength(8);
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="hermes"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="zed"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="claude"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="openai"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="gemini"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="antigravity"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="grok"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="github-copilot"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-ai-client="m365-copilot"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="mistral-vibe"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="kilo"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="cline"]')).not.toBeNull();
    expect(aiAppGroup.querySelector('[data-mcp-app-btn="kiro"]')).not.toBeNull();

    // AI communities follow Open Core order (Bluesky #6 before Discord #7, no X OAuth).
    const communities = [...doc.querySelectorAll('[data-oauth-group="communities"] [data-provider]')].map((el) =>
      el.getAttribute("data-provider"),
    );
    expect(communities).toContain("civitai");
    expect(communities.indexOf("bluesky")).toBeGreaterThan(-1);
    expect(communities.indexOf("bluesky")).toBeLessThan(communities.indexOf("discord"));
    expect(doc.querySelector('[data-provider="x"]')).toBeNull();

    // Existing email forms + passkey button + MFA step-up + OAuth completion form.
    expect(doc.querySelector("[data-passkey-login-btn]")).not.toBeNull();
    expect(doc.querySelector('form[data-form="password"] input[autocomplete="username webauthn"]')).not.toBeNull();
    expect(doc.querySelector('form[data-form="password"] input[autocomplete="current-password"]')).not.toBeNull();
    expect(doc.querySelector('[data-mode-panel="mfa"] form[data-form="mfa-totp"] input[autocomplete="one-time-code"]')).not.toBeNull();
    expect(doc.querySelector('[data-mode-panel="mfa"] form[data-form="mfa-recovery"]')).not.toBeNull();
    expect(doc.querySelector('form[data-form="signup"] input[autocomplete="new-password"]')).not.toBeNull();
    expect(doc.querySelector('form[data-form="magic"] input[type="email"]')).not.toBeNull();
    expect(doc.querySelector('form[data-form="reset"] input[type="email"]')).not.toBeNull();
    expect(doc.querySelector('form[data-form="oauth-complete"] input[type="email"]')).not.toBeNull();

    document.documentElement.innerHTML = doc.documentElement.innerHTML;
    document.documentElement.setAttribute("lang", doc.documentElement.getAttribute("lang") ?? "en");
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("ships zero Zod runtime or eval probe in /account/ and /login/ client module chunks", () => {
    for (const file of ["account/index.html", "login/index.html"] as const) {
      const doc = parse(readDist(file));
      const seen = new Set<string>();
      const queue = [...doc.querySelectorAll<HTMLScriptElement>('script[type="module"][src^="/_astro/"]')]
        .map((s) => s.getAttribute("src")!)
        .map((src) => path.join(DIST_DIR, src.slice(1)));
      while (queue.length > 0) {
        const chunk = queue.pop()!;
        if (seen.has(chunk)) continue;
        seen.add(chunk);
        const code = readFileSync(chunk, "utf8");
        const rel = path.relative(DIST_DIR, chunk);
        expect(code, `${file} -> ${rel} contains ZodError`).not.toContain("ZodError");
        expect(code, `${file} -> ${rel} contains $Zod`).not.toContain("$Zod");
        expect(code, `${file} -> ${rel} contains Function("")`).not.toMatch(/\bFunction\(\s*["'`]{2}\s*\)/);
        expect(code, `${file} -> ${rel} contains new Function(`).not.toMatch(/\bnew\s+Function\s*\(/);
        for (const m of code.matchAll(/(?:from|import)\s*\(?\s*["'](\.\/[^"']+\.js)["']/g)) {
          queue.push(path.resolve(path.dirname(chunk), m[1]));
        }
      }
      expect(seen.size, file).toBeGreaterThan(0);
    }
  });
});
