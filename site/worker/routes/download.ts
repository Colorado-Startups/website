// GET /api/download?t=<token>: streams one purchased file from R2. Owner:
// website#181.
//
// Only a token the download page signed in the last LINK_TTL_S seconds opens
// a file (delivery/link.ts). An expired token with a good signature goes back
// to the download page, which checks the purchase again. No object in the
// cs-downloads bucket is public; this route is the only way out.

import { CATALOG, deliveryFor, type Catalog } from "../delivery/catalog";
import { readLink } from "../delivery/link";
import { errText } from "../lib/errors";
import { json } from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";
import { DOWNLOAD_FILE, DOWNLOAD_PAGE } from "./download-page";

export function makeHandler<P extends string>(catalog: Catalog<P>) {
  return (request: Request, env: Env): Promise<Response> => handleWithCatalog(request, env, catalog);
}

export const handle = makeHandler(CATALOG);

/** Streams the file a valid token names. */
async function handleWithCatalog<P extends string>(request: Request, env: Env, catalog: Catalog<P>): Promise<Response> {
  if (await isRateLimited(env.DOWNLOAD_RATE_LIMIT, webKey(request, DOWNLOAD_FILE))) {
    return json({ error: "ratelimit" }, 429);
  }
  const secret = env.DOWNLOAD_LINK_SECRET;
  if (!secret) return json({ error: "unavailable" }, 503);

  const url = new URL(request.url);
  const link = await readLink(url.searchParams.get("t") ?? "", secret);
  if (!link) return json({ error: "invalid" }, 403);
  if (link.expired) {
    const page = new URL(DOWNLOAD_PAGE, url.origin);
    page.searchParams.set("session_id", link.session);
    return new Response(null, { status: 303, headers: { Location: page.toString(), "Cache-Control": "no-store" } });
  }

  const row = deliveryFor(link.price, link.os, catalog.rows);
  if (!row) return json({ error: "invalid" }, 403);
  let object: R2ObjectBody | null;
  try {
    object = await env.DOWNLOADS.get(row.key);
  } catch (err) {
    console.error("download: R2 read failed:", errText(err));
    return json({ error: "unavailable" }, 503);
  }
  if (!object) {
    // The catalog names a file the release has not uploaded yet.
    console.error(`download: no object at ${row.key}`);
    return json({ error: "missing" }, 404);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/octet-stream");
  headers.set("Content-Disposition", `attachment; filename="${row.filename}"`);
  headers.set("Content-Length", String(object.size));
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Robots-Tag", "noindex");
  return new Response(object.body, { status: 200, headers });
}
