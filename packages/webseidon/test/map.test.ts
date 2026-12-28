import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BASEMAP_ORDER,
  BASEMAP_STYLES,
  boundsFromCoords,
  buildBuildings3DLayerSpec,
  buildCityPillars,
  buildEcosystemArcs,
  buildOverviewPins,
  BUILDING_LAYER_ID,
  BUILDING_MIN_ZOOM,
  clampPillarHeight,
  COLORADO_CORRIDORS,
  COLORADO_PEAKS,
  dedupePopupFeatures,
  firstSymbolLayerId,
  LIGHT_PRESET_ORDER,
  LIGHT_PRESETS,
  pickPrimaryCityCenter,
  PILLAR_MAX_HEIGHT_M,
  PILLAR_MIN_HEIGHT_M,
  renderPopupHtml,
  renderPopupStackHtml,
  safeHref,
} from "../src/map/geo.ts";
import { buildMapPayload, projectSvgPoster, serializeMapPayload } from "../src/map/payload.ts";

describe("@cs/webseidon/map geo helpers", () => {
  it("computes bounding box and falls back to Colorado bounds when empty", () => {
    assert.deepEqual(
      boundsFromCoords([
        [-105.2, 40.0],
        [-104.8, 40.5],
      ]),
      [
        [-105.2, 40.0],
        [-104.8, 40.5],
      ],
    );
    assert.deepEqual(boundsFromCoords([]), [
      [-109.06, 36.99],
      [-102.04, 41.0],
    ]);
  });

  it("finds the first symbol layer id so 3D layers stay below map labels", () => {
    const id = firstSymbolLayerId([
      { id: "water", type: "fill" },
      { id: "road", type: "line" },
      { id: "place_city", type: "symbol" },
      { id: "poi", type: "symbol" },
    ]);
    assert.equal(id, "place_city");
    assert.equal(firstSymbolLayerId([{ id: "bg", type: "background" }]), undefined);
  });

  it("builds octagonal 3D city pillars clamped within valid extrusion heights", () => {
    assert.equal(clampPillarHeight(0), PILLAR_MIN_HEIGHT_M);
    assert.equal(clampPillarHeight(10_000), PILLAR_MAX_HEIGHT_M);

    const fc = buildCityPillars([
      {
        name: "Aurora",
        lon: -104.83,
        lat: 39.73,
        regionId: "neuron-basin",
        regionName: "Neuron Basin",
        color: "#067272",
        startups: 12,
        investors: 2,
        sponsors: 1,
        resources: 9,
        events: 4,
      },
    ]);

    assert.equal(fc.features.length, 1);
    const feat = fc.features[0]!;
    assert.equal(feat.geometry.type, "Polygon");
    assert.equal(feat.geometry.coordinates[0]!.length, 9);
    assert.equal(feat.properties.total, 28);
    assert.ok(feat.properties.height > PILLAR_MIN_HEIGHT_M);
  });

  it("filters overview pins by category and drops unsafe URLs", () => {
    assert.equal(safeHref("javascript:alert(1)"), null);
    assert.equal(safeHref("https://coloradostartups.org/startups/"), "https://coloradostartups.org/startups/");

    const fc = buildOverviewPins(
      [],
      [
        { id: "a", title: "Alpha", category: "startups", city: "Boulder", regionId: "photon-mountain", lon: -105.27, lat: 40.01, href: "javascript:alert(1)" },
        { id: "b", title: "Beta", category: "events", city: "Denver", regionId: "photon-mountain", lon: -104.99, lat: 39.74, href: "https://example.org" },
      ],
      "events",
    );

    assert.equal(fc.features.length, 1);
    assert.equal(fc.features[0]!.properties.id, "b");
    assert.equal(fc.features[0]!.properties.href, "https://example.org/");
  });

  it("escapes XSS payloads in popup HTML", () => {
    const html = renderPopupHtml({
      title: '<script>alert("x")</script>',
      city: "Aurora & Denver",
      category: "startups",
      href: "javascript:evil()",
    });
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;script&gt;"));
    assert.ok(!html.includes("javascript:"));
  });

  it("omits non-startup categories from city popups when startupOnly is set", () => {
    const cityItem = {
      title: "Boulder",
      city: "Boulder",
      regionName: "Photon Mountain",
      total: 32,
      startups: 32,
      investors: 0,
      sponsors: 0,
      resources: 0,
      events: 0,
    };
    const html = renderPopupHtml(cityItem, { startupOnly: true });
    assert.ok(html.includes("32</strong> startups"));
    assert.ok(!/invest|sponsor|mentor|resource|event/i.test(html));

    const singular = renderPopupHtml({ ...cityItem, total: 1, startups: 1 }, { startupOnly: true });
    assert.ok(singular.includes("1</strong> startup"));
    assert.ok(!singular.includes("startups"));

    const stacked = renderPopupStackHtml(
      [cityItem, { ...cityItem, title: "Denver", city: "Denver", total: 10, startups: 10 }],
      0,
      { startupOnly: true },
    );
    assert.ok(stacked.includes("32</strong> startups"));
    assert.ok(!/invest|sponsor|mentor|resource|event/i.test(stacked));
  });

  it("aggregates region city counts, projects SVG poster, and safely serializes JSON", () => {
    const payload = buildMapPayload(
      "Neuron Basin",
      "neuron-basin",
      [
        {
          id: "neuron-basin",
          properties: {
            id: "neuron-basin",
            name: "Neuron Basin",
            cityPoints: [{ name: "Aurora", lon: -104.83, lat: 39.73 }],
          },
          geometry: {
            type: "Polygon",
            coordinates: [[[-104.9, 39.65], [-104.7, 39.65], [-104.7, 39.8], [-104.9, 39.8], [-104.9, 39.65]]],
          },
        },
      ],
      {
        startups: [{ id: "1", name: "Bio</script>", hq_city: "Aurora", region: "neuron-basin" }],
        events: [{ id: "e1", title: "Lab", location: "1234 Colfax Ave, Aurora, CO 80045", region: "neuron-basin", lat: 39.74, lon: -104.84 }],
      },
    );

    assert.equal(payload.cities.length, 1);
    assert.equal(payload.cities[0]!.startups, 1);
    assert.equal(payload.cities[0]!.events, 1);
    assert.equal(payload.pins.length, 1);

    const poster = projectSvgPoster(payload.regions, payload.cities, payload.pins);
    assert.equal(poster.rings.length, 1);
    assert.equal(poster.cities[0]!.total, 2);
    assert.equal(poster.addressPins.length, 1);
    assert.equal(poster.addressPins[0]!.placement, "inside");

    const raw = serializeMapPayload(payload);
    assert.ok(!raw.includes("</script>"));
  });

  it("tracks surroundingCounts for surrounding city markers and consults cityLookup when region has no coords", () => {
    const fc = buildCityPillars(
      [
        {
          name: "Denver",
          lon: -105.0,
          lat: 39.75,
          regionId: "neuron-basin",
          startups: 3,
          investors: 0,
          sponsors: 0,
          resources: 0,
          events: 0,
          insideCounts: { startups: 2, investors: 0, sponsors: 0, resources: 0, events: 0 },
          surroundingCounts: { startups: 1, investors: 0, sponsors: 0, resources: 0, events: 0 },
        },
      ],
      "all",
      "#D4AF37",
      "surrounding",
    );
    assert.equal(fc.features.length, 1);
    assert.equal(fc.features[0]!.properties.total, 1);
  });

  it("indexes townPoints so coordinate-less surrounding records tally into surroundingCounts", () => {
    const payload = buildMapPayload(
      "Test Zone",
      "photon-mountain",
      [
        {
          id: "photon-mountain",
          properties: {
            id: "photon-mountain",
            name: "Photon Mountain",
            cities: ["Boulder"],
            nearby: ["Longmont"],
            cityPoints: [{ name: "Boulder", lon: -105.27, lat: 40.01 }],
            townPoints: [{ name: "Longmont", lon: -105.10, lat: 40.17 }],
          },
          geometry: {
            type: "Polygon",
            coordinates: [[[-105.30, 40.0], [-105.25, 40.0], [-105.25, 40.05], [-105.30, 40.05], [-105.30, 40.0]]],
          },
        },
      ],
      {
        startups: [{ id: "s1", name: "Longmont Co", hq_city: "Longmont", region: "photon-mountain" }],
      },
    );

    const longmont = payload.cities.find((c) => c.name === "Longmont");
    assert.ok(longmont, "expected Longmont townPoint to be indexed");
    assert.equal(longmont.startups, 1);
    assert.equal(longmont.surroundingCounts?.startups, 1);
    assert.equal(longmont.insideCounts?.startups, 0);

    const surroundingFc = buildCityPillars(payload.cities, "all", "#0568A4", "surrounding");
    assert.equal(surroundingFc.features.length, 1);
    assert.equal(surroundingFc.features[0]!.properties.city, "Longmont");
    assert.equal(surroundingFc.features[0]!.properties.total, 1);

    const aeroPayload = buildMapPayload(
      "Graviton Upland",
      "graviton-upland",
      [
        {
          id: "graviton-upland",
          properties: {
            id: "graviton-upland",
            name: "Graviton Upland",
            cities: ["Centennial"],
            nearby: ["Dove Valley", "Inverness"],
            cityPoints: [{ name: "Centennial", lon: -104.8635, lat: 39.5906 }],
            townPoints: [
              { name: "Dove Valley", lon: -104.8324, lat: 39.5749 },
              { name: "Inverness", lon: -104.8654, lat: 39.5758 },
            ],
          },
          geometry: {
            type: "Polygon",
            coordinates: [[[-105.05, 39.48], [-104.40, 39.48], [-104.40, 39.75], [-105.05, 39.75], [-105.05, 39.48]]],
          },
        },
      ],
      {
        startups: [
          { id: "c1", name: "Centennial Co", hq_city: "Centennial", region: "graviton-upland" },
          { id: "c2", name: "Inverness Co", hq_city: "Inverness", region: "graviton-upland" },
          { id: "c3", name: "Dove Valley Co", hq_city: "Dove Valley", region: "graviton-upland" },
        ],
        mentors: [
          { id: "m1", name: "Mentor Ctr", hq_city: "Centennial", region: "graviton-upland", lat: 39.591, lon: -104.863, address: "100 Main, Centennial, Colorado 80112" },
        ],
      },
    );
    assert.equal(aeroPayload.counts?.inside.mentors, 1);
    assert.equal(aeroPayload.pins.some((p) => p.id === "m1" && p.category === "mentors"), true);
    const poster = projectSvgPoster(aeroPayload.regions, aeroPayload.cities, aeroPayload.pins);
    const centennialPoster = poster.cities.find((c) => c.name === "Centennial");
    const visibleLabels = poster.cities.filter((c) => c.showLabel);
    assert.equal(centennialPoster?.showLabel, true);
    assert.ok(visibleLabels.length < 3, "colliding surrounding town labels should be omitted on the static SVG poster");
  });

  it("synthesizes a city entry when a split-metro city like Denver resolves inside neuron-basin", () => {
    const splitPayload = buildMapPayload(
      "Neuron Basin",
      "neuron-basin",
      [
        {
          id: "photon-mountain",
          properties: {
            id: "photon-mountain",
            name: "Photon Mountain",
            cities: ["Denver"],
            nearby: ["Northglenn"],
            cityPoints: [{ name: "Denver", lon: -105.0, lat: 39.75 }],
            townPoints: [{ name: "Northglenn", lon: -104.981, lat: 39.885 }],
          },
          geometry: {
            type: "Polygon",
            coordinates: [[[-105.3, 39.65], [-104.988, 39.65], [-104.988, 40.05], [-105.3, 40.05], [-105.3, 39.65]]],
          },
        },
        {
          id: "neuron-basin",
          properties: {
            id: "neuron-basin",
            name: "Neuron Basin",
            cities: ["Aurora"],
            cityPoints: [{ name: "Aurora", lon: -104.83, lat: 39.73 }],
          },
          geometry: {
            type: "Polygon",
            coordinates: [[[-104.987, 39.65], [-104.7, 39.65], [-104.7, 39.8], [-104.987, 39.8], [-104.987, 39.65]]],
          },
        },
      ],
      {
        startups: [
          { id: "gb-un", name: "Ungeocoded Denver", hq_city: "Denver", region: "neuron-basin" },
          { id: "gb-sur", name: "Surrounding Denver", hq_city: "Denver", region: "neuron-basin", lat: 39.71, lon: -104.69, address: "20000 E Colfax Ave, Denver, Colorado 80249" },
          { id: "gb-s1", name: "East Denver Bio", hq_city: "Denver", lat: 39.726, lon: -104.94, address: "1400 Jackson St, Denver, Colorado 80206" },
        ],
        investors: [
          { id: "wsa", name: "West Slope Angels", hq_city: "Grand Junction", region: "neuron-basin", lat: 39.7202, lon: -104.9533, address: "250 Filmore St #225, Denver, Colorado 80206" },
          { id: "chi", name: "Out Of State Office", hq_city: "Chicago", region: "neuron-basin", lat: 39.722, lon: -104.945 },
        ],
        resources: [
          { id: "gd-1", name: "Gizmo Dojo", city: "Northglenn", region: "neuron-basin" },
        ],
        mentors: [{ id: "gb-m1", name: "CBSA", hq_city: "Denver", region: "neuron-basin", lat: 39.7258, lon: -104.9834, address: "600 Grant St, Denver, Colorado 80203" }],
      },
    );
    const denverRow = splitPayload.cities.find((c) => c.name === "Denver" && c.regionId === "neuron-basin");
    assert.ok(denverRow, "expected Denver city entry synthesized for neuron-basin");
    assert.equal(denverRow.startups, 3);
    assert.equal(denverRow.investors, 1);
    assert.equal(denverRow.mentors, 1);
    assert.equal(denverRow.isCore, true, "inside record upgrades isCore to true even after surrounding record");
    assert.equal(denverRow.lon, -104.94, "inside geocoded record overrides fallback and surrounding lon");
    assert.equal(denverRow.lat, 39.726, "inside geocoded record overrides fallback and surrounding lat");
    assert.equal(splitPayload.cities.some((c) => c.name === "Grand Junction"), false, "address locality prevents plotting HQ city in wrong region");
    assert.equal(splitPayload.cities.some((c) => c.name === "Chicago"), false, "geocoded investor with no address/city does not synthesize hq_city");
    assert.equal(splitPayload.counts?.inside.investors, 2, "investor count still increments even when Chicago is not synthesized");
    assert.equal(splitPayload.pins.some((p) => p.id === "chi"), true);
    const northglennRow = splitPayload.cities.find((c) => c.name === "Northglenn");
    assert.equal(northglennRow?.lon, -104.981, "reuses known townPoint coordinates from sibling zone");
    assert.equal(northglennRow?.lat, 39.885);
    assert.equal(denverRow.insideCounts?.startups, 2);
    assert.equal(denverRow.surroundingCounts?.startups, 1);
    assert.equal(denverRow.insideCounts?.mentors, 1);
  });

  it("preserves explicit resource city ahead of mailing address and synthesizes split-metro entries on statewide maps", () => {
    const zones = [
      {
        id: "photon-mountain",
        properties: {
          id: "photon-mountain",
          name: "Photon Mountain",
          cities: ["Denver"],
          cityPoints: [{ name: "Denver", lon: -105.0, lat: 39.75 }],
        },
        geometry: {
          type: "Polygon" as const,
          coordinates: [[[-105.3, 39.65], [-104.988, 39.65], [-104.988, 40.05], [-105.3, 40.05], [-105.3, 39.65]]],
        },
      },
      {
        id: "neuron-basin",
        properties: {
          id: "neuron-basin",
          name: "Neuron Basin",
          cities: ["Aurora"],
          cityPoints: [{ name: "Aurora", lon: -104.83, lat: 39.73 }],
        },
        geometry: {
          type: "Polygon" as const,
          coordinates: [[[-104.987, 39.65], [-104.7, 39.65], [-104.7, 39.8], [-104.987, 39.8], [-104.987, 39.65]]],
        },
      },
      {
        id: "graviton-upland",
        properties: {
          id: "graviton-upland",
          name: "Graviton Upland",
          cities: ["Centennial", "Englewood"],
          cityPoints: [
            { name: "Centennial", lon: -104.86, lat: 39.58 },
            { name: "Englewood", lon: -104.99, lat: 39.65 },
          ],
        },
        geometry: {
          type: "Polygon" as const,
          coordinates: [[[-105.05, 39.5], [-104.7, 39.5], [-104.7, 39.649], [-105.05, 39.649], [-105.05, 39.5]]],
        },
      },
    ];
    const payload = buildMapPayload("Colorado Startups", null, zones, {
      resources: [
        {
          id: "centennial-airport",
          name: "Centennial Airport",
          city: "Centennial",
          region: "graviton-upland",
          lat: 39.5701,
          lon: -104.8493,
          address: "7565 South Peoria Street, Unit D9, Englewood, Colorado 80112",
        },
      ],
      sponsors: [
        {
          id: "cbsa",
          name: "Colorado BioScience Association",
          hq_city: "Aurora",
          region: "neuron-basin",
          lat: 39.7258,
          lon: -104.9834,
          address: "600 Grant St, Suite 306, Denver, Colorado 80203",
        },
      ],
    });

    const centennial = payload.cities.find((c) => c.name === "Centennial" && c.regionId === "graviton-upland");
    const englewood = payload.cities.find((c) => c.name === "Englewood" && c.regionId === "graviton-upland");
    assert.equal(centennial?.resources, 1, "explicit resource city overrides Englewood mailing address");
    assert.equal(englewood?.resources, 0);

    const gbDenver = payload.cities.find((c) => c.name === "Denver" && c.regionId === "neuron-basin");
    const pmDenver = payload.cities.find((c) => c.name === "Denver" && c.regionId === "photon-mountain");
    assert.ok(gbDenver, "statewide map synthesizes neuron-basin Denver entry for verified split-metro record");
    assert.equal(gbDenver.sponsors, 1);
    assert.equal(pmDenver?.sponsors, 0, "does not misattribute Neuron Basin sponsor to Photon Mountain Denver");
  });

  it("builds realistic 3D building layer spec, picks primary city center, and deduplicates overlapping popups", () => {
    const spec = buildBuildings3DLayerSpec("openmaptiles");
    assert.equal(spec.id, BUILDING_LAYER_ID);
    assert.equal(spec.type, "fill-extrusion");
    assert.equal(spec.source, "openmaptiles");
    assert.equal(spec["source-layer"], "building");
    assert.equal(spec.minzoom, BUILDING_MIN_ZOOM);
    assert.equal(spec.paint["fill-extrusion-vertical-gradient"], true);

    const primary = pickPrimaryCityCenter([
      { name: "Aurora", lon: -104.83, lat: 39.73, startups: 0, investors: 0, sponsors: 1, resources: 4, events: 0, isCore: true },
      { name: "Denver", lon: -104.95, lat: 39.72, startups: 13, investors: 5, sponsors: 2, resources: 18, events: 27, isCore: true },
    ]);
    assert.deepEqual(primary, [-104.95, 39.72]);
    assert.equal(pickPrimaryCityCenter([]), null);

    const addrFeature = {
      kind: "address" as const,
      id: "doida-crow-legal",
      title: "Doida Crow Legal <Corp>",
      category: "resources" as const,
      city: "Denver",
      regionId: "graviton-upland",
    };
    const cityFeature = {
      kind: "pin" as const,
      id: "city-graviton-upland-denver",
      title: "Denver",
      category: "all" as const,
      city: "Denver",
      regionId: "graviton-upland",
      regionName: "Graviton Upland",
      total: 4,
      startups: 1,
      investors: 0,
      sponsors: 0,
      resources: 3,
      events: 0,
    };
    const deduped = dedupePopupFeatures([
      addrFeature,
      addrFeature,
      cityFeature,
      { ...cityFeature, kind: "pillar" as const },
    ]);
    assert.equal(deduped.length, 2, "deduplicates tile-split duplicates while keeping distinct overlapping pin and city summary");
    assert.equal(deduped[0]?.id, "doida-crow-legal");
    assert.equal(deduped[1]?.total, 4);

    assert.equal(renderPopupStackHtml([]), "");
    const singleHtml = renderPopupStackHtml([addrFeature]);
    assert.equal(singleHtml.includes("data-map3d-step"), false);
    const firstPage = renderPopupStackHtml(deduped, 0);
    assert.ok(firstPage.includes("1 of 2"));
    assert.ok(firstPage.includes("Doida Crow Legal &lt;Corp&gt;"));
    assert.ok(firstPage.includes('data-map3d-step="prev"'));
    assert.ok(firstPage.includes('data-map3d-step="next"'));
    const wrappedPage = renderPopupStackHtml(deduped, -1);
    assert.ok(wrappedPage.includes("2 of 2"));
    assert.ok(wrappedPage.includes("Graviton Upland"));
  });

  it("skips 'United States' suffix and keeps unlisted city counts order-independent", () => {
    const regions = [
      {
        id: "photon-mountain",
        properties: {
          id: "photon-mountain",
          name: "Photon Mountain",
          cities: ["Boulder"],
          cityPoints: [{ name: "Boulder", lon: -105.2705, lat: 40.015 }],
        },
        geometry: {
          type: "Polygon" as const,
          coordinates: [[[-105.35, 39.95], [-104.99, 39.95], [-104.99, 40.15], [-105.35, 40.15], [-105.35, 39.95]]],
        },
      },
    ];
    const unlocated = {
      id: "niwot-nocoord",
      name: "Niwot Unlocated",
      city: "Niwot",
      region: "photon-mountain",
    };
    const located = {
      id: "niwot-pin",
      name: "Niwot Lab",
      city: "Niwot",
      address: "123 Niwot Rd, Niwot, CO 80544, United States",
      lat: 40.1,
      lon: -105.17,
    };
    const a = buildMapPayload("Photon Mountain", "photon-mountain", regions, { startups: [unlocated, located] });
    const b = buildMapPayload("Photon Mountain", "photon-mountain", regions, { startups: [located, unlocated] });
    assert.equal(a.cities.some((c) => c.name === "United States"), false);
    const niwotA = a.cities.find((c) => c.name === "Niwot");
    const niwotB = b.cities.find((c) => c.name === "Niwot");
    assert.ok(niwotA && niwotB);
    assert.equal(niwotA.startups, 2);
    assert.equal(niwotB.startups, 2);
    assert.deepEqual(niwotA.insideCounts, niwotB.insideCounts);
    assert.deepEqual(niwotA.surroundingCounts, niwotB.surroundingCounts);
  });

  it("exposes Alpine/Satellite/Night basemaps, Day/Golden/Dusk lights, peaks, corridors, and curved ecosystem arcs", () => {
    assert.deepEqual(BASEMAP_ORDER, ["alpine", "satellite", "night"]);
    assert.equal(BASEMAP_STYLES.satellite.satellite, true);
    assert.match(BASEMAP_STYLES.alpine.styleUrl, /openfreemap\.org\/styles\/liberty/);

    assert.deepEqual(LIGHT_PRESET_ORDER, ["day", "golden", "dusk"]);
    assert.ok(LIGHT_PRESETS.golden.light.intensity > LIGHT_PRESETS.dusk.light.intensity);

    assert.equal(COLORADO_PEAKS.features.length, 5);
    assert.equal(COLORADO_CORRIDORS.features.length, 3);

    const emptyArcs = buildEcosystemArcs([], []);
    assert.equal(emptyArcs.features.length, 0);

    const arcs = buildEcosystemArcs(
      [
        {
          id: "photon-mountain",
          name: "Photon Mountain",
          color: "#0568A4",
          coordinates: [[[-105.3, 39.7], [-105.0, 39.7], [-105.0, 40.0], [-105.3, 40.0], [-105.3, 39.7]]],
        },
        {
          id: "fluxon-ridge",
          name: "Fluxon Ridge",
          color: "#7A3B8E",
          coordinates: [[[-104.9, 38.7], [-104.7, 38.7], [-104.7, 38.9], [-104.9, 38.9], [-104.9, 38.7]]],
        },
        {
          id: "zeolite-plateau",
          name: "Zeolite Plateau",
          color: "#067272",
          coordinates: [[[-108.6, 39.0], [-108.4, 39.0], [-108.4, 39.2], [-108.6, 39.2], [-108.6, 39.0]]],
        },
      ],
      [
        { name: "Boulder", lon: -105.27, lat: 40.01, regionId: "photon-mountain", startups: 20, investors: 3, sponsors: 1, resources: 5, events: 2 },
        { name: "Colorado Springs", lon: -104.82, lat: 38.83, regionId: "fluxon-ridge", startups: 10, investors: 1, sponsors: 1, resources: 3, events: 1 },
        { name: "Grand Junction", lon: -108.55, lat: 39.06, regionId: "zeolite-plateau", startups: 4, investors: 0, sponsors: 0, resources: 2, events: 0 },
      ],
    );
    assert.equal(arcs.features.length, 2);
    assert.ok(arcs.features[0]!.geometry.coordinates.length >= 15);
    assert.equal(arcs.features[0]!.properties.from, "photon-mountain");

    const singleRegionArcs = buildEcosystemArcs(
      [
        {
          id: "photon-mountain",
          name: "Photon Mountain",
          color: "#0568A4",
          coordinates: [[[-105.35, 39.95], [-104.99, 39.95], [-104.99, 40.2], [-105.35, 40.2], [-105.35, 39.95]]],
        },
      ],
      [
        { name: "Boulder", lon: -105.27, lat: 40.01, regionId: "photon-mountain", startups: 20, investors: 0, sponsors: 0, resources: 0, events: 0 },
        { name: "Longmont", lon: -105.1, lat: 40.17, regionId: "photon-mountain", startups: 8, investors: 0, sponsors: 0, resources: 0, events: 0 },
        { name: "Lafayette", lon: -105.09, lat: 39.99, regionId: "photon-mountain", startups: 4, investors: 0, sponsors: 0, resources: 0, events: 0 },
      ],
    );
    assert.equal(singleRegionArcs.features.length, 2);
    assert.equal(singleRegionArcs.features[0]!.properties.from, "Boulder");
  });
});
