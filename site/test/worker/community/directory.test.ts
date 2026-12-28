import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { createMemberSession, SESSION_COOKIE_NAME } from "../../../worker/lib/auth";
import * as directoryRoute from "../../../worker/routes/directory";

const ORIGIN = "https://coloradostartups.org";

function makeExecCtx(): ExecutionContext {
  return {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;
}

async function seedMember(opts: {
  id: string;
  email: string;
  name: string;
  role: string;
  region: string;
  visibility: "private" | "community";
  verified: boolean;
  company?: string;
  bio?: string;
  createSession?: boolean;
}) {
  const now = "2026-12-24T10:00:00.000Z";
  await env.DB.prepare(
    `INSERT INTO community_members
       (id, email, display_name, company, role, region, bio, email_verified_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      opts.id,
      opts.email,
      opts.name,
      opts.company ?? null,
      opts.role,
      opts.region,
      opts.bio ?? null,
      opts.verified ? now : null,
      now,
      now,
    )
    .run();

  await env.DB.prepare(
    `INSERT INTO member_preferences
       (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
     VALUES (?, 0, 0, 0, ?, ?)`,
  )
    .bind(opts.id, opts.visibility, now)
    .run();

  if (opts.createSession) {
    const session = await createMemberSession(env.DB, opts.id);
    return `${SESSION_COOKIE_NAME}=${session.token}`;
  }
  return undefined;
}

describe("GET /api/directory", () => {
  let viewerCookie = "";
  let unverifiedCookie = "";

  beforeEach(async () => {
    for (const t of [
      "profile_claim_edits",
      "profile_claims",
      "member_certifications",
      "member_preferences",
      "member_sessions",
      "community_members",
    ]) {
      await env.DB.prepare(`DELETE FROM ${t}`).run();
    }

    viewerCookie =
      (await seedMember({
        id: "m-verified-viewer",
        email: "viewer@example.org",
        name: "Alice Founder",
        role: "founder",
        region: "photon-mountain",
        visibility: "community",
        verified: true,
        company: "Boulder Labs",
        bio: "Building photonics tools.",
        createSession: true,
      })) ?? "";
    await seedMember({
      id: "m-private",
      email: "secret-private@example.org",
      name: "Hidden Private",
      role: "founder",
      region: "plasma-prairie",
      visibility: "private",
      verified: true,
    });
    unverifiedCookie =
      (await seedMember({
        id: "m-unverified",
        email: "unverified@example.org",
        name: "Unverified Member",
        role: "mentor",
        region: "plasma-prairie",
        visibility: "community",
        verified: false,
        createSession: true,
      })) ?? "";
    await seedMember({
      id: "m-investor",
      email: "angel@example.org",
      name: "Maya Angel",
      role: "investor",
      region: "plasma-prairie",
      visibility: "community",
      verified: true,
      company: "Front Range Angels",
      bio: "Pre-seed climate investor.",
    });

    await env.DB.prepare(
      `INSERT INTO profile_claims
         (id, member_id, directory_type, entity_kind, target_id, display_name, role_title,
          status, verification_method, cert_version, attested_at, verified_at, created_at, updated_at)
       VALUES
         ('c-1', 'm-investor', 'investor', 'individual', 'maya-angel', 'Maya Angel', 'Angel Investor',
          'verified', 'manual_review', '2026-12-24', '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z',
          '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z'),
         ('c-2', 'm-verified-viewer', 'startuper', 'individual', 'm-verified-viewer', 'Alice Founder', 'Founder',
          'verified', 'self_verified', '2026-12-24', '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z',
          '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z')`,
    ).run();
  });

  it("rejects anonymous guests with 401 and unverified members with 403", async () => {
    const guestRes = await directoryRoute.handle(new Request(`${ORIGIN}/api/directory`), env, makeExecCtx());
    expect(guestRes.status).toBe(401);

    const unvRes = await directoryRoute.handle(
      new Request(`${ORIGIN}/api/directory`, { headers: { Cookie: unverifiedCookie } }),
      env,
      makeExecCtx(),
    );
    expect(unvRes.status).toBe(403);
  });

  it("returns only opted-in verified members, attaches badges, and leaks zero emails or secrets", async () => {
    const res = await directoryRoute.handle(
      new Request(`${ORIGIN}/api/directory`, { headers: { Cookie: viewerCookie } }),
      env,
      makeExecCtx(),
    );
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain("viewer@example.org");
    expect(raw).not.toContain("secret-private@example.org");
    expect(raw).not.toContain("angel@example.org");
    expect(raw).not.toContain("unverified@example.org");
    expect(raw).not.toContain("password_hash");
    expect(raw).not.toContain("resend_contact_id");
    expect(raw).not.toContain("m-verified-viewer");
    expect(raw).not.toContain("m-investor");

    const data = JSON.parse(raw) as {
      count: number;
      members: Array<{ display_name: string; badges: Array<{ directory_type: string; target_id: string | null }> }>;
    };
    expect(data.count).toBe(2);
    const names = data.members.map((m) => m.display_name).sort();
    expect(names).toEqual(["Alice Founder", "Maya Angel"]);
    const alice = data.members.find((m) => m.display_name === "Alice Founder");
    expect(alice?.badges[0]?.directory_type).toBe("startuper");
    expect(alice?.badges[0]?.target_id).toBeNull();
  });

  it("supports region, role, badge=all, and text query filters", async () => {
    const allBadgeRes = await directoryRoute.handle(
      new Request(`${ORIGIN}/api/directory?badge=all`, { headers: { Cookie: viewerCookie } }),
      env,
      makeExecCtx(),
    );
    expect(allBadgeRes.status).toBe(200);

    const res = await directoryRoute.handle(
      new Request(`${ORIGIN}/api/directory?region=plasma-prairie&role=investor&badge=investor&q=climate`, {
        headers: { Cookie: viewerCookie },
      }),
      env,
      makeExecCtx(),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { count: number; members: Array<{ display_name: string }> };
    expect(data.count).toBe(1);
    expect(data.members[0]?.display_name).toBe("Maya Angel");

    const badBadge = await directoryRoute.handle(
      new Request(`${ORIGIN}/api/directory?badge=bogus`, { headers: { Cookie: viewerCookie } }),
      env,
      makeExecCtx(),
    );
    expect(badBadge.status).toBe(400);
  });

  it("matches legacy investor and investor-interested slugs when filtering by investor-active", async () => {
    await seedMember({
      id: "m-investor-interested",
      email: "interested@example.org",
      name: "Ira Interested",
      role: "investor-interested",
      region: "photon-mountain",
      visibility: "community",
      verified: true,
    });

    const res = await directoryRoute.handle(
      new Request(`${ORIGIN}/api/directory?role=investor-active`, {
        headers: { Cookie: viewerCookie },
      }),
      env,
      makeExecCtx(),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { count: number; members: Array<{ display_name: string }> };
    expect(data.members.map((m) => m.display_name).sort()).toEqual(["Ira Interested", "Maya Angel"]);
  });
});
