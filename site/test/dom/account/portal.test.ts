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

  it("renders all 9 accessible tabs and panels on /account/ with private shell hidden by default", async () => {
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

    // Discloses Hero Agents in the Quests tab.
    expect(doc.getElementById("panel-quests")?.textContent).toContain("are Hero Agents");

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

    // Connected AI Apps panel renders all 20 AI apps open-source first.
    const aiAppsPanel = doc.getElementById("panel-ai-apps");
    expect(aiAppsPanel).not.toBeNull();
    const aiAppCards = [...aiAppsPanel!.querySelectorAll("[data-ai-app-card]")];
    expect(aiAppCards).toHaveLength(20);
    expect(aiAppCards.slice(0, 10).every((c) => c.getAttribute("data-ai-app-group") === "open")).toBe(true);
    expect(aiAppCards.slice(10).every((c) => c.getAttribute("data-ai-app-group") === "desktop")).toBe(true);
    expect(aiAppsPanel?.querySelector('[data-ai-app-pair="hermes"]')).not.toBeNull();
    expect(aiAppsPanel?.querySelector('[data-ai-app-pair="windsurf"]')).not.toBeNull();
    expect(aiAppsPanel?.querySelector("#ai-app-revoke-all-dialog [data-ai-revoke-all-cancel]")?.hasAttribute("autofocus")).toBe(true);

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

  it("renders featured, AI desktop app (MCP), AI community logins, and email forms on /login/", async () => {
    const doc = parse(readDist("login/index.html"));

    // 3 featured providers in order: Hugging Face, Apple, GitHub.
    const featured = [...doc.querySelectorAll('[data-oauth-group="featured"] [data-provider]')].map((el) =>
      el.getAttribute("data-provider"),
    );
    expect(featured).toEqual(["huggingface", "apple", "github"]);

    // All 20 AI desktop apps from data/ai-clients.yaml render inside the AI Desktop Apps section.
    const aiAppGroup = doc.querySelector('[data-oauth-group="ai-apps"]');
    expect(aiAppGroup).not.toBeNull();
    const aiTiles = [...aiAppGroup!.querySelectorAll(".oauth-tile")];
    expect(aiTiles).toHaveLength(20);
    expect(aiAppGroup!.querySelector('[data-mcp-app-btn="hermes"]')).not.toBeNull();
    expect(aiAppGroup!.querySelector('[data-ai-client="zed"]')).not.toBeNull();
    expect(aiAppGroup!.querySelector('[data-ai-client="claude"]')).not.toBeNull();
    expect(aiAppGroup!.querySelector('[data-ai-client="openai"]')).not.toBeNull();
    expect(aiAppGroup!.querySelector('[data-ai-client="antigravity"]')).not.toBeNull();
    expect(aiAppGroup!.querySelector('[data-ai-client="m365-copilot"]')).not.toBeNull();
    expect(aiAppGroup!.querySelector('[data-ai-client="grok"]')).not.toBeNull();
    expect(aiAppGroup!.querySelector('[data-ai-client="github-copilot"]')).not.toBeNull();

    // AI communities include CivitAI.
    const communities = [...doc.querySelectorAll('[data-oauth-group="communities"] [data-provider]')].map((el) =>
      el.getAttribute("data-provider"),
    );
    expect(communities).toContain("civitai");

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
});
