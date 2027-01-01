import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { REGION_META, WAYS_IN } from "@cs/shared";

import { calendarSubscribeUrl, LUMA_CS } from "../../../src/components/info/links";
import { http, HttpResponse } from "msw";
import { createMemberSession, SESSION_COOKIE_NAME } from "../../../worker/lib/auth";
import { POSTHOG_CAPTURE_URL } from "../../../worker/routes/e";
import { handleCalendarIcs } from "../../../worker/routes/events";
import { handleQuestGo, resolveQuestGoDestination } from "../../../worker/routes/quest-go";
import { listMemberQuests, recordVerifiedQuest, recordVerifiedQuestFromSession } from "../../../worker/routes/quests";
import { handle as handleWaitlist } from "../../../worker/routes/waitlist";
import { handle as handleFanRate } from "../../../worker/routes/fan-rate";
import { server } from "../server";
import { turnstileHandler } from "../l6/resend-handlers";

const ORIGIN = "https://coloradostartups.org";
const createdMemberIds: string[] = [];

async function seedMember(opts: { linkedin?: boolean } = {}) {
  const id = `qv-${crypto.randomUUID()}`;
  const email = `${id}@example.org`;
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO community_members (id, email, display_name, region, role, created_at, updated_at, email_verified_at)
     VALUES (?, ?, 'Quest Tester', 'photon-mountain', 'founder', ?, ?, ?)`,
  )
    .bind(id, email, nowIso, nowIso, nowIso)
    .run();
  if (opts.linkedin) {
    await env.DB.prepare(
      `INSERT INTO member_oauth_identities (id, member_id, provider, provider_subject, provider_email, email_verified, created_at, updated_at, last_used_at)
       VALUES (?, ?, 'linkedin', ?, ?, 1, ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), id, `sub-${id}`, email, nowIso, nowIso, nowIso)
      .run();
  }
  const session = await createMemberSession(env.DB, id);
  createdMemberIds.push(id);
  return { id, email, cookie: `${SESSION_COOKIE_NAME}=${session.token}` };
}

async function completedQuestIds(memberId: string): Promise<Set<string>> {
  const rows = await env.DB.prepare("SELECT quest_id FROM member_quests WHERE member_id = ?")
    .bind(memberId)
    .all<{ quest_id: string }>();
  return new Set((rows.results ?? []).map((r) => r.quest_id));
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const id of createdMemberIds.splice(0)) {
    await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(id).run();
  }
});

describe("server-verified quest action gateway (/api/quests/go/:questId)", () => {
  it("resolves only strict allowlisted destinations and rejects unknown quests/targets", async () => {
    expect(resolveQuestGoDestination("join_linkedin_group", null)).toBe(WAYS_IN["linkedin-group"]);
    expect(resolveQuestGoDestination("explore_events", "luma")).toBe(LUMA_CS);
    expect(resolveQuestGoDestination("explore_events", "google-calendar")).toBe(calendarSubscribeUrl());
    expect(resolveQuestGoDestination("explore_events", "ics")).toBe("/calendar.ics");
    expect(resolveQuestGoDestination("explore_regions", "photon-mountain")).toBe("/regions/photon-mountain/");
    expect(resolveQuestGoDestination("explore_regions", "photon-mountain", "hub")).toBe(
      REGION_META["photon-mountain"].siteUrl,
    );
    expect(resolveQuestGoDestination("explore_map", "fluxon-ridge")).toBe("/regions/fluxon-ridge/");
    expect(resolveQuestGoDestination("explore_leaderboards", "startups")).toBe("/startups/");
    expect(resolveQuestGoDestination("explore_resources", "guides")).toBe("/guides/");
    expect(resolveQuestGoDestination("explore_resources", "funding")).toBe("/ecosystem-canvas/category/funding/");
    expect(resolveQuestGoDestination("explore_perks", "notion-startups")).toMatch(/^https:\/\//);
    expect(resolveQuestGoDestination("explore_credit_programs", "aws-activate")).toMatch(/^https:\/\//);
    expect(resolveQuestGoDestination("explore_perks", "https://evil.example")).toBeNull();
    expect(resolveQuestGoDestination("explore_events", "evil")).toBeNull();
    expect(resolveQuestGoDestination("unknown_quest", "anything")).toBeNull();

    const badRes = await handleQuestGo(
      "explore_events",
      new Request(`${ORIGIN}/api/quests/go/explore_events?target=https://evil.example`),
      env,
    );
    expect(badRes.status).toBe(404);
    expect(badRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("performs zero D1 reads for guests without a session cookie", async () => {
    const prepareSpy = vi.spyOn(env.DB, "prepare");
    const req = new Request(`${ORIGIN}/api/quests/go/join_linkedin_group`, {
      headers: {
        "Sec-Fetch-Site": "same-origin",
        "Sec-Fetch-Mode": "navigate",
      },
    });
    const res = await handleQuestGo("join_linkedin_group", req, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(WAYS_IN["linkedin-group"]);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(prepareSpy).not.toHaveBeenCalled();

    const helperRes = await recordVerifiedQuestFromSession(req, env.DB, "explore_events");
    expect(helperRes).toBe(false);
    expect(prepareSpy).not.toHaveBeenCalled();

    const emptyCookieReq = new Request(`${ORIGIN}/api/quests/go/join_linkedin_group`, {
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=`,
        "Sec-Fetch-Site": "same-origin",
        "Sec-Fetch-Mode": "navigate",
      },
    });
    const emptyCookieRes = await recordVerifiedQuestFromSession(emptyCookieReq, env.DB, "explore_events");
    expect(emptyCookieRes).toBe(false);
    expect(prepareSpy).not.toHaveBeenCalled();
  });

  it("records completion only for signed-in same-origin navigate requests, never prefetch or cross-site", async () => {
    const member = await seedMember();

    // Cross-site request redirects but does not record completion, even with a spoofed same-origin Referer.
    const crossSite = await handleQuestGo(
      "join_linkedin_group",
      new Request(`${ORIGIN}/api/quests/go/join_linkedin_group`, {
        headers: {
          Cookie: member.cookie,
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "navigate",
          Referer: `${ORIGIN}/links/`,
        },
      }),
      env,
    );
    expect(crossSite.status).toBe(302);
    expect((await completedQuestIds(member.id)).has("join_linkedin_group")).toBe(false);

    // Prefetch redirects but does not record completion.
    const prefetch = await handleQuestGo(
      "join_linkedin_group",
      new Request(`${ORIGIN}/api/quests/go/join_linkedin_group`, {
        headers: {
          Cookie: member.cookie,
          "Sec-Fetch-Site": "same-origin",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Purpose": "prefetch",
        },
      }),
      env,
    );
    expect(prefetch.status).toBe(302);
    expect((await completedQuestIds(member.id)).has("join_linkedin_group")).toBe(false);

    // Non-navigate fetch redirects but does not record completion.
    const nonNav = await handleQuestGo(
      "join_linkedin_group",
      new Request(`${ORIGIN}/api/quests/go/join_linkedin_group`, {
        headers: {
          Cookie: member.cookie,
          "Sec-Fetch-Site": "same-origin",
          "Sec-Fetch-Mode": "no-cors",
        },
      }),
      env,
    );
    expect(nonNav.status).toBe(302);
    expect((await completedQuestIds(member.id)).has("join_linkedin_group")).toBe(false);

    // Genuine same-origin navigation records completion in D1.
    const ok = await handleQuestGo(
      "join_linkedin_group",
      new Request(`${ORIGIN}/api/quests/go/join_linkedin_group`, {
        headers: {
          Cookie: member.cookie,
          "Sec-Fetch-Site": "same-origin",
          "Sec-Fetch-Mode": "navigate",
        },
      }),
      env,
    );
    expect(ok.status).toBe(302);
    expect(ok.headers.get("Location")).toBe(WAYS_IN["linkedin-group"]);
    expect((await completedQuestIds(member.id)).has("join_linkedin_group")).toBe(true);
  });
});

describe("real Worker hooks verify quests automatically", () => {
  it("records explore_events on same-origin GET /calendar.ics for signed-in members but not HEAD or cross-site GET", async () => {
    const member = await seedMember();
    const headRes = await handleCalendarIcs(
      new Request(`${ORIGIN}/calendar.ics`, {
        method: "HEAD",
        headers: {
          Cookie: member.cookie,
          "Sec-Fetch-Site": "same-origin",
          "Sec-Fetch-Mode": "navigate",
        },
      }),
      env,
    );
    expect(headRes.status).toBe(200);
    expect((await completedQuestIds(member.id)).has("explore_events")).toBe(false);

    const crossSiteRes = await handleCalendarIcs(
      new Request(`${ORIGIN}/calendar.ics`, {
        method: "GET",
        headers: {
          Cookie: member.cookie,
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "navigate",
          Referer: `${ORIGIN}/event-calendar/`,
        },
      }),
      env,
    );
    expect(crossSiteRes.status).toBe(200);
    expect((await completedQuestIds(member.id)).has("explore_events")).toBe(false);

    const getRes = await handleCalendarIcs(
      new Request(`${ORIGIN}/calendar.ics`, {
        method: "GET",
        headers: {
          Cookie: member.cookie,
          "Sec-Fetch-Site": "same-origin",
          "Sec-Fetch-Mode": "navigate",
        },
      }),
      env,
    );
    expect(getRes.status).toBe(200);
    expect((await completedQuestIds(member.id)).has("explore_events")).toBe(true);
  });

  it("backfills join_linkedin_group when a member has a linked LinkedIn OAuth identity", async () => {
    const member = await seedMember({ linkedin: true });
    const list = await listMemberQuests(env.DB, member.id);
    expect(list.quests.find((q) => q.quest_id === "join_linkedin_group")?.completed).toBe(true);
  });

  it("records founders_guild_apply when a signed-in member submits POST /api/waitlist", async () => {
    server.use(turnstileHandler(true));
    const member = await seedMember();
    const fd = new FormData();
    fd.set("first_name", "Quest");
    fd.set("last_name", "Founder");
    fd.set("email", member.email);
    fd.set("company", "Peak Labs");
    fd.set("company_website", "https://peaklabs.example");
    fd.set("stage", "launch");
    fd.set("founder", "on");
    fd.set("ts", String(Date.now() - 10_000));
    fd.set("cf-turnstile-response", "valid-token");

    const ctx = createExecutionContext();
    const res = await handleWaitlist(
      new Request(`${ORIGIN}/api/waitlist`, {
        method: "POST",
        headers: {
          Cookie: member.cookie,
          Origin: ORIGIN,
          "CF-Connecting-IP": "198.51.100.77",
        },
        body: fd,
      }),
      { ...env, TURNSTILE_SECRET_KEY: env.TURNSTILE_SECRET_KEY || "test-turnstile-secret" },
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toContain("/thanks/");
    expect((await completedQuestIds(member.id)).has("founders_guild_apply")).toBe(true);
    await env.DB.prepare("DELETE FROM founders_waitlist WHERE email = ?").bind(member.email).run();
  });

  it("records both karma_startups and explore_leaderboards on POST /api/fan-rate", async () => {
    server.use(turnstileHandler(true));
    const member = await seedMember();
    const fd = new FormData();
    fd.set("target_type", "startup");
    fd.set("target_id", "acme-labs");
    fd.set("ts", String(Date.now() - 10_000));
    fd.set("cf-turnstile-response", "valid-token");
    for (const k of [
      "product_innovation",
      "customer_traction",
      "founder_grit",
      "colorado_impact",
      "team_culture",
      "market_ambition",
      "momentum",
    ]) {
      fd.set(k, "4");
    }

    const testEnv = {
      ...env,
      ANON_ID_SALT: env.ANON_ID_SALT || "test-salt-for-fan-rate-123456",
      TURNSTILE_SECRET_KEY: env.TURNSTILE_SECRET_KEY || "test-turnstile-secret",
    };
    const ctx = createExecutionContext();
    const res = await handleFanRate(
      new Request(`${ORIGIN}/api/fan-rate`, {
        method: "POST",
        headers: {
          Cookie: member.cookie,
          Origin: ORIGIN,
          "CF-Connecting-IP": "198.51.100.78",
        },
        body: fd,
      }),
      testEnv,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toContain("/thanks/");
    const done = await completedQuestIds(member.id);
    expect(done.has("karma_startups")).toBe(true);
    expect(done.has("explore_leaderboards")).toBe(true);
    await env.DB.prepare("DELETE FROM fan_ratings WHERE member_id = ?").bind(member.id).run();
  });

  it("emits quest_complete telemetry only on first insertion, never on duplicate completions", async () => {
    const seen: Record<string, unknown>[] = [];
    server.use(
      http.post(POSTHOG_CAPTURE_URL, async ({ request }) => {
        seen.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ status: "Ok" });
      }),
    );
    const member = await seedMember();
    const testEnv = {
      ...env,
      POSTHOG_PROJECT_TOKEN: "phc_test_token",
      ANON_ID_SALT: "test-salt-quest-telemetry",
    } as unknown as Env;
    const req = new Request(`${ORIGIN}/api/quests/go/explore_perks`, {
      headers: { "CF-Connecting-IP": "198.51.100.88", "User-Agent": "Mozilla/5.0" },
    });

    const ctx1 = createExecutionContext();
    const first = await recordVerifiedQuest(env.DB, member.id, "explore_perks", undefined, {
      request: req,
      env: testEnv,
      ctx: ctx1,
      where: "quest-go",
    });
    await waitOnExecutionContext(ctx1);
    expect(first).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.event).toBe("quest_complete");
    expect(seen[0]?.properties).toEqual({
      where: "quest-go",
      quest: "explore_perks",
      $process_person_profile: false,
      $geoip_disable: true,
    });

    const ctx2 = createExecutionContext();
    const second = await recordVerifiedQuest(env.DB, member.id, "explore_perks", undefined, {
      request: req,
      env: testEnv,
      ctx: ctx2,
      where: "quest-go",
    });
    await waitOnExecutionContext(ctx2);
    expect(second).toBe(false);
    expect(seen).toHaveLength(1);
  });
});
