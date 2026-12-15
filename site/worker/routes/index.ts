// The route table. Orchestrator-owned: a lane that needs a new /api/ path asks
// for it. /download/ is the one page path: the Worker fills it in. Each route lives in its own file and exports `handle`; the owning
// lane is named beside it.

import * as apply from "./apply"; // L19 Seat applications
import * as ask from "./ask"; // L4 Resourcus
import * as contributorRatings from "./contributor-ratings"; // live D1 contributor karma ratings
import * as cspReport from "./csp-report"; // orchestrator
import * as download from "./download"; // website#181 delivery, the signed file link
import * as downloadPage from "./download-page"; // website#181 delivery, the page after checkout
import * as e from "./e"; // M1a anonymous events
import * as eventSubmit from "./event-submit"; // P2.2 public event intake
import * as fanRate from "./fan-rate"; // P2.2 verified fan ratings
import * as health from "./health"; // L4 Worker
import * as investorNominate from "./investor-nominate"; // P2.2 investor leaderboard intake
import * as investorRatings from "./investor-ratings"; // #167 live D1 investor ratings
import * as join from "./join"; // L6 Comms, Slack join requests (P5a)
import * as mentorNominate from "./mentor-nominate"; // rolling mentor hours intake
import * as mentorRatings from "./mentor-ratings"; // live D1 mentor ratings
import * as nominate from "./nominate"; // L2 Leaderboard
import * as sponsorNominate from "./sponsor-nominate"; // rolling sponsor USD intake
import * as sponsorRatings from "./sponsor-ratings"; // live D1 sponsor ratings
import * as spotlight from "./spotlight"; // orchestrator, "Get featured" for home spotlights (P3a)
import * as startupRatings from "./startup-ratings"; // live D1 startup ratings
import * as stripeWebhook from "./stripe-webhook"; // website#181 delivery, Stripe's paid-checkout events
import * as subscribe from "./subscribe"; // L6 Comms
import * as verifyRating from "./verify-rating"; // P2.2 fan rating confirmation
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
  "/api/nominate": { methods: ["POST"], handle: nominate.handle },
  "/api/event-submit": { methods: ["POST"], handle: eventSubmit.handle },
  "/api/investor-nominate": { methods: ["POST"], handle: investorNominate.handle },
  "/api/investor-ratings": { methods: ["GET"], handle: investorRatings.handle },
  "/api/sponsor-nominate": { methods: ["POST"], handle: sponsorNominate.handle },
  "/api/sponsor-ratings": { methods: ["GET"], handle: sponsorRatings.handle },
  "/api/mentor-nominate": { methods: ["POST"], handle: mentorNominate.handle },
  "/api/mentor-ratings": { methods: ["GET"], handle: mentorRatings.handle },
  "/api/startup-ratings": { methods: ["GET"], handle: startupRatings.handle },
  "/api/contributor-ratings": { methods: ["GET"], handle: contributorRatings.handle },
  "/api/fan-rate": { methods: ["POST"], handle: fanRate.handle },
  "/api/verify-rating": { methods: ["GET"], handle: verifyRating.handle },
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
  // The one page path here: wrangler.jsonc runs the Worker first on it.
  "/download": { methods: ["GET"], handle: downloadPage.handle },
};

// Exact match, with or without a trailing slash.
export function findRoute(pathname: string): Route | undefined {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return ROUTES[path];
}
