// L8: the pure helpers behind the region pages. The organizer seat is open in
// today's data, so the filled case runs here on fixtures.
import type { Company, Person, Position } from "@cs/shared";
import { describe, expect, it } from "vitest";

import {
  applyHref,
  RAISE_HAND_EMAIL,
  raiseHandHref,
  takesApplications,
} from "../../../src/components/positions/positions";
import { REGIONS } from "../../../src/lib/regions/match";
import {
  andList,
  canvasCityHref,
  honoreesIn,
  inRegion,
  organizerFor,
  regionFilterHref,
  spread,
  summaryAfterLede,
} from "../../../src/lib/regions/page";

const seat = (over: Partial<Position> = {}): Position => ({
  id: "fluxon-ridge-connector",
  title: "Fluxon Ridge Connector",
  area: "region",
  region: "fluxon-ridge",
  summary: "Gather the founders of Colorado Springs and the Pikes Peak region.",
  what_you_do: ["Host founder meetups in the region."],
  status: "open",
  ...over,
});

const person: Person = {
  id: "ada-founder",
  name: "Ada Founder",
  title: "Fluxon Ridge Connector",
  group: "community",
  bio: "Ada builds a company in Colorado Springs.",
  links: [],
};

describe("organizerFor", () => {
  it("returns an open seat with no holder", () => {
    const got = organizerFor("fluxon-ridge", [seat()], [person]);
    expect(got.position.id).toBe("fluxon-ridge-connector");
    expect(got.holder).toBeUndefined();
  });

  it("returns the person in a filled seat", () => {
    const filled = seat({ status: "filled", holder: "ada-founder" });
    expect(organizerFor("fluxon-ridge", [filled], [person]).holder?.name).toBe("Ada Founder");
  });

  it("ignores seats for other regions and other areas", () => {
    const others = [
      seat({ id: "photon-mountain-connector", region: "photon-mountain" }),
      { ...seat({ id: "slack-community-lead", area: "community" }), region: undefined },
    ];
    expect(() => organizerFor("fluxon-ridge", others, [])).toThrow(/needs one organizer seat for fluxon-ridge; found 0/);
  });

  it("refuses two seats for one region", () => {
    expect(() => organizerFor("fluxon-ridge", [seat(), seat({ id: "second" })], [])).toThrow(/found 2/);
  });

  it("refuses a filled seat whose holder is not in people.yaml", () => {
    const filled = seat({ status: "filled", holder: "nobody" });
    expect(() => organizerFor("fluxon-ridge", [filled], [person])).toThrow(/"nobody", who is not in people.yaml/);
  });
});

// The region seat uses L9's helpers (L15), so a region page and /get-involved/
// send people to the same place: the application form for a seat that takes
// applications (L19), and otherwise the same email.
describe("the call to action for a region seat", () => {
  it("links a seat that takes applications to the form, with the seat preselected", () => {
    const applying = seat({ apply: { open: true, courses: ["linkedin-microsoft-genai"] } });
    expect(takesApplications(applying)).toBe(true);
    expect(applyHref(applying)).toBe("/get-involved/apply/?role=fluxon-ridge-connector");
  });

  it("opens an email to info@ with the seat in the subject for any other open seat", () => {
    expect(takesApplications(seat())).toBe(false);
    expect(takesApplications(seat({ apply: { open: false, courses: ["linkedin-microsoft-genai"] } }))).toBe(false);
    const href = raiseHandHref(seat());
    expect(RAISE_HAND_EMAIL).toBe("info@coloradostartups.org");
    expect(href).toMatch(/^mailto:info@coloradostartups\.org\?subject=Raise%20my%20hand%3A%20Fluxon%20Ridge%20Connector&/);
    expect(decodeURIComponent(new URL(href).searchParams.get("subject") ?? "")).toBe("Raise my hand: Fluxon Ridge Connector");
  });

  it("never sends a filled seat to the form", () => {
    const filled = seat({ status: "filled", holder: "ada-founder", apply: { open: true, courses: ["linkedin-microsoft-genai"] } });
    expect(takesApplications(filled)).toBe(false);
  });
});

describe("andList", () => {
  it("joins in the house style, with no serial comma", () => {
    expect(andList([])).toBe("");
    expect(andList(["Colorado Springs"])).toBe("Colorado Springs");
    expect(andList(["Boulder", "Denver"])).toBe("Boulder and Denver");
    expect(andList(["Boulder", "Golden", "Arvada", "Denver"])).toBe("Boulder, Golden, Arvada and Denver");
  });
});

describe("inRegion and honoreesIn", () => {
  const company = (id: string, hq_city: string): Company => ({
    id,
    name: id,
    website: `https://${id}.example`,
    hq_city,
    sector: "Software",
    description: "A company.",
    sources: [`https://${id}.example/about`],
  });
  const companies = [
    company("a", "Boulder"),
    company("b", "Colorado Springs"),
    company("c", "Timnath"),
    company("d", "Bentonville, AR, with a Denver engineering team"),
    company("e", "Longmont"),
    company("f", "Durango"),
  ];

  it("keeps the companies headquartered in the region, in input order", () => {
    expect(honoreesIn("photon-mountain", companies).map((c) => c.id)).toEqual(["a", "e"]);
    expect(honoreesIn("fluxon-ridge", companies).map((c) => c.id)).toEqual(["b"]);
    expect(honoreesIn("plasma-prairie", companies).map((c) => c.id)).toEqual(["c"]);
  });

  it("filters resources by their city, leaving statewide and online out", () => {
    const cards = [{ city: "Denver" }, { city: "statewide" }, { city: "online" }, { city: "Golden" }];
    expect(inRegion("photon-mountain", cards, (c) => c.city, REGIONS)).toEqual([{ city: "Denver" }, { city: "Golden" }]);
  });
});

describe("canvasCityHref", () => {
  it("links the directory filtered to one city, the way L3 reads ?city=", () => {
    expect(canvasCityHref("Fort Collins")).toBe("/ecosystem-canvas/?city=Fort%20Collins");
    expect(new URLSearchParams(canvasCityHref("Fort Collins").split("?")[1]).get("city")).toBe("Fort Collins");
    expect(canvasCityHref("statewide")).toBe("/ecosystem-canvas/?city=statewide");
  });
});

// A region page shows six resources and six honorees, spread across groups.
describe("spread", () => {
  const items = ["a1", "a2", "a3", "b1", "c1", "c2"];
  const group = (x: string) => x[0]!;

  it("takes one per group in turn, then a second each, up to n", () => {
    expect(spread(items, group, 4)).toEqual(["a1", "b1", "c1", "a2"]);
    expect(spread(items, group, 6)).toEqual(["a1", "b1", "c1", "a2", "c2", "a3"]);
  });

  it("puts groups in the given order, then any others in order of first appearance", () => {
    expect(spread(items, group, 3, ["c", "x"])).toEqual(["c1", "a1", "b1"]);
  });

  it("returns every item when there are fewer than n, and none from none", () => {
    expect(spread(["a1", "b1"], group, 6)).toEqual(["a1", "b1"]);
    expect(spread([], group, 6)).toEqual([]);
  });
});

describe("regionFilterHref", () => {
  it("opens the directory or the Leaderboard filtered to one region", () => {
    expect(regionFilterHref("/ecosystem-canvas/", "photon-mountain")).toBe("/ecosystem-canvas/?region=photon-mountain");
    expect(regionFilterHref("/leaderboard/", "fluxon-ridge")).toBe("/leaderboard/?region=fluxon-ridge");
  });
});

describe("summaryAfterLede", () => {
  it.each(REGIONS.map((r) => [r.id, r] as const))("%s: the summary less its first sentence, so a caption never repeats the lede", (_id, r) => {
    const rest = summaryAfterLede(r);
    expect(rest.length).toBeGreaterThan(0);
    expect(r.summary.replace(/\s+/g, " ")).toContain(rest.replace(/\s+/g, " "));
    expect(rest).not.toContain(r.summary.trim().split(/(?<=\.)\s/)[0]);
  });
});
