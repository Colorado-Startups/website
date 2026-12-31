// P0 shared contracts for investors, perks and fan ratings. These tests pin
// the public shapes before data producers and pages depend on them.
import { describe, expect, it } from "vitest";

import {
  BAYESIAN_MIN_RATINGS,
  CONTRIBUTOR_CRITERIA,
  CONTRIBUTOR_LEADERBOARD_JSON_PATH,
  CompanySchema,
  ContributorLeaderboardSnapshotSchema,
  DEFAULT_INVESTOR_VISIBILITY_MODE,
  FAN_RATING_TARGET_TYPES,
  FanRatingSubmissionSchema,
  INVESTOR_CRITERIA,
  INVESTOR_DECAY_HALF_LIFE_MONTHS,
  INVESTOR_RATING_MIN_PUBLIC,
  INVESTOR_RATING_TIERS,
  InvestorEditionSchema,
  InvestorNominationSchema,
  InvestorSchema,
  MENTOR_CRITERIA,
  NominationSchema,
  OpenPerkSchema,
  OpenSponsorSchema,
  SPONSOR_CRITERIA,
  SPONSOR_LEADERBOARD_JSON_PATH,
  STARTUP_CRITERIA,
  SponsorEditionSchema,
  SponsorEntrySchema,
  bayesianScore,
  computeLinesChanged,
  criteriaFor,
  decayedWeightedMean,
  investorTierForScore,
  isBotContributor,
  isInvestorTierVisible,
  normalizeContributorId,
  recencyDecayWeight,
  tierForTargetScore,
  tiersFor,
  weightedScore,
} from "@cs/shared";

import { openSponsors } from "../../../src/lib/data/open-data";

const startupRatings = Object.fromEntries(STARTUP_CRITERIA.map((c) => [c.id, 4]));
const investorRatings = Object.fromEntries(INVESTOR_CRITERIA.map((c) => [c.id, 5]));
const sponsorRatings = Object.fromEntries(SPONSOR_CRITERIA.map((c) => [c.id, 5]));

describe("InvestorSchema", () => {
  it("accepts a sourced public investor record", () => {
    const investor = InvestorSchema.parse({
      id: "example-vc",
      name: "Example VC",
      website: "https://example.com",
      hq_city: "Boulder",
      other_cities: ["Denver"],
      founded_year: 2018,
      investor_type: "vc",
      stages: ["pre-seed", "seed"],
      check_size: "500k-1m",
      aum_range: "50m-100m",
      sectors: ["software", "climate"],
      colorado_portfolio: ["example-startup"],
      description: "A Colorado seed investor.",
      sources: ["https://example.com/about"],
    });
    expect(investor.id).toBe("example-vc");
  });

  it("strips personal leader names rather than carrying them", () => {
    const investor = InvestorSchema.parse({
      id: "example-vc",
      name: "Example VC",
      website: "https://example.com",
      hq_city: "Boulder",
      investor_type: "vc",
      stages: ["seed"],
      check_size: "500k-1m",
      sectors: ["software"],
      leaders: ["A Partner"],
      description: "A Colorado seed investor.",
      sources: ["https://example.com/about"],
    });
    expect("leaders" in investor).toBe(false);
  });
});

describe("CompanySchema", () => {
  it("keeps organization funding context and strips personal founder fields", () => {
    const company = CompanySchema.parse({
      id: "example-startup",
      name: "Example Startup",
      website: "https://example.com",
      hq_city: "Boulder",
      sector: "software",
      stage: "seed",
      funding_range: "1m-5m",
      linkedin: "https://www.linkedin.com/in/example-person",
      founders: ["A Founder"],
      description: "A Colorado startup.",
      sources: ["https://example.com/about"],
    });
    expect(company.stage).toBe("seed");
    expect(company.funding_range).toBe("1m-5m");
    expect("linkedin" in company).toBe(false);
    expect("founders" in company).toBe(false);
  });
});

describe("InvestorEditionSchema", () => {
  const base = {
    id: "seed-investors-2026",
    title: "Colorado seed investors 2026",
    published: "2026-12-09",
    summary: "The first investor edition.",
    method: "Public sources and founder nominations.",
  };

  it("keeps honoree editions unranked", () => {
    const honorees = { ...base, kind: "honorees", entries: [{ investor: "example-vc", name: "Example VC" }] };
    expect(InvestorEditionSchema.parse(honorees).entries).toHaveLength(1);
    const ranked = { ...base, kind: "honorees", entries: [{ investor: "example-vc", group: "seed", rank: 1 }] };
    expect(InvestorEditionSchema.safeParse(ranked).success).toBe(false);
  });

  it("allows ranks in a verified edition", () => {
    const verified = { ...base, kind: "verified", entries: [{ investor: "example-vc", group: "seed", rank: 1 }] };
    expect(InvestorEditionSchema.parse(verified).entries[0].rank).toBe(1);
  });
});

describe("InvestorNominationSchema", () => {
  it("requires exact private past-year figures and all three attestations", () => {
    const nomination = {
      firm_name: "Example VC",
      website: "https://example.com",
      hq_city: "Boulder",
      hq_county: "Boulder",
      investor_type: "vc",
      reporting_year: 2025,
      past_year_colorado_deployed_usd: 900000,
      past_year_colorado_deals_count: 8,
      total_aum_usd: 75000000,
      contact_name: "A Partner",
      contact_email: "partner@example.com",
      colorado_only_attestation: true,
      consent_to_publish: true,
      attestation: true,
    };
    const parsedInvestor = InvestorNominationSchema.parse(nomination);
    expect(parsedInvestor.firm_name).toBe("Example VC");
    expect(parsedInvestor.past_year_colorado_deployed_usd).toBe(900000);
    expect(parsedInvestor.past_year_colorado_deals_count).toBe(8);
    expect(InvestorNominationSchema.safeParse({ ...nomination, attestation: false }).success).toBe(false);

    const startupNomination = NominationSchema.parse({
      legal_name: "Example Robotics, Inc.",
      website: "https://example.com",
      hq_city: "Boulder",
      hq_county: "Boulder",
      founded_year: 2019,
      private_independent_for_profit: true,
      reporting_year: 2026,
      high_comp_employees_over_220k: 8,
      fte_headcount: 32,
      sector: "Software",
      contact_name: "Sam Founder",
      contact_email: "sam@example.com",
      consent_to_publish: true,
      attestation: true,
    });
    expect(startupNomination.high_comp_employees_over_220k).toBe(8);
    expect(startupNomination.past_year_revenue_usd).toBeUndefined();

    const legacyNomination = NominationSchema.parse({
      legal_name: "Example Legacy, Inc.",
      website: "https://example.com",
      hq_city: "Boulder",
      hq_county: "Boulder",
      founded_year: 2019,
      private_independent_for_profit: true,
      reporting_year: 2025,
      high_comp_employees_over_220k: 5,
      past_year_revenue_usd: 4800000,
      past_year_funding_usd: 1500000,
      past_year_costs_usd: 2100000,
      fte_headcount: 32,
      sector: "Software",
      contact_name: "Sam Founder",
      contact_email: "sam@example.com",
      consent_to_publish: true,
      attestation: true,
    });
    expect(legacyNomination.past_year_revenue_usd).toBe(4800000);
    expect(legacyNomination.past_year_funding_usd).toBe(1500000);
    expect(legacyNomination.past_year_costs_usd).toBe(2100000);
    expect(MENTOR_CRITERIA).toHaveLength(7);
  });
});

describe("OpenPerkSchema", () => {
  it("accepts a categorized startup-credits row", () => {
    const perk = OpenPerkSchema.parse({
      id: "example-cloud",
      program: "Example Cloud Credits",
      provider: "Example Cloud",
      bucket: "incorporated",
      category: "cloud-gpu",
      credit_first: 1000,
      credit_max: 5000,
      amount_note: "Up to $5,000 in cloud credits.",
      covers: ["cpu", "gpu"],
      requirements: ["Early-stage company"],
      funding_rule: "none",
      term: "12 months",
      traps: { card_required: true, expiry: "12 months", overage: "bills", trains_on_data: null, other: [] },
      link: "https://example.com/apply",
      source: "https://example.com/program",
      checked: "2026-12-09",
      apply_steps: ["Open the apply page.", "Submit the form."],
      url: "/guides/startup-credits/",
    });
    expect(perk.category).toBe("cloud-gpu");
  });

  it("rejects a first credit above the maximum", () => {
    expect(
      OpenPerkSchema.safeParse({
        id: "example-cloud",
        program: "Example Cloud Credits",
        provider: "Example Cloud",
        bucket: "incorporated",
        category: "cloud-gpu",
        credit_first: 6000,
        credit_max: 5000,
        amount_note: "Up to $5,000 in cloud credits.",
        covers: ["cpu"],
        requirements: ["Early-stage company"],
        funding_rule: "none",
        term: null,
        traps: { card_required: null, expiry: null, overage: "unknown", trains_on_data: null, other: [] },
        link: "https://example.com/apply",
        source: "https://example.com/program",
        checked: "2026-12-09",
        apply_steps: ["Open the apply page.", "Submit the form."],
        url: "/guides/startup-credits/",
      }).success,
    ).toBe(false);
  });
});

describe("fan rating criteria and scoring", () => {
  it("sums startup, investor, and sponsor weights to exactly 1", () => {
    expect(STARTUP_CRITERIA.reduce((sum, c) => sum + c.weight, 0)).toBe(1);
    expect(INVESTOR_CRITERIA.reduce((sum, c) => sum + c.weight, 0)).toBe(1);
    expect(SPONSOR_CRITERIA.reduce((sum, c) => sum + c.weight, 0)).toBeCloseTo(1, 10);
    expect(STARTUP_CRITERIA).toHaveLength(7);
    expect(INVESTOR_CRITERIA).toHaveLength(7);
    expect(SPONSOR_CRITERIA).toHaveLength(7);
  });

  it("computes a weighted score", () => {
    expect(weightedScore(STARTUP_CRITERIA, startupRatings)).toBeCloseTo(4);
    expect(weightedScore([{ id: "one", weight: 0.25 }, { id: "two", weight: 0.75 }], { one: 2, two: 4 })).toBe(3.5);
    expect(() => weightedScore([{ id: "one", weight: 1 }], {})).toThrow(/missing rating/u);
  });

  it("computes a Bayesian score with the default minimum", () => {
    expect(BAYESIAN_MIN_RATINGS).toBe(10);
    expect(bayesianScore(4, 10, 3)).toBe(3.5);
    expect(bayesianScore(5, 0, 3)).toBe(3);
    expect(bayesianScore(4, 5, 2, 5)).toBe(3);
    expect(() => bayesianScore(4, 5, 2, 0)).toThrow(/positive/u);
  });
});

describe("FanRatingSubmissionSchema", () => {
  it("accepts a complete startup rating", () => {
    const submission = FanRatingSubmissionSchema.parse({
      target_type: "startup",
      target_id: "example-startup",
      ratings: startupRatings,
      comment: "Clear product progress.",
    });
    expect(submission.target_id).toBe("example-startup");
  });

  it("accepts a complete investor or sponsor rating and rejects missing criteria", () => {
    expect(
      FanRatingSubmissionSchema.parse({ target_type: "investor", target_id: "example-vc", ratings: investorRatings }).target_type,
    ).toBe("investor");
    expect(
      FanRatingSubmissionSchema.parse({ target_type: "sponsor", target_id: "example-sponsor", ratings: sponsorRatings }).target_type,
    ).toBe("sponsor");
    const incomplete = { ...startupRatings };
    delete incomplete.momentum;
    expect(
      FanRatingSubmissionSchema.safeParse({ target_type: "startup", target_id: "example-startup", ratings: incomplete }).success,
    ).toBe(false);
  });
});

describe("SponsorEntrySchema, SponsorEditionSchema, and openSponsors", () => {
  it("validates sponsor records, unranked editions, and region resolution", () => {
    expect(SPONSOR_LEADERBOARD_JSON_PATH).toBe("/data/sponsor-leaderboard.json");
    const sponsor = SponsorEntrySchema.parse({
      id: "example-sponsor",
      name: "Example Sponsor",
      website: "https://example.org/sponsor",
      hq_city: "Centennial",
      sponsor_type: "corporate-partner",
      support_types: ["event-backing", "mentorship"],
      description: "Centennial sponsor backing founder programs across Colorado.",
      sources: ["https://example.org/sponsor"],
    });
    const edition = SponsorEditionSchema.parse({
      id: "2026-directory",
      title: "Colorado Community Sponsor Directory",
      kind: "honorees",
      published: "2026-12-11",
      summary: "Unranked directory of community sponsors.",
      method: "Alphabetical listing.",
      entries: [{ sponsor: "example-sponsor", name: "Example Sponsor" }],
    });
    expect(
      SponsorEditionSchema.safeParse({
        ...edition,
        entries: [{ sponsor: "example-sponsor", rank: 1 }],
      }).success,
    ).toBe(false);

    const shaped = openSponsors([sponsor], [edition]);
    expect(shaped).toHaveLength(1);
    expect(OpenSponsorSchema.parse(shaped[0]).region).toBe("graviton-upland");
    expect(shaped[0]!.groups).toEqual(["Colorado Community Sponsor Directory"]);
  });
});

describe("investor tiers, recency decay, and visibility policy (#167)", () => {
  it("maps every score boundary on [1, 5] cleanly to its Founder Rating Tier", () => {
    expect(INVESTOR_RATING_TIERS.map((t) => t.id)).toEqual([
      "peak-backer",
      "basecamp-ally",
      "trail-partner",
      "rocky-path",
      "greedy-goblin",
    ]);
    expect(investorTierForScore(5).id).toBe("peak-backer");
    expect(investorTierForScore(4.3).id).toBe("peak-backer");
    expect(investorTierForScore(4.29).id).toBe("basecamp-ally");
    expect(investorTierForScore(3.6).id).toBe("basecamp-ally");
    expect(investorTierForScore(2.8).id).toBe("trail-partner");
    expect(investorTierForScore(2.0).id).toBe("rocky-path");
    expect(investorTierForScore(1.0).id).toBe("greedy-goblin");
    expect(() => investorTierForScore(0.9)).toThrow(/between 1 and 5/u);
    expect(() => investorTierForScore(5.1)).toThrow(/between 1 and 5/u);
  });

  it("applies 24-month exponential half-life decay and computes decayed means", () => {
    expect(INVESTOR_DECAY_HALF_LIFE_MONTHS).toBe(24);
    expect(recencyDecayWeight(0)).toBe(1);
    expect(recencyDecayWeight(24)).toBeCloseTo(0.5);
    expect(recencyDecayWeight(48)).toBeCloseTo(0.25);
    expect(decayedWeightedMean([])).toBeNull();
    expect(
      decayedWeightedMean([
        { score: 5, monthsAgo: 0 },
        { score: 2, monthsAgo: 24 },
      ]),
    ).toBeCloseTo(4);
    expect(() => recencyDecayWeight(-1)).toThrow(/nonnegative/u);
  });

  it("requires N >= 5 verified ratings and publishes all five tiers in default full-public mode", () => {
    expect(INVESTOR_RATING_MIN_PUBLIC).toBe(5);
    expect(DEFAULT_INVESTOR_VISIBILITY_MODE).toBe("full-public");
    const peak = investorTierForScore(4.5);
    const rocky = investorTierForScore(2.4);
    const goblin = investorTierForScore(1.5);
    expect(isInvestorTierVisible(peak, 4)).toBe(false);
    expect(isInvestorTierVisible(peak, 5)).toBe(true);
    expect(isInvestorTierVisible(rocky, 5)).toBe(true);
    expect(isInvestorTierVisible(goblin, 5)).toBe(true);
    expect(isInvestorTierVisible(rocky, 12, "top-public")).toBe(false);
    expect(isInvestorTierVisible(goblin, 12, "top-public")).toBe(false);
    expect(isInvestorTierVisible(rocky, 5, "full-public")).toBe(true);
    expect(isInvestorTierVisible(goblin, 5, "full-public")).toBe(true);
  });

  it("provides unique labels, low/high anchors, and board-tailored tiers for all 7 leaderboards", () => {
    for (const targetType of FAN_RATING_TARGET_TYPES) {
      const criteria = criteriaFor(targetType);
      expect(criteria, targetType).toHaveLength(7);
      const sum = criteria.reduce((acc, c) => acc + c.weight, 0);
      expect(sum, targetType).toBeCloseTo(1, 10);
      for (const criterion of criteria) {
        expect(criterion.label.length, `${targetType}.${criterion.id} label`).toBeGreaterThan(0);
        expect(criterion.lowAnchor.length, `${targetType}.${criterion.id} lowAnchor`).toBeGreaterThan(0);
        expect(criterion.highAnchor.length, `${targetType}.${criterion.id} highAnchor`).toBeGreaterThan(0);
      }

      const boardTiers = tiersFor(targetType);
      expect(boardTiers.map((t) => t.id), targetType).toEqual([
        "peak-backer",
        "basecamp-ally",
        "trail-partner",
        "rocky-path",
        "greedy-goblin",
      ]);
      expect(boardTiers.map((t) => t.mascot), targetType).toEqual([
        "titan",
        "dwarf",
        "gnome",
        "gremlin",
        "goblin",
      ]);
      expect(boardTiers.map((t) => t.mascotLabel), targetType).toEqual([
        "Titan",
        "Dwarf",
        "Gnome",
        "Gremlin",
        "Goblin",
      ]);
      expect(tierForTargetScore(targetType, 4.5).id).toBe("peak-backer");
      expect(tierForTargetScore(targetType, 1.5).id).toBe("greedy-goblin");
    }
    expect(tierForTargetScore("startup", 4.5).label).toBe("Rocket Titan");
    expect(tierForTargetScore("investor", 4.5).label).toBe("Backer Titan");
    expect(tierForTargetScore("investor", 1.5).label).toBe("Greedy Goblin");
    expect(tierForTargetScore("angel-investor", 4.5).label).toBe("Angel Titan");
    expect(tierForTargetScore("mentor", 4.5).label).toBe("Guide Titan");
    expect(tierForTargetScore("sponsor", 4.5).label).toBe("Patron Titan");
    expect(tierForTargetScore("economic-development", 4.5).label).toBe("Civic Titan");
    expect(tierForTargetScore("contributor", 4.5).label).toBe("Shipper Titan");
    expect(() => tierForTargetScore("startup", 0.5)).toThrow(/between 1 and 5/u);
    expect(() => tierForTargetScore("startup", 5.5)).toThrow(/between 1 and 5/u);
  });
});

describe("Contributor Leaderboard contracts & World Impact Karma criteria", () => {
  it("computes |additions| + |deletions| equally and filters bots", () => {
    expect(CONTRIBUTOR_LEADERBOARD_JSON_PATH).toBe("/data/contributor-leaderboard.json");
    expect(computeLinesChanged(120, 80)).toBe(200);
    expect(computeLinesChanged(0, -150)).toBe(150);
    expect(isBotContributor("dependabot[bot]")).toBe(true);
    expect(isBotContributor("devin-ai-integration")).toBe(true);
    expect(isBotContributor("claude", "User")).toBe(true);
    expect(isBotContributor("@claude", "User")).toBe(true);
    expect(isBotContributor("ci-helper", "Bot")).toBe(true);
    expect(isBotContributor("Soul-Craft", "User")).toBe(false);
    expect(normalizeContributorId("Soul-Craft")).toBe("soul-craft");
    const longId = normalizeContributorId(`---a---${"b".repeat(100)}---`);
    expect(longId.length).toBeLessThanOrEqual(80);
    expect(longId.endsWith("-")).toBe(false);
  });

  it("validates 7 contributor criteria summing to 1.0 and snapshot schema", () => {
    expect(CONTRIBUTOR_CRITERIA).toHaveLength(7);
    const weightSum = CONTRIBUTOR_CRITERIA.reduce((sum, c) => sum + c.weight, 0);
    expect(weightSum).toBeCloseTo(1, 10);
    expect(criteriaFor("contributor")).toEqual(CONTRIBUTOR_CRITERIA);

    const contributorRatings = Object.fromEntries(CONTRIBUTOR_CRITERIA.map((c) => [c.id, 5]));
    expect(
      FanRatingSubmissionSchema.parse({
        target_type: "contributor",
        target_id: "soul-craft",
        ratings: contributorRatings,
      }).target_type,
    ).toBe("contributor");

    const parsed = ContributorLeaderboardSnapshotSchema.parse({
      generated_at: "2026-12-14T00:00:00Z",
      org: "Colorado-Startups",
      repos_scanned: 27,
      window_weeks: 52,
      formula: "abs(additions) + abs(deletions)",
      contributors: [
        {
          id: "soul-craft",
          login: "Soul-Craft",
          avatar_url: "https://example.com/avatar.png",
          profile_url: "https://github.com/Soul-Craft",
          additions: 100,
          deletions: 50,
          lines_changed: 150,
          past_year_additions: 100,
          past_year_deletions: 50,
          past_year_lines_changed: 150,
          commits: 4,
          repos_count: 1,
          top_repos: [
            {
              repo: "website",
              additions: 100,
              deletions: 50,
              lines_changed: 150,
              past_year_additions: 100,
              past_year_deletions: 50,
              past_year_lines_changed: 150,
              commits: 4,
            },
          ],
        },
      ],
    });
    expect(parsed.contributors[0]!.lines_changed).toBe(150);
  });
});
