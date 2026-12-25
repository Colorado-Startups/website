import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { brandArt } from "../../../src/components/art/art-assets";
import { TEAM_SCENES, TEAM_SCENES_DISCLOSURE } from "../../../src/lib/colympus/team-scenes";
import { readDist, SITE_DIR } from "../pages";
import { axeViolations } from "./axe";

const PUBLIC_DIR = path.join(SITE_DIR, "public");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const BANNED_FRANCHISE_TERMS = /\b(?:silicon valley|hbo|pied piper|world of warcraft|zelda|lord of the rings|valdrakken|ironforge|moria)\b/i;

describe("/team/ #team-scenes parody gallery", () => {
  const source = readDist("team/index.html");
  const page = new DOMParser().parseFromString(source, "text/html");
  const section = page.querySelector("#team-scenes");

  it("mounts #team-scenes between #keepers and #community-team", () => {
    expect(section).not.toBeNull();
    const order = [...page.querySelectorAll("main > section[id]")].map((s) => s.id);
    expect(order.indexOf("team-scenes")).toBe(order.indexOf("keepers") + 1);
    expect(order.indexOf("team-scenes")).toBe(order.indexOf("community-team") - 1);
  });

  it("renders all 6 versioned scene tableaux with 800w/1200w WebP assets, lazy loading, alt text, captions, and cast anchors", () => {
    expect(TEAM_SCENES.length).toBeGreaterThanOrEqual(6);
    const cards = [...section!.querySelectorAll<HTMLElement>("[data-team-scene]")];
    expect(cards.map((c) => c.dataset.teamScene)).toEqual(TEAM_SCENES.map((s) => s.slug));

    for (const [index, scene] of TEAM_SCENES.entries()) {
      const card = cards[index]!;
      const img = card.querySelector<HTMLImageElement>("img");
      expect(img, scene.slug).not.toBeNull();
      expect(img!.getAttribute("loading"), scene.slug).toBe("lazy");
      expect(img!.getAttribute("decoding"), scene.slug).toBe("async");

      const art = brandArt(scene.artKey)!;
      expect(art, scene.artKey).toBeDefined();
      expect(img!.getAttribute("src"), scene.slug).toBe(art.src);
      expect(img!.getAttribute("srcset"), scene.slug).toBe(art.srcset);
      expect(art.src, scene.slug).toMatch(/^\/art\/brand\/scene-[a-z0-9-]+-1200\.webp\?v=[0-9a-f]{8}$/);
      expect(art.srcset, scene.slug).toContain("800w");
      expect(art.srcset, scene.slug).toContain("1200w");
      for (const entry of art.srcset.split(", ")) {
        const relPath = entry.split(" ")[0]!.split("?")[0]!.replace(/^\//, "");
        expect(existsSync(path.join(PUBLIC_DIR, relPath)), relPath).toBe(true);
      }

      const alt = img!.getAttribute("alt") ?? "";
      expect(alt.length, scene.slug).toBeGreaterThan(20);
      expect(alt, scene.slug).toMatch(/AI-generated/i);
      expect(text(card.querySelector("h3")), scene.slug).toBe(scene.title);
      expect(text(card.querySelector(".team-scenes__caption")), scene.slug).toBe(scene.caption);

      for (const member of scene.cast) {
        const link = card.querySelector(`a[href="#teammate-${member.slug}"]`);
        expect(link, `${scene.slug} -> ${member.slug}`).not.toBeNull();
        expect(text(link)).toBe(member.name);
      }
    }
  });

  it("renders a native modal <dialog closedby='any'> lightbox with Prev/Next/Close controls and visible AI disclosure", () => {
    const dialog = section!.querySelector<HTMLDialogElement>("dialog#team-scenes-lightbox");
    expect(dialog).not.toBeNull();
    expect(dialog!.getAttribute("closedby")).toBe("any");
    expect(dialog!.hasAttribute("role")).toBe(false);
    expect(dialog!.hasAttribute("aria-modal")).toBe(false);
    expect(dialog!.getAttribute("aria-labelledby")).toBe("team-scenes-lightbox-title");

    expect(dialog!.querySelector("button[data-lightbox-prev]")).not.toBeNull();
    expect(dialog!.querySelector("button[data-lightbox-next]")).not.toBeNull();
    expect(dialog!.querySelector("button[data-lightbox-close]")).not.toBeNull();

    const lbImg = dialog!.querySelector<HTMLImageElement>("img[data-lightbox-img]");
    expect(lbImg).not.toBeNull();
    expect(lbImg!.getAttribute("loading")).toBe("lazy");
    expect(lbImg!.getAttribute("decoding")).toBe("async");

    const galleryDisclosure = section!.querySelector(".team-scenes__disclosure[data-disclosure]");
    expect(text(galleryDisclosure)).toBe(TEAM_SCENES_DISCLOSURE);
    expect(galleryDisclosure?.closest("[hidden], [aria-hidden='true'], .visually-hidden")).toBeNull();
    expect(text(dialog!.querySelector("[data-disclosure]"))).toBe(TEAM_SCENES_DISCLOSURE);
  });

  it("contains zero copyrighted TV show or franchise names", () => {
    expect(section!.innerHTML).not.toMatch(BANNED_FRANCHISE_TERMS);
  });

  it("passes axe structure and ARIA checks", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});
