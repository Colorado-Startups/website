// L19: the application contract in packages/shared/src/apply.ts, and its
// agreement with data/team/positions.yaml. Fixtures use example.org and
// invented names only; no real person's contact data belongs in a test.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ApplicationSchema,
  APPLY_LIMITS,
  APPLY_ROLE_IDS,
  CORE_COURSES,
  COURSE_IDS,
  COURSE_TITLES,
  COURSE_URLS,
  courseUrl,
  LINK_HOSTS,
  parseBadgeLink,
  parseHttpsLink,
  parseLinkedInLink,
  PositionSchema,
  REQUIRED_COURSES,
  withHttps,
} from "@cs/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const positions = (parse(readFileSync(new URL("../../../../data/team/positions.yaml", import.meta.url), "utf8")) as unknown[]).map(
  (p) => PositionSchema.parse(p),
);

const SITE = new URL("../../../", import.meta.url);
const REPO = new URL("../", SITE);
const badge = (n: number) => `https://learn.microsoft.com/en-us/users/test/achievements/TEST-000${n}`;
const liCert = (id: string) => `https://www.linkedin.com/learning/certificates/${id}`;
const hfCert = (id: string) => `https://huggingface.co/datasets/mcp-course/certificates/resolve/main/${id}.pdf`;

const valid = (over: Record<string, unknown> = {}) => ({
  role: "fluxon-ridge-connector",
  name: "Test Applicant",
  email: "applicant@example.org",
  based_in: "Colorado Springs",
  linkedin: null,
  why: "I go to every founder event in town.",
  badges: {
    "linkedin-microsoft-genai": liCert("5f67cc27d442862b92fa4d1fdf400681ca82d243f762dc1eb29364778ef6e327"),
    "huggingface-mcp-unit-1": hfCert("test-applicant"),
    "github-contribute-open-source": badge(2),
    "github-mcp-server": badge(3),
  },
  anything_else: null,
  consent: true,
  ...over,
});

describe("the seats and their courses", () => {
  it("names the 33 seats Paul opened for applications", () => {
    expect([...APPLY_ROLE_IDS]).toEqual([
      "linkedin-network-captain",
      "slack-community-lead",
      "community-organizer",
      "photon-mountain-connector",
      "fluxon-ridge-connector",
      "plasma-prairie-connector",
      "neuron-basin-connector",
      "graviton-upland-connector",
      "therma-mesa-connector",
      "zeolite-plateau-connector",
      "boulder-host",
      "denver-host",
      "golden-host",
      "downtown-springs-host",
      "north-springs-host",
      "south-springs-host",
      "fort-collins-host",
      "loveland-host",
      "windsor-host",
      "aurora-host",
      "glendale-host",
      "centennial-host",
      "lone-tree-host",
      "bayfield-host",
      "durango-host",
      "fruita-host",
      "grand-junction-host",
      "events-maintainer",
      "investors-maintainer",
      "perks-maintainer",
      "resources-maintainer",
      "startups-maintainer",
      "website-maintainer",
    ]);
  });

  it("gives every seat the four free zero-coding LinkedIn, Hugging Face, and Microsoft Learn courses", () => {
    expect([...CORE_COURSES]).toEqual([
      "linkedin-microsoft-genai",
      "huggingface-mcp-unit-1",
      "github-contribute-open-source",
      "github-mcp-server",
    ]);
    for (const role of APPLY_ROLE_IDS) expect(REQUIRED_COURSES[role]).toEqual([...CORE_COURSES]);
  });

  it("titles and links every course on LinkedIn Learning, Hugging Face, or Microsoft Learn, read 2026-12-10", () => {
    expect(COURSE_TITLES).toEqual({
      "linkedin-microsoft-genai": "Career Essentials in Generative AI by Microsoft and LinkedIn",
      "huggingface-mcp-unit-1": "Hugging Face MCP Course: Unit 1 (Fundamentals)",
      "github-contribute-open-source": "Contribute to an open-source project on GitHub",
      "github-mcp-server": "Introduction to MCP Server",
    });
    for (const id of COURSE_IDS) expect(courseUrl(id)).toBe(COURSE_URLS[id]);
  });
});

describe("positions.yaml agrees with REQUIRED_COURSES", () => {
  const applying = positions.filter((p) => p.apply);

  it("gives all 33 seats an apply block, each open and unpaid in its copy", () => {
    expect(applying.map((p) => p.id).sort()).toEqual([...APPLY_ROLE_IDS].sort());
    expect(positions.filter((p) => p.status === "open" && !p.apply?.open)).toEqual([]);
    for (const p of applying) expect(p.apply?.open, p.id).toBe(true);
  });

  it("keeps every city lead title to at most two words plus Lead", () => {
    const hosts = positions.filter((p) => p.area === "city");
    expect(hosts).toHaveLength(17);
    for (const host of hosts) {
      expect(host.title, host.id).toMatch(/ Lead$/);
      expect(host.title, host.id).not.toMatch(/[&/]/);
      expect(host.title.trim().split(/\s+/).length, host.id).toBeLessThanOrEqual(3);
    }
  });

  it("has one public GitHub repo maintainer seat for each core project repo", () => {
    expect(
      positions
        .filter((p) => p.area === "project")
        .map((p) => p.id)
        .sort(),
    ).toEqual([
      "events-maintainer",
      "investors-maintainer",
      "perks-maintainer",
      "resources-maintainer",
      "startups-maintainer",
      "website-maintainer",
    ]);
  });

  it("lists the same courses, in the same order, as the Worker requires", () => {
    for (const p of applying) {
      expect(p.apply?.courses, p.id).toEqual([...REQUIRED_COURSES[p.id as (typeof APPLY_ROLE_IDS)[number]]]);
    }
  });

  it("titles the seats as Paul named them", () => {
    const titles = Object.fromEntries(applying.map((p) => [p.id, p.title]));
    expect(titles).toEqual({
      "linkedin-network-captain": "LinkedIn Network Captain",
      "slack-community-lead": "Slack Basecamp Captain",
      "community-organizer": "Statewide Community Captain",
      "photon-mountain-connector": "Photon Mountain Connector",
      "fluxon-ridge-connector": "Fluxon Ridge Connector",
      "plasma-prairie-connector": "Plasma Prairie Connector",
      "neuron-basin-connector": "Neuron Basin Connector",
      "graviton-upland-connector": "Graviton Upland Connector",
      "therma-mesa-connector": "Therma Mesa Connector",
      "zeolite-plateau-connector": "Zeolite Plateau Connector",
      "boulder-host": "Boulder Lead",
      "denver-host": "Denver Lead",
      "golden-host": "Golden Lead",
      "downtown-springs-host": "Downtown Springs Lead",
      "north-springs-host": "North Springs Lead",
      "south-springs-host": "South Springs Lead",
      "fort-collins-host": "Fort Collins Lead",
      "loveland-host": "Loveland Lead",
      "windsor-host": "Windsor Lead",
      "aurora-host": "Aurora Lead",
      "glendale-host": "Glendale Lead",
      "centennial-host": "Centennial Lead",
      "lone-tree-host": "Lone Tree Lead",
      "bayfield-host": "Bayfield Lead",
      "durango-host": "Durango Lead",
      "fruita-host": "Fruita Lead",
      "grand-junction-host": "Grand Junction Lead",
      "events-maintainer": "Events Maintainer",
      "investors-maintainer": "Investors Maintainer",
      "perks-maintainer": "Perks Maintainer",
      "resources-maintainer": "Resources Maintainer",
      "startups-maintainer": "Startups Maintainer",
      "website-maintainer": "Website Maintainer",
    });
  });

  it("refuses a course id that is not a course in COURSE_IDS", () => {
    const seat = { ...applying[0], apply: { open: true, courses: ["unknown-course"] } };
    expect(PositionSchema.safeParse(seat).success).toBe(false);
  });

  // Old ids appear in tests only to prove they are rejected or not
  // preselected (orchestrator's L19 review, item 8). Nowhere else.
  const OLD_IDS = ["slack-moderator", "linkedin-moderator", "organizer-photon-mountain", "organizer-fluxon-ridge", "organizer-plasma-prairie"];

  it("keeps the old seat ids out of the data", () => {
    const ids = positions.map((p) => p.id);
    for (const old of OLD_IDS) expect(ids).not.toContain(old);
  });

  it("keeps the old seat ids out of every source, data and runbook file", () => {
    const roots = ["site/src", "site/worker", "packages/shared/src", "data", "ops/runbooks", "site/migrations"];
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else files.push(full);
      }
    };
    // The public export leaves ops/ out, so scan only the roots that exist.
    for (const root of roots) if (existsSync(new URL(root, REPO))) walk(fileURLToPath(new URL(root, REPO)));
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const old of OLD_IDS) expect(text.includes(old), `${old} in ${file}`).toBe(false);
    }
  });

  // Decision 45's regions, beside which the region pages show these cards.
  it("covers each Connector's whole region: every city, or Paul's anchor cities and the rest of the region", () => {
    const regionsDir = new URL("data/regions/", REPO);
    for (const p of applying.filter((x) => x.area === "region")) {
      const region = parse(readFileSync(new URL(`${p.region}.yaml`, regionsDir), "utf8")) as { name: string; cities: string[] };
      const everyCity = region.cities.every((c) => p.summary.includes(c));
      const anchorsAndRest = p.summary.includes(`and the rest of ${region.name}`);
      expect(everyCity || anchorsAndRest, `${p.id}: ${p.summary}`).toBe(true);
    }
  });
});

describe("parseHttpsLink", () => {
  it("keeps an https link, normalized by URL()", () => {
    expect(parseHttpsLink("  https://Verify.Example.org/badge?id=7  ")).toBe("https://verify.example.org/badge?id=7");
  });

  // #138: people paste a LinkedIn link from the app or type it bare.
  it("adds https:// to a link typed without a scheme", () => {
    expect(parseHttpsLink("linkedin.com/in/someone")).toBe("https://linkedin.com/in/someone");
    expect(parseHttpsLink(" www.linkedin.com/in/someone ")).toBe("https://www.linkedin.com/in/someone");
  });

  it.each([
    ["an http link", "http://verify.example.org/badge"],
    ["a javascript: link", "javascript:alert(1)"],
    ["a data: link", "data:text/html,hi"],
    ["a bare host with no dot", "localhost/badge"],
    ["a link with a password", "https://user:pw@verify.example.org/"],
    ["a host with no dot", "https://localhost/badge"],
    ["a host ending in a dot", "https://example.org./badge"],
    ["a link with a space", "https://verify.example.org/a b"],
    ["an over-long link", `https://verify.example.org/${"a".repeat(APPLY_LIMITS.link)}`],
    ["an empty value", ""],
    ["a link with a port", "https://verify.example.org:8443/badge"],
  ])("refuses %s", (_label, value) => {
    expect(parseHttpsLink(value)).toBeNull();
  });
});

describe("LINK_HOSTS: where an applicant's links may point", () => {
  it("allows LinkedIn Learning, Hugging Face, and Microsoft Learn for credentials and LinkedIn for profiles, nothing else", () => {
    expect(LINK_HOSTS).toEqual({
      badge: ["www.linkedin.com", "linkedin.com", "huggingface.co", "learn.microsoft.com"],
      linkedin: ["linkedin.com"],
    });
  });

  it.each([
    "https://www.linkedin.com/learning/certificates/5f67cc27d442862b92fa4d1fdf400681ca82d243f762dc1eb29364778ef6e327",
    "https://linkedin.com/learning/certificates/abc123",
    "https://learn.microsoft.com/en-us/users/test/achievements/ABC123",
    "https://LEARN.microsoft.com/en-us/users/test/trophies/42",
    "https://huggingface.co/datasets/mcp-course/certificates/resolve/main/user.pdf",
  ])(
    "accepts the credential link %s",
    (value) => {
      expect(parseBadgeLink(value)).toBe(new URL(value).href);
    },
  );

  it.each([
    ["a lookalike suffix on LinkedIn", "https://linkedin.com.evil.example/learning/certificates/1"],
    ["a lookalike suffix on www.linkedin.com", "https://www.linkedin.com.evil.example/learning/certificates/1"],
    ["a subdomain of LinkedIn other than www", "https://evil.linkedin.com/learning/certificates/1"],
    ["a lookalike suffix on Microsoft Learn", "https://learn.microsoft.com.evil.example/en-us/users/x"],
    ["a subdomain of Microsoft Learn", "https://evil.learn.microsoft.com/en-us/users/x"],
    ["a lookalike suffix on Hugging Face", "https://huggingface.co.evil.example/cert/1"],
    ["a subdomain of Hugging Face", "https://evil.huggingface.co/cert/1"],
    ["a sibling host", "https://microsoft.com/verify/1"],
    ["a near-miss domain", "https://huggingface.com/cert/1"],
    ["a hyphenated lookalike", "https://huggingface-co.com/verify/1"],
    ["a punycode lookalike", "https://xn--huggingface-xyz.com/verify/1"],
    ["http", "http://www.linkedin.com/learning/certificates/1"],
    ["http on learn.microsoft.com", "http://learn.microsoft.com/en-us/users/x/achievements/1"],
    ["a port", "https://learn.microsoft.com:8443/en-us/users/x"],
    ["no path on LinkedIn", "https://www.linkedin.com/"],
    ["no path on Microsoft Learn", "https://learn.microsoft.com/"],
    ["no path on Hugging Face", "https://huggingface.co/"],
    ["an unrelated credential host", "https://verify.skilljar.com/c/abc123"],
  ])("refuses a credential link with %s", (_label, value) => {
    expect(parseBadgeLink(value)).toBeNull();
  });

  it.each(["https://www.linkedin.com/in/test-applicant", "https://linkedin.com/in/test-applicant", "https://in.linkedin.com/in/test"])(
    "accepts the LinkedIn link %s",
    (value) => {
      expect(parseLinkedInLink(value)).toBe(value);
    },
  );

  it.each([
    ["a lookalike suffix", "https://linkedin.com.evil.example/in/x"],
    ["a lookalike prefix", "https://evillinkedin.com/in/x"],
    ["a short-link host", "https://lnkd.in/abc"],
    ["http", "http://www.linkedin.com/in/x"],
    ["no path", "https://www.linkedin.com/"],
    ["a port", "https://www.linkedin.com:444/in/x"],
  ])("refuses a LinkedIn link with %s", (_label, value) => {
    expect(parseLinkedInLink(value)).toBeNull();
  });
});

describe("0400, 0800, 0900, 1000, 1200, and 2300 applications migrations agree with the contract", () => {
  const sql400 = readFileSync(new URL("migrations/0400_applications.sql", SITE), "utf8");
  const sql800 = readFileSync(new URL("migrations/0800_applications_roles.sql", SITE), "utf8");
  const sql900 = readFileSync(new URL("migrations/0900_applications_roles.sql", SITE), "utf8");
  const sql1000 = readFileSync(new URL("migrations/1000_applications_roles.sql", SITE), "utf8");
  const sql1200 = readFileSync(new URL("migrations/1200_applications_roles_helios_caldera.sql", SITE), "utf8");
  const sql2300 = readFileSync(new URL("migrations/2300_applications_roles_regions_v2.sql", SITE), "utf8");

  it("checks role against exactly APPLY_ROLE_IDS in 2300_applications_roles_regions_v2.sql", () => {
    const list = sql2300.match(/CHECK \(role IN \(([^)]+)\)\)/)?.[1] ?? "";
    expect(list.split(",").map((v) => v.trim().replace(/'/g, ""))).toEqual([...APPLY_ROLE_IDS]);
  });

  it("checks badges is JSON and that a decided row keeps no applicant field", () => {
    for (const sql of [sql400, sql800, sql900, sql1000, sql1200, sql2300]) {
      expect(sql).toContain("CHECK (badges IS NULL OR json_valid(badges))");
      const decided = sql.slice(sql.indexOf("status IN ('new', 'reviewing')"));
      for (const col of ["name", "email", "based_in", "linkedin", "why", "badges", "anything_else"]) {
        expect(decided, col).toContain(`${col} IS NULL`);
      }
    }
  });
});

describe("ApplicationSchema", () => {
  it("accepts a complete application", () => {
    expect(ApplicationSchema.safeParse(valid()).success).toBe(true);
  });

  it("accepts an https LinkedIn link and an answer to anything else", () => {
    const got = ApplicationSchema.safeParse(
      valid({ linkedin: "https://www.linkedin.com/in/test-applicant", anything_else: "Weekends work best." }),
    );
    expect(got.success).toBe(true);
  });

  it.each([
    // An old seat id, kept here to prove it is rejected (review item 8).
    ["an unknown seat", { role: "slack-moderator" }],
    ["a missing name", { name: "" }],
    ["a bad email", { email: "not-an-email" }],
    ["a missing city", { based_in: "" }],
    ["an http LinkedIn link", { linkedin: "http://www.linkedin.com/in/test-applicant" }],
    ["a LinkedIn link on another host", { linkedin: "https://linkedin.com.evil.example/in/test-applicant" }],
    ["a missing why", { why: "" }],
    ["a why over the cap", { why: "x".repeat(APPLY_LIMITS.why + 1) }],
    ["anything else over the cap", { anything_else: "x".repeat(APPLY_LIMITS.anythingElse + 1) }],
    ["no consent", { consent: false }],
  ])("refuses %s", (_label, over) => {
    expect(ApplicationSchema.safeParse(valid(over)).success).toBe(false);
  });

  it("requires every required course for the chosen seat", () => {
    const { "huggingface-mcp-unit-1": _dropped, ...missingOne } = valid().badges;
    expect(ApplicationSchema.safeParse(valid({ badges: missingOne })).success).toBe(false);

    const extra = { ...valid().badges, "unknown-course": badge(4) };
    expect(ApplicationSchema.safeParse(valid({ badges: extra })).success).toBe(false);

    expect(ApplicationSchema.safeParse(valid({ role: "slack-community-lead" })).success).toBe(true);
  });

  it("refuses a credential link that is not https, or not on an allowed host", () => {
    for (const link of ["http://www.linkedin.com/learning/certificates/1", "https://verify.example.org/badges/1"]) {
      const badges = { ...valid().badges, "linkedin-microsoft-genai": link };
      expect(ApplicationSchema.safeParse(valid({ badges })).success, link).toBe(false);
    }
  });
});

describe("withHttps", () => {
  it("adds https:// only when the value has no scheme", () => {
    expect(withHttps("acme.com")).toBe("https://acme.com");
    expect(withHttps(" acme.com/a ")).toBe("https://acme.com/a");
    for (const kept of ["", "https://acme.com", "http://acme.com", "javascript:alert(1)", "mailto:a@acme.com"]) {
      expect(withHttps(kept), kept).toBe(kept);
    }
  });
});
