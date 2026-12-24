// P2.2 private intake: event submissions, investor nominations, March funding
// growth fields and email-verified fan ratings. Runs against real D1 with the
// migrations applied, and uses fixed example.com contact data only.

import { EmailMessage } from "cloudflare:email";
import { createExecutionContext, SELF, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONTRIBUTOR_CRITERIA, ECON_DEV_CRITERIA, MENTOR_CRITERIA, REGION_IDS, STARTUP_CRITERIA } from "@cs/shared";

import { computeInvestorRatingAggregates, filterPublicFanFavorites } from "../../worker/lib/investor-ratings";

import { parseEventSubmissionForm } from "../../src/lib/events/submit";
import { parseFanRatingForm } from "../../src/lib/leaderboard/fan-rating";
import { parseInvestorNominationForm } from "../../src/lib/leaderboard/investor-nomination";
import { parseMentorNominationForm } from "../../src/lib/leaderboard/mentor-nomination";
import { parseNominationForm } from "../../src/lib/leaderboard/nomination";
import { parseSponsorNominationForm } from "../../src/lib/leaderboard/sponsor-nomination";
import { createMemberSession, SESSION_COOKIE_NAME, sha256Hex } from "../../worker/lib/auth";
import { handle as eventSubmit, purgeEventSubmissions } from "../../worker/routes/event-submit";
import { handle as fanRate, KARMA_QUEST_BY_TARGET } from "../../worker/routes/fan-rate";
import {
  handle as investorNominate,
  sweepInvestorNominations,
} from "../../worker/routes/investor-nominate";
import {
  handle as mentorNominate,
  sweepMentorNominations,
} from "../../worker/routes/mentor-nominate";
import { sweepNominations } from "../../worker/routes/nominate";
import {
  handle as sponsorNominate,
  sweepSponsorNominations,
} from "../../worker/routes/sponsor-nominate";
import { handle as verifyRating, purgeExpiredRatingTokens } from "../../worker/routes/verify-rating";
import { emailInternals } from "../../worker/lib/notify";
import { server } from "./server";
import { turnstilePasses } from "./l2/handlers";

const ORIGIN = "https://coloradostartups.org";
const DAY = 86_400_000;
const region = REGION_IDS[0];
let ipSeq = 0;
const nextIp = () => `203.0.113.${++ipSeq}`;

function formBody(fields: Record<string, string>): FormData {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return body;
}

function postFields(fields: Record<string, string>): Record<string, string> {
  return {
    ts: String(Date.now() - 10_000),
    "cf-turnstile-response": "token",
    ...fields,
  };
}

function request(path: string, fields: Record<string, string>, extraHeaders: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: formBody(postFields(fields)),
    headers: { "CF-Connecting-IP": nextIp(), ...extraHeaders },
  });
}

interface SentMail {
  to: string;
  raw: string;
  text: string;
}

const rawByMessage = new WeakMap<object, string>();

afterEach(() => {
  vi.restoreAllMocks();
});

function fakeEmail() {
  const sent: SentMail[] = [];
  vi.spyOn(emailInternals, "createMessage").mockImplementation((from, to, raw) => {
    const msg = new EmailMessage(from, to, raw);
    rawByMessage.set(msg, raw);
    return msg;
  });
  return {
    sent,
    binding: {
      send: async (message: object) => {
        const m = message as { to: string; "EmailMessage::raw"?: string };
        const raw = rawByMessage.get(message) ?? m["EmailMessage::raw"] ?? "";
        const body = raw.split("\r\n\r\n")[1]?.replace(/\r\n/g, "") ?? "";
        const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
        sent.push({ to: m.to, raw, text: new TextDecoder().decode(bytes) });
      },
    },
  };
}

async function callPost(
  handler: (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>,
  path: string,
  fields: Record<string, string>,
  binding?: object,
  extraHeaders: Record<string, string> = {},
  customRateLimit?: { limit: (input: { key: string }) => Promise<{ success: boolean }> },
): Promise<Response> {
  const ctx = createExecutionContext();
  const customEnv = {
    ...env,
    ANON_ID_SALT: env.ANON_ID_SALT ?? "test-salt",
    ...(binding ? { FORM_EMAIL: binding } : {}),
    ...(customRateLimit ? { FORM_RATE_LIMIT: customRateLimit } : {}),
  } as unknown as Env;
  const res = await handler(request(path, fields, extraHeaders), customEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

function startupRatingFields(overrides: Record<string, string> = {}): Record<string, string> {
  const fields: Record<string, string> = {
    target_type: "startup",
    target_id: "example-startup",
    rater_email: "Rater@Example.com",
    note: "A careful rating.",
    return_to: "/leaderboard/rate/",
  };
  for (const criterion of STARTUP_CRITERIA) fields[criterion.id] = "4";
  return { ...fields, ...overrides };
}

function investorFields(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    firm_name: "Example Ventures",
    firm_website: "https://example.com",
    hq_city: "Boulder",
    hq_county: "Boulder",
    investor_type: "vc",
    reporting_year: "2025",
    past_year_colorado_deployed_usd: "$4,500,000",
    past_year_colorado_deals_count: "6",
    total_aum_usd: "250000000",
    contact_name: "Sam Investor",
    contact_email: "sam@example.com",
    colorado_only_attestation: "on",
    consent_to_publish: "on",
    attestation: "on",
    return_to: "/investors/nominate/",
    ...overrides,
  };
}

function eventFields(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    title: "Example Founder Meetup",
    start_iso: "2027-03-10T18:00:00-07:00",
    end_iso: "2027-03-10T20:00:00-07:00",
    location: "Boulder",
    url: "https://example.com/event",
    organizer: "Example Organizers",
    region,
    notes: "A test submission.",
    submitter_email: "events@example.com",
    return_to: "/event-calendar/submit/",
    ...overrides,
  };
}

async function clearTables() {
  for (const table of [
    "nominations",
    "investor_nominations",
    "sponsor_nominations",
    "mentor_nominations",
    "fan_rating_tokens",
    "fan_ratings",
    "event_submissions",
    "member_quests",
    "member_sessions",
    "community_members",
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
}

function mailToken(mail: SentMail): string {
  const token = mail.text.match(/\/api\/verify-rating\?token=([0-9a-f]{64})/)?.[1];
  expect(token, "verification email carries a raw token").toBeTruthy();
  return token!;
}

async function verify(token: string): Promise<Response> {
  return SELF.fetch(`${ORIGIN}/api/verify-rating?token=${token}`, { redirect: "manual" });
}

describe("pure P2.2 parsers", () => {
  it("parses optional past-year funding and costs fields cleanly", () => {
    const base = {
      legal_name: "Example Robotics, Inc.",
      company_website: "example.com",
      hq_city: "Boulder",
      hq_county: "Boulder",
      founded_year: "2019",
      private_independent_for_profit: "on",
      reporting_year: "2025",
      past_year_revenue_usd: "4800000",
      fte_headcount: "32",
      sector: "Software",
      contact_name: "Sam Founder",
      contact_email: "sam@example.com",
      consent_to_publish: "on",
      attestation: "on",
    };
    const withoutFunding = parseNominationForm(formBody(base));
    expect(withoutFunding).toMatchObject({ ok: true });
    if (withoutFunding.ok) {
      expect(withoutFunding.data).not.toHaveProperty("past_year_funding_usd");
      expect(withoutFunding.data).not.toHaveProperty("past_year_costs_usd");
    }
    const withFunding = parseNominationForm(
      formBody({
        ...base,
        past_year_funding_usd: "$2,500,000",
        past_year_costs_usd: "$2,100,000",
        funding_verification_url: "example.com/funding",
      }),
    );
    expect(withFunding).toMatchObject({ ok: true });
    if (withFunding.ok) {
      expect(withFunding.data.past_year_funding_usd).toBe(2_500_000);
      expect(withFunding.data.past_year_costs_usd).toBe(2_100_000);
      expect(withFunding.data.funding_verification_url).toBe("https://example.com/funding");
    }
  });

  it("validates investor nominations and rejects non-Colorado counties", () => {
    const good = parseInvestorNominationForm(formBody(investorFields()));
    expect(good).toMatchObject({ ok: true });
    const bad = parseInvestorNominationForm(formBody(investorFields({ hq_county: "Los Angeles" })));
    expect(bad).toEqual({ ok: false, fields: ["hq_county"] });
  });

  it("requires every startup criterion and a valid rater email", () => {
    const good = parseFanRatingForm(formBody(startupRatingFields()));
    expect(good).toMatchObject({ ok: true });
    if (good.ok) expect(good.data.weightedScore).toBeCloseTo(4);
    const missing = { ...startupRatingFields() };
    delete missing.momentum;
    const bad = parseFanRatingForm(formBody(missing));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.fields).toContain("momentum");
    const email = parseFanRatingForm(formBody(startupRatingFields({ rater_email: "not-an-email" })));
    expect(email.ok).toBe(false);
  });

  it("validates event submissions without hardcoding a fixed region count", () => {
    const good = parseEventSubmissionForm(formBody(eventFields()));
    expect(good).toMatchObject({ ok: true });
    const statewide = parseEventSubmissionForm(formBody(eventFields({ region: "statewide" })));
    expect(statewide).toMatchObject({ ok: true });
    const bad = parseEventSubmissionForm(formBody(eventFields({ url: "http://example.com" })));
    expect(bad).toEqual({ ok: false, fields: ["url"] });
  });
});

describe("POST /api/event-submit", () => {
  beforeEach(clearTables);

  it("stores a valid event and keeps the submitter email out of the notice", async () => {
    server.use(turnstilePasses());
    const email = fakeEmail();
    const res = await callPost(eventSubmit, "/api/event-submit", eventFields(), email.binding);
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/event-calendar/submit/thanks/`);

    const row = await env.DB.prepare("SELECT * FROM event_submissions").first<Record<string, unknown>>();
    expect(row).toMatchObject({
      status: "new",
      title: "Example Founder Meetup",
      organizer: "Example Organizers",
      submitter_email: "events@example.com",
    });
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]!.text).toContain("Example Founder Meetup");
    expect(email.sent[0]!.text).not.toContain("events@example.com");
    expect(email.sent[0]!.text).not.toMatch(/\$\d/);
  });
});

describe("POST /api/investor-nominate", () => {
  beforeEach(clearTables);

  it("stores private figures in D1 but never in the notice email", async () => {
    server.use(turnstilePasses());
    const email = fakeEmail();
    const res = await callPost(investorNominate, "/api/investor-nominate", investorFields(), email.binding);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/investors/nominate/thanks/`);

    const row = await env.DB.prepare("SELECT payload FROM investor_nominations").first<{ payload: string }>();
    const payload = JSON.parse(row!.payload);
    expect(payload.past_year_colorado_deployed_usd).toBe(4_500_000);
    expect(payload.past_year_colorado_deals_count).toBe(6);
    expect(payload.total_aum_usd).toBe(250_000_000);

    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]!.text).toContain("Example Ventures");
    expect(email.sent[0]!.text).not.toContain("4,500,000");
    expect(email.sent[0]!.text).not.toContain("4500000");
    expect(email.sent[0]!.text).not.toContain("250000000");
    expect(email.sent[0]!.text).not.toContain("sam@example.com");
    expect(email.sent[0]!.text).not.toMatch(/\$\d/);
  });

  it("sweeps new and legacy private figures and contact details from unclaimed rows after 180 days", async () => {
    const payload = JSON.stringify({
      firm_name: "Example Ventures",
      past_year_colorado_deployed_usd: 9,
      past_year_colorado_deals_count: 2,
      colorado_deployed_3yr_usd: 1,
      past_year_invested_usd: 9,
      colorado_deals_3yr_count: 2,
      total_aum_usd: 3,
      contact_name: "Sam Investor",
      contact_email: "sam@example.com",
    });
    const insert = (createdAt: string) =>
      env.DB.prepare("INSERT INTO investor_nominations (created_at, status, payload) VALUES (?, 'new', ?)").bind(createdAt, payload).run();
    await insert(new Date(Date.now() - 181 * DAY).toISOString());
    await insert(new Date(Date.now() - 3 * DAY).toISOString());
    expect(await sweepInvestorNominations(env.DB)).toBe(1);
    const rows = await env.DB.prepare("SELECT created_at, payload, financials_deleted_at FROM investor_nominations ORDER BY created_at").all<{
      created_at: string;
      payload: string;
      financials_deleted_at: string | null;
    }>();
    const oldPayload = JSON.parse(rows.results[0]!.payload);
    for (const key of [
      "past_year_colorado_deployed_usd",
      "past_year_colorado_deals_count",
      "colorado_deployed_3yr_usd",
      "past_year_invested_usd",
      "colorado_deals_3yr_count",
      "total_aum_usd",
      "contact_name",
      "contact_email",
    ]) {
      expect(oldPayload).not.toHaveProperty(key);
    }
    expect(oldPayload.firm_name).toBe("Example Ventures");
    expect(rows.results[0]!.financials_deleted_at).toBeTruthy();
    expect(JSON.parse(rows.results[1]!.payload).contact_email).toBe("sam@example.com");
  });
});

describe("Past-year nomination funding and costs", () => {
  beforeEach(clearTables);

  it("stores optional past-year funding and costs fields through POST /api/nominate", async () => {
    server.use(turnstilePasses());
    const fields = {
      legal_name: "Example Robotics, Inc.",
      company_website: "https://example.com",
      hq_city: "Boulder",
      hq_county: "Boulder",
      founded_year: "2019",
      private_independent_for_profit: "on",
      reporting_year: "2025",
      past_year_revenue_usd: "4800000",
      past_year_funding_usd: "2500000",
      past_year_costs_usd: "2100000",
      funding_verification_url: "https://example.com/funding",
      fte_headcount: "32",
      sector: "Software",
      contact_name: "Sam Founder",
      contact_email: "sam@example.com",
      consent_to_publish: "on",
      attestation: "on",
      return_to: "/leaderboard/nominate/",
    };
    const res = await SELF.fetch(`${ORIGIN}/api/nominate`, {
      method: "POST",
      body: formBody(postFields(fields)),
      headers: { "CF-Connecting-IP": nextIp() },
      redirect: "manual",
    });
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/nominate/thanks/`);
    const row = await env.DB.prepare("SELECT payload FROM nominations").first<{ payload: string }>();
    const payload = JSON.parse(row!.payload);
    expect(payload.past_year_revenue_usd).toBe(4_800_000);
    expect(payload.past_year_funding_usd).toBe(2_500_000);
    expect(payload.past_year_costs_usd).toBe(2_100_000);
    expect(payload.funding_verification_url).toBe("https://example.com/funding");
  });

  it("the 180-day nomination sweep clears new and legacy funding, revenue, and costs fields", async () => {
    const payload = JSON.stringify({
      legal_name: "Example Robotics",
      past_year_revenue_usd: 2,
      past_year_funding_usd: 4,
      past_year_costs_usd: 6,
      base_year_revenue_usd: 1,
      current_year_revenue_usd: 2,
      base_year_funding_usd: 3,
      current_3yr_funding_usd: 4,
      funding_verification_url: "https://example.com/funding",
      fte_headcount: 5,
      contact_name: "Sam Founder",
      contact_email: "sam@example.com",
    });
    await env.DB.prepare("INSERT INTO nominations (created_at, status, payload) VALUES (?, 'new', ?)")
      .bind(new Date(Date.now() - 181 * DAY).toISOString(), payload)
      .run();
    expect(await sweepNominations(env.DB)).toBe(1);
    const row = await env.DB.prepare("SELECT payload FROM nominations").first<{ payload: string }>();
    const swept = JSON.parse(row!.payload);
    for (const key of [
      "past_year_revenue_usd",
      "past_year_funding_usd",
      "past_year_costs_usd",
      "base_year_revenue_usd",
      "current_year_revenue_usd",
      "base_year_funding_usd",
      "current_3yr_funding_usd",
      "funding_verification_url",
    ]) {
      expect(swept).not.toHaveProperty(key);
    }
  });
});

describe("fan ratings", () => {
  beforeEach(clearTables);

  async function submitRating(fields = startupRatingFields()): Promise<{ email: ReturnType<typeof fakeEmail>; res: Response }> {
    server.use(turnstilePasses());
    const email = fakeEmail();
    const res = await callPost(fanRate, "/api/fan-rate", fields, email.binding);
    return { email, res };
  }

  it("stores only hashes, sends the verification link, verifies once and wipes the token payload", async () => {
    const { email, res } = await submitRating();
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/check-email/`);
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]!.to).toBe("rater@example.com");

    const tokenRow = await env.DB.prepare("SELECT * FROM fan_rating_tokens").first<Record<string, unknown>>();
    expect(tokenRow).toBeTruthy();
    expect(JSON.stringify(tokenRow)).not.toContain("rater@example.com");
    expect(String(tokenRow!.rater_hash)).toMatch(/^[0-9a-f]{64}$/);
    expect(String(tokenRow!.rater_hash)).not.toBe("rater@example.com");

    const token = mailToken(email.sent[0]!);
    const verified = await verify(token);
    expect(verified.status).toBe(303);
    expect(verified.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/thanks/`);

    const rating = await env.DB.prepare("SELECT * FROM fan_ratings").first<Record<string, unknown>>();
    expect(rating).toMatchObject({ target_type: "startup", target_id: "example-startup", weighted_score: 4 });
    expect(JSON.parse(String(rating!.scores_json)).momentum).toBe(4);
    expect(JSON.stringify(rating)).not.toContain("rater@example.com");

    const used = await env.DB.prepare("SELECT used_at, payload FROM fan_rating_tokens").first<{ used_at: string | null; payload: string }>();
    expect(used!.used_at).toBeTruthy();
    expect(used!.payload).toBe("{}");

    const again = await verify(token);
    expect(again.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/?error=invalid`);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fan_ratings").first<{ n: number }>())!.n).toBe(1);
  });

  it("keeps the token intact if the rating insert fails so retrying the link succeeds", async () => {
    const { email, res } = await submitRating();
    expect(res.status).toBe(303);
    const token = mailToken(email.sent[0]!);
    await env.DB.prepare("CREATE TRIGGER fail_rating_insert BEFORE INSERT ON fan_ratings BEGIN SELECT RAISE(ABORT, 'forced'); END").run();
    const failed = await verify(token);
    expect(failed.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/?error=invalid`);
    const intact = await env.DB.prepare("SELECT used_at, payload FROM fan_rating_tokens").first<{ used_at: string | null; payload: string }>();
    expect(intact!.used_at).toBeNull();
    expect(intact!.payload).not.toBe("{}");
    await env.DB.prepare("DROP TRIGGER fail_rating_insert").run();

    const retried = await verify(token);
    expect(retried.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/thanks/`);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fan_ratings").first<{ n: number }>())!.n).toBe(1);
  });

  it("upserts a second verified rating by the same salted rater for the same target", async () => {
    const first = await submitRating();
    await verify(mailToken(first.email.sent[0]!));
    const second = await submitRating(startupRatingFields({ rater_email: "RATER@example.com", product_innovation: "5", note: "Updated." }));
    expect(second.res.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/check-email/`);
    await verify(mailToken(second.email.sent[0]!));
    const rows = await env.DB.prepare("SELECT scores_json, note, created_at, updated_at FROM fan_ratings").all<{
      scores_json: string;
      note: string;
      created_at: string;
      updated_at: string;
    }>();
    expect(rows.results).toHaveLength(1);
    expect(JSON.parse(rows.results[0]!.scores_json).product_innovation).toBe(5);
    expect(rows.results[0]!.note).toBe("Updated.");
  });

  it("rejects a bad token and reports an expired token distinctly", async () => {
    const bad = await verify("0".repeat(64));
    expect(bad.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/?error=invalid`);

    const { email, res } = await submitRating();
    expect(res.status).toBe(303);
    const token = mailToken(email.sent[0]!);
    await env.DB.prepare("UPDATE fan_rating_tokens SET expires_at = ?").bind(new Date(Date.now() - 1000).toISOString()).run();
    const expired = await verify(token);
    expect(expired.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/?error=expired`);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fan_ratings").first<{ n: number }>())!.n).toBe(0);
  });

  it("redirects investor and sponsor ratings to their respective pages", async () => {
    server.use(turnstilePasses());
    const fields = startupRatingFields({ target_type: "investor", target_id: "example-ventures" });
    for (const criterion of STARTUP_CRITERIA) delete fields[criterion.id];
    for (const criterion of ["founder_friendliness", "process_speed", "post_invest_support", "colorado_commitment", "domain_insight", "follow_on_network", "communication_trust"]) {
      fields[criterion] = "5";
    }
    const { email, res } = await submitRating(fields);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/investors/rate/check-email/`);
    const verified = await verify(mailToken(email.sent[0]!));
    expect(verified.headers.get("Location")).toBe(`${ORIGIN}/investors/rate/thanks/`);

    server.use(turnstilePasses());
    const sponsorFields = startupRatingFields({ target_type: "sponsor", target_id: "example-sponsor" });
    for (const criterion of STARTUP_CRITERIA) delete sponsorFields[criterion.id];
    for (const criterion of [
      "founder_value",
      "program_backing",
      "low_pitch_respect",
      "grassroots_commitment",
      "mentor_access",
      "regional_reach",
      "reliability",
    ]) {
      sponsorFields[criterion] = "5";
    }
    const sponsorSubmit = await submitRating(sponsorFields);
    expect(sponsorSubmit.res.headers.get("Location")).toBe(`${ORIGIN}/sponsor-leaderboard/rate/check-email/`);
    const sponsorVerified = await verify(mailToken(sponsorSubmit.email.sent[0]!));
    expect(sponsorVerified.headers.get("Location")).toBe(`${ORIGIN}/sponsor-leaderboard/rate/thanks/`);

    server.use(turnstilePasses());
    const mentorFields = startupRatingFields({ target_type: "mentor", target_id: "example-mentor", return_to: "/mentors/rate/" });
    for (const criterion of STARTUP_CRITERIA) delete mentorFields[criterion.id];
    for (const criterion of MENTOR_CRITERIA) mentorFields[criterion.id] = "5";
    const mentorSubmit = await submitRating(mentorFields);
    expect(mentorSubmit.res.headers.get("Location")).toBe(`${ORIGIN}/mentors/rate/check-email/`);
    const mentorVerified = await verify(mailToken(mentorSubmit.email.sent[0]!));
    expect(mentorVerified.headers.get("Location")).toBe(`${ORIGIN}/mentors/rate/thanks/`);

    server.use(turnstilePasses());
    const contributorFields = startupRatingFields({ target_type: "contributor", target_id: "example-contributor", return_to: "/contributors/rate/" });
    for (const criterion of STARTUP_CRITERIA) delete contributorFields[criterion.id];
    for (const criterion of CONTRIBUTOR_CRITERIA) contributorFields[criterion.id] = "5";
    const contributorSubmit = await submitRating(contributorFields);
    expect(contributorSubmit.res.headers.get("Location")).toBe(`${ORIGIN}/contributors/rate/check-email/`);
    const contributorVerified = await verify(mailToken(contributorSubmit.email.sent[0]!));
    expect(contributorVerified.headers.get("Location")).toBe(`${ORIGIN}/contributors/rate/thanks/`);

    // Contributor ratings stay gated below m = 10 and unlock on the 10th verified rating.
    // (1 verified rating for example-contributor was already recorded above.)
    for (let i = 1; i < 9; i++) {
      server.use(turnstilePasses());
      const fields = startupRatingFields({
        target_type: "contributor",
        target_id: "example-contributor",
        return_to: "/contributors/rate/",
        rater_email: `contrib-${i}@example.com`,
      });
      for (const criterion of STARTUP_CRITERIA) delete fields[criterion.id];
      for (const criterion of CONTRIBUTOR_CRITERIA) fields[criterion.id] = "5";
      const sub = await submitRating(fields);
      await verify(mailToken(sub.email.sent[0]!));
    }
    const gatedRes = await SELF.fetch(`${ORIGIN}/api/contributor-ratings`);
    expect(gatedRes.status).toBe(200);
    const gatedBody = (await gatedRes.json()) as { entries: Array<{ target_id: string }> };
    expect(gatedBody.entries).toEqual([]);

    server.use(turnstilePasses());
    const tenth = startupRatingFields({
      target_type: "contributor",
      target_id: "example-contributor",
      return_to: "/contributors/rate/",
      rater_email: "contrib-9@example.com",
    });
    for (const criterion of STARTUP_CRITERIA) delete tenth[criterion.id];
    for (const criterion of CONTRIBUTOR_CRITERIA) tenth[criterion.id] = "5";
    const tenthSub = await submitRating(tenth);
    await verify(mailToken(tenthSub.email.sent[0]!));

    const unlockedRes = await SELF.fetch(`${ORIGIN}/api/contributor-ratings`);
    expect(unlockedRes.status).toBe(200);
    const unlockedBody = (await unlockedRes.json()) as {
      bayesian_m: number;
      entries: Array<{ target_id: string; ratings_count: number; bayesian_score: number }>;
    };
    expect(unlockedBody.bayesian_m).toBe(10);
    expect(unlockedBody.entries.map((e) => e.target_id)).toEqual(["example-contributor"]);
    expect(unlockedBody.entries[0]!.ratings_count).toBe(10);
    expect(unlockedBody.entries[0]!.bayesian_score).toBe(4);
  });

  it("purges only expired or used tokens older than seven days", async () => {
    const insert = (hash: string, createdAt: string, expiresAt: string, usedAt: string | null) =>
      env.DB.prepare(
        `INSERT INTO fan_rating_tokens
         (token_hash, created_at, expires_at, used_at, edition, target_type, target_id, rater_hash, payload)
         VALUES (?, ?, ?, ?, '2026', 'startup', 'x', 'h', '{}')`,
      ).bind(hash, createdAt, expiresAt, usedAt).run();
    const old = new Date(Date.now() - 8 * DAY).toISOString();
    const recent = new Date(Date.now() - 2 * DAY).toISOString();
    const past = new Date(Date.now() - DAY).toISOString();
    const future = new Date(Date.now() + DAY).toISOString();
    await insert("a".repeat(64), old, past, null);
    await insert("b".repeat(64), old, future, new Date(Date.now() - 7 * DAY).toISOString());
    await insert("c".repeat(64), recent, past, null);
    await insert("d".repeat(64), old, future, null);
    expect(await purgeExpiredRatingTokens(env.DB)).toBe(2);
    const rows = await env.DB.prepare("SELECT token_hash FROM fan_rating_tokens ORDER BY token_hash").all<{ token_hash: string }>();
    expect(rows.results.map((r) => r.token_hash[0])).toEqual(["c", "d"]);
  });
});

describe("fan ratings verified-member fast-path (#463)", () => {
  beforeEach(clearTables);

  async function seedMember(email: string, verified: boolean) {
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO community_members (id, email, created_at, updated_at, email_verified_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(id, email.toLowerCase(), nowIso, nowIso, verified ? nowIso : null)
      .run();
    const session = await createMemberSession(env.DB, id);
    return { id, email: email.toLowerCase(), cookie: `${SESSION_COOKIE_NAME}=${session.token}` };
  }

  function criteriaFields(
    targetType: "startup" | "investor" | "sponsor" | "mentor" | "economic-development" | "contributor",
    targetId: string,
    score = "5",
  ): Record<string, string> {
    const map: Record<string, readonly string[]> = {
      startup: STARTUP_CRITERIA.map((c) => c.id),
      investor: [
        "founder_friendliness",
        "process_speed",
        "post_invest_support",
        "colorado_commitment",
        "domain_insight",
        "follow_on_network",
        "communication_trust",
      ],
      sponsor: [
        "founder_value",
        "program_backing",
        "low_pitch_respect",
        "grassroots_commitment",
        "mentor_access",
        "regional_reach",
        "reliability",
      ],
      mentor: MENTOR_CRITERIA.map((c) => c.id),
      "economic-development": ECON_DEV_CRITERIA.map((c) => c.id),
      contributor: CONTRIBUTOR_CRITERIA.map((c) => c.id),
    };
    const fields: Record<string, string> = {
      target_type: targetType,
      target_id: targetId,
      note: "Verified rating.",
    };
    for (const id of map[targetType]) fields[id] = score;
    return fields;
  }

  it("lets verified members submit all 6 target types in one step, ignoring spoofed rater_email and auto-completing karma quests", async () => {
    const member = await seedMember("Verified@Example.com", true);
    const salt = env.ANON_ID_SALT ?? "test-salt";
    const expectedHash = await sha256Hex(`${salt}:verified@example.com`);
    const cases: Array<["startup" | "investor" | "sponsor" | "mentor" | "economic-development" | "contributor", string, string]> = [
      ["startup", "example-startup", "/leaderboard/rate/thanks/"],
      ["investor", "example-vc", "/investors/rate/thanks/"],
      ["sponsor", "example-sponsor", "/sponsor-leaderboard/rate/thanks/"],
      ["mentor", "example-mentor", "/mentors/rate/thanks/"],
      ["economic-development", "example-sbdc", "/economic-development/rate/thanks/"],
      ["contributor", "example-contributor", "/contributors/rate/thanks/"],
    ];

    for (const [targetType, targetId, thanks] of cases) {
      server.use(turnstilePasses());
      const email = fakeEmail();
      const fields = criteriaFields(targetType, targetId);
      if (targetType === "startup") {
        // Spoofed email must be ignored on the verified fast-path.
        fields.rater_email = "spoofed@example.com";
      }
      const res = await callPost(fanRate, "/api/fan-rate", fields, email.binding, {
        Cookie: member.cookie,
        Origin: ORIGIN,
      });
      expect(res.status, targetType).toBe(303);
      expect(res.headers.get("Location"), targetType).toBe(`${ORIGIN}${thanks}`);
      expect(email.sent, targetType).toHaveLength(0);

      const rating = await env.DB.prepare(
        "SELECT rater_hash, weighted_score FROM fan_ratings WHERE target_type = ? AND target_id = ?",
      )
        .bind(targetType, targetId)
        .first<{ rater_hash: string; weighted_score: number }>();
      expect(rating?.rater_hash, targetType).toBe(expectedHash);
      expect(JSON.stringify(rating)).not.toContain("verified@example.com");
      expect(JSON.stringify(rating)).not.toContain("spoofed@example.com");
    }

    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fan_rating_tokens").first<{ n: number }>())!.n).toBe(0);
    const quests = await env.DB.prepare("SELECT quest_id FROM member_quests WHERE member_id = ? ORDER BY quest_id")
      .bind(member.id)
      .all<{ quest_id: string }>();
    expect(quests.results.map((q) => q.quest_id)).toEqual(Object.values(KARMA_QUEST_BY_TARGET).sort());
  });

  it("upserts across anonymous token and verified-member votes for the same email without creating duplicates", async () => {
    server.use(turnstilePasses());
    const email = fakeEmail();
    await callPost(fanRate, "/api/fan-rate", startupRatingFields({ rater_email: "same@example.com" }), email.binding);
    await verify(mailToken(email.sent[0]!));

    const member = await seedMember("same@example.com", true);
    server.use(turnstilePasses());
    const fast = await callPost(fanRate, "/api/fan-rate", criteriaFields("startup", "example-startup", "5"), email.binding, {
      Cookie: member.cookie,
      Origin: ORIGIN,
    });
    expect(fast.status).toBe(303);
    expect(fast.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/thanks/`);

    const rows = await env.DB.prepare("SELECT weighted_score FROM fan_ratings WHERE target_id = 'example-startup'").all<{ weighted_score: number }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]!.weighted_score).toBe(5);
  });

  it("keeps unverified logged-in members on the email-link verification path", async () => {
    const member = await seedMember("unverified@example.com", false);
    server.use(turnstilePasses());
    const email = fakeEmail();
    const res = await callPost(fanRate, "/api/fan-rate", startupRatingFields({ rater_email: "unverified@example.com" }), email.binding, {
      Cookie: member.cookie,
      Origin: ORIGIN,
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/check-email/`);
    expect(email.sent).toHaveLength(1);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fan_ratings").first<{ n: number }>())!.n).toBe(0);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM member_quests").first<{ n: number }>())!.n).toBe(0);
  });

  it("falls back to anonymous email verification when cs_session is expired", async () => {
    const member = await seedMember("expired@example.com", true);
    await env.DB.prepare("UPDATE member_sessions SET expires_at = ? WHERE member_id = ?")
      .bind(new Date(Date.now() - 10_000).toISOString(), member.id)
      .run();
    server.use(turnstilePasses());
    const email = fakeEmail();
    const res = await callPost(fanRate, "/api/fan-rate", startupRatingFields({ rater_email: "expired@example.com" }), email.binding, {
      Cookie: member.cookie,
      Origin: ORIGIN,
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/check-email/`);
    expect(email.sent).toHaveLength(1);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fan_ratings").first<{ n: number }>())!.n).toBe(0);
  });

  it("blocks cross-origin and missing-Origin CSRF attempts on the verified fast-path with 403", async () => {
    const member = await seedMember("csrf@example.com", true);
    for (const headers of [
      { Cookie: member.cookie, Origin: "https://evil.example" },
      { Cookie: member.cookie },
      { Cookie: member.cookie, Origin: ORIGIN, "Sec-Fetch-Site": "cross-site" },
    ]) {
      server.use(turnstilePasses());
      const email = fakeEmail();
      const res = await callPost(fanRate, "/api/fan-rate", criteriaFields("startup", "example-startup"), email.binding, headers);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "forbidden" });
    }
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fan_ratings").first<{ n: number }>())!.n).toBe(0);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM member_quests").first<{ n: number }>())!.n).toBe(0);
  });

  it("still enforces rate limiting and Turnstile for verified members", async () => {
    const member = await seedMember("limited@example.com", true);
    const email = fakeEmail();
    const limited = await callPost(
      fanRate,
      "/api/fan-rate",
      criteriaFields("startup", "example-startup"),
      email.binding,
      { Cookie: member.cookie, Origin: ORIGIN },
      { limit: async () => ({ success: false }) },
    );
    expect(limited.status).toBe(303);
    expect(limited.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/?error=ratelimit`);

    server.use(turnstilePasses());
    const noTokenRes = await callPost(
      fanRate,
      "/api/fan-rate",
      { ...criteriaFields("startup", "example-startup"), "cf-turnstile-response": "" },
      email.binding,
      { Cookie: member.cookie, Origin: ORIGIN },
    );
    expect(noTokenRes.status).toBe(303);
    expect(noTokenRes.headers.get("Location")).toBe(`${ORIGIN}/leaderboard/rate/?error=verification`);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fan_ratings").first<{ n: number }>())!.n).toBe(0);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM member_quests").first<{ n: number }>())!.n).toBe(0);
  });
});

describe("event submission purge", () => {
  beforeEach(clearTables);

  it("deletes rows older than 90 days and keeps newer rows", async () => {
    const insert = (title: string, createdAt: string) =>
      env.DB.prepare(
        `INSERT INTO event_submissions
         (created_at, status, title, start_iso, organizer, region)
         VALUES (?, 'new', ?, '2027-03-10T18:00:00Z', 'Organizer', ?)`,
      ).bind(createdAt, title, region).run();
    await insert("old", new Date(Date.now() - 91 * DAY).toISOString());
    await insert("new", new Date(Date.now() - 89 * DAY).toISOString());
    expect(await purgeEventSubmissions(env.DB)).toBe(1);
    const rows = await env.DB.prepare("SELECT title FROM event_submissions").all<{ title: string }>();
    expect(rows.results.map((r) => r.title)).toEqual(["new"]);
  });
});

describe("live D1 investor ratings & Venturus MCP (#167)", () => {
  beforeEach(clearTables);

  async function verifyInvestorRatings(targetId: string, score: number, count: number, prefix: string) {
    for (let i = 0; i < count; i++) {
      server.use(turnstilePasses());
      const email = fakeEmail();
      const fields = startupRatingFields({
        target_type: "investor",
        target_id: targetId,
        rater_email: `${prefix}-${i}@example.com`,
      });
      for (const criterion of STARTUP_CRITERIA) delete fields[criterion.id];
      for (const criterion of [
        "founder_friendliness",
        "process_speed",
        "post_invest_support",
        "colorado_commitment",
        "domain_insight",
        "follow_on_network",
        "communication_trust",
      ]) {
        fields[criterion] = String(score);
      }
      const res = await callPost(fanRate, "/api/fan-rate", fields, email.binding);
      expect(res.status).toBe(303);
      const verified = await verify(mailToken(email.sent[0]!));
      expect(verified.status).toBe(303);
      expect(verified.headers.get("Location")).toBe(`${ORIGIN}/investors/rate/thanks/`);
    }
  }

  it("unlocks public tiers at N >= 5, applies 24m recency decay, gates caution tiers, and feeds /mcp/venturus", async () => {
    // 1. 4 ratings stay hidden ("collecting")
    await verifyInvestorRatings("example-vc", 5, 4, "collect");
    const beforeUnlock = await SELF.fetch(`${ORIGIN}/api/investor-ratings`);
    expect(beforeUnlock.status).toBe(200);
    const beforeBody = (await beforeUnlock.json()) as {
      entries: Array<{ target_id: string }>;
      gated_target_ids: string[];
    };
    expect(beforeBody.entries).toEqual([]);
    expect(beforeBody.gated_target_ids).toEqual([]);

    // 2. 5th all-5 rating at distinct staggered timestamps must never overshoot > 5 or 503
    await verifyInvestorRatings("example-vc", 5, 1, "fifth");
    const staggerHours = [1, 2, 3, 5, 7];
    const rows = await env.DB.prepare("SELECT id FROM fan_ratings WHERE target_id = 'example-vc' ORDER BY id").all<{ id: number }>();
    for (let i = 0; i < rows.results.length; i++) {
      const ts = new Date(Date.now() - staggerHours[i]! * 3_600_000).toISOString();
      await env.DB.prepare("UPDATE fan_ratings SET updated_at = ? WHERE id = ?").bind(ts, rows.results[i]!.id).run();
    }

    // 3. Unlisted slug cannot enter public rankings even with 6 verified ratings
    await verifyInvestorRatings("unlisted-spoof", 5, 6, "spoof");

    const apiRes = await SELF.fetch(`${ORIGIN}/api/investor-ratings`);
    expect(apiRes.status).toBe(200);
    const apiBody = (await apiRes.json()) as {
      visibility_mode: string;
      minimum_public_ratings: number;
      bayesian_m: number;
      decay_half_life_months: number;
      entries: Array<{ target_id: string; ratings_count: number; bayesian_score: number; tier: { id: string; label: string } }>;
      gated_target_ids: string[];
    };
    expect(apiBody.visibility_mode).toBe("top-public");
    expect(apiBody.minimum_public_ratings).toBe(5);
    expect(apiBody.bayesian_m).toBe(10);
    expect(apiBody.decay_half_life_months).toBe(24);
    expect(apiBody.entries.map((e) => e.target_id)).toEqual(["example-vc"]);
    expect(apiBody.entries[0]!.ratings_count).toBe(5);
    expect(apiBody.entries[0]!.bayesian_score).toBeCloseTo(3.667, 2);
    expect(apiBody.entries[0]!.tier.id).toBe("basecamp-ally");
    expect(apiBody.gated_target_ids).toEqual([]);

    const mcpRes = await SELF.fetch(`${ORIGIN}/mcp/venturus`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "investor_fan_favorites", arguments: {} },
      }),
    });
    expect(mcpRes.status).toBe(200);
    const rawMcp = await mcpRes.text();
    const dataLine = rawMcp.split("\n").find((l) => l.startsWith("data: "));
    const mcpBody = JSON.parse(dataLine ? dataLine.slice(6) : rawMcp) as {
      result: { content: Array<{ text: string }> };
    };
    const fav = JSON.parse(mcpBody.result.content[0]!.text) as {
      status: string;
      minimum_public_ratings: number;
      minimum_verified_ratings?: number;
      bayesian_m: number;
      entries: Array<{ target_id: string; tier: { id: string } }>;
    };
    expect(fav.status).toBe("qualified");
    expect(fav.minimum_public_ratings).toBe(5);
    expect(fav.minimum_verified_ratings).toBe(5);
    expect(fav.bayesian_m).toBe(10);
    expect(fav.entries.map((e) => e.target_id)).toEqual(["example-vc"]);
    expect(fav.entries[0]!.tier.id).toBe("basecamp-ally");
  });

  it("isolates public scores from below-quorum and caution-tier ratings and clamps distinct-time all-5 floats", async () => {
    const fixedNow = new Date("2026-12-10T18:00:00Z");
    const allow = new Set(["ally-firm", "peak-firm", "caution-firm", "collecting-firm", "border-b", "border-c", "border-d"]);

    // 20 all-5 ratings at distinct timestamps reach Peak Backer (>= 4.30) with zero float overshoot
    for (let i = 0; i < 20; i++) {
      const ts = new Date(fixedNow.getTime() - (i + 1) * 3_600_000).toISOString();
      await env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note) VALUES (?, ?, '2026', 'investor', 'peak-firm', ?, '{}', 5, '')",
      )
        .bind(ts, ts, `p-${i}`)
        .run();
    }
    // Matching rating equal to current average keeps a qualifying firm public monotonically
    for (let i = 0; i < 6; i++) {
      const ts = new Date(fixedNow.getTime() - (i + 1) * 3_600_000).toISOString();
      await env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note) VALUES (?, ?, '2026', 'investor', 'ally-firm', ?, '{}', 3.7, '')",
      )
        .bind(ts, ts, `a-${i}`)
        .run();
    }

    const before = await computeInvestorRatingAggregates(env.DB, fixedNow, "top-public", allow);
    expect(before.entries.find((e) => e.target_id === "peak-firm")?.tier.id).toBe("peak-backer");
    expect(before.entries.find((e) => e.target_id === "ally-firm")?.tier.id).toBe("trail-partner");

    // Adding a 7th rating at ally-firm's same 3.7 average keeps it monotonically qualified
    const seventhTs = new Date(fixedNow.getTime() - 7 * 3_600_000).toISOString();
    await env.DB.prepare(
      "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note) VALUES (?, ?, '2026', 'investor', 'ally-firm', 'a-6', '{}', 3.7, '')",
    )
      .bind(seventhTs, seventhTs)
      .run();

    // Add below-quorum collecting rows (4x1), caution rows (12x1), and borderline 2.6/2.7 rows; peak-firm stays unchanged
    await verifyInvestorRatings("collecting-firm", 1, 4, "collect-low");
    await verifyInvestorRatings("caution-firm", 1, 12, "caution");
    for (let i = 0; i < 10; i++) {
      const ts = new Date(fixedNow.getTime() - (i + 1) * 3_600_000).toISOString();
      await env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note) VALUES (?, ?, '2026', 'investor', 'border-b', ?, '{}', 2.6, '')",
      )
        .bind(ts, ts, `bb-${i}`)
        .run();
    }
    for (let i = 0; i < 20; i++) {
      const ts = new Date(fixedNow.getTime() - (i + 1) * 3_600_000).toISOString();
      await env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note) VALUES (?, ?, '2026', 'investor', 'border-c', ?, '{}', 2.7, '')",
      )
        .bind(ts, ts, `bc-${i}`)
        .run();
    }

    for (let i = 0; i < 10; i++) {
      const ts = new Date(fixedNow.getTime() - (i + 1) * 3_600_000).toISOString();
      await env.DB.prepare(
        "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note) VALUES (?, ?, '2026', 'investor', 'border-d', ?, '{}', 2.5, '')",
      )
        .bind(ts, ts, `bd-${i}`)
        .run();
    }

    const after = await computeInvestorRatingAggregates(env.DB, fixedNow, "top-public", allow);
    expect(after.entries.find((e) => e.target_id === "peak-firm")).toEqual(
      before.entries.find((e) => e.target_id === "peak-firm"),
    );
    expect(after.entries.find((e) => e.target_id === "ally-firm")?.tier.id).toBe("trail-partner");
    expect(after.entries.find((e) => e.target_id === "border-b")?.tier.id).toBe("trail-partner");
    expect(after.entries.find((e) => e.target_id === "border-c")?.tier.id).toBe("trail-partner");
    expect(after.gatedTargetIds).toEqual(["border-d", "caution-firm"]);
    expect(JSON.stringify(after)).not.toContain("rocky-path");
    expect(JSON.stringify(after)).not.toContain("greedy-goblin");
  });

  it("weights recent ratings twice as high as 24-month-old ratings", async () => {
    await verifyInvestorRatings("decay-firm", 5, 5, "recent");
    await verifyInvestorRatings("decay-firm", 1, 5, "old");
    const twoYearsAgo = new Date(Date.now() - 24 * 30.4375 * DAY).toISOString();
    await env.DB.prepare(
      `UPDATE fan_ratings
       SET updated_at = ?
       WHERE target_type = 'investor' AND target_id = 'decay-firm' AND weighted_score = 1`,
    )
      .bind(twoYearsAgo)
      .run();

    const summary = await computeInvestorRatingAggregates(env.DB, new Date());
    expect(summary.entries).toHaveLength(1);
    // (5*1.0 + 1*0.5) / 1.5 = 3.667 rather than unweighted 3.000.
    expect(summary.entries[0]!.weighted_score).toBeCloseTo(3.667, 1);
  });

  it("filterPublicFanFavorites enforces N >= 5, score bounds, and top-public gating", () => {
    const base = {
      weighted_score: 4.5,
      criteria_averages: { founder_friendliness: 4.5 },
      updated_at: "2026-12-10T00:00:00Z",
    };
    const filtered = filterPublicFanFavorites([
      { ...base, target_type: "investor" as const, target_id: "too-few", ratings_count: 4, bayesian_score: 4.8 },
      { ...base, target_type: "investor" as const, target_id: "zero-score", ratings_count: 6, bayesian_score: 0 },
      { ...base, target_type: "investor" as const, target_id: "caution", ratings_count: 6, bayesian_score: 2.2 },
      { ...base, target_type: "investor" as const, target_id: "qualified-min", ratings_count: 5, bayesian_score: 3.9 },
      { ...base, target_type: "startup" as const, target_id: "startup-too-few", ratings_count: 4, bayesian_score: 4.8 },
      { ...base, target_type: "startup" as const, target_id: "startup-zero-score", ratings_count: 10, bayesian_score: 0 },
      { ...base, target_type: "startup" as const, target_id: "startup-caution", ratings_count: 10, bayesian_score: 2.2 },
      { ...base, target_type: "startup" as const, target_id: "startup-qualified-min", ratings_count: 5, bayesian_score: 3.9 },
    ]);
    expect(filtered.map((f) => f.target_id)).toEqual(["qualified-min", "startup-qualified-min"]);
  });

  it("wires live D1 startup and sponsor ratings into /mcp/ascendus and /mcp/sponsorus", async () => {
    for (let i = 0; i < 5; i++) {
      server.use(turnstilePasses());
      const email = fakeEmail();
      const fields = startupRatingFields({
        target_type: "startup",
        target_id: "peak-robotics",
        rater_email: `startup-${i}@example.com`,
      });
      const res = await callPost(fanRate, "/api/fan-rate", fields, email.binding);
      expect(res.status).toBe(303);
      const verified = await verify(mailToken(email.sent[0]!));
      expect(verified.status).toBe(303);
    }

    for (let i = 0; i < 5; i++) {
      server.use(turnstilePasses());
      const email = fakeEmail();
      const fields = startupRatingFields({
        target_type: "sponsor",
        target_id: "example-sponsor",
        rater_email: `sponsor-${i}@example.com`,
      });
      for (const criterion of STARTUP_CRITERIA) delete fields[criterion.id];
      for (const criterion of [
        "founder_value",
        "program_backing",
        "low_pitch_respect",
        "grassroots_commitment",
        "mentor_access",
        "regional_reach",
        "reliability",
      ]) {
        fields[criterion] = "5";
      }
      const res = await callPost(fanRate, "/api/fan-rate", fields, email.binding);
      expect(res.status).toBe(303);
      const verified = await verify(mailToken(email.sent[0]!));
      expect(verified.status).toBe(303);
    }

    for (const [mcpPath, tool, targetId, expectedTier] of [
      ["/mcp/ascendus", "fan_favorites", "peak-robotics", "trail-partner"],
      ["/mcp/sponsorus", "sponsor_impact_karma", "example-sponsor", "basecamp-ally"],
    ] as const) {
      const mcpRes = await SELF.fetch(`${ORIGIN}${mcpPath}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: tool, arguments: {} },
        }),
      });
      expect(mcpRes.status).toBe(200);
      const rawMcp = await mcpRes.text();
      const dataLine = rawMcp.split("\n").find((l) => l.startsWith("data: "));
      const mcpBody = JSON.parse(dataLine ? dataLine.slice(6) : rawMcp) as {
        result: { content: Array<{ text: string }> };
      };
      const fav = JSON.parse(mcpBody.result.content[0]!.text) as {
        status: string;
        minimum_public_ratings: number;
        bayesian_m: number;
        minimum_verified_ratings?: number;
        decay_half_life_months: number;
        visibility_mode: string;
        entries: Array<{ target_id: string; ratings_count: number; tier: { id: string } }>;
      };
      expect(fav.status).toBe("qualified");
      expect(fav.minimum_public_ratings).toBe(5);
      expect(fav.bayesian_m).toBe(10);
      if (mcpPath === "/mcp/ascendus") {
        expect(fav.minimum_verified_ratings).toBe(5);
      } else {
        expect(fav.minimum_verified_ratings).toBeUndefined();
      }
      expect(fav.decay_half_life_months).toBe(24);
      expect(fav.visibility_mode).toBe("top-public");
      expect(fav.entries.map((e) => e.target_id)).toEqual([targetId]);
      expect(fav.entries[0]!.ratings_count).toBe(5);
      expect(fav.entries[0]!.tier.id).toBe(expectedTier);
    }
  });

  it("handles rolling sponsor and mentor submissions, strips metrics in notice & 180d sweep, and exposes all ratings APIs", async () => {
    const sponsorParsed = parseSponsorNominationForm(
      formBody({
        sponsor_name: "Example Sponsor LLC",
        sponsor_website: "example.com",
        hq_city: "Boulder",
        hq_county: "Boulder",
        sponsor_type: "corporate-partner",
        base_year: "2025",
        past_year_sponsored_usd: "$75,000",
        in_kind_value_usd: "$15,000",
        programs_backed_count: "6",
        contact_name: "Sam Sponsor",
        contact_email: "sponsor-contact@example.com",
        colorado_only_attestation: "on",
        consent_to_publish: "on",
        attestation: "on",
      }),
    );
    expect(sponsorParsed.ok).toBe(true);

    const upperHostSponsor = parseSponsorNominationForm(
      formBody({
        sponsor_name: "Example Sponsor LLC",
        sponsor_website: "Example.com",
        hq_city: "Boulder",
        hq_county: "Boulder",
        sponsor_type: "corporate-partner",
        base_year: "2025",
        past_year_sponsored_usd: "$75,000",
        contact_name: "Sam Sponsor",
        contact_email: "sponsor-contact@example.com",
        colorado_only_attestation: "on",
        consent_to_publish: "on",
        attestation: "on",
      }),
    );
    expect(upperHostSponsor.ok).toBe(true);

    const badSponsor = parseSponsorNominationForm(
      formBody({
        sponsor_name: "Example Sponsor LLC",
        sponsor_website: "Example.com",
        hq_city: "Boulder",
        hq_county: "Boulder",
        sponsor_type: "corporate-partner",
        base_year: "2025",
        past_year_sponsored_usd: "$1,000,50",
        contact_name: "Sam Sponsor",
        contact_email: "sponsor-contact@example.com",
        colorado_only_attestation: "on",
        consent_to_publish: "on",
        attestation: "on",
      }),
    );
    expect(badSponsor.ok).toBe(false);

    const mentorParsed = parseMentorNominationForm(
      formBody({
        mentor_name: "Example Mentor Program",
        mentor_website: "https://Example.org",
        hq_city: "Denver",
        hq_county: "Denver",
        mentor_type: "mentor-network",
        base_year: "2025",
        past_year_mentored_hours: "240.5",
        founders_mentored_count: "32",
        contact_name: "Sam Mentor",
        contact_email: "mentor-contact@example.com",
        colorado_only_attestation: "on",
        consent_to_publish: "on",
        attestation: "on",
      }),
    );
    expect(mentorParsed.ok).toBe(true);

    const badMentor = parseMentorNominationForm(
      formBody({
        mentor_name: "Example Mentor Program",
        mentor_website: "https://Example.org",
        hq_city: "Denver",
        hq_county: "Denver",
        mentor_type: "mentor-network",
        base_year: "2025",
        past_year_mentored_hours: "240,5",
        contact_name: "Sam Mentor",
        contact_email: "mentor-contact@example.com",
        colorado_only_attestation: "on",
        consent_to_publish: "on",
        attestation: "on",
      }),
    );
    expect(badMentor.ok).toBe(false);

    server.use(turnstilePasses());
    const sponsorEmail = fakeEmail();
    const sponsorRes = await callPost(
      sponsorNominate,
      "/api/sponsor-nominate",
      {
        sponsor_name: "Example Sponsor LLC",
        sponsor_website: "https://example.com",
        hq_city: "Boulder",
        hq_county: "Boulder",
        sponsor_type: "corporate-partner",
        base_year: "2025",
        past_year_sponsored_usd: "$75,000",
        contact_name: "Sam Sponsor",
        contact_email: "sponsor-contact@example.com",
        colorado_only_attestation: "on",
        consent_to_publish: "on",
        attestation: "on",
        return_to: "/sponsor-leaderboard/nominate/",
      },
      sponsorEmail.binding,
    );
    expect(sponsorRes.status).toBe(303);
    expect(sponsorRes.headers.get("Location")).toBe(`${ORIGIN}/sponsor-leaderboard/nominate/thanks/`);
    expect(sponsorEmail.sent[0]!.text).not.toContain("75,000");
    expect(sponsorEmail.sent[0]!.text).not.toContain("sponsor-contact@example.com");

    server.use(turnstilePasses());
    const mentorEmail = fakeEmail();
    const mentorRes = await callPost(
      mentorNominate,
      "/api/mentor-nominate",
      {
        mentor_name: "Example Mentor Program",
        mentor_website: "https://example.org",
        hq_city: "Denver",
        hq_county: "Denver",
        mentor_type: "mentor-network",
        base_year: "2025",
        past_year_mentored_hours: "240.5",
        contact_name: "Sam Mentor",
        contact_email: "mentor-contact@example.com",
        colorado_only_attestation: "on",
        consent_to_publish: "on",
        attestation: "on",
        return_to: "/mentors/nominate/",
      },
      mentorEmail.binding,
    );
    expect(mentorRes.status).toBe(303);
    expect(mentorRes.headers.get("Location")).toBe(`${ORIGIN}/mentors/nominate/thanks/`);
    expect(mentorEmail.sent[0]!.text).not.toContain("240.5");
    expect(mentorEmail.sent[0]!.text).not.toContain("mentor-contact@example.com");

    const oldIso = new Date(Date.now() - 200 * DAY).toISOString();
    await env.DB.prepare("UPDATE sponsor_nominations SET created_at = ?").bind(oldIso).run();
    await env.DB.prepare("UPDATE mentor_nominations SET created_at = ?").bind(oldIso).run();
    expect(await sweepSponsorNominations(env.DB)).toBe(1);
    expect(await sweepMentorNominations(env.DB)).toBe(1);

    const sweptSponsor = await env.DB.prepare("SELECT payload, financials_deleted_at FROM sponsor_nominations").first<{ payload: string; financials_deleted_at: string }>();
    const sweptMentor = await env.DB.prepare("SELECT payload, financials_deleted_at FROM mentor_nominations").first<{ payload: string; financials_deleted_at: string }>();
    expect(sweptSponsor?.financials_deleted_at).toBeTruthy();
    expect(sweptSponsor?.payload).not.toContain("past_year_sponsored_usd");
    expect(sweptMentor?.financials_deleted_at).toBeTruthy();
    expect(sweptMentor?.payload).not.toContain("past_year_mentored_hours");

    for (const ep of ["/api/startup-ratings", "/api/sponsor-ratings", "/api/mentor-ratings", "/api/investor-ratings"]) {
      const res = await SELF.fetch(`${ORIGIN}${ep}`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ratings_open: boolean; minimum_public_ratings: number; entries: unknown[] };
      expect(body.ratings_open).toBe(true);
      expect(body.minimum_public_ratings).toBe(5);
      expect(Array.isArray(body.entries)).toBe(true);
    }
  });
});
