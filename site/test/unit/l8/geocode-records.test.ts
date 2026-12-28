import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildCityLookup,
  classifyCoords,
  cleanAddressString,
  discoverAddressFromWebsite,
  extractAddressFromLocation,
  extractColoradoAddressesFromHtml,
  geocodeAddress,
  inColoradoBbox,
  isBlockedHostname,
  isValidAddressCandidate,
  isWave1Record,
  loadRegionFeatures,
  runPipeline,
  stripUnitSuffix,
} from "../../../../scripts/geo/geocode-records.mjs";

describe("Phase D real-address geocoding helpers", () => {
  it("extracts street addresses from event locations and rejects online or PO Box strings", () => {
    expect(
      extractAddressFromLocation("Exponential Impact, 3650 N Nevada Ave, Colorado Springs, CO 80907, USA"),
    ).toBe("3650 N Nevada Ave, Colorado Springs, CO 80907");
    expect(
      extractAddressFromLocation("1515 Walnut St #200, Boulder, CO 80302, USA"),
    ).toBe("1515 Walnut St #200, Boulder, CO 80302");
    expect(extractAddressFromLocation("Zoom / Virtual, Denver, CO")).toBeNull();
    expect(isValidAddressCandidate("PO Box 1234, Denver, CO 80201")).toBe(false);
    expect(isValidAddressCandidate("1600 Broadway, Suite 600, Denver, CO 80202")).toBe(true);
    expect(cleanAddressString("2025 TermScout. 9615 E. County Line Road, ste B-409, Centennial, CO 80112")).toBe(
      "9615 E. County Line Road, ste B-409, Centennial, Colorado 80112",
    );
    expect(cleanAddressString("13 S Tejon St, CO Springs, CO 80903/@38.83,-104.82,17z")).toBe(
      "13 S Tejon St, Colorado Springs, Colorado 80903",
    );
    expect(cleanAddressString("3 Optics LLC, 1880 S Flatiron Ct, Suite F, Boulder, CO 80301")).toBe(
      "1880 S Flatiron Ct, Suite F, Boulder, Colorado 80301",
    );
    expect(cleanAddressString("3122 5311 Western Ave, Suite 100, Boulder, CO 80301")).toBe(
      "5311 Western Ave, Suite 100, Boulder, Colorado 80301",
    );
  });

  it("extracts JSON-LD PostalAddress and visible Colorado street addresses with city scoring", () => {
    const html = `
      <html><head>
      <script type="application/ld+json">
      {"@type":"Organization","address":{"@type":"PostalAddress","streetAddress":"1899 Wynkoop St, Suite 400","addressLocality":"Denver","addressRegion":"CO","postalCode":"80202"}}
      </script>
      </head><body>
      <address>1350 E 17th Ave, Denver, CO 80218</address>
      <p>Austin office: 500 Congress Ave, Austin, TX 78701</p>
      </body></html>`;
    const hits = extractColoradoAddressesFromHtml(html, "Denver");
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits[0].address).toBe("1899 Wynkoop St, Suite 400, Denver, CO 80202");
    expect(hits.every((h) => /\b8[01]\d{3}\b/.test(h.address))).toBe(true);

    const multilineHtml = `<p>1600 Broadway<br>Suite 600<br>Denver, CO 80202</p><a href="https://www.google.com/maps?q=2101+Pearl+St,+Boulder,+CO+80302">Map</a>`;
    const mlHits = extractColoradoAddressesFromHtml(multilineHtml, "Denver");
    expect(mlHits.some((h) => h.address.includes("1600 Broadway") && h.address.includes("80202"))).toBe(true);
    expect(mlHits.some((h) => h.address === "2101 Pearl St, Boulder, CO 80302")).toBe(true);
  });

  it("splits Denver metro across Photon Mountain, Neuron Basin, and closest surrounding region", () => {
    const features = loadRegionFeatures();
    const westDenver = classifyCoords({ id: "w", lat: 39.7575, lon: -105.0085 }, features);
    expect(westDenver.region).toBe("photon-mountain");
    expect(westDenver.placement).toBe("inside");

    const aurora = classifyCoords({ id: "a", lat: 39.744, lon: -104.842 }, features);
    expect(aurora.region).toBe("neuron-basin");
    expect(aurora.placement).toBe("inside");

    const centennial = classifyCoords({ id: "c", lat: 39.591, lon: -104.863 }, features);
    expect(centennial.region).toBe("graviton-upland");
    expect(centennial.placement).toBe("inside");

    const lakewood = classifyCoords({ id: "l", lat: 39.704, lon: -105.117 }, features);
    expect(lakewood.region).toBe("photon-mountain");
    expect(lakewood.placement).toBe("surrounding");

    expect(inColoradoBbox(39.74, -104.99)).toBe(true);
    expect(inColoradoBbox(37.77, -122.41)).toBe(false);
    expect(isWave1Record({ dataset: "companies", city: "Denver" })).toBe(true);
    expect(isWave1Record({ dataset: "companies", city: "Grand Junction" })).toBe(false);
  });

  it("geocodes via US Census first and caches hits cleanly on mocked fetch", async () => {
    let calls = 0;
    const mockFetch = async (url: string) => {
      calls += 1;
      const parsed = new URL(url);
      if (parsed.hostname === "geocoding.geo.census.gov") {
        return new Response(
          JSON.stringify({
            result: {
              addressMatches: [
                { matchedAddress: "1515 WALNUT ST, BOULDER, CO, 80302", coordinates: { x: -105.2756, y: 40.0176 } },
              ],
            },
          }),
          { status: 200 },
        );
      }
      throw new Error(`unexpected URL ${url}`);
    };
    const cache = {};
    const hit = await geocodeAddress("1515 Walnut St, Boulder, CO 80302", mockFetch, cache);
    expect(hit?.provider).toBe("census");
    expect(hit?.lat).toBe(40.0176);
    expect(hit?.lon).toBe(-105.2756);
    const cached = await geocodeAddress("1515 Walnut St, Boulder, CO 80302", mockFetch, cache);
    expect(cached?.provider).toBe("census");
    expect(calls).toBe(1);

    expect(stripUnitSuffix("18475 W Colfax Ave Suite 132, Golden, CO 80401")).toBe("18475 W Colfax Ave, Golden, CO 80401");

    const retryMock = async (url: string) => {
      const parsed = new URL(url);
      if (parsed.searchParams.get("address")?.includes("Suite 132")) {
        return new Response(JSON.stringify({ result: { addressMatches: [] } }), { status: 200 });
      }
      if (parsed.hostname === "geocoding.geo.census.gov") {
        return new Response(
          JSON.stringify({
            result: {
              addressMatches: [{ matchedAddress: "18475 W COLFAX AVE, GOLDEN, CO, 80401", coordinates: { x: -105.207, y: 39.733 } }],
            },
          }),
          { status: 200 },
        );
      }
      throw new Error(`unexpected ${url}`);
    };
    const retried = await geocodeAddress("18475 W Colfax Ave Suite 132, Golden, CO 80401", retryMock, {});
    expect(retried?.lat).toBe(39.733);
    expect(retried?.lon).toBe(-105.207);
  });

  it("decodes entities in a single pass and blocks SSRF redirects", async () => {
    expect(cleanAddressString("1645 Wazee St &amp;nbsp; Denver, CO 80202")).toBe("1645 Wazee St &nbsp; Denver, Colorado 80202");
    expect(isBlockedHostname("127.0.0.1")).toBe(true);
    expect(isBlockedHostname("169.254.169.254")).toBe(true);
    expect(isBlockedHostname("metadata.google.internal")).toBe(true);
    expect(isBlockedHostname("fd80::1")).toBe(true);
    expect(isBlockedHostname("fc-startup.com")).toBe(false);
    expect(isBlockedHostname("fd-example.org")).toBe(false);
    expect(isBlockedHostname("coloradostartups.org")).toBe(false);

    const ssrfFetch = async () =>
      new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } });
    expect(await discoverAddressFromWebsite("https://example.com", "Denver", ssrfFetch, {})).toBeNull();
  });

  it("preserves existing region on coordinate-less Denver records during dry-run", async () => {
    const tmpWorkspace = mkdtempSync(join(tmpdir(), "cs-geo-test-"));
    try {
      const mentorsDir = join(tmpWorkspace, "Leaderboard Mentors/data/mentors");
      mkdirSync(mentorsDir, { recursive: true });
      writeFileSync(
        join(mentorsDir, "colorado-bioscience-institute.yaml"),
        [
          "id: colorado-bioscience-institute",
          "name: Colorado BioScience Institute",
          "hq_city: Denver",
          "region: neuron-basin",
          "website: https://cobioscience.com",
        ].join("\n") + "\n",
      );
      const report = await runPipeline({ wave: "1", dryRun: true, workspaceRoot: tmpWorkspace });
      const cbi = report.records.find((r) => r.dataset === "mentors" && r.id === "colorado-bioscience-institute");
      expect(cbi?.region).toBe("neuron-basin");
      expect(report.summary.reassigned).toBe(0);
    } finally {
      rmSync(tmpWorkspace, { recursive: true, force: true });
    }
  });
});
