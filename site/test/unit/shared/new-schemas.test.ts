// P0 shared contracts for investors, perks and fan ratings. These tests pin
// the public shapes before data producers and pages depend on them.
import { describe, expect, it } from "vitest";

import {
  BAYESIAN_MIN_RATINGS,
  bayesianScore,
  CompanySchema,
  FanRatingSubmissionSchema,
  INVESTOR_CRITERIA,
  InvestorEditionSchema,
  InvestorNominationSchema,
  InvestorSchema,
  OpenPerkSchema,
  STARTUP_CRITERIA,
  weightedScore,
} from "@cs/shared";

const startupRatings = Object.fromEntries(STARTUP_CRITERIA.map((c) => [c.id, 4]));
const investorRatings = Object.fromEntries(INVESTOR_CRITERIA.map((c) => [c.id, 5]));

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
  it("requires exact private figures and all three attestations", () => {
    const nomination = {
      firm_name: "Example VC",
      website: "https://example.com",
      hq_city: "Boulder",
      hq_county: "Boulder",
      investor_type: "vc",
      base_year: 2025,
      colorado_deployed_3yr_usd: 2500000,
      colorado_deals_3yr_count: 8,
      total_aum_usd: 75000000,
      contact_name: "A Partner",
      contact_email: "partner@example.com",
      colorado_only_attestation: true,
      consent_to_publish: true,
      attestation: true,
    };
    expect(InvestorNominationSchema.parse(nomination).firm_name).toBe("Example VC");
    expect(InvestorNominationSchema.safeParse({ ...nomination, attestation: false }).success).toBe(false);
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
  it("sums startup and investor weights to exactly 1", () => {
    expect(STARTUP_CRITERIA.reduce((sum, c) => sum + c.weight, 0)).toBe(1);
    expect(INVESTOR_CRITERIA.reduce((sum, c) => sum + c.weight, 0)).toBe(1);
    expect(STARTUP_CRITERIA).toHaveLength(7);
    expect(INVESTOR_CRITERIA).toHaveLength(7);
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

  it("accepts a complete investor rating and rejects missing criteria", () => {
    expect(
      FanRatingSubmissionSchema.parse({ target_type: "investor", target_id: "example-vc", ratings: investorRatings }).target_type,
    ).toBe("investor");
    const incomplete = { ...startupRatings };
    delete incomplete.momentum;
    expect(
      FanRatingSubmissionSchema.safeParse({ target_type: "startup", target_id: "example-startup", ratings: incomplete }).success,
    ).toBe(false);
  });
});
