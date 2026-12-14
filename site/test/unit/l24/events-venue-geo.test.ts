import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { loadVenueGeo, sanitizeVenueGeoEntry } from "../../../../scripts/events/fetch-ics.mjs";

describe("venue-geo sanitization for fetch-ics", () => {
  it("drops invalid coordinates, empty addresses, bad placement enums, and non-https sources", () => {
    expect(
      sanitizeVenueGeoEntry({
        region: "photon-mountain",
        placement: "inside",
        distance_km: 0,
        address: "1701 Wewatta St, Denver, CO 80202",
        lat: 39.7527,
        lon: -105.0002,
        geo_source: "https://example.com/venue",
      }),
    ).toEqual({
      region: "photon-mountain",
      placement: "inside",
      distance_km: 0,
      address: "1701 Wewatta St, Denver, CO 80202",
      lat: 39.7527,
      lon: -105.0002,
      geo_source: "https://example.com/venue",
    });

    const malformed = sanitizeVenueGeoEntry({
      region: "photon-mountain",
      placement: "bad-kind",
      distance_km: -5,
      address: "   ",
      lat: 120,
      lon: -105,
      geo_source: "http://insecure.example",
    });
    expect(malformed).toEqual({ region: "photon-mountain" });
    expect(sanitizeVenueGeoEntry({ address: "" })).toBeNull();
  });

  it("loads normalized venue keys from data/events/venue-geo.json", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "cs-venue-geo-"));
    try {
      mkdirSync(path.join(dir, "data/events"), { recursive: true });
      writeFileSync(
        path.join(dir, "data/events/venue-geo.json"),
        JSON.stringify({
          venues: {
            "  1515 Walnut St,   Boulder, CO ": {
              region: "photon-mountain",
              placement: "inside",
              address: "1515 Walnut St, Boulder, CO 80302",
              lat: 40.017,
              lon: -105.275,
            },
          },
        }),
      );
      const map = loadVenueGeo(dir);
      expect(map.get("1515 walnut st, boulder, co")?.region).toBe("photon-mountain");
      expect(map.get("1515 walnut st, boulder, co")?.lat).toBe(40.017);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
