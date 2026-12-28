import { describe, expect, it } from "vitest";

import {
  COLORADO_REGION_CHOICES,
  CommunityJoinPayloadSchema,
  DESCRIBES_CHOICES,
  HeroCommunityJoinSchema,
  normalizeLinkedInUrl,
  normalizeWebsiteUrl,
  parseCanonicalRegion,
  parseCommunityJoinFormData,
  PLACE_TYPE_CHOICES,
  resolveCanonicalRegion,
} from "../../../src/lib/community/join-schema";

const BASE_CONSENT = {
  consent_code_of_conduct: true as const,
  consent_terms: true as const,
  consent_privacy: true as const,
};

describe("community join schema", () => {
  it("lists all 7 canonical Colorado regions plus Elsewhere in Colorado", () => {
    expect(COLORADO_REGION_CHOICES.map(([id]) => id)).toEqual([
      "photon-mountain",
      "fluxon-ridge",
      "plasma-prairie",
      "neuron-basin",
      "graviton-upland",
      "therma-mesa",
      "zeolite-plateau",
      "elsewhere-co",
    ]);
  });

  it("uses the updated Place and What best describes you labels", () => {
    expect(PLACE_TYPE_CHOICES.map(([, label]) => label)).toEqual([
      "Colorado",
      "National",
      "International",
    ]);
    expect(DESCRIBES_CHOICES.map(([, label]) => label)).toEqual([
      "Founder - Building a startup",
      "Operator - Employee at a startup",
      "Investor - Investing in startups",
      "Service Provider - Providing services to startups",
      "Supporter - Supporting the startup ecosystem and community",
      "Student - Learning about startups",
      "Other",
    ]);
  });

  it("validates and normalizes LinkedIn URLs text-only", () => {
    expect(normalizeLinkedInUrl("linkedin.com/in/ada-lovelace")).toBe("https://linkedin.com/in/ada-lovelace");
    expect(normalizeLinkedInUrl("https://www.linkedin.com/in/grace-hopper")).toBe(
      "https://www.linkedin.com/in/grace-hopper",
    );
    expect(normalizeLinkedInUrl("https://example.com/in/nope")).toBeNull();
    expect(normalizeLinkedInUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeLinkedInUrl("https://linkedin.com/")).toBeNull();
    expect(normalizeLinkedInUrl("linkedin.com/in/jane doe")).toBeNull();
    expect(normalizeLinkedInUrl("https://linkedin.com/in/jane\tdoe")).toBeNull();
    expect(normalizeLinkedInUrl("https://linkedin.com:8443/in/jane-doe")).toBeNull();
    // 295-char bare LinkedIn URL exceeds 300 chars once https:// is prepended.
    const prefix = "linkedin.com/in/";
    const bareLong = `${prefix}${"a".repeat(295 - prefix.length)}`;
    expect(bareLong.length).toBe(295);
    expect(normalizeLinkedInUrl(bareLong)).toBeNull();
  });

  it("validates and normalizes company website URLs text-only", () => {
    expect(normalizeWebsiteUrl("example.com")).toBe("https://example.com/");
    expect(normalizeWebsiteUrl("https://coloradostartups.org/about")).toBe("https://coloradostartups.org/about");
    expect(normalizeWebsiteUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeWebsiteUrl("data:text/html,hi")).toBeNull();
    expect(normalizeWebsiteUrl(["https://", "acct", ":", "pw", "@example.com"].join(""))).toBeNull();
    expect(normalizeWebsiteUrl("not-a-domain")).toBeNull();
    expect(normalizeWebsiteUrl("https://example.com/path with space")).toBeNull();
    expect(normalizeWebsiteUrl("https://example.com:8080/")).toBeNull();
  });

  it("resolves canonical region strings across Colorado, US State, and International", () => {
    expect(resolveCanonicalRegion({ place_type: "colorado", colorado_region: "photon-mountain" })).toBe(
      "photon-mountain",
    );
    expect(resolveCanonicalRegion({ place_type: "colorado", colorado_region: "elsewhere-co" })).toBe("elsewhere-co");
    expect(resolveCanonicalRegion({ place_type: "us_state", us_state: "CA" })).toBe("us:CA");
    expect(resolveCanonicalRegion({ place_type: "international", country: "Canada" })).toBe("intl:Canada");
    expect(resolveCanonicalRegion({ region: "legacy-region" })).toBe("legacy-region");
  });

  it("parses canonical region strings back into structured Place fields", () => {
    expect(parseCanonicalRegion("zeolite-plateau")).toEqual({
      place_type: "colorado",
      colorado_region: "zeolite-plateau",
      us_state: "",
      country: "",
    });
    expect(parseCanonicalRegion("us:TX")).toEqual({
      place_type: "us_state",
      colorado_region: "",
      us_state: "TX",
      country: "",
    });
    expect(parseCanonicalRegion("intl:Germany")).toEqual({
      place_type: "international",
      colorado_region: "",
      us_state: "",
      country: "Germany",
    });
    expect(parseCanonicalRegion(null)).toEqual({
      place_type: "",
      colorado_region: "",
      us_state: "",
      country: "",
    });
  });

  it("accepts omitted or empty password, enforces 10..256 chars when provided", () => {
    const base = {
      email: "pw@example.org",
      first_name: "Ada",
      ...BASE_CONSENT,
    };
    expect(CommunityJoinPayloadSchema.safeParse(base).success).toBe(true);
    const blank = CommunityJoinPayloadSchema.safeParse({ ...base, password: "" });
    expect(blank.success).toBe(true);
    if (blank.success) expect(blank.data.password).toBeUndefined();

    const short = CommunityJoinPayloadSchema.safeParse({ ...base, password: "short" });
    expect(short.success).toBe(false);
    expect(short.error?.issues.map((i) => i.path[0])).toContain("password");

    const ok = CommunityJoinPayloadSchema.safeParse({ ...base, password: "ValidPassword123!" });
    expect(ok.success).toBe(true);
  });

  it("requires LinkedIn only when join_slack is checked", () => {
    const withoutSlack = CommunityJoinPayloadSchema.safeParse({
      email: "founder@example.org",
      first_name: "Ada",
      join_slack: false,
      ...BASE_CONSENT,
    });
    expect(withoutSlack.success).toBe(true);

    const slackNoLinkedin = CommunityJoinPayloadSchema.safeParse({
      email: "founder@example.org",
      first_name: "Ada",
      join_slack: true,
      ...BASE_CONSENT,
    });
    expect(slackNoLinkedin.success).toBe(false);
    expect(slackNoLinkedin.error?.issues.map((i) => i.path[0])).toContain("linkedin_url");

    const slackWithLinkedin = CommunityJoinPayloadSchema.safeParse({
      email: "founder@example.org",
      first_name: "Ada",
      join_slack: true,
      linkedin_url: "linkedin.com/in/ada-lovelace",
      ...BASE_CONSENT,
    });
    expect(slackWithLinkedin.success).toBe(true);
  });

  it("enforces place sub-fields and role on HeroCommunityJoinSchema", () => {
    const validCo = HeroCommunityJoinSchema.safeParse({
      email: "ada@example.org",
      first_name: "Ada",
      last_name: "Lovelace",
      place_type: "colorado",
      colorado_region: "zeolite-plateau",
      role: "founder",
      company: "Analytical Engines",
      website_url: "https://example.org",
      newsletter_opt_in: true,
      join_slack: false,
      ...BASE_CONSENT,
    });
    expect(validCo.success).toBe(true);

    const missingCountry = HeroCommunityJoinSchema.safeParse({
      email: "ada@example.org",
      first_name: "Ada",
      last_name: "Lovelace",
      place_type: "international",
      role: "operator",
      ...BASE_CONSENT,
    });
    expect(missingCountry.success).toBe(false);
    expect(missingCountry.error?.issues.map((i) => i.path[0])).toContain("country");

    const missingUsState = HeroCommunityJoinSchema.safeParse({
      email: "ada@example.org",
      first_name: "Ada",
      last_name: "Lovelace",
      place_type: "us_state",
      role: "investor-active",
      ...BASE_CONSENT,
    });
    expect(missingUsState.success).toBe(false);
    expect(missingUsState.error?.issues.map((i) => i.path[0])).toContain("us_state");
  });

  it("parses no-JS FormData checkboxes and optional fields accurately", () => {
    const fd = new FormData();
    fd.set("email", "grace@example.org");
    fd.set("first_name", "Grace");
    fd.set("last_name", "Hopper");
    fd.set("place_type", "colorado");
    fd.set("colorado_region", "fluxon-ridge");
    fd.set("role", "founder");
    fd.set("join_slack", "on");
    fd.set("linkedin_url", "https://linkedin.com/in/grace-hopper");
    fd.set("newsletter_opt_in", "true");
    fd.set("consent_code_of_conduct", "true");
    fd.set("consent_terms", "true");
    fd.set("consent_privacy", "true");
    fd.set("cf-turnstile-response", "tok");

    const parsed = parseCommunityJoinFormData(fd);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.join_slack).toBe(true);
      expect(parsed.data.newsletter_opt_in).toBe(true);
      expect(parsed.data.colorado_region).toBe("fluxon-ridge");
    }
  });
});
