// Wave 0b contracts (decisions 43 to 45): agent kinds, open positions and
// regions. These read the real data files, so a bad seed fails here first.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { DwarfSchema, MoonshotProjectSchema, PositionSchema, REGION_IDS, RegionSchema } from "@cs/shared";

const DATA = new URL("../../../../data/", import.meta.url);
const read = (rel: string) => parse(readFileSync(new URL(rel, DATA), "utf8")) as unknown;

describe("keepers: dwarves and gnomes", () => {
  const keepers = (read("team/dwarves.yaml") as unknown[]).map((d) => DwarfSchema.parse(d));

  it("has at least one gnome and one dwarf", () => {
    const kinds = new Set(keepers.map((k) => k.kind));
    expect(kinds.has("gnome")).toBe(true);
    expect(kinds.has("dwarf")).toBe(true);
  });

  it("makes Resourcus the gnome", () => {
    expect(keepers.find((k) => k.id === "resourcus")?.kind).toBe("gnome");
  });

  it("points every portrait at its brand v3 picture", () => {
    for (const k of keepers) expect(k.portrait).toBe(`brand/${k.id}`);
  });

  it("refuses a keeper with no kind", () => {
    const { kind: _kind, ...noKind } = keepers[0]!;
    expect(DwarfSchema.safeParse(noKind).success).toBe(false);
  });
});

describe("open positions", () => {
  const positions = (read("team/positions.yaml") as unknown[]).map((p) => PositionSchema.parse(p));

  it("seeds the community captains, regional connectors and project roles", () => {
    const ids = positions.map((p) => p.id);
    for (const id of [
      "slack-community-lead",
      "linkedin-network-captain",
      "community-organizer",
      "photon-mountain-connector",
      "fluxon-ridge-connector",
      "plasma-prairie-connector",
    ]) {
      expect(ids).toContain(id);
    }
  });

  it("gives every region one connector and two to three city leads", () => {
    for (const region of REGION_IDS) {
      expect(positions.filter((p) => p.area === "region" && p.region === region)).toHaveLength(1);
      const hosts = positions.filter((p) => p.area === "city" && p.region === region);
      expect(hosts.length, region).toBeGreaterThanOrEqual(2);
      expect(hosts.length, region).toBeLessThanOrEqual(3);
    }
  });

  const open = {
    id: "x",
    title: "Test seat",
    area: "community",
    summary: "A seat used only by this test.",
    what_you_do: ["Test things."],
    status: "open",
  };

  it("accepts an open position with no holder", () => {
    expect(PositionSchema.safeParse(open).success).toBe(true);
  });

  it("refuses an open position that names a holder", () => {
    expect(PositionSchema.safeParse({ ...open, holder: "someone" }).success).toBe(false);
  });

  it("refuses a filled position with no holder", () => {
    expect(PositionSchema.safeParse({ ...open, status: "filled" }).success).toBe(false);
  });

  it("refuses a region position with no region", () => {
    expect(PositionSchema.safeParse({ ...open, area: "region" }).success).toBe(false);
  });
});

describe("regions", () => {
  const files = readdirSync(new URL("regions/", DATA)).filter((f) => f.endsWith(".yaml"));
  const regions = files.map((f) => RegionSchema.parse(read(`regions/${f}`)));

  it("has one file per region id, named by id", () => {
    expect(regions.map((r) => r.id).sort()).toEqual([...REGION_IDS].sort());
    for (const f of files) expect(regions.some((r) => `${r.id}.yaml` === f)).toBe(true);
  });

  it("never lists a city in two regions", () => {
    const seen = new Map<string, string>();
    for (const r of regions) {
      for (const city of [...r.cities, ...r.nearby]) {
        expect(seen.get(city), `${city} is in ${seen.get(city)} and ${r.id}`).toBeUndefined();
        seen.set(city, r.id);
      }
    }
  });

  it("describes Plasma Prairie on the shortgrass prairie without the retired Fusion Canyon note", () => {
    const pp = regions.find((r) => r.id === "plasma-prairie");
    expect(pp?.summary).toMatch(/shortgrass prairie/i);
    expect(pp?.note).toBeUndefined();
  });

  it("maps every region to its unique joint OSS moonshot project", () => {
    const expectedSlugs = {
      "photon-mountain": "photonic-computer",
      "neuron-basin": "neural-halo",
      "plasma-prairie": "fusion-reactor",
      "therma-mesa": "geothermal-reactor",
      "zeolite-plateau": "water-harvester",
      "fluxon-ridge": "satellite-sling",
      "graviton-upland": "antigravity-craft",
    };
    const byId = Object.fromEntries(regions.map((r) => [r.id, r.project]));
    expect(Object.fromEntries(REGION_IDS.map((id) => [id, byId[id]?.slug]))).toEqual(expectedSlugs);
    expect(new Set(regions.map((r) => r.project.slug)).size).toBe(REGION_IDS.length);
    expect(new Set(regions.map((r) => r.project.repo)).size).toBe(REGION_IDS.length);
    expect(new Set(regions.map((r) => r.project.board_number)).size).toBe(REGION_IDS.length);
    for (const r of regions) {
      expect(r.project.repo).toBe(`Colorado-Startups/${r.project.slug}`);
      expect(r.project.discussions_url).toBe(`https://github.com/${r.project.repo}/discussions`);
      expect(r.project.board_number).toBeGreaterThan(0);
    }
    expect(
      MoonshotProjectSchema.safeParse({
        slug: "Bad Slug",
        name: "Bad",
        summary: "Invalid slug test.",
        repo: "OtherOrg/bad",
        board_number: 0,
        discussions_url: "not-a-url",
      }).success,
    ).toBe(false);
  });
});
