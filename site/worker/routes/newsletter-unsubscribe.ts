// GET/POST /api/newsletter/unsubscribe: RFC 8058 one-click List-Unsubscribe-Post
// handler backed by HMAC-SHA256 signed tokens and append-only email_suppressions.
//
// Security & privacy notes:
//   - GET never mutates D1 (safe against Proofpoint/Mimecast link prefetchers).
//   - POST accepts direct mail-client RFC 8058 requests without Origin/cookies;
//     authentication is the dedicated HMAC-SHA256 signed token.
//   - Zero inline scripts (CSP-clean), Cache-Control: no-store, X-Robots-Tag: noindex.
//   - Logs counts or HTTP statuses only (never emails, tokens, or response bodies).

import { normalizeEmail, sha256Hex } from "../lib/auth";
import { json, readBodyCapped } from "../lib/forms";
import { verifyUnsubscribeToken } from "../lib/newsletter";
import { isRateLimited, webKey } from "../lib/ratelimit";
import { escapeHtml, unsubscribeResendContact } from "../lib/resend";

const PATH = "/api/newsletter/unsubscribe";
const MAX_BODY_BYTES = 4096;

function htmlHeaders(): HeadersInit {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
  };
}

function jsonNoStore(body: unknown, status: number): Response {
  const res = json(body, status);
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex");
  return new Response(res.body, { status: res.status, headers });
}

function prefersHtml(request: Request): boolean {
  const accept = (request.headers.get("Accept") ?? "").toLowerCase();
  return accept.includes("text/html");
}

function renderPage(title: string, bodyHtml: string, status: number): Response {
  const html = [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escapeHtml(title)} | Colorado Startups</title>`,
    "</head>",
    '<body style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:64px auto;padding:0 24px;line-height:1.6;color:#18181b;">',
    `<h1 style="font-size:24px;margin:0 0 12px;">${escapeHtml(title)}</h1>`,
    bodyHtml,
    '<p style="margin-top:24px;font-size:14px;color:#52525b;">Colorado Startups, Ltd., 951 20th Street, Unit 2194, Denver, CO 80201</p>',
    "</body>",
    "</html>",
  ].join("\n");
  return new Response(html, { status, headers: htmlHeaders() });
}

function extractQueryToken(request: Request): string {
  try {
    return new URL(request.url).searchParams.get("t")?.trim() ?? "";
  } catch {
    return "";
  }
}

async function extractPostToken(request: Request): Promise<string> {
  const queryToken = extractQueryToken(request);
  const bytes = await readBodyCapped(request, MAX_BODY_BYTES);
  if (!bytes) return queryToken;
  const contentType = (request.headers.get("Content-Type") ?? "").toLowerCase();
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(new TextDecoder().decode(bytes));
    const bodyToken = params.get("t")?.trim() ?? "";
    if (bodyToken) return bodyToken;
  }
  return queryToken;
}

export async function handle(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  if (await isRateLimited(env.FORM_RATE_LIMIT, webKey(request, PATH))) {
    return prefersHtml(request) || request.method === "GET"
      ? renderPage("Too many requests", "<p>Please wait a minute and try again.</p>", 429)
      : jsonNoStore({ error: "rate-limit" }, 429);
  }

  const secret = env.NEWSLETTER_UNSUBSCRIBE_SECRET;
  if (!secret) {
    return prefersHtml(request) || request.method === "GET"
      ? renderPage("Temporarily unavailable", "<p>Unsubscribe is temporarily unavailable. Please try again later.</p>", 503)
      : jsonNoStore({ error: "unavailable" }, 503);
  }

  if (request.method === "GET") {
    const token = extractQueryToken(request);
    const verified = await verifyUnsubscribeToken(token, secret);
    if (!verified || verified.expired) {
      return renderPage(
        "Invalid unsubscribe link",
        '<p>This unsubscribe link is invalid or has expired. You can manage email preferences in your <a href="/account/#preferences">account settings</a>.</p>',
        400,
      );
    }
    return renderPage(
      "Unsubscribe from Startupers",
      [
        "<p>Confirm below to stop receiving newsletter emails from Colorado Startups.</p>",
        `<form method="POST" action="${PATH}" style="margin:20px 0;">`,
        `<input type="hidden" name="t" value="${escapeHtml(token)}">`,
        '<input type="hidden" name="List-Unsubscribe" value="One-Click">',
        '<button type="submit" style="padding:10px 18px;font-size:15px;font-weight:600;cursor:pointer;">Confirm unsubscribe</button>',
        "</form>",
        '<p>Or manage your settings in <a href="/account/#preferences">account preferences</a>.</p>',
      ].join("\n"),
      200,
    );
  }

  const token = await extractPostToken(request);
  const verified = await verifyUnsubscribeToken(token, secret);
  if (!verified || verified.expired) {
    return prefersHtml(request)
      ? renderPage(
          "Invalid unsubscribe link",
          '<p>This unsubscribe link is invalid or has expired. You can manage email preferences in your <a href="/account/#preferences">account settings</a>.</p>',
          400,
        )
      : jsonNoStore({ error: "invalid" }, 400);
  }

  const now = new Date();
  const nowIso = now.toISOString();

  // Always record the hash in the append-only suppression ledger, even when the
  // account row has already been deleted.
  await env.DB.prepare(
    "INSERT OR IGNORE INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'one_click_unsubscribe', ?)",
  )
    .bind(verified.emailSha256, nowIso)
    .run();

  const member = await env.DB.prepare(
    "SELECT id, email, resend_synced FROM community_members WHERE id = ?",
  )
    .bind(verified.memberId)
    .first<{ id: string; email: string; resend_synced: number }>();

  if (member) {
    const memberNormalized = normalizeEmail(member.email);
    const memberHash = await sha256Hex(memberNormalized);
    if (memberHash === verified.emailSha256) {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO member_preferences
             (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, reopted_in_at, updated_at)
           SELECT ?, 0, 0, 0, 'private', NULL, ?
           WHERE EXISTS (SELECT 1 FROM community_members WHERE id = ? AND email = ?)
           ON CONFLICT(member_id) DO UPDATE SET
             newsletter_opt_in = 0,
             reopted_in_at = NULL,
             updated_at = excluded.updated_at`,
        ).bind(member.id, nowIso, member.id, member.email),
        env.DB.prepare(
          `UPDATE community_members
           SET resend_sync_status = 'suppressed',
               resend_claim_token = NULL,
               resend_claim_expires_at = NULL,
               updated_at = ?
           WHERE id = ? AND email = ?`,
        ).bind(nowIso, member.id, member.email),
      ]);

      if (member.resend_synced === 1 && env.RESEND_API_KEY) {
        const resendWork = unsubscribeResendContact(
          env.DB,
          env,
          { memberId: member.id, email: member.email },
          now,
        ).catch((err) => {
          console.error("newsletter unsubscribe resend sync failed:", err instanceof Error ? err.name : "error");
        });
        ctx?.waitUntil(resendWork);
        await resendWork;
      }
    }
  }

  return prefersHtml(request)
    ? renderPage(
        "You are unsubscribed",
        '<p>You have been unsubscribed from Colorado Startups newsletter emails.</p><p>You can review your communication settings anytime in <a href="/account/#preferences">account preferences</a>.</p>',
        200,
      )
    : jsonNoStore({ ok: true, unsubscribed: true }, 200);
}
