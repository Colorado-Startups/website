import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import {
  CLAIM_CERT_QUESTIONS,
  CLAIM_CERT_VERSION,
  domainKeyForHost,
  matchesOrgEmailDomain,
} from "@cs/shared";

import { createMemberSession, SESSION_COOKIE_NAME } from "../../../worker/lib/auth";
import { handle as handleDelete } from "../../../worker/routes/account/delete";
import { handle as handleExport } from "../../../worker/routes/account/export";
import { handle as handleCert } from "../../../worker/routes/claims/certification";
import { handle as handleClaims } from "../../../worker/routes/claims/index";
import { handle as handlePublicClaims } from "../../../worker/routes/claims/public";

const ORIGIN = "https://coloradostartups.org";
let ipSeq = 10;
const nextIp = () => `198.51.100.${(ipSeq++ % 220) + 1}`;

function makeReq(
  path: string,
  method: string,
  opts: { body?: unknown; cookie?: string; origin?: string } = {},
): Request {
  const headers = new Headers();
  headers.set("CF-Connecting-IP", nextIp());
  headers.set("Origin", opts.origin ?? ORIGIN);
  if (opts.cookie) headers.set("Cookie", opts.cookie);
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(opts.body);
  }
  return new Request(`${ORIGIN}${path}`, { method, headers, body });
}

const ALL_CORRECT_ANSWERS: Record<string, string> = Object.fromEntries(
  CLAIM_CERT_QUESTIONS.map((q) => [q.id, q.correctOptionId]),
);

async function seedMember(email: string, verified = true) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO community_members (id, email, display_name, email_verified_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, email, "Test Steward", verified ? now : null, now, now)
    .run();
  await env.DB.prepare(
    `INSERT INTO member_preferences (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
     VALUES (?, 0, 0, 0, 'private', ?)`,
  )
    .bind(id, now)
    .run();
  const session = await createMemberSession(env.DB, id);
  return { id, cookie: `${SESSION_COOKIE_NAME}=${session.token}` };
}

function makeFakeAssets() {
  const responses: Record<string, unknown> = {
    "/data/resources.json": [],
    "/data/companies.json": [
      {
        id: "acme-colorado",
        name: "Acme Colorado",
        website: "https://acmecolorado.example",
        hq_city: "Boulder",
        sector: "Software",
        description: "Builds tools in Colorado.",
        sources: ["https://acmecolorado.example/about"],
        groups: ["overall"],
        region: "photon-mountain",
      },
    ],
    "/data/events.json": [],
    "/data/guides.json": [],
    "/data/regions.json": [],
    "/data/investors.json": [
      {
        id: "peak-ventures",
        name: "Peak Ventures",
        website: "https://peakventures.example",
        hq_city: "Denver",
        investor_type: "vc",
        stages: ["seed"],
        sectors: ["software"],
        description: "Colorado seed investor.",
        sources: ["https://peakventures.example/about"],
        groups: ["directory"],
        region: "photon-mountain",
      },
      {
        id: "shared-slug",
        name: "Shared Slug Capital",
        website: "https://sharedslug.example",
        hq_city: "Denver",
        investor_type: "vc",
        stages: ["seed"],
        sectors: ["software"],
        description: "Colorado firm with a shared slug.",
        sources: ["https://sharedslug.example/about"],
        groups: ["directory"],
        region: "photon-mountain",
      },
    ],
    "/data/angel-investors.json": [
      {
        id: "shared-slug",
        name: "Shared Slug Angel",
        website: "https://example.org/shared-slug-angel",
        hq_city: "Boulder",
        stages: ["pre-seed", "seed"],
        check_size: "25k-50k",
        sectors: ["software"],
        description: "Individual angel investor sharing a slug with a firm.",
        sources: ["https://example.org/shared-slug-angel"],
        groups: ["2026-directory"],
        region: "photon-mountain",
      },
    ],
    "/data/sponsor-leaderboard.json": [],
    "/data/mentor-leaderboard.json": [],
    "/data/perks.json": [],
    "/data/fan-favorites.json": [],
  };

  return {
    async fetch(req: Request) {
      const path = new URL(req.url).pathname;
      if (path in responses) {
        return new Response(JSON.stringify(responses[path]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    },
  } as unknown as Fetcher;
}

async function clearClaimTables() {
  for (const t of [
    "profile_claim_edits",
    "profile_claims",
    "member_certifications",
    "member_quests",
    "member_preferences",
    "member_sessions",
    "community_members",
    "email_suppressions",
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

describe("unified profile claims & Steward Certification", () => {
  beforeEach(async () => {
    await clearClaimTables();
  });

  it("domainKeyForHost and matchesOrgEmailDomain protect consumer webmail, subdomains, shared hosts, and .colorado.gov/.co.us", () => {
    expect(domainKeyForHost("www.acmecolorado.example.")).toBe("acmecolorado.example");
    expect(domainKeyForHost("sbdc.colorado.gov")).toBe("sbdc.colorado.gov");
    expect(domainKeyForHost("foo.co.us")).toBe("foo.co.us");
    expect(matchesOrgEmailDomain("founder@acmecolorado.example", "https://www.acmecolorado.example/")).toBe(true);
    expect(matchesOrgEmailDomain("founder@gmail.com", "https://gmail.com")).toBe(false);
    expect(matchesOrgEmailDomain("agent@oedit.colorado.gov", "https://sbdc.colorado.gov/")).toBe(false);
    expect(matchesOrgEmailDomain("agent@sbdc.colorado.gov", "https://sbdc.colorado.gov/")).toBe(true);
    expect(matchesOrgEmailDomain("rep@denver.score.org", "https://coloradosprings.score.org/")).toBe(false);
    expect(matchesOrgEmailDomain("rep@coloradosprings.score.org", "https://coloradosprings.score.org/")).toBe(true);
    expect(matchesOrgEmailDomain("student@colorado.edu", "https://www.colorado.edu/dcvf/")).toBe(false);
    expect(matchesOrgEmailDomain("user@foo.co.us", "https://bar.co.us/")).toBe(false);
    expect(matchesOrgEmailDomain("user@colorado.gov", "https://colorado.gov/")).toBe(false);
    expect(matchesOrgEmailDomain("user@co.us", "https://co.us/")).toBe(false);
  });

  it("requires verified email and 5/5 Steward Certification without leaking answer key", async () => {
    const unverified = await seedMember("unverified@acmecolorado.example", false);
    const failUnverified = await handleCert(
      makeReq("/api/claims/certification", "POST", {
        cookie: unverified.cookie,
        body: { cert_version: CLAIM_CERT_VERSION, answers: ALL_CORRECT_ANSWERS, attested: true },
      }),
      env,
    );
    expect(failUnverified.status).toBe(403);

    const verified = await seedMember("founder@acmecolorado.example", true);
    const getRes = await handleCert(makeReq("/api/claims/certification", "GET", { cookie: verified.cookie }), env);
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { certified: boolean; questions: Array<Record<string, unknown>> };
    expect(getJson.certified).toBe(false);
    expect(getJson.questions.length).toBe(5);
    expect("correctOptionId" in getJson.questions[0]!).toBe(false);

    // Wrong answer fails cleanly with explanations
    const badAttempt = await handleCert(
      makeReq("/api/claims/certification", "POST", {
        cookie: verified.cookie,
        body: {
          cert_version: CLAIM_CERT_VERSION,
          answers: { ...ALL_CORRECT_ANSWERS, no_cold_pitches: "a" },
          attested: true,
        },
      }),
      env,
    );
    expect(badAttempt.status).toBe(200);
    const badJson = (await badAttempt.json()) as { passed: boolean; score: number; missed: string[] };
    expect(badJson.passed).toBe(false);
    expect(badJson.score).toBe(4);
    expect(badJson.missed).toEqual(["no_cold_pitches"]);

    // Claim rejected before passing cert
    const blockedClaim = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: verified.cookie,
        body: {
          directory_type: "startup",
          entity_kind: "organization",
          target_id: "acme-colorado",
          display_name: "Acme Colorado",
          role_title: "Founder",
          attested: true,
        },
      }),
      { ...env, ASSETS: makeFakeAssets() },
    );
    expect(blockedClaim.status).toBe(403);

    // 5/5 passes and records quest
    const passRes = await handleCert(
      makeReq("/api/claims/certification", "POST", {
        cookie: verified.cookie,
        body: { cert_version: CLAIM_CERT_VERSION, answers: ALL_CORRECT_ANSWERS, attested: true },
      }),
      env,
    );
    expect(passRes.status).toBe(200);
    const passJson = (await passRes.json()) as { passed: boolean; score: number };
    expect(passJson.passed).toBe(true);
    expect(passJson.score).toBe(5);

    const questRow = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'claim_certification'",
    )
      .bind(verified.id)
      .first();
    expect(questRow).not.toBeNull();
  });

  it("handles corporate domain auto-verify, disputes, individual angel pending review, public PII-free feed, export, and cascade delete", async () => {
    const testEnv = { ...env, ASSETS: makeFakeAssets() };
    const founder = await seedMember("ceo@acmecolorado.example", true);
    const competitor = await seedMember("other@acmecolorado.example", true);
    const angel = await seedMember("angel@gmail.com", true);

    for (const m of [founder, competitor, angel]) {
      await handleCert(
        makeReq("/api/claims/certification", "POST", {
          cookie: m.cookie,
          body: { cert_version: CLAIM_CERT_VERSION, answers: ALL_CORRECT_ANSWERS, attested: true },
        }),
        testEnv,
      );
    }

    // 1. Founder domain-match auto-verifies startup
    const orgClaimRes = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: founder.cookie,
        body: {
          directory_type: "startup",
          entity_kind: "organization",
          target_id: "acme-colorado",
          display_name: "Acme Colorado",
          role_title: "CEO",
          attested: true,
        },
      }),
      testEnv,
    );
    expect(orgClaimRes.status).toBe(201);
    const orgClaimJson = (await orgClaimRes.json()) as {
      status: string;
      verification_method: string;
      claim: { id: string };
    };
    expect(orgClaimJson.status).toBe("verified");
    expect(orgClaimJson.verification_method).toBe("domain_match");

    // 2. Competing claim opens disputed without overwriting
    const disputeRes = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: competitor.cookie,
        body: {
          directory_type: "startup",
          entity_kind: "organization",
          target_id: "acme-colorado",
          display_name: "Acme Colorado",
          role_title: "Co-founder",
          dispute_reason: "I am also an officer of this company.",
          attested: true,
        },
      }),
      testEnv,
    );
    expect(disputeRes.status).toBe(202);
    const disputeJson = (await disputeRes.json()) as { status: string; verification_method: string };
    expect(disputeJson.status).toBe("disputed");
    expect(disputeJson.verification_method).toBe("dispute_review");

    // 3. Individual angel using gmail requires LinkedIn and goes to pending manual review
    const noLinkedin = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: angel.cookie,
        body: {
          directory_type: "investor",
          entity_kind: "individual",
          display_name: "Colorado Angel",
          role_title: "Angel Investor",
          attested: true,
        },
      }),
      testEnv,
    );
    expect(noLinkedin.status).toBe(400);

    const angelClaimRes = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: angel.cookie,
        body: {
          directory_type: "investor",
          entity_kind: "individual",
          display_name: "Colorado Angel",
          linkedin_url: "https://www.linkedin.com/in/example-angel",
          role_title: "Angel Investor",
          attested: true,
        },
      }),
      testEnv,
    );
    expect(angelClaimRes.status).toBe(202);
    const angelClaimJson = (await angelClaimRes.json()) as { status: string; verification_method: string };
    expect(angelClaimJson.status).toBe("pending");
    expect(angelClaimJson.verification_method).toBe("manual_review");

    // 4. Startuper self-claim is instant verified and hidden from public /api/claims/verified
    const startuperRes = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: angel.cookie,
        body: {
          directory_type: "startuper",
          entity_kind: "individual",
          display_name: "Colorado Angel",
          role_title: "Builder & Angel",
          attested: true,
        },
      }),
      testEnv,
    );
    expect(startuperRes.status).toBe(201);

    // 5. Public verified badge feed contains zero PII and excludes startuper UUIDs
    const pubRes = await handlePublicClaims(makeReq("/api/claims/verified", "GET"), testEnv);
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as {
      verified_claims: Array<Record<string, unknown>>;
    };
    expect(pubJson.verified_claims.length).toBe(1);
    expect(pubJson.verified_claims[0]).toMatchObject({
      directory_type: "startup",
      entity_kind: "organization",
      target_id: "acme-colorado",
      verified: true,
    });
    expect("member_id" in pubJson.verified_claims[0]!).toBe(false);
    expect("email" in pubJson.verified_claims[0]!).toBe(false);

    // 6. Empty edit request rejected; valid edit request succeeds
    const emptyEditRes = await handleClaims(
      makeReq("/api/claims", "PATCH", {
        cookie: founder.cookie,
        body: { action: "request_edit", claim_id: orgClaimJson.claim.id, payload: {} },
      }),
      testEnv,
    );
    expect(emptyEditRes.status).toBe(400);

    const editRes = await handleClaims(
      makeReq("/api/claims", "PATCH", {
        cookie: founder.cookie,
        body: {
          action: "request_edit",
          claim_id: orgClaimJson.claim.id,
          payload: { description: "Updated verified description in Colorado." },
        },
      }),
      testEnv,
    );
    expect(editRes.status).toBe(201);

    // 7. Account export includes certifications, profile_claims, and profile_claim_edits
    const expRes = await handleExport(makeReq("/api/account/export", "GET", { cookie: founder.cookie }), testEnv);
    expect(expRes.status).toBe(200);
    const expJson = (await expRes.json()) as {
      certifications: unknown[];
      profile_claims: unknown[];
      profile_claim_edits: unknown[];
    };
    expect(expJson.certifications.length).toBe(1);
    expect(expJson.profile_claims.length).toBe(1);
    expect(expJson.profile_claim_edits.length).toBe(1);

    // 7b. Unclaim allows clean re-claim without permanent 409 lock
    const unclaimRes = await handleClaims(
      makeReq("/api/claims", "PATCH", {
        cookie: founder.cookie,
        body: { action: "unclaim", claim_id: orgClaimJson.claim.id },
      }),
      testEnv,
    );
    expect(unclaimRes.status).toBe(200);
    const reclaimRes = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: founder.cookie,
        body: {
          directory_type: "startup",
          entity_kind: "organization",
          target_id: "acme-colorado",
          display_name: "Acme Colorado",
          role_title: "CEO",
          attested: true,
        },
      }),
      testEnv,
    );
    expect(reclaimRes.status).toBe(201);

    // 8. Account deletion cascades claims & certifications
    const delRes = await handleDelete(
      makeReq("/api/account/delete", "POST", { cookie: founder.cookie, body: { suppress_email: false } }),
      testEnv,
    );
    expect(delRes.status).toBe(200);
    const remaining = await env.DB.prepare("SELECT COUNT(*) AS n FROM profile_claims WHERE member_id = ?")
      .bind(founder.id)
      .first<{ n: number }>();
    expect(remaining?.n).toBe(0);
  });

  it("disambiguates investor firm vs individual angel claims via entity_kind without false disputes", async () => {
    const testEnv = { ...env, ASSETS: makeFakeAssets() };
    const firmSteward = await seedMember("partner@sharedslug.example", true);
    const angelSteward = await seedMember("angel@gmail.com", true);

    for (const m of [firmSteward, angelSteward]) {
      await handleCert(
        makeReq("/api/claims/certification", "POST", {
          cookie: m.cookie,
          body: { cert_version: CLAIM_CERT_VERSION, answers: ALL_CORRECT_ANSWERS, attested: true },
        }),
        testEnv,
      );
    }

    // 1. Firm domain-match claim verifies as organization
    const firmRes = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: firmSteward.cookie,
        body: {
          directory_type: "investor",
          entity_kind: "organization",
          target_id: "shared-slug",
          display_name: "Shared Slug Capital",
          role_title: "Partner",
          attested: true,
        },
      }),
      testEnv,
    );
    expect(firmRes.status).toBe(201);
    const firmJson = (await firmRes.json()) as { status: string; verification_method: string };
    expect(firmJson.status).toBe("verified");
    expect(firmJson.verification_method).toBe("domain_match");

    // 2. Individual angel with the same target_id goes to pending manual review (NOT disputed against the org)
    const angelRes = await handleClaims(
      makeReq("/api/claims", "POST", {
        cookie: angelSteward.cookie,
        body: {
          directory_type: "investor",
          entity_kind: "individual",
          target_id: "shared-slug",
          display_name: "Shared Slug Angel",
          linkedin_url: "https://www.linkedin.com/in/shared-slug-angel",
          role_title: "Angel Investor",
          attested: true,
        },
      }),
      testEnv,
    );
    expect(angelRes.status).toBe(202);
    const angelJson = (await angelRes.json()) as { status: string; verification_method: string; claim: { website_url: string | null } };
    expect(angelJson.status).toBe("pending");
    expect(angelJson.verification_method).toBe("manual_review");
    expect(angelJson.claim.website_url).toBe("https://example.org/shared-slug-angel");

    // 3. Public verified claims feed returns entity_kind
    const pubRes = await handlePublicClaims(makeReq("/api/claims/verified?directory_type=investor", "GET"), testEnv);
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as { verified_claims: Array<Record<string, unknown>> };
    expect(pubJson.verified_claims).toHaveLength(1);
    expect(pubJson.verified_claims[0]).toMatchObject({
      directory_type: "investor",
      entity_kind: "organization",
      target_id: "shared-slug",
      verified: true,
    });
  });
});
