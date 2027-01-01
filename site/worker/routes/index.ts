// The route table. Orchestrator-owned: a lane that needs a new /api/ path asks
// for it. /download/ is the one page path: the Worker fills it in. Each route lives in its own file and exports `handle`; the owning
// lane is named beside it.

import { isOAuthProviderId } from "../../src/lib/auth/oauth-catalog";
import * as accountActivity from "./account/activity"; // unified community karma & activity
import * as accountDelete from "./account/delete"; // unified community account deletion
import * as accountExport from "./account/export"; // unified community account data export
import * as accountOauth from "./account/oauth"; // unified community OAuth unlink
import * as accountPreferences from "./account/preferences"; // unified community communication prefs
import * as accountProfile from "./account/profile"; // unified community member profile
import * as accountSessions from "./account/sessions"; // unified community active sessions
import * as accountSettings from "./account/settings"; // unified community account settings
import * as angelNominate from "./angel-nominate"; // rolling angel investor personal capital intake
import * as angelRatings from "./angel-ratings"; // live D1 angel investor karma ratings
import * as apply from "./apply"; // L19 Seat applications
import * as ask from "./ask"; // L4 Resourcus
import * as authAiApps from "./auth/ai-apps"; // Opt-in MCP pairing & connected AI apps (WEB-2A)
import * as authAiOauth from "./auth/ai-oauth"; // OAuth 2.1 + CIMD MCP authorization plane (Board #13)
import * as authLogin from "./auth/login"; // unified community password & magic login
import * as authLogout from "./auth/logout"; // unified community logout
import * as authMe from "./auth/me"; // unified community current session
import * as authOauth from "./auth/oauth"; // unified community OAuth 2.0 / OIDC sign-in
import * as authPasskey from "./auth/passkey"; // WebAuthn L3 post-quantum passkeys (WEB-1A)
import * as authRecoveryCodes from "./auth/recovery-codes"; // Single-use MFA recovery codes (WEB-1B)
import * as authReset from "./auth/reset"; // unified community password reset
import * as authSignup from "./auth/signup"; // unified community signup
import * as authTotp from "./auth/totp"; // ML-KEM-768 encrypted TOTP MFA (WEB-1B)
import * as authVerifiedMemberToken from "./auth/verified-member-token"; // ML-DSA-65 v2 verified-member tokens & JWKS (WEB-3B)
import * as authVerify from "./auth/verify"; // unified community verify & magic claim
import * as claims from "./claims/index"; // unified profile claims across all 6 directories
import * as claimsCertification from "./claims/certification"; // Steward Certification 5-question quiz
import * as claimsPublic from "./claims/public"; // PII-free verified claim badges
import * as communityJoin from "./community-join"; // unified community onboarding
import * as contributorRatings from "./contributor-ratings"; // live D1 contributor karma ratings
import * as cspReport from "./csp-report"; // orchestrator
import * as directory from "./directory"; // opt-in Startupers Directory (Board #13 Card P-7)
import * as download from "./download"; // website#181 delivery, the signed file link
import * as downloadPage from "./download-page"; // website#181 delivery, the page after checkout
import * as e from "./e"; // M1a anonymous events
import * as econDevNominate from "./econ-dev-nominate"; // rolling econ-dev / SBDC capital intake
import * as econDevRatings from "./econ-dev-ratings"; // live D1 econ-dev / SBDC karma ratings
import * as liveEvents from "./events"; // live merged calendar API, ICS, and open JSON feeds
import * as eventSourceSubmit from "./event-source-submit"; // verified-member recurring feed intake
import * as eventSubmit from "./event-submit"; // P2.2 public auto-published event intake
import * as fanRate from "./fan-rate"; // P2.2 verified fan ratings
import * as health from "./health"; // L4 Worker
import * as investorNominate from "./investor-nominate"; // P2.2 investor leaderboard intake
import * as investorRatings from "./investor-ratings"; // #167 live D1 investor ratings
import * as join from "./join"; // L6 Comms, Slack join requests (P5a)
import * as mediaRange from "./media-range"; // iOS Safari 206 Partial Content byte-range support for MP4 clips
import * as mentorNominate from "./mentor-nominate"; // rolling mentor hours intake
import * as mentorRatings from "./mentor-ratings"; // live D1 mentor ratings
import * as newsletterSend from "./newsletter-send"; // Option B3 D1-backed Resend /emails/batch sender (Work Board #27 P0)
import * as newsletterUnsubscribe from "./newsletter-unsubscribe"; // RFC 8058 one-click List-Unsubscribe-Post handler
import * as nominate from "./nominate"; // L2 Leaderboard
import * as questGo from "./quest-go"; // server-verified quest action redirect gateway
import * as quests from "./quests"; // unified community quests
import * as resendWebhook from "./resend-webhook"; // Resend/Svix bounce & complaint suppression webhook
import * as sponsorNominate from "./sponsor-nominate"; // rolling sponsor USD intake
import * as sponsorRatings from "./sponsor-ratings"; // live D1 sponsor ratings
import * as spotlight from "./spotlight"; // orchestrator, "Get featured" for home spotlights (P3a)
import * as startupRatings from "./startup-ratings"; // live D1 startup ratings
import * as stripeWebhook from "./stripe-webhook"; // website#181 delivery, Stripe's paid-checkout events
import * as subscribe from "./subscribe"; // L6 Comms
import * as suggestResource from "./suggest-resource"; // L3 Canvas
import * as waitlist from "./waitlist"; // L1, the founders forum waitlist (F1)

type RouteHandler = (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>;

interface Route {
  methods: readonly string[];
  handle: RouteHandler;
}

export const ROUTES: Readonly<Record<string, Route>> = {
  "/api/ask": { methods: ["POST"], handle: ask.handle },
  "/api/subscribe": { methods: ["POST"], handle: subscribe.handle },
  "/api/newsletter/unsubscribe": { methods: ["GET", "POST"], handle: newsletterUnsubscribe.handle },
  "/api/newsletter/send": { methods: ["POST"], handle: newsletterSend.handle },
  "/api/resend/webhook": { methods: ["POST"], handle: resendWebhook.handle },
  "/api/nominate": { methods: ["POST"], handle: nominate.handle },
  "/api/events": { methods: ["GET", "HEAD"], handle: liveEvents.handleApiEvents },
  "/api/event-submit": { methods: ["POST"], handle: eventSubmit.handle },
  "/api/event-source-submit": { methods: ["POST"], handle: eventSourceSubmit.handle },
  "/calendar.ics": { methods: ["GET", "HEAD"], handle: liveEvents.handleCalendarIcs },
  "/data/events.json": { methods: ["GET", "HEAD"], handle: liveEvents.handleOpenEventsJson },
  "/api/investor-nominate": { methods: ["POST"], handle: investorNominate.handle },
  "/api/investor-ratings": { methods: ["GET"], handle: investorRatings.handle },
  "/api/angel-nominate": { methods: ["POST"], handle: angelNominate.handle },
  "/api/angel-ratings": { methods: ["GET"], handle: angelRatings.handle },
  "/api/sponsor-nominate": { methods: ["POST"], handle: sponsorNominate.handle },
  "/api/sponsor-ratings": { methods: ["GET"], handle: sponsorRatings.handle },
  "/api/mentor-nominate": { methods: ["POST"], handle: mentorNominate.handle },
  "/api/mentor-ratings": { methods: ["GET"], handle: mentorRatings.handle },
  "/api/econ-dev-nominate": { methods: ["POST"], handle: econDevNominate.handle },
  "/api/econ-dev-ratings": { methods: ["GET"], handle: econDevRatings.handle },
  "/api/startup-ratings": { methods: ["GET"], handle: startupRatings.handle },
  "/api/contributor-ratings": { methods: ["GET"], handle: contributorRatings.handle },
  "/api/fan-rate": { methods: ["POST"], handle: fanRate.handle },
  "/api/fan-rate/mine": { methods: ["GET"], handle: fanRate.handleMine },
  "/api/suggest-resource": { methods: ["POST"], handle: suggestResource.handle },
  "/api/apply": { methods: ["POST"], handle: apply.handle },
  "/api/join": { methods: ["POST"], handle: join.handle },
  "/api/waitlist": { methods: ["POST"], handle: waitlist.handle },
  "/api/spotlight": { methods: ["POST"], handle: spotlight.handle },
  "/api/csp-report": { methods: ["POST"], handle: cspReport.handle },
  "/api/e": { methods: ["POST"], handle: e.handle },
  "/api/health": { methods: ["GET", "HEAD"], handle: health.handle },
  "/api/stripe/webhook": { methods: ["POST"], handle: stripeWebhook.handle },
  "/api/download": { methods: ["GET"], handle: download.handle },
  // Unified community member backend (Board #13 Card C3).
  "/api/auth/signup": { methods: ["POST"], handle: authSignup.handle },
  "/api/auth/login": { methods: ["POST"], handle: authLogin.handle },
  "/api/auth/logout": { methods: ["POST"], handle: authLogout.handle },
  "/api/auth/me": { methods: ["GET"], handle: authMe.handle },
  "/api/auth/verify": { methods: ["POST"], handle: authVerify.handle },
  "/api/auth/reset": { methods: ["POST"], handle: authReset.handle },
  "/api/auth/oauth/providers": { methods: ["GET"], handle: authOauth.handleProviders },
  "/api/auth/oauth/bluesky/client-metadata.json": {
    methods: ["GET"],
    handle: authOauth.handleBlueskyClientMetadata,
  },
  "/api/auth/oauth/complete": { methods: ["POST"], handle: authOauth.handleComplete },
  "/api/auth/passkey/register/options": { methods: ["POST"], handle: authPasskey.handleRegisterOptions },
  "/api/auth/passkey/register/verify": { methods: ["POST"], handle: authPasskey.handleRegisterVerify },
  "/api/auth/passkey/authenticate/options": { methods: ["POST"], handle: authPasskey.handleAuthenticateOptions },
  "/api/auth/passkey/authenticate/verify": { methods: ["POST"], handle: authPasskey.handleAuthenticateVerify },
  "/api/auth/passkey/list": { methods: ["GET"], handle: authPasskey.handleList },
  "/api/auth/passkey/rename": { methods: ["PATCH"], handle: authPasskey.handleRename },
  "/api/auth/passkey/delete": { methods: ["POST"], handle: authPasskey.handleDelete },
  "/api/auth/totp/status": { methods: ["GET"], handle: authTotp.handleStatus },
  "/api/auth/totp/enroll": { methods: ["POST"], handle: authTotp.handleEnroll },
  "/api/auth/totp/confirm": { methods: ["POST"], handle: authTotp.handleConfirm },
  "/api/auth/totp/verify": { methods: ["POST"], handle: authTotp.handleVerify },
  "/api/auth/totp/disable": { methods: ["POST"], handle: authTotp.handleDisable },
  "/api/auth/recovery-codes/status": { methods: ["GET"], handle: authRecoveryCodes.handleStatus },
  "/api/auth/recovery-codes/generate": { methods: ["POST"], handle: authRecoveryCodes.handleGenerate },
  "/api/auth/recovery-codes/verify": { methods: ["POST"], handle: authRecoveryCodes.handleVerify },
  "/api/auth/recovery-codes/regenerate": { methods: ["POST"], handle: authRecoveryCodes.handleRegenerate },
  "/api/auth/ai-apps/catalog": { methods: ["GET"], handle: authAiApps.handleCatalog },
  "/api/auth/ai-apps/grants": { methods: ["GET"], handle: authAiApps.handleListGrants },
  "/api/auth/ai-apps/pairing/create": { methods: ["POST"], handle: authAiApps.handleCreatePairing },
  "/api/auth/ai-apps/pairing/redeem": { methods: ["POST", "OPTIONS"], handle: authAiApps.handleRedeemPairing },
  "/api/auth/ai-apps/token/refresh": { methods: ["POST", "OPTIONS"], handle: authAiApps.handleRefreshToken },
  "/api/auth/ai-apps/grants/revoke": { methods: ["POST"], handle: authAiApps.handleRevokeGrant },
  "/api/auth/ai-apps/token/revoke": { methods: ["POST", "OPTIONS"], handle: authAiApps.handleRevokeToken },
  "/.well-known/oauth-protected-resource": {
    methods: ["GET", "HEAD", "OPTIONS"],
    handle: (request, env) => authAiOauth.handleProtectedResourceMetadata(request, env),
  },
  "/.well-known/oauth-authorization-server": {
    methods: ["GET", "HEAD", "OPTIONS"],
    handle: authAiOauth.handleAuthorizationServerMetadata,
  },
  "/api/ai-oauth/register": { methods: ["POST", "OPTIONS"], handle: authAiOauth.handleRegister },
  "/api/ai-oauth/authorize": { methods: ["GET", "POST"], handle: authAiOauth.handleAuthorize },
  "/api/ai-oauth/token": { methods: ["POST", "OPTIONS"], handle: authAiOauth.handleToken },
  "/api/ai-oauth/revoke": { methods: ["POST", "OPTIONS"], handle: authAiOauth.handleRevoke },
  "/api/auth/verified-member-token": { methods: ["POST"], handle: authVerifiedMemberToken.handleIssue },
  "/.well-known/jwks.json": { methods: ["GET"], handle: authVerifiedMemberToken.handleJwks },
  "/api/community/join": { methods: ["POST"], handle: communityJoin.handle },
  "/api/account/profile": { methods: ["GET", "PATCH"], handle: accountProfile.handle },
  "/api/account/settings": { methods: ["GET", "PATCH"], handle: accountSettings.handle },
  "/api/account/oauth/unlink": { methods: ["POST"], handle: accountOauth.handleUnlink },
  "/api/account/preferences": { methods: ["GET", "PATCH"], handle: accountPreferences.handle },
  "/api/account/activity": { methods: ["GET"], handle: accountActivity.handle },
  "/api/account/sessions": { methods: ["GET", "POST"], handle: accountSessions.handle },
  "/api/account/export": { methods: ["GET"], handle: accountExport.handle },
  "/api/account/delete": { methods: ["POST"], handle: accountDelete.handle },
  "/api/quests/list": { methods: ["GET"], handle: quests.handleList },
  "/api/quests/complete": { methods: ["POST"], handle: quests.handleComplete },
  // Unified profile claiming & Steward Certification (Board #13 Card P-1).
  "/api/claims/certification": { methods: ["GET", "POST"], handle: claimsCertification.handle },
  "/api/claims/verified": { methods: ["GET"], handle: claimsPublic.handle },
  "/api/claims": { methods: ["GET", "POST", "PATCH"], handle: claims.handle },
  // Opt-in Startupers Directory (Board #13 Card P-7).
  "/api/directory": { methods: ["GET"], handle: directory.handle },
  // The one page path here: wrangler.jsonc runs the Worker first on it.
  "/download": { methods: ["GET"], handle: downloadPage.handle },
};

const OAUTH_ROUTE_RE = /^\/api\/auth\/oauth\/([a-z0-9-]+)\/(start|callback)$/;
const PRM_SUBPATH_RE = /^\/\.well-known\/oauth-protected-resource\/(.+)$/;
const EVENT_ICS_ROUTE_RE = /^\/api\/events\/(\d{4}-\d{2}-\d{2}-[0-9a-f]{12})\.ics$/;
const QUEST_GO_ROUTE_RE = /^\/api\/quests\/go\/([a-z][a-z0-9_]{1,63})$/;
const MP4_ASSET_ROUTE_RE = /^\/(?:_astro|art\/brand)\/[A-Za-z0-9._-]+\.mp4$/;

// Exact match (with or without a trailing slash), plus parameterized OAuth, RFC 9728 PRM, quest gateway, live event ICS, and MP4 byte-range routes.
export function findRoute(pathname: string): Route | undefined {
  if (MP4_ASSET_ROUTE_RE.test(pathname)) {
    return { methods: ["GET", "HEAD"], handle: mediaRange.handle };
  }
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  const direct = ROUTES[path];
  if (direct) return direct;

  const questGoMatch = QUEST_GO_ROUTE_RE.exec(path);
  if (questGoMatch && questGoMatch[1]) {
    const questId = questGoMatch[1];
    return {
      methods: ["GET"],
      handle: (request, env, ctx) => questGo.handleQuestGo(questId, request, env, ctx),
    };
  }

  const eventIcsMatch = EVENT_ICS_ROUTE_RE.exec(path);
  if (eventIcsMatch && eventIcsMatch[1]) {
    const slug = eventIcsMatch[1];
    return {
      methods: ["GET", "HEAD"],
      handle: (request, env) => liveEvents.handleEventIcs(slug, request, env),
    };
  }

  const prmMatch = PRM_SUBPATH_RE.exec(path);
  if (prmMatch && prmMatch[1]) {
    const subpath = prmMatch[1];
    return {
      methods: ["GET", "HEAD", "OPTIONS"],
      handle: (request, env) => authAiOauth.handleProtectedResourceMetadata(request, env, subpath),
    };
  }

  const match = OAUTH_ROUTE_RE.exec(path);
  if (!match) return undefined;
  const [, provider, action] = match;
  if (!provider || !isOAuthProviderId(provider)) return undefined;
  if (action === "start") {
    return {
      methods: ["GET"],
      handle: (request, env) => authOauth.handleStart(provider, request, env),
    };
  }
  if (action === "callback") {
    return {
      methods: provider === "apple" ? ["GET", "POST"] : ["GET"],
      handle: (request, env, ctx) => authOauth.handleCallback(provider, request, env, ctx),
    };
  }
  return undefined;
}
