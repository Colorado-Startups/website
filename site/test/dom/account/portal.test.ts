import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { QUEST_CATALOG } from "../../../src/lib/community/quests-catalog";
import { DIST_DIR, readDist, SITE_DIR, sitemapPaths } from "../pages";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("/login/ and /account/ built pages", () => {
  it("all three portal/consent pages exist, are noindex with no canonical, and are excluded from the sitemap", () => {
    const sitemap = sitemapPaths();
    for (const [file, route] of [
      ["login/index.html", "/login/"],
      ["account/index.html", "/account/"],
      ["oauth/authorize/index.html", "/oauth/authorize/"],
    ] as const) {
      const doc = parse(readDist(file));
      expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content"), route).toBe("noindex, nofollow");
      expect(doc.querySelector('link[rel="canonical"]'), route).toBeNull();
      expect(sitemap, route).not.toContain(route);
    }
  });

  it("renders all 9 accessible tabs and panels on /account/ with 37 current AI apps", async () => {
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
    const questsPanel = doc.getElementById("panel-quests")!;
    const questsNote = questsPanel.querySelector(".ai-note")?.textContent?.replace(/\s+/g, " ").trim();
    expect(questsNote).toBe(`Quest keepers (${expectedKeepersText}) are Hero Agents.`);
    expect(questsNote).not.toContain("Assistwen");

    // Verifies 10 Main Storyline + 10 Side + 1 optional quest cards with dancing Hero Agents and custom badges.
    expect(questsPanel.querySelector("#quests-main-heading")?.textContent?.trim()).toBe("Main Storyline");
    expect(questsPanel.querySelector("#quests-side-heading")?.textContent?.trim()).toBe("Side Quests");
    expect(questsPanel.querySelector("[data-main-quests-summary]")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Main Storyline: 0 of 10",
    );
    expect(questsPanel.querySelectorAll('[data-quest-section="main"] [data-quest-card]')).toHaveLength(10);
    expect(questsPanel.querySelectorAll('[data-quest-section="side"] [data-quest-card]')).toHaveLength(10);
    expect(questsPanel.querySelectorAll(".acct-quest-grid [data-quest-card]")).toHaveLength(20);
    expect(questsPanel.querySelectorAll("[data-quest-card]")).toHaveLength(21);
    expect(questsPanel.querySelectorAll("[data-shelf-badge]")).toHaveLength(21);
    expect(questsPanel.querySelectorAll("[data-quest-earned] svg.qb-svg--card")).toHaveLength(21);
    expect(questsPanel.querySelectorAll("[data-quest-filter]")).toHaveLength(3);
    expect(questsPanel.querySelector("[data-quests-motion-toggle]")).not.toBeNull();

    const npcStages = [...questsPanel.querySelectorAll<HTMLElement>("[data-character-npc]")];
    expect(npcStages).toHaveLength(21);
    const instanceIds = npcStages.map((el) => el.dataset.npcInstance);
    expect(new Set(instanceIds).size).toBe(21);
    for (const npc of npcStages) {
      const actor = npc.querySelector<HTMLAnchorElement>("[data-npc-open]");
      const modelUrl = actor?.dataset.npcModel ?? "";
      expect(existsSync(path.join(DIST_DIR, modelUrl.replace(/^\//, ""))), modelUrl).toBe(true);
      const poster = npc.querySelector<HTMLImageElement>("img.npc-stage__fallback--medallion");
      const posterSrc = poster?.getAttribute("src") ?? "";
      expect(existsSync(path.join(DIST_DIR, posterSrc.replace(/^\//, ""))), posterSrc).toBe(true);
    }
    for (const avatar of questsPanel.querySelectorAll<HTMLImageElement>("img.acct-quest-earned__avatar")) {
      const src = avatar.getAttribute("src") ?? "";
      expect(existsSync(path.join(DIST_DIR, src.replace(/^\//, ""))), src).toBe(true);
    }

    // Claims quest dialogs use #claims so npc-stage.client.ts closes the modal on navigation.
    for (const claimsId of ["claim_certification", "claim_profile"] as const) {
      const dlg = questsPanel.querySelector(`#quest-card-${claimsId} dialog[data-npc-dialog]`);
      expect(dlg?.querySelector('a.npc-parchment__accept')?.getAttribute("href"), claimsId).toBe("#claims");
    }
    const linkedinActor = questsPanel.querySelector('#quest-card-join_linkedin_group a.npc-stage__actor');
    expect(linkedinActor?.getAttribute("data-track")).toBe("join_click");

    // Zero duplicate DOM/SVG IDs across the entire /account/ page.
    const allIds = [...doc.querySelectorAll("[id]")].map((el) => el.id);
    expect(allIds.filter((id, i) => allIds.indexOf(id) !== i)).toEqual([]);

    // Keep quest components strictly light-only with zero inline handlers or is:inline scripts.
    for (const rel of [
      "src/components/account/AccountQuestsTab.astro",
      "src/components/account/QuestBadgeSvg.astro",
      "src/components/account/account-quests-data.ts",
      "src/components/account/quests-tab.client.ts",
    ]) {
      const src = readFileSync(path.join(SITE_DIR, rel), "utf8");
      expect(src, rel).not.toContain("prefers-color-scheme: dark");
      expect(src, rel).not.toContain('[data-theme="dark"]');
      expect(src.toUpperCase(), rel).not.toContain("#000A33");
      expect(src, rel).not.toContain("is:inline");
    }
    expect(questsPanel.outerHTML).not.toMatch(/\son[a-z]+=/i);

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
    expect(aiAppsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain("Light Side");
    expect(aiAppsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain("Dark Side");
    expect(aiAppsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain("Open Weight Models");
    expect(aiAppsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain("Open Training Data");
    const alignBadge = aiAppsPanel.querySelector("[data-ai-apps-alignment-badge]");
    expect(alignBadge?.textContent?.trim()).toBe("Open Alignment: Not connected");
    expect(alignBadge?.getAttribute("data-open-alignment")).toBe("unaligned");
    expect(aiAppsPanel.querySelector('[data-ai-apps-group="open"] h4')?.textContent).toContain("Light Side");
    expect(aiAppsPanel.querySelector('[data-ai-apps-group="desktop"] h4')?.textContent).toContain("Dark Side");
    expect(aiAppsPanel.querySelector('[data-ai-apps-filter="open"]')?.textContent).toContain("Light Side");
    expect(aiAppsPanel.querySelector('[data-ai-apps-filter="desktop"]')?.textContent).toContain("Dark Side");
    const modesNote = aiAppsPanel.querySelector("[data-ai-apps-modes-note]")?.textContent ?? "";
    expect(modesNote).toContain("OAuth 2.1");
    expect(modesNote).toContain("/oauth/authorize/");
    expect(modesNote).toContain("1-time pairing code");

    // Account Settings lists Open Core 7 first, then 6 standard IdPs, with zero Claude/ChatGPT links.
    const settingsPanel = doc.getElementById("panel-settings")!;
    const linkHrefs = [...settingsPanel.querySelectorAll<HTMLAnchorElement>(".acct-oauth-link-btn")].map((a) =>
      a.getAttribute("href"),
    );
    expect(linkHrefs).toEqual([
      "/api/auth/oauth/huggingface/start?intent=link",
      "/api/auth/oauth/github/start?intent=link",
      "/api/auth/oauth/civitai/start?intent=link",
      "/api/auth/oauth/gitlab/start?intent=link",
      "/api/auth/oauth/orcid/start?intent=link",
      "/api/auth/oauth/bluesky/start?intent=link",
      "/api/auth/oauth/discord/start?intent=link",
      "/api/auth/oauth/apple/start?intent=link",
      "/api/auth/oauth/slack/start?intent=link",
      "/api/auth/oauth/microsoft/start?intent=link",
      "/api/auth/oauth/kaggle/start?intent=link",
      "/api/auth/oauth/google/start?intent=link",
      "/api/auth/oauth/linkedin/start?intent=link",
    ]);
    expect(settingsPanel.textContent).not.toContain("Link Claude");
    expect(settingsPanel.textContent).not.toContain("Link ChatGPT");
    expect(settingsPanel.querySelector("[data-open-state-banner]")?.textContent).toContain(
      "Colorado is the Open State.",
    );
    expect(settingsPanel.querySelector('[data-oauth-link-group="primary"]')?.textContent).toContain("Light Side");
    expect(settingsPanel.querySelector('[data-oauth-link-group="standard"]')?.textContent).toContain("Dark Side");
    const prefsPanel = doc.getElementById("panel-preferences")!;
    expect(prefsPanel.querySelector('optgroup[label*="Light Side"]')).not.toBeNull();
    expect(prefsPanel.querySelector('optgroup[label*="Dark Side"]')).not.toBeNull();
    const settingsPrimaryImgs = [
      ...settingsPanel.querySelectorAll<HTMLImageElement>(
        '[data-oauth-link-group="primary"] .acct-oauth-primary-btn img',
      ),
    ];
    const settingsStandardImgs = [
      ...settingsPanel.querySelectorAll<HTMLImageElement>(
        '[data-oauth-link-group="standard"] .acct-oauth-pill img',
      ),
    ];
    expect(settingsPrimaryImgs).toHaveLength(7);
    expect(settingsStandardImgs).toHaveLength(6);
    for (const img of [...settingsPrimaryImgs, ...settingsStandardImgs]) {
      const src = img.getAttribute("src") ?? "";
      expect(existsSync(path.join(DIST_DIR, src.replace(/^\//, ""))), src).toBe(true);
    }

    const aiAppCards = [...aiAppsPanel.querySelectorAll("[data-ai-app-card]")];
    expect(aiAppCards).toHaveLength(37);
    expect(aiAppCards.slice(0, 21).every((c) => c.getAttribute("data-ai-app-group") === "open")).toBe(true);
    expect(aiAppCards.slice(21).every((c) => c.getAttribute("data-ai-app-group") === "desktop")).toBe(true);
    expect(aiAppsPanel.querySelectorAll(".acct-ai-logo img")).toHaveLength(37);
    expect(aiAppsPanel.querySelectorAll(".acct-ai-app-card svg")).toHaveLength(0);

    // Verified dual-surface apps expose both Desktop and CLI setup links.
    const hermesCard = aiAppsPanel.querySelector('[data-ai-app-card="hermes"]')!;
    expect(hermesCard.querySelector('a[href="/connect/?client=hermes&mode=desktop#setup"]')).not.toBeNull();
    expect(hermesCard.querySelector('a[href="/connect/?client=hermes&mode=cli#setup"]')).not.toBeNull();
    const janCard = aiAppsPanel.querySelector('[data-ai-app-card="jan"]')!;
    expect(janCard.querySelector('a[href="/connect/?client=jan&mode=cli#setup"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="grok-chat"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="grok"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="codex"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="deepseek-harness"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="open-webui"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="perplexity"]')).not.toBeNull();
    expect(aiAppsPanel.querySelector('[data-ai-app-pair="boodlebox"]')).toBeNull();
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

  it("renders Open Core 7 primary providers, 6 standard IdPs, /connect/ OAuth 2.1 link, and email forms on /login/", async () => {
    const doc = parse(readDist("login/index.html"));

    const primaryGroup = doc.querySelector('[data-oauth-group="primary"]')!;
    expect(primaryGroup.querySelector("[data-open-state-banner]")?.textContent).toContain("Colorado is the Open State.");
    expect(primaryGroup.querySelector("[data-open-state-banner]")?.textContent).toContain("Light Side");
    expect(primaryGroup.querySelector("[data-open-state-banner]")?.textContent).toContain("Open Weight Models");
    expect(primaryGroup.querySelector("[data-open-state-banner]")?.textContent).toContain("Open Training Data");
    expect(doc.getElementById("oauth-primary-heading")?.textContent).toContain("Light Side");
    expect(doc.getElementById("oauth-standard-heading")?.textContent).toContain("Dark Side");
    const primary = [...primaryGroup.querySelectorAll("[data-provider]")].map((el) =>
      el.getAttribute("data-provider"),
    );
    expect(primary).toEqual([
      "huggingface",
      "github",
      "civitai",
      "gitlab",
      "orcid",
      "bluesky",
      "discord",
    ]);
    expect(primary.indexOf("bluesky")).toBeLessThan(primary.indexOf("discord"));

    const standard = [...doc.querySelectorAll('[data-oauth-group="standard"] [data-provider]')].map((el) =>
      el.getAttribute("data-provider"),
    );
    expect(standard).toEqual([
      "apple",
      "slack",
      "microsoft",
      "kaggle",
      "google",
      "linkedin",
    ]);

    // AI Desktop Apps & CLIs are completely decoupled from /login/.
    expect(doc.querySelector('[data-oauth-group="ai-apps"]')).toBeNull();
    expect(doc.getElementById("mcp-app-panel")).toBeNull();
    expect(doc.querySelector('[data-provider="claude"]')).toBeNull();
    expect(doc.querySelector('[data-provider="chatgpt"]')).toBeNull();
    expect(doc.querySelector('[data-provider="x"]')).toBeNull();
    expect(doc.querySelectorAll('[data-oauth-group="primary"] .oauth-logo')).toHaveLength(7);
    expect(doc.querySelectorAll('[data-oauth-group="standard"] .oauth-logo')).toHaveLength(6);

    const mcpCallout = doc.querySelector("[data-login-mcp-callout]");
    expect(mcpCallout).not.toBeNull();
    expect(mcpCallout?.querySelector('a[href="/connect/"]')).not.toBeNull();
    expect(mcpCallout?.querySelector('a[href="/account/#ai-apps"]')).not.toBeNull();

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

  it("ships zero Zod runtime or eval probe in /account/, /login/, and /oauth/authorize/ client module chunks", async () => {
    const authzDoc = parse(readDist("oauth/authorize/index.html"));
    expect(authzDoc.querySelector("[data-oauth-authorize-page]")).not.toBeNull();
    expect(authzDoc.querySelector("[data-authz-approve]")).not.toBeNull();
    expect(authzDoc.querySelector("[data-authz-deny]")).not.toBeNull();
    document.documentElement.innerHTML = authzDoc.documentElement.innerHTML;
    document.documentElement.setAttribute("lang", authzDoc.documentElement.getAttribute("lang") ?? "en");
    const authzAxe = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(authzAxe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

    for (const file of ["account/index.html", "login/index.html", "oauth/authorize/index.html"] as const) {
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
