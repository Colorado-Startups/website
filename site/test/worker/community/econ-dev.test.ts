import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { ECON_DEV_CRITERIA } from "@cs/shared";

import { parseEconDevNominationForm } from "../../../src/lib/leaderboard/econ-dev-nomination";
import { parseFanRatingForm } from "../../../src/lib/leaderboard/fan-rating";
import { handle as handleEconDevRatings } from "../../../worker/routes/econ-dev-ratings";
import { ECON_DEV_NOMINATION_SWEEP_SQL, sweepEconDevNominations } from "../../../worker/routes/econ-dev-nominate";

describe("economic development & SBDC leaderboard backend", () => {
  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM econ_dev_nominations").run();
  });

  it("parses valid 7-criterion economic-development karma rating form", () => {
    const form = new FormData();
    form.set("target_type", "economic-development");
    form.set("target_id", "boulder-small-business-development-center");
    form.set("rater_email", "founder@example.org");
    for (const c of ECON_DEV_CRITERIA) {
      form.set(c.id, "5");
    }
    const parsed = parseFanRatingForm(form);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.submission.target_type).toBe("economic-development");
      expect(parsed.data.weightedScore).toBeCloseTo(5, 5);
    }
  });

  it("parses dollar-prefixed capital facilitated amounts in parseEconDevNominationForm", () => {
    const form = new FormData();
    form.set("org_name", "Demo SBDC");
    form.set("org_website", "https://demosbdc.example");
    form.set("hq_city", "Boulder");
    form.set("hq_county", "Boulder");
    form.set("org_type", "sbdc-office");
    form.set("base_year", "2026");
    form.set("past_year_capital_facilitated_usd", "$500,000");
    form.set("businesses_assisted_count", "42");
    form.set("jobs_supported_count", "18");
    form.set("contact_name", "Jane Doe");
    form.set("contact_email", "jane@example.org");
    form.set("colorado_only_attestation", "on");
    form.set("consent_to_publish", "on");
    form.set("attestation", "on");
    const parsed = parseEconDevNominationForm(form);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.past_year_capital_facilitated_usd).toBe(500000);
      expect(parsed.data.businesses_assisted_count).toBe(42);
      expect(parsed.data.jobs_supported_count).toBe(18);
    }
  });

  it("sweeps unclaimed econ_dev_nominations past 180 days", async () => {
    await env.DB.prepare(
      "INSERT INTO econ_dev_nominations (created_at, status, payload) VALUES (strftime('%Y-%m-%dT%H:%M:%SZ','now','-200 days'), 'new', ?)",
    )
      .bind(
        JSON.stringify({
          org_name: "Demo SBDC",
          past_year_capital_facilitated_usd: 500000,
          businesses_assisted_count: 120,
          jobs_supported_count: 45,
          contact_name: "Jane Doe",
          contact_email: "jane@example.org",
        }),
      )
      .run();

    expect(ECON_DEV_NOMINATION_SWEEP_SQL).toContain("past_year_capital_facilitated_usd");
    const swept = await sweepEconDevNominations(env.DB);
    expect(swept).toBe(1);

    const row = await env.DB.prepare("SELECT payload, financials_deleted_at FROM econ_dev_nominations LIMIT 1").first<{
      payload: string;
      financials_deleted_at: string | null;
    }>();
    expect(row?.financials_deleted_at).not.toBeNull();
    const cleaned = JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
    expect("past_year_capital_facilitated_usd" in cleaned).toBe(false);
    expect("businesses_assisted_count" in cleaned).toBe(false);
    expect("contact_email" in cleaned).toBe(false);
    expect(cleaned.org_name).toBe("Demo SBDC");
  });

  it("responds cleanly from GET /api/econ-dev-ratings", async () => {
    const fakeAssets = {
      async fetch(req: Request) {
        const path = new URL(req.url).pathname;
        if (path === "/data/economic-development-leaderboard.json") {
          return new Response(
            JSON.stringify([
              {
                id: "boulder-economic-council",
                name: "Boulder Economic Council",
                website: "https://bouldereconomiccouncil.org/",
                hq_city: "Boulder",
                region: "photon-mountain",
                org_type: "regional-edo",
                focus_areas: ["regional-growth"],
                description: "Economic development arm of the Boulder Chamber.",
                sources: ["https://bouldereconomiccouncil.org/"],
                groups: ["2026-directory"],
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
      },
    } as unknown as Fetcher;

    const res = await handleEconDevRatings(
      new Request("https://coloradostartups.org/api/econ-dev-ratings"),
      { ...env, ASSETS: fakeAssets },
    );
    expect(res.status).toBe(200);
  });
});
