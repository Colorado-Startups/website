import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CANONICAL_TIERS,
  GUILD_URL,
  hallForRegion,
  REGIONAL_HALLS,
  SLACK_LINK,
  tierForMetrics,
  tierUrl,
} from "../src/tiers.ts";

describe("@cs/guildalf tiers and regional halls", () => {
  it("computes L0 to L5 from the larger of revenue or capital", () => {
    assert.equal(tierForMetrics(0, 0).code, "L0");
    assert.equal(tierForMetrics(-500, Number.NaN).code, "L0");
    assert.equal(tierForMetrics(15_000, 0).code, "L1");
    assert.equal(tierForMetrics(5_000, 250_000).code, "L2");
    assert.equal(tierForMetrics(1_200_000, 500_000).code, "L3");
    assert.equal(tierForMetrics(0, 12_000_000).code, "L4");
    assert.equal(tierForMetrics(100_000_000, 0).code, "L5");
  });

  it("includes all seven canonical regional halls and valid guild URLs", () => {
    assert.equal(CANONICAL_TIERS.length, 6);
    assert.equal(REGIONAL_HALLS.length, 7);
    assert.deepEqual(
      REGIONAL_HALLS.map((h) => h.regionId),
      [
        "photon-mountain",
        "plasma-prairie",
        "fluxon-ridge",
        "neuron-basin",
        "graviton-upland",
        "therma-mesa",
        "zeolite-plateau",
      ],
    );
    for (const hall of REGIONAL_HALLS) {
      assert.equal(hall.hallUrl, `${GUILD_URL}/halls/${hall.regionId}`);
    }
    assert.equal(hallForRegion("therma-mesa")?.name, "Therma Mesa Hall");
    assert.equal(hallForRegion("therma-mesa")?.hallUrl, `${GUILD_URL}/halls/therma-mesa`);
    assert.equal(hallForRegion("unknown"), undefined);
    assert.equal(tierUrl("l2-basecamp"), `${GUILD_URL}/halls/l2-basecamp`);
    assert.equal(SLACK_LINK, "https://coloradostartups.org/join/slack/");
    assert.ok(CANONICAL_TIERS[0]!.revLabel.includes("revenue"));
  });
});
