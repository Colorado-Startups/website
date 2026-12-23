// GET/PATCH /api/account/settings: reads or updates account visibility and
// status settings for the authenticated member.

import * as z from "zod";

import { checkSameOriginCsrf, readJsonCapped, readSessionMember } from "../../lib/auth";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";

const ROUTE_PATH = "/api/account/settings";

const SettingsPatchSchema = z.object({
  profile_visibility: z.enum(["private", "community"]),
});

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  if (request.method === "GET") {
    const prefs = await env.DB.prepare(
      "SELECT profile_visibility, updated_at FROM member_preferences WHERE member_id = ?",
    )
      .bind(member.id)
      .first<{ profile_visibility: string; updated_at: string }>();

    return json(
      {
        settings: {
          profile_visibility: prefs?.profile_visibility ?? "private",
          has_password: member.password_hash !== null,
          email_verified: member.email_verified_at !== null,
          email_verified_at: member.email_verified_at,
          resend_sync_status: member.resend_sync_status,
          created_at: member.created_at,
          last_login_at: member.last_login_at,
        },
      },
      200,
    );
  }

  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = SettingsPatchSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO member_preferences
       (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
     VALUES (?, 0, 0, 0, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET
       profile_visibility = excluded.profile_visibility,
       updated_at = excluded.updated_at`,
  )
    .bind(member.id, parsed.data.profile_visibility, nowIso)
    .run();

  return json(
    {
      ok: true,
      settings: {
        profile_visibility: parsed.data.profile_visibility,
        has_password: member.password_hash !== null,
        email_verified: member.email_verified_at !== null,
        email_verified_at: member.email_verified_at,
        resend_sync_status: member.resend_sync_status,
        created_at: member.created_at,
        last_login_at: member.last_login_at,
      },
    },
    200,
  );
}
