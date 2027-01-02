// The site Worker. Small on purpose: static pages are served straight from
// assets (wrangler.jsonc sets run_worker_first to /api/*, /mcp, /mcp/* and the
// /download/ page), so this file only routes those to one handler per file
// and /mcp to the MCP server (worker/mcp/), adds security headers, and runs
// the weekly retention jobs.

import { purgeDeliveryCheckouts } from "./delivery/store";
import { purgeExpiredMemberSessions } from "./lib/auth";
import { errText } from "./lib/errors";
import { json } from "./lib/forms";
import { reconcilePendingResendPreferences, seedResendInventory } from "./lib/resend";
import { applySecurityHeaders } from "./lib/security-headers";
import { handleMcp, MCP_PATH } from "./mcp";
import { handleServerCard } from "./mcp/server-cards";
import { purgeResourcusData } from "./resourcus/logs";
import { findRoute } from "./routes";
import { sweepAngelNominations } from "./routes/angel-nominate";
import { sweepApplications } from "./routes/apply";
import { purgeExpiredAiPairingData } from "./routes/auth/ai-apps";
import { handleInternalVerifyMcpToken } from "./routes/auth/ai-oauth";
import { purgeExpiredWebAuthnChallenges } from "./routes/auth/passkey";
import { purgeEventSourceSubmissions } from "./routes/event-source-submit";
import { purgeEventSubmissions } from "./routes/event-submit";
import { purgeCspReports } from "./routes/csp-report";
import { sweepEconDevNominations } from "./routes/econ-dev-nominate";
import { sweepInvestorNominations } from "./routes/investor-nominate";
import { purgeJoinRequests } from "./routes/join";
import { sweepMentorNominations } from "./routes/mentor-nominate";
import { sweepNominations } from "./routes/nominate";
import { sweepSponsorNominations } from "./routes/sponsor-nominate";
import { purgeSpotlightRequests } from "./routes/spotlight";
import { purgeWaitlist } from "./routes/waitlist";


// Weekly retention (wrangler.jsonc triggers). Jobs implementing the deletions
// promised by the privacy policy:
//   - ask_logs past 90 days and ask_sessions past one day (decision 38)
//   - seat applications still undecided after 180 days (L19)
//   - nominations no edition claimed, cleared at 180 days (L29g)
//   - security report types no browser has sent in 90 days (L29g)
//   - Slack join requests past 90 days, whatever their status (P5a)
//   - founders forum waitlist entries past 365 days, whatever happened (F1)
//   - "Get featured" requests past 180 days, whatever their status (P3a)
//   - paid Checkout records past 365 days (website#181)
// Each job returns its log line's counts, and nothing else.
const RETENTION: ReadonlyArray<readonly [label: string, job: (db: D1Database) => Promise<string>]> = [
  [
    "resourcus purge",
    async (db) => {
      const r = await purgeResourcusData(db);
      return `${r.logs} ask_logs, ${r.sessions} ask_sessions`;
    },
  ],
  ["applications sweep", async (db) => `${await sweepApplications(db)} declined and cleared`],
  ["nominations sweep", async (db) => `${await sweepNominations(db)} cleared`],
  ["investor_nominations sweep", async (db) => `${await sweepInvestorNominations(db)} cleared`],
  ["angel_nominations sweep", async (db) => `${await sweepAngelNominations(db)} cleared`],
  ["sponsor_nominations sweep", async (db) => `${await sweepSponsorNominations(db)} cleared`],
  ["mentor_nominations sweep", async (db) => `${await sweepMentorNominations(db)} cleared`],
  ["econ_dev_nominations sweep", async (db) => `${await sweepEconDevNominations(db)} cleared`],
  ["event_submissions purge", async (db) => `${await purgeEventSubmissions(db)} deleted`],
  ["event_source_submissions purge", async (db) => `${await purgeEventSourceSubmissions(db)} deleted`],
  ["csp_reports purge", async (db) => `${await purgeCspReports(db)} deleted`],
  ["slack_join_requests purge", async (db) => `${await purgeJoinRequests(db)} deleted`],
  ["founders_waitlist purge", async (db) => `${await purgeWaitlist(db)} deleted`],
  ["spotlight_requests purge", async (db) => `${await purgeSpotlightRequests(db)} deleted`],
  ["delivery_checkouts purge", async (db) => `${await purgeDeliveryCheckouts(db)} deleted`],
  ["member_sessions purge", async (db) => `${await purgeExpiredMemberSessions(db)} deleted`],
  ["member_webauthn_challenges purge", async (db) => `${await purgeExpiredWebAuthnChallenges(db)} deleted`],
  [
    "ai_pairing_codes purge",
    async (db) => {
      const r = await purgeExpiredAiPairingData(db);
      return `${r.pairingCodes} ai_pairing_codes, ${r.authCodes} ai_oauth_auth_codes, ${r.grants} ai_client_grants`;
    },
  ],
];

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  applySecurityHeaders(headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    // Internal Service-Binding route for regional Workers (never matches public hosts).
    if (url.hostname === "internal.coloradostartups.service" && url.pathname === "/api/_internal/verify-mcp-token") {
      if (request.method !== "POST") {
        return withSecurityHeaders(
          new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } }),
        );
      }
      try {
        return withSecurityHeaders(await handleInternalVerifyMcpToken(request, env));
      } catch (err) {
        console.error("internal verify-mcp-token failed:", errText(err));
        return withSecurityHeaders(json({ ok: false, code: "unavailable" }, 503));
      }
    }
    if (url.pathname === "/.well-known/mcp/server-card.json") {
      try {
        return withSecurityHeaders(await handleServerCard(request, "coloradostartups", env));
      } catch (err) {
        console.error("well-known server-card failed:", errText(err));
        return withSecurityHeaders(json({ error: "unavailable" }, 503));
      }
    }
    if (url.pathname === MCP_PATH || url.pathname.startsWith(`${MCP_PATH}/`)) {
      try {
        return withSecurityHeaders(await handleMcp(request, env, ctx));
      } catch (err) {
        console.error(`${MCP_PATH} failed:`, errText(err));
        return withSecurityHeaders(json({ error: "unavailable" }, 503));
      }
    }
    const route = findRoute(url.pathname);
    if (!route) {
      if (url.pathname.startsWith("/api/")) {
        return withSecurityHeaders(json({ error: "invalid" }, 404));
      }
      return env.ASSETS.fetch(request);
    }
    if (!route.methods.includes(request.method)) {
      return withSecurityHeaders(
        new Response(null, { status: 405, headers: { Allow: route.methods.join(", ") } }),
      );
    }
    try {
      return withSecurityHeaders(await route.handle(request, env, ctx));
    } catch (err) {
      console.error(`${url.pathname} failed:`, errText(err));
      return withSecurityHeaders(json({ error: "unavailable" }, 503));
    }
  },

  // Runs every RETENTION job on Mondays (17 9 * * MON), and Resend inventory
  // seeding + preference reconciliation on every scheduled trigger. Each logs
  // a count only and has its own waitUntil and rejection handler, so one
  // failing never stops another.
  async scheduled(controller, env, ctx): Promise<void> {
    if (!controller.cron || controller.cron === "17 9 * * MON") {
      for (const [label, job] of RETENTION) {
        ctx.waitUntil(
          job(env.DB).then(
            (counts) => console.log(`${label}: ${counts}`),
            (err) => console.error(`${label} failed:`, errText(err)),
          ),
        );
      }
    }
    if (env.RESEND_API_KEY) {
      ctx.waitUntil(
        (async () => {
          try {
            const seeded = await seedResendInventory(env.DB, env);
            console.log(
              `resend inventory seed: outcome=${seeded.outcome} complete=${seeded.complete} remote=${seeded.remoteContacts} inserted=${seeded.slotsInserted} updated=${seeded.slotsUpdated} tracked=${seeded.totalTrackedSlots}`,
            );
          } catch (err) {
            console.error("resend inventory seed failed:", errText(err));
          }
          try {
            const c = await reconcilePendingResendPreferences(env.DB, env);
            console.log(
              `resend preferences reconcile: synced=${c.synced} unsubscribed=${c.unsubscribed} deferred=${c.deferred} failed=${c.failed}`,
            );
          } catch (err) {
            console.error("resend preferences reconcile failed:", errText(err));
          }
        })(),
      );
    }
  },
} satisfies ExportedHandler<Env>;
