// L29g: the Worker's weekly scheduled() handler runs all fourteen retention jobs,
// each logs a count only, and one failing job never stops the others.
// Real D1 with every migration applied; a failure is simulated by a DB wrapper
// that refuses statements for one table. Fixtures use example.org only.
import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import worker from "../../../worker/index";
import { resendHandlers } from "../l6/resend-handlers";
import { server } from "../server";

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const OLD = ago(400 * 24 * HOUR); // past every limit: 365, 180, 90 and 1 days
const RECENT = ago(HOUR); // inside every limit
// delivery_checkouts keeps Unix seconds, not ISO text.
const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())?.n ?? -1;

interface Job {
  name: string;
  /** A table only this job's statements name, so the failing wrapper hits this job alone. */
  table: string;
  log: RegExp;
  seed: () => Promise<unknown>;
  /** The old rows were deleted or cleared. */
  done: () => Promise<boolean>;
  /** The recent rows are untouched. */
  kept: () => Promise<boolean>;
}

const JOBS: Job[] = [
  {
    name: "resourcus purge",
    table: "ask_logs",
    log: /^resourcus purge: \d+ ask_logs, \d+ ask_sessions$/,
    seed: () =>
      env.DB.batch([
        env.DB.prepare(
          "INSERT INTO ask_logs (created_at, caller, question, mode, reason) VALUES (?, 'web', 'old', 'fallback', 'test'), (?, 'web', 'recent', 'fallback', 'test')",
        ).bind(OLD, RECENT),
        env.DB.prepare("INSERT INTO ask_sessions (session_hash, verified_at) VALUES ('old', ?), ('recent', ?)").bind(OLD, RECENT),
      ]),
    done: async () =>
      (await count("SELECT COUNT(*) AS n FROM ask_logs WHERE question = 'old'")) === 0 &&
      (await count("SELECT COUNT(*) AS n FROM ask_sessions WHERE session_hash = 'old'")) === 0,
    kept: async () =>
      (await count("SELECT COUNT(*) AS n FROM ask_logs WHERE question = 'recent'")) === 1 &&
      (await count("SELECT COUNT(*) AS n FROM ask_sessions WHERE session_hash = 'recent'")) === 1,
  },
  {
    name: "applications sweep",
    table: "applications",
    log: /^applications sweep: \d+ declined and cleared$/,
    seed: () =>
      env.DB.prepare(
        "INSERT INTO applications (created_at, status, role, name, email, based_in, why, badges, consent_at) VALUES (?, 'new', 'plasma-prairie-connector', 'Old', 'sweep@example.org', 'Greeley', 'why', '{}', ?), (?, 'new', 'plasma-prairie-connector', 'Recent', 'sweep@example.org', 'Greeley', 'why', '{}', ?)",
      )
        .bind(OLD, OLD, RECENT, RECENT)
        .run(),
    done: async () =>
      (await count(`SELECT COUNT(*) AS n FROM applications WHERE created_at = '${OLD}' AND status = 'declined' AND email IS NULL`)) === 1,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM applications WHERE name = 'Recent' AND status = 'new'")) === 1,
  },
  {
    name: "nominations sweep",
    table: "nominations",
    log: /^nominations sweep: \d+ cleared$/,
    seed: () =>
      env.DB.prepare("INSERT INTO nominations (created_at, status, payload) VALUES (?, 'new', ?), (?, 'new', ?)")
        .bind(OLD, '{"legal_name":"Old","contact_email":"sweep@example.org"}', RECENT, '{"legal_name":"Recent","contact_email":"sweep@example.org"}')
        .run(),
    done: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM nominations WHERE json_extract(payload,'$.legal_name') = 'Old' AND json_extract(payload,'$.contact_email') IS NULL AND financials_deleted_at IS NOT NULL",
      )) === 1,
    kept: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM nominations WHERE json_extract(payload,'$.legal_name') = 'Recent' AND json_extract(payload,'$.contact_email') = 'sweep@example.org' AND financials_deleted_at IS NULL",
      )) === 1,
  },
  {
    name: "investor_nominations sweep",
    table: "investor_nominations",
    log: /^investor_nominations sweep: \d+ cleared$/,
    seed: () =>
      env.DB.prepare("INSERT INTO investor_nominations (created_at, status, payload) VALUES (?, 'new', ?), (?, 'new', ?)")
        .bind(OLD, '{"firm_name":"Old","contact_email":"sweep@example.org"}', RECENT, '{"firm_name":"Recent","contact_email":"sweep@example.org"}')
        .run(),
    done: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM investor_nominations WHERE json_extract(payload,'$.firm_name') = 'Old' AND json_extract(payload,'$.contact_email') IS NULL AND financials_deleted_at IS NOT NULL",
      )) === 1,
    kept: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM investor_nominations WHERE json_extract(payload,'$.firm_name') = 'Recent' AND json_extract(payload,'$.contact_email') = 'sweep@example.org' AND financials_deleted_at IS NULL",
      )) === 1,
  },
  {
    name: "angel_nominations sweep",
    table: "angel_nominations",
    log: /^angel_nominations sweep: \d+ cleared$/,
    seed: () =>
      env.DB.prepare("INSERT INTO angel_nominations (created_at, status, payload) VALUES (?, 'new', ?), (?, 'new', ?)")
        .bind(
          OLD,
          '{"angel_name":"Old","past_year_personal_capital_usd":150000,"past_year_colorado_checks_count":4,"contact_name":"Old Name","contact_email":"sweep@example.org"}',
          RECENT,
          '{"angel_name":"Recent","past_year_personal_capital_usd":150000,"past_year_colorado_checks_count":4,"contact_name":"Recent Name","contact_email":"sweep@example.org"}',
        )
        .run(),
    done: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM angel_nominations WHERE json_extract(payload,'$.angel_name') = 'Old' AND json_extract(payload,'$.past_year_personal_capital_usd') IS NULL AND json_extract(payload,'$.past_year_colorado_checks_count') IS NULL AND json_extract(payload,'$.contact_name') IS NULL AND json_extract(payload,'$.contact_email') IS NULL AND financials_deleted_at IS NOT NULL",
      )) === 1,
    kept: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM angel_nominations WHERE json_extract(payload,'$.angel_name') = 'Recent' AND json_extract(payload,'$.past_year_personal_capital_usd') = 150000 AND json_extract(payload,'$.contact_email') = 'sweep@example.org' AND financials_deleted_at IS NULL",
      )) === 1,
  },
  {
    name: "sponsor_nominations sweep",
    table: "sponsor_nominations",
    log: /^sponsor_nominations sweep: \d+ cleared$/,
    seed: () =>
      env.DB.prepare("INSERT INTO sponsor_nominations (created_at, status, payload) VALUES (?, 'new', ?), (?, 'new', ?)")
        .bind(OLD, '{"sponsor_name":"Old","past_year_sponsored_usd":5000,"contact_email":"sweep@example.org"}', RECENT, '{"sponsor_name":"Recent","past_year_sponsored_usd":5000,"contact_email":"sweep@example.org"}')
        .run(),
    done: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM sponsor_nominations WHERE json_extract(payload,'$.sponsor_name') = 'Old' AND json_extract(payload,'$.past_year_sponsored_usd') IS NULL AND json_extract(payload,'$.contact_email') IS NULL AND financials_deleted_at IS NOT NULL",
      )) === 1,
    kept: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM sponsor_nominations WHERE json_extract(payload,'$.sponsor_name') = 'Recent' AND json_extract(payload,'$.past_year_sponsored_usd') = 5000 AND json_extract(payload,'$.contact_email') = 'sweep@example.org' AND financials_deleted_at IS NULL",
      )) === 1,
  },
  {
    name: "econ_dev_nominations sweep",
    table: "econ_dev_nominations",
    log: /^econ_dev_nominations sweep: \d+ cleared$/,
    seed: () =>
      env.DB.prepare("INSERT INTO econ_dev_nominations (created_at, status, payload) VALUES (?, 'new', ?), (?, 'new', ?)")
        .bind(
          OLD,
          '{"org_name":"Old","past_year_capital_facilitated_usd":50000,"businesses_assisted_count":10,"jobs_supported_count":5,"contact_name":"Old Name","contact_email":"sweep@example.org"}',
          RECENT,
          '{"org_name":"Recent","past_year_capital_facilitated_usd":50000,"businesses_assisted_count":10,"jobs_supported_count":5,"contact_name":"Recent Name","contact_email":"sweep@example.org"}',
        )
        .run(),
    done: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM econ_dev_nominations WHERE json_extract(payload,'$.org_name') = 'Old' AND json_extract(payload,'$.past_year_capital_facilitated_usd') IS NULL AND json_extract(payload,'$.businesses_assisted_count') IS NULL AND json_extract(payload,'$.jobs_supported_count') IS NULL AND json_extract(payload,'$.contact_email') IS NULL AND financials_deleted_at IS NOT NULL",
      )) === 1,
    kept: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM econ_dev_nominations WHERE json_extract(payload,'$.org_name') = 'Recent' AND json_extract(payload,'$.past_year_capital_facilitated_usd') = 50000 AND json_extract(payload,'$.contact_email') = 'sweep@example.org' AND financials_deleted_at IS NULL",
      )) === 1,
  },
  {
    name: "mentor_nominations sweep",
    table: "mentor_nominations",
    log: /^mentor_nominations sweep: \d+ cleared$/,
    seed: () =>
      env.DB.prepare("INSERT INTO mentor_nominations (created_at, status, payload) VALUES (?, 'new', ?), (?, 'new', ?)")
        .bind(OLD, '{"mentor_name":"Old","past_year_mentored_hours":40,"contact_email":"sweep@example.org"}', RECENT, '{"mentor_name":"Recent","past_year_mentored_hours":40,"contact_email":"sweep@example.org"}')
        .run(),
    done: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM mentor_nominations WHERE json_extract(payload,'$.mentor_name') = 'Old' AND json_extract(payload,'$.past_year_mentored_hours') IS NULL AND json_extract(payload,'$.contact_email') IS NULL AND financials_deleted_at IS NOT NULL",
      )) === 1,
    kept: async () =>
      (await count(
        "SELECT COUNT(*) AS n FROM mentor_nominations WHERE json_extract(payload,'$.mentor_name') = 'Recent' AND json_extract(payload,'$.past_year_mentored_hours') = 40 AND json_extract(payload,'$.contact_email') = 'sweep@example.org' AND financials_deleted_at IS NULL",
      )) === 1,
  },
  {
    name: "event_submissions purge",
    table: "event_submissions",
    log: /^event_submissions purge: \d+ deleted$/,
    seed: () =>
      env.DB.prepare(
        "INSERT INTO event_submissions (created_at, status, title, start_iso, organizer, region) VALUES (?, 'new', 'Old', '2027-03-10T18:00:00Z', 'Organizer', 'photon-mountain'), (?, 'new', 'Recent', '2027-03-10T18:00:00Z', 'Organizer', 'photon-mountain')",
      )
        .bind(OLD, RECENT)
        .run(),
    done: async () => (await count("SELECT COUNT(*) AS n FROM event_submissions WHERE title = 'Old'")) === 0,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM event_submissions WHERE title = 'Recent'")) === 1,
  },
  {
    name: "event_source_submissions purge",
    table: "event_source_submissions",
    log: /^event_source_submissions purge: \d+ deleted$/,
    seed: () =>
      env.DB.prepare(
        "INSERT INTO event_source_submissions (created_at, status, name, url, kind, region) VALUES (?, 'new', 'Old Feed', 'https://luma.com/old', 'luma', 'photon-mountain'), (?, 'new', 'Recent Feed', 'https://luma.com/recent', 'luma', 'photon-mountain')",
      )
        .bind(OLD, RECENT)
        .run(),
    done: async () => (await count("SELECT COUNT(*) AS n FROM event_source_submissions WHERE name = 'Old Feed'")) === 0,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM event_source_submissions WHERE name = 'Recent Feed'")) === 1,
  },
  {
    name: "csp_reports purge",
    table: "csp_reports",
    log: /^csp_reports purge: \d+ deleted$/,
    seed: () =>
      env.DB.prepare(
        "INSERT INTO csp_reports (signature, directive, blocked_uri, document_uri, count, first_seen, last_seen) VALUES ('old', 'img-src', 'https://x.example', '/', 1, ?, ?), ('recent', 'img-src', 'https://x.example', '/', 1, ?, ?)",
      )
        .bind(OLD, OLD, OLD, RECENT)
        .run(),
    done: async () => (await count("SELECT COUNT(*) AS n FROM csp_reports WHERE signature = 'old'")) === 0,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM csp_reports WHERE signature = 'recent'")) === 1,
  },
  {
    name: "slack_join_requests purge",
    table: "slack_join_requests",
    log: /^slack_join_requests purge: \d+ deleted$/,
    seed: () =>
      env.DB.prepare(
        "INSERT INTO slack_join_requests (created_at, first_name, last_name, email, linkedin, based, describes) VALUES (?, 'Old', 'Requester', 'sweep@example.org', 'https://www.linkedin.com/in/sweep', 'other', 'other'), (?, 'Recent', 'Requester', 'sweep@example.org', 'https://www.linkedin.com/in/sweep', 'other', 'other')",
      )
        .bind(OLD, RECENT)
        .run(),
    done: async () => (await count("SELECT COUNT(*) AS n FROM slack_join_requests WHERE first_name = 'Old'")) === 0,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM slack_join_requests WHERE first_name = 'Recent'")) === 1,
  },
  {
    name: "founders_waitlist purge",
    table: "founders_waitlist",
    log: /^founders_waitlist purge: \d+ deleted$/,
    seed: () =>
      env.DB.prepare(
        "INSERT INTO founders_waitlist (created_at, first_name, last_name, email, company, founder) VALUES (?, 'Old', 'Founder', 'old-sweep@example.org', 'Old Co', 1), (?, 'Recent', 'Founder', 'recent-sweep@example.org', 'Recent Co', 1)",
      )
        .bind(OLD, RECENT)
        .run(),
    done: async () => (await count("SELECT COUNT(*) AS n FROM founders_waitlist WHERE first_name = 'Old'")) === 0,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM founders_waitlist WHERE first_name = 'Recent'")) === 1,
  },
  {
    name: "spotlight_requests purge",
    table: "spotlight_requests",
    log: /^spotlight_requests purge: \d+ deleted$/,
    seed: () =>
      env.DB.prepare(
        "INSERT INTO spotlight_requests (created_at, first_name, last_name, email, role, company, company_website, city, building, founder, consent_show, consent_at, consent_version) VALUES (?1, 'Old', 'Founder', 'sweep@example.org', 'Cofounder', 'Old Example Co', 'https://example.org/', 'Salida', 'A line', 1, 1, ?1, '2026-11-16'), (?2, 'Recent', 'Founder', 'sweep@example.org', 'Cofounder', 'Recent Example Co', 'https://example.org/', 'Salida', 'A line', 1, 1, ?2, '2026-11-16')",
      )
        .bind(OLD, RECENT)
        .run(),
    done: async () => (await count("SELECT COUNT(*) AS n FROM spotlight_requests WHERE first_name = 'Old'")) === 0,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM spotlight_requests WHERE first_name = 'Recent'")) === 1,
  },
  {
    name: "delivery_checkouts purge",
    table: "delivery_checkouts",
    log: /^delivery_checkouts purge: \d+ deleted$/,
    seed: () =>
      env.DB.prepare(
        "INSERT INTO delivery_checkouts (session_id, livemode, paid_at, recorded_at) VALUES ('cs_live_sweepOld', 1, ?1, ?1), ('cs_live_sweepRecent', 1, ?2, ?2)",
      )
        .bind(seconds(OLD), seconds(RECENT))
        .run(),
    done: async () => (await count("SELECT COUNT(*) AS n FROM delivery_checkouts WHERE session_id = 'cs_live_sweepOld'")) === 0,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM delivery_checkouts WHERE session_id = 'cs_live_sweepRecent'")) === 1,
  },
  {
    name: "member_sessions purge",
    table: "member_sessions",
    log: /^member_sessions purge: \d+ deleted$/,
    seed: () =>
      env.DB.batch([
        env.DB.prepare(
          "INSERT OR IGNORE INTO community_members (id, email, resend_sync_status, created_at, updated_at) VALUES ('member-sweep', 'member-sweep@example.org', 'skipped', ?, ?)",
        ).bind(OLD, OLD),
        env.DB.prepare(
          "INSERT INTO member_sessions (token_hash, member_id, created_at, expires_at, last_seen_at) VALUES ('old-session', 'member-sweep', ?1, ?1, ?1), ('recent-session', 'member-sweep', ?2, ?3, ?2)",
        ).bind(OLD, RECENT, new Date(Date.now() + HOUR).toISOString()),
      ]),
    done: async () => (await count("SELECT COUNT(*) AS n FROM member_sessions WHERE token_hash = 'old-session'")) === 0,
    kept: async () => (await count("SELECT COUNT(*) AS n FROM member_sessions WHERE token_hash = 'recent-session'")) === 1,
  },
  {
    name: "member_webauthn_challenges purge",
    table: "member_webauthn_challenges",
    log: /^member_webauthn_challenges purge: \d+ deleted$/,
    seed: () =>
      env.DB.prepare(
        `INSERT INTO member_webauthn_challenges
           (challenge_hash, member_id, ceremony, rp_id, expected_origin, require_post_quantum, expires_at, created_at)
         VALUES
           ('old-challenge', NULL, 'authentication', 'coloradostartups.org', 'https://coloradostartups.org', 0, ?1, ?1),
           ('recent-challenge', NULL, 'authentication', 'coloradostartups.org', 'https://coloradostartups.org', 0, ?3, ?2)`,
      )
        .bind(OLD, RECENT, new Date(Date.now() + HOUR).toISOString())
        .run(),
    done: async () =>
      (await count("SELECT COUNT(*) AS n FROM member_webauthn_challenges WHERE challenge_hash = 'old-challenge'")) === 0,
    kept: async () =>
      (await count("SELECT COUNT(*) AS n FROM member_webauthn_challenges WHERE challenge_hash = 'recent-challenge'")) === 1,
  },
  {
    name: "ai_pairing_codes purge",
    table: "ai_pairing_codes",
    log: /^ai_pairing_codes purge: \d+ ai_pairing_codes, \d+ ai_oauth_auth_codes, \d+ ai_client_grants$/,
    seed: () =>
      env.DB.batch([
        env.DB.prepare(
          "INSERT OR IGNORE INTO community_members (id, email, resend_sync_status, created_at, updated_at) VALUES ('member-sweep', 'member-sweep@example.org', 'skipped', ?, ?)",
        ).bind(OLD, OLD),
        env.DB.prepare(
          `INSERT INTO ai_pairing_codes (code_hash, member_id, ai_client_id, scopes, expires_at, created_at)
           VALUES ('old-pair', 'member-sweep', 'hermes', '["mcp:read"]', ?1, ?1),
                  ('recent-pair', 'member-sweep', 'hermes', '["mcp:read"]', ?3, ?2)`,
        ).bind(OLD, RECENT, new Date(Date.now() + HOUR).toISOString()),
        env.DB.prepare(
          `INSERT INTO ai_client_grants
             (id, member_id, ai_client_id, link_method, scopes, access_token_hash, refresh_token_hash, access_expires_at, refresh_expires_at, revoked_at, created_at, updated_at)
           VALUES
             ('old-ai-grant', 'member-sweep', 'hermes', 'pairing_code', '["mcp:read"]', 'at-old-s', 'rt-old-s', ?1, ?1, ?1, ?1, ?1),
             ('recent-ai-grant', 'member-sweep', 'hermes', 'pairing_code', '["mcp:read"]', 'at-new-s', 'rt-new-s', ?3, ?3, NULL, ?2, ?2)`,
        ).bind(OLD, RECENT, new Date(Date.now() + HOUR).toISOString()),
      ]),
    done: async () =>
      (await count("SELECT COUNT(*) AS n FROM ai_pairing_codes WHERE code_hash = 'old-pair'")) === 0 &&
      (await count("SELECT COUNT(*) AS n FROM ai_client_grants WHERE id = 'old-ai-grant'")) === 0,
    kept: async () =>
      (await count("SELECT COUNT(*) AS n FROM ai_pairing_codes WHERE code_hash = 'recent-pair'")) === 1 &&
      (await count("SELECT COUNT(*) AS n FROM ai_client_grants WHERE id = 'recent-ai-grant'")) === 1,
  },
];

/** env.DB, except that any statement naming `table` throws, the way a D1 outage would. */
function failingOn(table: string): D1Database {
  return {
    prepare(sql: string) {
      if (new RegExp(`\\b${table}\\b`).test(sql)) throw new Error(`${table} unavailable`);
      return env.DB.prepare(sql);
    },
    batch: (statements: D1PreparedStatement[]) => env.DB.batch(statements),
    exec: (sql: string) => env.DB.exec(sql),
  } as unknown as D1Database;
}

async function runScheduled(db: D1Database = env.DB) {
  const ctx = createExecutionContext();
  await worker.scheduled!(createScheduledController({ cron: "17 9 * * MON" }), { ...env, DB: db }, ctx);
  await waitOnExecutionContext(ctx);
}

const lines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((args) => args.map(String).join(" "));

describe("the weekly scheduled() handler", () => {
  beforeEach(async () => {
    server.use(...resendHandlers().handlers);
    for (const table of [
      "ask_logs",
      "ask_sessions",
      "applications",
      "nominations",
      "investor_nominations",
      "angel_nominations",
      "sponsor_nominations",
      "mentor_nominations",
      "econ_dev_nominations",
      "event_submissions",
      "event_source_submissions",
      "csp_reports",
      "slack_join_requests",
      "founders_waitlist",
      "spotlight_requests",
      "delivery_checkouts",
      "member_sessions",
      "member_webauthn_challenges",
      "ai_client_grants",
      "ai_pairing_codes",
      "ai_oauth_auth_codes",
      "community_members",
    ]) {
      await env.DB.prepare(`DELETE FROM ${table}`).run();
    }
    for (const job of JOBS) await job.seed();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs all eighteen jobs: each clears its old rows and keeps its recent ones", async () => {
    await runScheduled();
    for (const job of JOBS) {
      expect(await job.done(), `${job.name} cleared old rows`).toBe(true);
      expect(await job.kept(), `${job.name} kept recent rows`).toBe(true);
    }
  });

  it("logs one line per job, with a count and nothing else", async () => {
    const log = vi.spyOn(console, "log");
    const error = vi.spyOn(console, "error");
    await runScheduled();
    const logged = lines(log);
    for (const job of JOBS) {
      expect(logged.filter((l) => job.log.test(l)), job.name).toHaveLength(1);
    }
    const hasResend = Boolean(env.RESEND_API_KEY);
    if (hasResend) {
      expect(
        logged.filter((l) => /^resend inventory seed: outcome=\w+ complete=(?:true|false) remote=\d+ inserted=\d+ updated=\d+ tracked=\d+$/.test(l)),
      ).toHaveLength(1);
      expect(
        logged.filter((l) => /^resend preferences reconcile: synced=\d+ unsubscribed=\d+ deferred=\d+ failed=\d+$/.test(l)),
      ).toHaveLength(1);
    }
    expect(logged).toHaveLength(JOBS.length + (hasResend ? 2 : 0));
    expect(logged.join("\n")).not.toContain("example.org");
    expect(lines(error)).toEqual([]);
  });

  it.each(JOBS.map((job) => [job.name, job] as const))("keeps running the other jobs when the %s fails", async (_name, failing) => {
    const error = vi.spyOn(console, "error");
    await runScheduled(failingOn(failing.table));

    expect(await failing.done(), `${failing.name} did not run`).toBe(false);
    for (const job of JOBS.filter((j) => j !== failing)) {
      expect(await job.done(), `${job.name} still ran`).toBe(true);
      expect(await job.kept(), `${job.name} kept recent rows`).toBe(true);
    }
    expect(lines(error)).toEqual([`${failing.name} failed: ${failing.table} unavailable`]);
  });
});
