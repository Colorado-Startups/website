// GET/POST /api/account/sessions: lists active sessions with opaque derived
// IDs (never exposing raw token_hash) and supports revoking one session or all
// other sessions for the authenticated member.

import * as z from "zod";

import {
  buildClearSessionCookieHeaders,
  checkSameOriginCsrf,
  jsonWithCookies,
  readJsonCapped,
  readSessionMember,
  revokeMemberSession,
  sha256Hex,
} from "../../lib/auth";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";

const ROUTE_PATH = "/api/account/sessions";

const SessionActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("revoke"),
    session_id: z.string().regex(/^[0-9a-f]{16}$/),
  }),
  z.object({
    action: z.literal("revoke_others"),
  }),
]);

interface SessionRow {
  token_hash: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
}

async function deriveSessionId(tokenHash: string): Promise<string> {
  return (await sha256Hex(`session-ui:${tokenHash}`)).slice(0, 16);
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const nowIso = new Date().toISOString();

  if (request.method === "GET") {
    const rows = await env.DB.prepare(
      `SELECT token_hash, created_at, expires_at, last_seen_at
       FROM member_sessions
       WHERE member_id = ? AND expires_at > ?
       ORDER BY last_seen_at DESC`,
    )
      .bind(member.id, nowIso)
      .all<SessionRow>();

    const sessions = await Promise.all(
      (rows.results ?? []).map(async (row) => ({
        session_id: await deriveSessionId(row.token_hash),
        is_current: row.token_hash === member.token_hash,
        created_at: row.created_at,
        expires_at: row.expires_at,
        last_seen_at: row.last_seen_at,
      })),
    );

    return json({ sessions }, 200);
  }

  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = SessionActionSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  if (parsed.data.action === "revoke_others") {
    const res = await env.DB.prepare(
      "DELETE FROM member_sessions WHERE member_id = ? AND token_hash != ?",
    )
      .bind(member.id, member.token_hash)
      .run();
    return json({ ok: true, revoked_count: res.meta.changes ?? 0 }, 200);
  }

  const rows = await env.DB.prepare(
    "SELECT token_hash FROM member_sessions WHERE member_id = ? AND expires_at > ?",
  )
    .bind(member.id, nowIso)
    .all<{ token_hash: string }>();

  let matchedHash: string | null = null;
  for (const row of rows.results ?? []) {
    if ((await deriveSessionId(row.token_hash)) === parsed.data.session_id) {
      matchedHash = row.token_hash;
      break;
    }
  }

  if (!matchedHash) {
    return json({ error: "not_found" }, 404);
  }

  await revokeMemberSession(env.DB, matchedHash);
  const signedOut = matchedHash === member.token_hash;
  if (signedOut) {
    return jsonWithCookies(
      { ok: true, revoked: true, signed_out: true },
      200,
      buildClearSessionCookieHeaders(),
    );
  }
  return json({ ok: true, revoked: true, signed_out: false }, 200);
}
