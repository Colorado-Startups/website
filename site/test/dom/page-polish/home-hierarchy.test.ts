import { WAYS_IN } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

// The home hero leads with Gameia's Join Colorado Startups Community quest
// (Board #13 Card C2; closes #464), keeping <h1> and .lede verbatim.

const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
const hero = home.querySelector("main .hero")!;

describe("home hero actions", () => {
  it("leads with the Join Colorado Startups Community quest button and Gameia NPC", () => {
    const cta = hero.querySelector<HTMLAnchorElement>(".hero__actions a.btn--gold[data-hero-quest-open]");
    expect(cta).not.toBeNull();
    expect(cta?.textContent?.trim()).toBe("Join Colorado Startups Community");
    expect(hero.querySelector('[data-character-npc="gameia"][data-npc-instance="home-hero"]')).not.toBeNull();
    expect(hero.querySelector("form[data-community-join-form]")).not.toBeNull();
  });

  it("removes the old Download Colympus, Founders Guild, Slack, and LinkedIn Hero links", () => {
    const links = [...hero.querySelectorAll(".hero__actions a")];
    expect(links).toHaveLength(1);
    expect(hero.querySelector(".hero__links")).toBeNull();
    expect(hero.querySelector('.hero__actions a[href="/colympus/"]')).toBeNull();
    expect(hero.querySelector(`.hero__actions a[href="${WAYS_IN.discourse}"]`)).toBeNull();
    expect(hero.querySelector(`.hero__actions a[href="${WAYS_IN["linkedin-group"]}"]`)).toBeNull();
  });
});

describe("home section titles", () => {
  it("names each section with an h2 its section points to", () => {
    for (const id of ["where", "explore", "ask"]) {
      expect(home.getElementById(id)?.tagName, id).toBe("H2");
      expect(home.querySelector(`section[aria-labelledby="${id}"]`), id).not.toBeNull();
    }
  });
});
