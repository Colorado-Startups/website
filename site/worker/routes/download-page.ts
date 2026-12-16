// GET /download/?session_id=cs_...: where a Stripe Payment Link sends the buyer
// after checkout. Owner: website#181.
//
// The page itself is static (src/pages/download.astro), with one block per
// state below, all but "missing" hidden. This Worker runs first on the path
// (wrangler.jsonc run_worker_first), checks the purchase, then streams the
// static page through HTMLRewriter: it keeps the block for the state it found
// and, when the purchase is good, fills in the product and one short-lived
// link per OS (delivery/link.ts). No script runs in the browser.
//
// The checks, in order: a well-formed session ID; secrets for its mode; a row
// a signed webhook wrote (delivery/store.ts), so an invented ID never reaches
// Stripe; then Stripe's own record of the session: complete, paid, the same
// mode, and a price the catalog delivers.

import { byProduct, CATALOG, deliveriesFor, OSES, type Catalog, type Product } from "../delivery/catalog";
import { LINK_TTL_S, signLink } from "../delivery/link";
import { findPaid } from "../delivery/store";
import { apiKey, fetchSession, sessionMode } from "../delivery/stripe";
import { errText } from "../lib/errors";
import { isRateLimited, webKey } from "../lib/ratelimit";

export const DOWNLOAD_PAGE = "/download/";
export const DOWNLOAD_FILE = "/api/download";

/** What the page can say. Each is a block in src/pages/download.astro. */
export const DOWNLOAD_STATES = ["missing", "pending", "refused", "busy", "unavailable", "ready"] as const;
export type DownloadState = (typeof DOWNLOAD_STATES)[number];

/** The attributes this Worker rewrites. test/dom/download.test.ts checks the built page carries each. */
export const DOWNLOAD_HOOKS = {
  state: "data-download-state",
  product: "data-download-product",
  install: "data-download-install",
  os: "data-download-os",
  link: "data-download-link",
} as const;

const STATUS: Readonly<Record<DownloadState, number>> = {
  missing: 400,
  pending: 404,
  refused: 403,
  busy: 429,
  unavailable: 503,
  ready: 200,
};

/** Cloudflare Web Analytics, which BaseLayout puts on every page. */
export const BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

/** Used only when the static page cannot be read. */
const FALLBACK: Readonly<Record<DownloadState, string>> = {
  missing: "Open this page from the link Stripe shows after checkout.",
  pending: "Stripe has not confirmed this purchase yet. Reload this page in a minute.",
  refused: "This checkout is not a paid purchase of anything we deliver here.",
  busy: "Too many tries from your connection. Wait a minute, then reload.",
  unavailable: "Downloads are not working right now. Try again soon.",
  ready: "Your download links:",
};

interface Ready {
  product: Product;
  /** OS to signed link. */
  links: Map<string, string>;
}

export function makeHandler<P extends string>(catalog: Catalog<P>) {
  return (request: Request, env: Env): Promise<Response> => handleWithCatalog(request, env, catalog);
}

export const handle = makeHandler(CATALOG);

/** Checks the purchase and answers with the page in the state it found. */
async function handleWithCatalog<P extends string>(request: Request, env: Env, catalog: Catalog<P>): Promise<Response> {
  if (await isRateLimited(env.DOWNLOAD_RATE_LIMIT, webKey(request, DOWNLOAD_PAGE))) {
    return render(request, env, "busy");
  }
  const session = new URL(request.url).searchParams.get("session_id") ?? "";
  const mode = sessionMode(session);
  if (!mode) return render(request, env, "missing");
  const key = apiKey(env, mode);
  const linkSecret = env.DOWNLOAD_LINK_SECRET;
  if (!key || !linkSecret) {
    console.error(`download: no ${key ? "DOWNLOAD_LINK_SECRET" : `Stripe API key for ${mode} mode`}`);
    return render(request, env, "unavailable");
  }

  const paid = await findPaid(env.DB, session);
  if (!paid || paid.livemode !== (mode === "live")) return render(request, env, "pending");

  let checkout;
  try {
    checkout = await fetchSession(session, key);
  } catch (err) {
    console.error("download: Stripe session read failed:", errText(err));
    return render(request, env, "unavailable");
  }
  if (
    !checkout ||
    checkout.status !== "complete" ||
    checkout.paymentStatus !== "paid" ||
    checkout.livemode !== (mode === "live")
  ) {
    return render(request, env, "refused");
  }

  // One link per OS for each product the checkout bought.
  const groups = byProduct(deliveriesFor(checkout.prices, catalog.rows));
  if (groups.length === 0) return render(request, env, "refused");
  const exp = Math.floor(Date.now() / 1000) + LINK_TTL_S;
  const ready: Ready[] = [];
  for (const group of groups) {
    const links = new Map<string, string>();
    for (const row of group.rows) {
      const t = await signLink({ session, price: row.price, os: row.os, exp }, linkSecret);
      links.set(row.os, `${DOWNLOAD_FILE}?t=${encodeURIComponent(t)}`);
    }
    ready.push({ product: catalog.products[group.product], links });
  }
  // The page has one product slot. A checkout that bought two products, which
  // no Payment Link on this account sells today, gets every link as plain text.
  if (ready.length > 1) return fallback("ready", STATUS.ready, ready);
  return render(request, env, "ready", ready[0]);
}

function headersFor(base?: Headers): Headers {
  const headers = new Headers(base);
  for (const h of ["Content-Length", "ETag", "Last-Modified", "Cache-Control"]) headers.delete(h);
  headers.set("Content-Type", "text/html; charset=utf-8");
  // The URL carries the session ID: keep it out of caches and search. The
  // site's Referrer-Policy (lib/security-headers.ts) already keeps it from other sites.
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex");
  return headers;
}

async function render(request: Request, env: Env, state: DownloadState, ready?: Ready): Promise<Response> {
  const status = STATUS[state];
  let page: Response | undefined;
  try {
    page = await env.ASSETS.fetch(new Request(new URL(DOWNLOAD_PAGE, request.url)));
  } catch (err) {
    console.error("download: page read failed:", errText(err));
  }
  if (!page?.ok || !page.body) return fallback(state, status, ready ? [ready] : []);

  const h = DOWNLOAD_HOOKS;
  const rewritten = new HTMLRewriter()
    // The analytics beacon would report this URL, session ID and all.
    .on(`script[src="${BEACON_SRC}"]`, {
      element(el) {
        el.remove();
      },
    })
    .on(`[${h.state}]`, {
      element(el) {
        if (el.getAttribute(h.state) === state) el.removeAttribute("hidden");
        else el.remove();
      },
    })
    .on(`[${h.product}]`, {
      element(el) {
        if (ready) el.setInnerContent(ready.product.name);
      },
    })
    .on(`a[${h.install}]`, {
      element(el) {
        if (ready) el.setAttribute("href", ready.product.install);
      },
    })
    .on(`[${h.os}]`, {
      element(el) {
        if (!ready?.links.has(el.getAttribute(h.os) ?? "")) el.remove();
      },
    })
    .on(`a[${h.link}]`, {
      element(el) {
        const href = ready?.links.get(el.getAttribute(h.link) ?? "");
        if (href) el.setAttribute("href", href);
        else el.remove();
      },
    })
    .transform(page);
  return new Response(rewritten.body, { status, headers: headersFor(page.headers) });
}

function fallback(state: DownloadState, status: number, ready: readonly Ready[] = []): Response {
  const lines = [FALLBACK[state]];
  for (const r of ready) {
    if (ready.length > 1) lines.push(`${r.product.name}:`);
    for (const os of OSES) {
      const href = r.links.get(os);
      if (href) lines.push(`${os}: ${href}`);
    }
  }
  const headers = headersFor();
  headers.set("Content-Type", "text/plain; charset=utf-8");
  return new Response(lines.join("\n") + "\n", { status, headers });
}
