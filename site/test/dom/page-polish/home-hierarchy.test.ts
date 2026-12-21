import { WAYS_IN } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

// The home hero leads with one gold action, Download Colympus (/colympus/),
// with compact quiet links for Founders Guild, Join the Slack, and Join the
// LinkedIn Group alongside it (Board #13 Card #1).

const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
const hero = home.querySelector("main .hero")!;

describe("home hero actions", () => {
  it("has one gold button, Download Colympus", () => {
    const gold = [...hero.querySelectorAll(".btn--gold")];
    expect(gold).toHaveLength(1);
    expect(gold[0]!.getAttribute("href")).toBe("/colympus/");
    expect(gold[0]!.textContent?.trim()).toBe("Download Colympus");
  });

  it("shows Founders Guild, Join the Slack, and Join the LinkedIn Group as compact quiet links", () => {
    const quiet = [...hero.querySelectorAll(".btn--quiet")];
    expect(quiet.map((a) => a.getAttribute("href"))).toEqual([
      WAYS_IN.discourse,
      WAYS_IN.slack,
      WAYS_IN["linkedin-group"],
    ]);
  });
});

describe("home section titles", () => {
  it("names each section with an h2 its section points to", () => {
    for (const id of ["where", "founder-levels", "explore", "ask"]) {
      expect(home.getElementById(id)?.tagName, id).toBe("H2");
      expect(home.querySelector(`section[aria-labelledby="${id}"]`), id).not.toBeNull();
    }
  });
});
