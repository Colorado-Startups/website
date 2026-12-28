// L38: the volunteer kit's copy in data/positions/ agrees with the site's own
// seat contract. data/team/positions.yaml (L9) and REQUIRED_COURSES in
// packages/shared/src/apply.ts (L19) stay the source for /get-involved/ and
// the form; this lane never edits them. A mismatch fails here, and the lane
// reports it as a QUESTION to the orchestrator instead of editing the other
// file. The comparison is one function, run first on a known-good and a
// known-bad sample, then on the real files.
import { readFileSync } from "node:fs";

import { PositionSchema, REQUIRED_COURSES, type Position } from "@cs/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { takesApplications } from "../../../src/components/positions/positions";
import { regionForCity, REGIONS } from "../../../src/lib/regions/match";
import { hasLayout, layoutRefs, SEAT_LAYOUTS } from "../../../src/lib/seats/layouts";
import { loadCommon, loadFacts, loadGeo, loadSeats, type Seat } from "../../../src/lib/seats/load";
import { loadAllSeats } from "../../../src/lib/seats/role-guides";

type Required = Readonly<Record<string, readonly string[]>>;

/** What disagrees between the kit's seats and the site's; empty when they agree. */
function contractProblems(
  kitSeats: readonly Pick<Seat, "id" | "title" | "extra_courses">[],
  coreCourses: readonly string[],
  positions: readonly Position[],
  required: Required,
): string[] {
  const problems: string[] = [];
  const siteIds = new Set(positions.filter((p) => p.apply !== undefined).map((p) => p.id));
  const stray = kitSeats.map((s) => s.id).filter((id) => !siteIds.has(id));
  if (stray.length > 0) {
    problems.push(`seat ids: data/positions/ has [${stray.join(", ")}] outside positions.yaml's apply seats`);
  }
  for (const seat of kitSeats) {
    const position = positions.find((p) => p.id === seat.id);
    if (position && position.title !== seat.title) problems.push(`${seat.id}: title "${seat.title}" here, "${position.title}" in positions.yaml`);
    const courses = [...coreCourses, ...seat.extra_courses];
    const want = required[seat.id];
    if (!want) problems.push(`${seat.id}: no REQUIRED_COURSES entry`);
    else if (JSON.stringify(courses) !== JSON.stringify([...want])) {
      problems.push(`${seat.id}: courses [${courses.join(", ")}] here, REQUIRED_COURSES says [${want.join(", ")}]`);
    }
  }
  return problems;
}

const positions = (parse(readFileSync(new URL("../../../../data/team/positions.yaml", import.meta.url), "utf8")) as unknown[]).map((p) =>
  PositionSchema.parse(p),
);
const seats = loadSeats();
const common = loadCommon();

const position = (over: Partial<Position>): Position =>
  PositionSchema.parse({
    id: "a-seat",
    title: "A Seat",
    area: "community",
    summary: "A seeded seat.",
    what_you_do: ["Welcome people."],
    status: "open",
    apply: { open: true, courses: ["linkedin-microsoft-genai"] },
    ...over,
  });

describe("contractProblems (self-test)", () => {
  const good = { id: "a-seat", title: "A Seat", extra_courses: ["huggingface-mcp-unit-1" as const] };
  const required = { "a-seat": ["linkedin-microsoft-genai", "huggingface-mcp-unit-1"] };

  it("passes a kit that agrees with the site (known clean)", () => {
    expect(contractProblems([good], ["linkedin-microsoft-genai"], [position({})], required)).toEqual([]);
  });

  it("flags a seat id, a title and a course list that disagree (known bad)", () => {
    const bad = { ...good, id: "a-seat", title: "A Renamed Seat", extra_courses: [] };
    const problems = contractProblems([bad, { ...good, id: "stray-seat" }], ["linkedin-microsoft-genai"], [position({})], required);
    expect(problems.some((p) => p.startsWith("seat ids:"))).toBe(true);
    expect(problems).toContain('a-seat: title "A Renamed Seat" here, "A Seat" in positions.yaml');
    expect(problems.some((p) => p.startsWith("a-seat: courses"))).toBe(true);
    expect(problems).toContain("stray-seat: no REQUIRED_COURSES entry");
  });
});

describe("data/positions/ against positions.yaml and REQUIRED_COURSES", () => {
  it("names the eight seats, the same titles and the same courses", () => {
    expect(contractProblems(seats, common.core_courses, positions, REQUIRED_COURSES)).toEqual([]);
    expect(seats.map((s) => s.id).sort()).toEqual([
      "fluxon-ridge-connector",
      "graviton-upland-connector",
      "neuron-basin-connector",
      "photon-mountain-connector",
      "plasma-prairie-connector",
      "slack-community-lead",
      "therma-mesa-connector",
      "zeolite-plateau-connector",
    ]);
  });

  it("matches only seats that take applications today, so every seat page has a form to send people to", () => {
    for (const seat of seats) expect(takesApplications(positions.find((p) => p.id === seat.id)!), seat.id).toBe(true);
  });
});

describe("the layouts and the synced data", () => {
  const facts = loadFacts();

  it("gives every seat a layout, and nothing else", () => {
    const allSeats = loadAllSeats(positions);
    expect(allSeats).toHaveLength(33);
    expect(Object.keys(SEAT_LAYOUTS).sort()).toEqual(allSeats.map((s) => s.id).sort());
    for (const seat of allSeats) expect(hasLayout(seat.id)).toBe(true);
  });

  it("cites only facts in facts.yaml, so no layout can show a gated or S-marked figure", () => {
    for (const [id, layout] of Object.entries(SEAT_LAYOUTS)) {
      for (const ref of layoutRefs(layout).filter((r) => r !== "courses")) expect(facts, `${id} cites ${ref}`).toHaveProperty(ref);
    }
  });

  it("parses the map data, with each outpost's cities on it", () => {
    const geo = loadGeo();
    for (const region of [
      "photon-mountain",
      "plasma-prairie",
      "fluxon-ridge",
      "neuron-basin",
      "graviton-upland",
      "therma-mesa",
      "zeolite-plateau",
    ]) {
      expect(geo.cities.filter((c) => c.region === region && c.core).length, region).toBeGreaterThan(0);
    }
  });

  // data/regions/ is the source for which cities are core (decision 45, #180).
  // The kit's geo.yaml predates the 2026-12-09 six-region re-cut and is frozen,
  // so it covers only the three regions with connector seats in the kit; the
  // core-city check scopes to those regions, and the region re-cut is reported
  // to the orchestrator as a kit regeneration question.
  const kitRegions = REGIONS.filter((r) => seats.some((seat) => seat.region === r.name));

  it("marks exactly data/regions' core cities as core on the seat maps, each in its own region", () => {
    const geo = loadGeo();
    const core = geo.cities.filter((c) => c.core).map((c) => `${c.name}:${c.region}`);
    expect(core.sort()).toEqual(kitRegions.flatMap((r) => r.cities.map((city) => `${city}:${r.id}`)).sort());
  });

  it("puts every core map city in the region data/regions/ gives it", () => {
    // Nearby-city assignments in the frozen kit predate the re-cut (Castle Rock
    // moved from Photon Mountain to Graviton Upland), so only the core cities a
    // seat page highlights are checked against today's data/regions/.
    for (const c of loadGeo().cities.filter((c) => c.core)) expect(regionForCity(c.name), c.name).toBe(c.region);
  });

  it("names only core cities as the statewide map's hubs, one or more per kit region", () => {
    const hubs = loadGeo().cities.filter((c) => c.hub);
    for (const c of hubs) expect(c.core, c.name).toBe(true);
    expect(new Set(hubs.map((c) => c.region)).size).toBe(kitRegions.length);
  });

  it("takes three steps from roles.json, and step 3 promises an interview only if it looks like a fit", () => {
    expect(common.steps).toHaveLength(3);
    expect(common.steps[2]!.body).toContain("If it looks like a fit, Paul sets up an interview");
  });
});
