import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

const html = readDist("index.html");
const home = new DOMParser().parseFromString(html, "text/html");
const hero = home.querySelector("main .hero")!;

describe("sunlit panoramic homepage hero", () => {
  it("renders the sunlit stage with backdrop, pause toggle, and golden wind arcs", () => {
    expect(hero.querySelector(".hero__stage")).not.toBeNull();
    const backdrop = hero.querySelector(".hero__backdrop");
    expect(backdrop).not.toBeNull();
    expect(backdrop?.hasAttribute("data-ambient-clip")).toBe(true);
    expect(backdrop?.getAttribute("aria-hidden")).toBeNull();
    const toggle = backdrop?.querySelector<HTMLButtonElement>("[data-ambient-clip-toggle]");
    expect(toggle?.getAttribute("type")).toBe("button");
    expect(toggle?.textContent?.trim()).toBe("Pause");
    const arcs = hero.querySelector(".hero__arcs");
    expect(arcs).not.toBeNull();
    expect(arcs?.getAttribute("aria-hidden")).toBe("true");
  });

  it("contains zero <img> tags so the Colorado map relief stays first", () => {
    expect(hero.querySelectorAll("img")).toHaveLength(0);
  });

  it("keeps data-region-clip off index.html and avoids autoplay", () => {
    expect(html).not.toContain("data-region-clip");
    const video = hero.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.getAttribute("preload")).toBe("none");
    expect(video?.hasAttribute("autoplay")).toBe(false);
    expect(video?.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps one primary gold CTA inside the left-aligned actions block", () => {
    const actions = hero.querySelector(".hero__actions");
    expect(actions).not.toBeNull();
    const gold = [...hero.querySelectorAll(".btn--gold")];
    expect(gold).toHaveLength(1);
    expect(actions?.contains(gold[0]!)).toBe(true);
    expect(gold[0]?.getAttribute("href")).toBe("/colympus/");
    expect(gold[0]?.textContent?.trim()).toBe("Download Colympus");
  });
});
