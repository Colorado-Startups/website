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

  it("renders all 7 accessible tabs and panels on /account/ with private shell hidden by default", async () => {
    const doc = parse(readDist("account/index.html"));
    const shell = doc.querySelector("[data-account-shell]");
    const guest = doc.querySelector("[data-account-guest]");
    expect(shell?.hasAttribute("hidden")).toBe(true);
    expect(guest?.hasAttribute("hidden")).toBe(false);

    const tabs = [...doc.querySelectorAll('[role="tab"]')];
    const panels = [...doc.querySelectorAll('[role="tabpanel"]')];
    expect(tabs).toHaveLength(7);
    expect(panels).toHaveLength(7);
    expect(tabs.map((t) => t.getAttribute("data-tab"))).toEqual([
      "settings",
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

    // Native modal confirmation dialog has no redundant role/aria-modal.
    const dlg = doc.getElementById("delete-account-dialog");
    expect(dlg?.tagName).toBe("DIALOG");
    expect(dlg?.hasAttribute("role")).toBe(false);
    expect(dlg?.hasAttribute("aria-modal")).toBe(false);

    // Header includes Log in control and Join CTA (/community/ fallback).
    expect(doc.querySelector("header [data-account-link]")?.getAttribute("href")).toBe("/login/");
    expect(doc.querySelector("header a.cta")?.getAttribute("href")).toBe("/community/");
    expect(doc.querySelector("header a.cta")?.textContent?.trim()).toBe("Join");

    document.documentElement.innerHTML = doc.documentElement.innerHTML;
    document.documentElement.setAttribute("lang", doc.documentElement.getAttribute("lang") ?? "en");
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("renders accessible password, magic link, reset, and signup forms on /login/", async () => {
    const doc = parse(readDist("login/index.html"));
    expect(doc.querySelector('form[data-form="password"] input[autocomplete="current-password"]')).not.toBeNull();
    expect(doc.querySelector('form[data-form="signup"] input[autocomplete="new-password"]')).not.toBeNull();
    expect(doc.querySelector('form[data-form="magic"] input[type="email"]')).not.toBeNull();
    expect(doc.querySelector('form[data-form="reset"] input[type="email"]')).not.toBeNull();

    document.documentElement.innerHTML = doc.documentElement.innerHTML;
    document.documentElement.setAttribute("lang", doc.documentElement.getAttribute("lang") ?? "en");
    const results = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
