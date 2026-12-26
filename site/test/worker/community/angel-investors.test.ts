import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { ANGEL_INVESTOR_CRITERIA } from "@cs/shared";

import { parseAngelNominationForm } from "../../../src/lib/leaderboard/angel-investor-nomination";
import { parseFanRatingForm } from "../../../src/lib/leaderboard/fan-rating";
import { ANGEL_NOMINATION_SWEEP_SQL, sweepAngelNominations } from "../../../worker/routes/angel-nominate";
import { handle as handleAngelRatings } from "../../../worker/routes/angel-ratings";

describe("angel investor leaderboard backend", () => {
  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM angel_nominations").run();
    await env.DB.prepare("DELETE FROM fan_ratings WHERE target_type = 'angel-investor'").run();
  });

  it("parses valid 7-criterion angel-investor karma rating form and sums weights to 1.00", () => {
    const totalWeight = ANGEL_INVESTOR_CRITERIA.reduce((sum, c) => sum + c.weight, 0);
    expect(totalWeight).toBeCloseTo(1.0, 5);
    expect(ANGEL_INVESTOR_CRITERIA).toHaveLength(7);

    const form = new FormData();
    form.set("target_type", "angel-investor");
    form.set("target_id", "example-angel");
    form.set("rater_email", "founder@example.org");
    for (const c of ANGEL_INVESTOR_CRITERIA) {
      form.set(c.id, "5");
    }
    const parsed = parseFanRatingForm(form);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.submission.target_type).toBe("angel-investor");
      expect(parsed.data.weightedScore).toBeCloseTo(5, 5);
    }
  });

  it("parses dollar-prefixed personal capital amounts in parseAngelNominationForm", () => {
    const form = new FormData();
    form.set("angel_name", "Jordan Angel");
    form.set("angel_website", "https://example.org/jordan-angel");
    form.set("hq_city", "Boulder");
    form.set("hq_county", "Boulder");
    form.set("base_year", "2026");
    form.set("past_year_personal_capital_usd", "$150,000");
    form.set("past_year_colorado_checks_count", "4");
    form.set("contact_name", "Jordan Angel");
    form.set("contact_email", "jordan@example.org");
    form.set("colorado_only_attestation", "on");
    form.set("consent_to_publish", "on");
    form.set("attestation", "on");
    const parsed = parseAngelNominationForm(form);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.past_year_personal_capital_usd).toBe(150000);
      expect(parsed.data.past_year_colorado_checks_count).toBe(4);
    }
  });

  it("rejects non-Colorado counties in parseAngelNominationForm", () => {
    const form = new FormData();
    form.set("angel_name", "Outside Angel");
    form.set("angel_website", "https://example.org/outside");
    form.set("hq_city", "Austin");
    form.set("hq_county", "Travis");
    form.set("base_year", "2026");
    form.set("past_year_personal_capital_usd", "50000");
    form.set("contact_name", "Outside Angel");
    form.set("contact_email", "outside@example.org");
    form.set("colorado_only_attestation", "on");
    form.set("consent_to_publish", "on");
    form.set("attestation", "on");
    const parsed = parseAngelNominationForm(form);
    expect(parsed).toEqual({ ok: false, fields: ["hq_county"] });
  });

  it("sweeps unclaimed angel_nominations past 180 days", async () => {
    await env.DB.prepare(
      "INSERT INTO angel_nominations (created_at, status, payload) VALUES (strftime('%Y-%m-%dT%H:%M:%SZ','now','-200 days'), 'new', ?)",
    )
      .bind(
        JSON.stringify({
          angel_name: "Jordan Angel",
          past_year_personal_capital_usd: 150000,
          past_year_colorado_checks_count: 4,
          contact_name: "Jordan Angel",
          contact_email: "jordan@example.org",
        }),
      )
      .run();

    expect(ANGEL_NOMINATION_SWEEP_SQL).toContain("past_year_personal_capital_usd");
    expect(ANGEL_NOMINATION_SWEEP_SQL).toContain("past_year_colorado_checks_count");
    expect(ANGEL_NOMINATION_SWEEP_SQL).toContain("contact_name");
    expect(ANGEL_NOMINATION_SWEEP_SQL).toContain("contact_email");
    const swept = await sweepAngelNominations(env.DB);
    expect(swept).toBe(1);

    const row = await env.DB.prepare("SELECT payload, financials_deleted_at FROM angel_nominations LIMIT 1").first<{
      payload: string;
      financials_deleted_at: string | null;
    }>();
    expect(row?.financials_deleted_at).not.toBeNull();
    const cleaned = JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
    expect("past_year_personal_capital_usd" in cleaned).toBe(false);
    expect("past_year_colorado_checks_count" in cleaned).toBe(false);
    expect("contact_name" in cleaned).toBe(false);
    expect("contact_email" in cleaned).toBe(false);
    expect(cleaned.angel_name).toBe("Jordan Angel");
  });

  it("responds cleanly with live D1 aggregates from GET /api/angel-ratings", async () => {
    const fakeAssets = {
      async fetch(req: Request) {
        const path = new URL(req.url).pathname;
        if (path === "/data/angel-investors.json") {
          return new Response(
            JSON.stringify([
              {
                id: "example-angel",
                name: "Example Angel",
                website: "https://example.org/example-angel",
                hq_city: "Boulder",
                region: "photon-mountain",
                stages: ["pre-seed", "seed"],
                check_size: "25k-50k",
                sectors: ["software"],
                description: "Example individual angel investor.",
                sources: ["https://example.org/example-angel"],
                groups: ["2026-directory"],
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
      },
    } as unknown as Fetcher;

    const nowIso = new Date().toISOString();
    for (let i = 0; i < 5; i += 1) {
      await env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note) VALUES (?, ?, '2026', 'angel-investor', 'example-angel', ?, '{}', 5, '')",
      )
        .bind(nowIso, nowIso, `angel-rater-${i}`)
        .run();
    }

    const res = await handleAngelRatings(
      new Request("https://coloradostartups.org/api/angel-ratings"),
      { ...env, ASSETS: fakeAssets },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ratings_open: boolean;
      minimum_public_ratings: number;
      entries: Array<{ target_id: string; ratings_count: number }>;
    };
    expect(body.ratings_open).toBe(true);
    expect(body.minimum_public_ratings).toBe(5);
    expect(body.entries.map((e) => e.target_id)).toEqual(["example-angel"]);
    expect(body.entries[0]?.ratings_count).toBe(5);
  });
});
