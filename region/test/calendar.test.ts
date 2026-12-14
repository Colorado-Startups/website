import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { GET } from "../src/pages/calendar.ics.ts";

function withRegionSandbox(events: unknown[], fn: () => Promise<void> | void) {
  const prevCwd = process.cwd();
  const prevSiteId = process.env.CS_SITE_ID;
  const root = mkdtempSync(join(tmpdir(), "cs-reg-ics-"));
  const regionDir = join(root, "region");
  const dataDir = join(regionDir, ".data");
  mkdirSync(join(root, "sites", "photon-mountain"), { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(
    join(root, "sites", "photon-mountain", "site.json"),
    JSON.stringify({ id: "photon-mountain", name: "Photon Mountain", domain: "photonmountain.org", region: "photon-mountain" }),
  );
  for (const name of ["companies", "investors", "sponsor-leaderboard", "mentor-leaderboard", "resources"]) {
    writeFileSync(join(dataDir, `${name}.json`), "[]");
  }
  writeFileSync(join(dataDir, "events.json"), JSON.stringify(events));

  return Promise.resolve()
    .then(async () => {
      process.chdir(regionDir);
      process.env.CS_SITE_ID = "photon-mountain";
      await fn();
    })
    .finally(() => {
      process.chdir(prevCwd);
      if (prevSiteId === undefined) delete process.env.CS_SITE_ID;
      else process.env.CS_SITE_ID = prevSiteId;
      rmSync(root, { recursive: true, force: true });
    });
}

test("calendar.ics emits RFC 5545 calendar with DENVER_VTIMEZONE, safe URLs, and regional filter", async () => {
  await withRegionSandbox(
    [
      {
        id: "ev-photon",
        title: "Photon Optical Night; Boulder",
        start: "2026-12-20T18:00:00-07:00",
        end: "2026-12-20T20:00:00-07:00",
        allDay: false,
        location: "1515 Walnut St, Boulder, Colorado",
        url: "https://photonmountain.org/events",
        inPerson: true,
        region: "photon-mountain",
      },
      {
        id: "ev-other",
        title: "Aurora Event",
        start: "2026-12-20T18:00:00-07:00",
        end: "2026-12-20T20:00:00-07:00",
        allDay: false,
        location: "Aurora, Colorado",
        url: "javascript:alert(1)",
        inPerson: true,
        region: "genome-basin",
      },
    ],
    async () => {
      const res = GET();
      assert.equal(res.headers.get("Content-Type"), "text/calendar; charset=utf-8");
      const text = await res.text();
      assert.ok(text.includes("BEGIN:VCALENDAR"));
      assert.ok(text.includes("X-WR-TIMEZONE:America/Denver"));
      assert.ok(text.includes("SUMMARY:Photon Optical Night\\; Boulder"));
      assert.ok(text.includes("URL:https://photonmountain.org/events"));
      assert.ok(!text.includes("Aurora Event"));
      assert.ok(!text.includes("javascript:"));
    },
  );

  await withRegionSandbox([], async () => {
    const emptyText = await GET().text();
    assert.ok(emptyText.includes("BEGIN:VCALENDAR"));
    assert.ok(emptyText.includes("END:VTIMEZONE"));
    assert.ok(!emptyText.includes("BEGIN:VEVENT"));
  });
});
