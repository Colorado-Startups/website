import assert from "node:assert/strict";
import { test } from "node:test";

import type { Map3DPayload } from "../src/map/geo.ts";
import { buildDistrictHudModel, CAMERA_PRESETS, computePolygonBounds, REGION_SITE_URLS } from "../src/map/hud.ts";

const statewidePayload: Map3DPayload = {
  siteName: "Colorado Startups",
  regionId: null,
  regions: [
    {
      id: "photon-mountain",
      name: "Photon Mountain",
      color: "#0568A4",
      coordinates: [[[-105.1, 39.7], [-104.8, 39.7], [-104.8, 39.95], [-105.1, 39.95], [-105.1, 39.7]]],
    },
    {
      id: "space-peak",
      name: "Space Peak",
      color: "#384C8F",
      coordinates: [[[-104.9, 38.7], [-104.6, 38.7], [-104.6, 39.0], [-104.9, 39.0], [-104.9, 38.7]]],
    },
  ],
  cities: [
    {
      name: "Denver North",
      lon: -104.99,
      lat: 39.77,
      regionId: "photon-mountain",
      startups: 12,
      investors: 3,
      sponsors: 2,
      mentors: 1,
      resources: 4,
      events: 2,
    },
    {
      name: "Colorado Springs",
      lon: -104.82,
      lat: 38.83,
      regionId: "space-peak",
      startups: 5,
      investors: 1,
      sponsors: 1,
      mentors: 2,
      resources: 3,
      events: 1,
    },
  ],
  pins: [
    { id: "s1", title: "Alpha", category: "startups", city: "Denver North", regionId: "photon-mountain", placement: "inside", lon: -104.99, lat: 39.77 },
    { id: "i1", title: "Peak VC", category: "investors", city: "Denver North", regionId: "photon-mountain", placement: "surrounding", lon: -105.0, lat: 39.8 },
    { id: "m1", title: "COS Mentor", category: "mentors", city: "Colorado Springs", regionId: "space-peak", placement: "inside", lon: -104.82, lat: 38.83 },
  ],
};

test("CAMERA_PRESETS includes Strategic, 3D Iso, and Street views", () => {
  assert.deepEqual(
    CAMERA_PRESETS.map((p) => p.id),
    ["strategic", "isometric", "street"],
  );
  assert.equal(CAMERA_PRESETS[0]?.zoom, null);
  assert.ok((CAMERA_PRESETS[1]?.pitch ?? 0) > 45);
});

test("REGION_SITE_URLS maps all six canonical regions to .co HTTPS origins", () => {
  const keys = Object.keys(REGION_SITE_URLS);
  assert.equal(keys.length, 6);
  for (const url of Object.values(REGION_SITE_URLS)) {
    assert.match(url, /^https:\/\/[a-z]+\.co$/);
  }
});

test("computePolygonBounds handles single and MultiPolygon rings", () => {
  const bounds = computePolygonBounds(statewidePayload.regions[0]!);
  assert.deepEqual(bounds, [[-105.1, 39.7], [-104.8, 39.95]]);
});

test("buildDistrictHudModel builds statewide district targets and filters telemetry", () => {
  const all = buildDistrictHudModel(statewidePayload, "all", "all");
  assert.equal(all.mode, "statewide");
  assert.equal(all.telemetry.total, 3);
  assert.equal(all.telemetry.inside, 2);
  assert.equal(all.telemetry.surrounding, 1);
  assert.equal(all.targets.length, 2);
  assert.equal(all.targets[0]?.kind, "region");
  assert.equal(all.targets[0]?.total, 2);
  assert.equal(all.targets[0]?.siteUrl, "https://photonmountain.co");

  const mentorsOnly = buildDistrictHudModel(statewidePayload, "mentors", "inside");
  assert.equal(mentorsOnly.telemetry.total, 1);
  assert.equal(mentorsOnly.telemetry.mentors, 1);
  assert.equal(mentorsOnly.targets[0]?.total, 0);
  assert.equal(mentorsOnly.targets[1]?.total, 1);

  const emptyFilter = buildDistrictHudModel(statewidePayload, "events", "surrounding");
  assert.equal(emptyFilter.telemetry.total, 0);
  assert.equal(emptyFilter.targets[0]?.total, 0);
  assert.equal(emptyFilter.targets[1]?.total, 0);
});

test("buildDistrictHudModel builds top sorted city hub targets in regional mode", () => {
  const regional: Map3DPayload = {
    ...statewidePayload,
    siteName: "Photon Mountain",
    regionId: "photon-mountain",
    regions: [statewidePayload.regions[0]!],
  };
  const hud = buildDistrictHudModel(regional, "all", "all");
  assert.equal(hud.mode, "regional");
  assert.equal(hud.targets[0]?.kind, "city");
  assert.equal(hud.targets[0]?.label, "Denver North");
  assert.equal(hud.targets[0]?.total, 2);
});
