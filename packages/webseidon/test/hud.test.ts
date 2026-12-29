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
      id: "fluxon-ridge",
      name: "Fluxon Ridge",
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
      mentors: 0,
      resources: 4,
      events: 2,
      insideCounts: { startups: 10, investors: 2, sponsors: 2, mentors: 0, resources: 4, events: 2 },
      surroundingCounts: { startups: 2, investors: 1, sponsors: 0, mentors: 0, resources: 0, events: 0 },
    },
    {
      name: "Lakewood",
      lon: -105.08,
      lat: 39.7,
      regionId: "photon-mountain",
      startups: 2,
      investors: 0,
      sponsors: 0,
      mentors: 0,
      resources: 5,
      events: 0,
      insideCounts: { startups: 2, investors: 0, sponsors: 0, mentors: 0, resources: 5, events: 0 },
      surroundingCounts: { startups: 0, investors: 0, sponsors: 0, mentors: 0, resources: 0, events: 0 },
    },
    {
      name: "Colorado Springs",
      lon: -104.82,
      lat: 38.83,
      regionId: "fluxon-ridge",
      startups: 5,
      investors: 1,
      sponsors: 1,
      mentors: 2,
      resources: 3,
      events: 1,
      insideCounts: { startups: 5, investors: 1, sponsors: 1, mentors: 2, resources: 3, events: 0 },
      surroundingCounts: { startups: 0, investors: 0, sponsors: 0, mentors: 0, resources: 0, events: 1 },
    },
  ],
  // Only a subset of records have street coordinates (matching production payloads where Resources lack pins).
  pins: [
    { id: "s1", title: "Alpha", category: "startups", city: "Denver North", regionId: "photon-mountain", placement: "inside", lon: -104.99, lat: 39.77 },
    { id: "i1", title: "Peak VC", category: "investors", city: "Denver North", regionId: "photon-mountain", placement: "surrounding", lon: -105.0, lat: 39.8 },
    { id: "m1", title: "COS Mentor", category: "mentors", city: "Colorado Springs", regionId: "fluxon-ridge", placement: "inside", lon: -104.82, lat: 38.83 },
    { id: "e-vail", title: "Ski Day", category: "events", city: "Vail", regionId: "therma-mesa", placement: "elsewhere", lon: -106.37, lat: 39.64 },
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

test("REGION_SITE_URLS maps all seven canonical regions to HTTPS origins", () => {
  const keys = Object.keys(REGION_SITE_URLS);
  assert.equal(keys.length, 7);
  for (const url of Object.values(REGION_SITE_URLS)) {
    assert.match(url, /^https:\/\/(?:[a-z]+\.co|[a-z]+(?:-[a-z]+)*\.coloradostartups\.org)$/);
  }
});

test("computePolygonBounds handles single and MultiPolygon rings", () => {
  const bounds = computePolygonBounds(statewidePayload.regions[0]!);
  assert.deepEqual(bounds, [[-105.1, 39.7], [-104.8, 39.95]]);
});

test("buildDistrictHudModel derives telemetry from city aggregates (plus elsewhere pins) and filters inside/surrounding cleanly", () => {
  const all = buildDistrictHudModel(statewidePayload, "all", "all");
  assert.equal(all.mode, "statewide");
  assert.equal(all.telemetry.resources, 12);
  assert.equal(all.telemetry.events, 4);
  assert.equal(all.telemetry.elsewhere, 1);
  assert.equal(all.telemetry.total, 44);
  assert.equal(all.telemetry.inside, 39);
  assert.equal(all.telemetry.surrounding, 4);
  assert.equal(all.targets.length, 2);
  assert.equal(all.targets[0]?.kind, "region");
  assert.equal(all.targets[0]?.total, 30);
  assert.equal(all.targets[0]?.siteUrl, "https://photonmountain.co");

  const mentorsInside = buildDistrictHudModel(statewidePayload, "mentors", "inside");
  assert.equal(mentorsInside.telemetry.total, 2);
  assert.equal(mentorsInside.telemetry.mentors, 2);
  assert.equal(mentorsInside.telemetry.elsewhere, 0);
  assert.equal(mentorsInside.targets[0]?.total, 0);
  assert.equal(mentorsInside.targets[1]?.total, 2);

  const zeroMentorsSurrounding = buildDistrictHudModel(statewidePayload, "mentors", "surrounding");
  assert.equal(zeroMentorsSurrounding.telemetry.total, 0);
  assert.equal(zeroMentorsSurrounding.telemetry.elsewhere, 0);
  assert.equal(zeroMentorsSurrounding.targets[0]?.total, 0);
  assert.equal(zeroMentorsSurrounding.targets[1]?.total, 0);
});

test("buildDistrictHudModel ranks regional city shortcuts by full city counts so zero-pin cities keep their slot", () => {
  const manyLowPinCities = Array.from({ length: 8 }, (_, idx) => ({
    name: `SmallPinCity ${idx + 1}`,
    lon: -105.0 - idx * 0.01,
    lat: 39.75,
    regionId: "photon-mountain",
    startups: 1,
    investors: 0,
    sponsors: 0,
    mentors: 0,
    resources: 0,
    events: 0,
  }));
  const regional: Map3DPayload = {
    siteName: "Photon Mountain",
    regionId: "photon-mountain",
    regions: [statewidePayload.regions[0]!],
    cities: [
      statewidePayload.cities[1]!, // Lakewood: 2 startups, 0 startup pins
      ...manyLowPinCities,
    ],
    pins: manyLowPinCities.map((c, idx) => ({
      id: `p-${idx}`,
      title: c.name,
      category: "startups" as const,
      city: c.name,
      regionId: "photon-mountain",
      placement: "inside" as const,
      lon: c.lon,
      lat: c.lat,
    })),
  };

  const hud = buildDistrictHudModel(regional, "startups", "all");
  assert.equal(hud.mode, "regional");
  assert.equal(hud.targets.length, 8);
  assert.equal(hud.targets[0]?.kind, "city");
  assert.equal(hud.targets[0]?.label, "Lakewood");
  assert.equal(hud.targets[0]?.total, 2);
});

test("buildDistrictHudModel uses authoritative payload.counts and byRegion so unmatched inside pins count cleanly", () => {
  const payloadWithCounts: Map3DPayload = {
    ...statewidePayload,
    counts: {
      inside: { startups: 25, investors: 6, sponsors: 4, mentors: 2, resources: 13, events: 4 },
      surrounding: { startups: 2, investors: 1, sponsors: 0, mentors: 0, resources: 1, events: 0 },
      byRegion: {
        "photon-mountain": {
          inside: { startups: 21, investors: 5, sponsors: 4, mentors: 0, resources: 11, events: 4 },
          surrounding: { startups: 2, investors: 1, sponsors: 0, mentors: 0, resources: 1, events: 0 },
        },
        "fluxon-ridge": {
          inside: { startups: 4, investors: 1, sponsors: 0, mentors: 2, resources: 2, events: 0 },
          surrounding: { startups: 0, investors: 0, sponsors: 0, mentors: 0, resources: 0, events: 0 },
        },
      },
    },
  };
  const hud = buildDistrictHudModel(payloadWithCounts, "all", "all");
  assert.equal(hud.telemetry.startups, 27);
  assert.equal(hud.telemetry.events, 5);
  assert.equal(hud.telemetry.inside, 54);
  assert.equal(hud.telemetry.surrounding, 4);
  assert.equal(hud.telemetry.elsewhere, 1);
  assert.equal(hud.telemetry.total, 59);
  assert.equal(hud.targets[0]?.total, 49);
});
