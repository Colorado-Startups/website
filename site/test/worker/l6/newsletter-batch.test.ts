import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { normalizeEmail, sha256Hex } from "../../../worker/lib/auth";
import {
  buildNewsletterEmail,
  buildNewsletterHeaders,
  buildUnsubscribeUrl,
  NEWSLETTER_POSTAL_ADDRESS,
  runNewsletterCampaignBatch,
  signUnsubscribeToken,
  verifySvixWebhookSignature,
  verifyUnsubscribeToken,
} from "../../../worker/lib/newsletter";
import { handle as handleSend } from "../../../worker/routes/newsletter-send";
import { handle as handleUnsubscribe } from "../../../worker/routes/newsletter-unsubscribe";
import { handle as handleWebhook } from "../../../worker/routes/resend-webhook";
import { server } from "../server";
import { resendHandlers } from "./resend-handlers";

const ORIGIN = "https://coloradostartups.org";
const UNSUB_SECRET = "test-newsletter-unsub-secret-32-bytes";
const ADMIN_SECRET = "test-newsletter-admin-secret-32-bytes";
const WEBHOOK_SECRET = `whsec_${btoa("test-resend-webhook-secret-32b")}`;
const ALT_WEBHOOK_SECRET = `whsec_${btoa("alternate-svix-test-secret-32")}`;

let ipSeq = 0;

function testEnv(over: Partial<Env> = {}): Env {
  return {
    ...env,
    RESEND_API_KEY: "test-resend-key",
    NEWSLETTER_UNSUBSCRIBE_SECRET: UNSUB_SECRET,
    NEWSLETTER_ADMIN_SECRET: ADMIN_SECRET,
    RESEND_WEBHOOK_SECRET: WEBHOOK_SECRET,
    NEWSLETTER_LIVE_SEND_ENABLED: undefined,
    ...over,
  } as Env;
}

async function clearNewsletterTables(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM newsletter_deliveries"),
    env.DB.prepare("DELETE FROM newsletter_campaigns"),
    env.DB.prepare("DELETE FROM newsletter_send_quota"),
    env.DB.prepare("DELETE FROM member_preferences WHERE member_id LIKE 'nl-%' OR member_id LIKE 'imp_nl-%'"),
    env.DB.prepare("DELETE FROM community_members WHERE id LIKE 'nl-%' OR id LIKE 'imp_nl-%'"),
    env.DB.prepare("DELETE FROM email_suppressions"),
  ]);
}

async function seedMember(opts: {
  id: string;
  email: string;
  passwordHash?: string | null;
  verified?: boolean;
  optIn?: number;
  resendSynced?: number;
  syncStatus?: string;
  reoptedInAt?: string | null;
}) {
  const normalized = normalizeEmail(opts.email);
  const nowIso = "2026-12-30T12:00:00.000Z";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO community_members
         (id, email, email_normalized, password_hash, email_verified_at, resend_synced, resend_sync_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      opts.id,
      normalized,
      normalized,
      opts.passwordHash ?? null,
      opts.verified ? nowIso : null,
      opts.resendSynced ?? 0,
      opts.syncStatus ?? "pending",
      nowIso,
      nowIso,
    ),
    env.DB.prepare(
      `INSERT INTO member_preferences
         (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, reopted_in_at, updated_at)
       VALUES (?, ?, 0, 0, 'private', ?, ?)`,
    ).bind(opts.id, opts.optIn ?? 1, opts.reoptedInAt ?? null, nowIso),
  ]);
  return { id: opts.id, email: normalized, hash: await sha256Hex(normalized) };
}

async function signSvix(rawBody: string, id: string, timestamp: number, secret: string): Promise<string> {
  const secretBody = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  const bin = atob(secretBody);
  const keyBytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) keyBytes[i] = bin.charCodeAt(i);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`));
  let out = "";
  for (const b of new Uint8Array(sig)) out += String.fromCharCode(b);
  return `v1,${btoa(out)}`;
}

beforeEach(async () => {
  await clearNewsletterTables();
  vi.restoreAllMocks();
});

describe("unsubscribe tokens and compliance builders", () => {
  it("signs, verifies, detects expiry, and rejects tampered tokens", async () => {
    const hash = await sha256Hex("reader@example.org");
    const nowS = Math.floor(Date.now() / 1000);
    const tok = await signUnsubscribeToken({ memberId: "nl-tok-1", emailSha256: hash, exp: nowS + 3600 }, UNSUB_SECRET);

    const ok = await verifyUnsubscribeToken(tok, UNSUB_SECRET, nowS);
    expect(ok).toEqual({ memberId: "nl-tok-1", emailSha256: hash, exp: nowS + 3600, expired: false });

    const expired = await verifyUnsubscribeToken(tok, UNSUB_SECRET, nowS + 3601);
    expect(expired?.expired).toBe(true);

    expect(await verifyUnsubscribeToken(`${tok.slice(0, -1)}${tok.endsWith("A") ? "B" : "A"}`, UNSUB_SECRET, nowS)).toBeNull();
    expect(await verifyUnsubscribeToken(tok, "wrong-secret", nowS)).toBeNull();
    expect(await verifyUnsubscribeToken("bad.token", UNSUB_SECRET, nowS)).toBeNull();
  });

  it("builds RFC 8058 headers and CAN-SPAM footers with postal address and escaped links", () => {
    const unsubUrl = buildUnsubscribeUrl("v1.abc.def.123.sig", ORIGIN);
    expect(buildNewsletterHeaders(unsubUrl)).toEqual({
      "List-Unsubscribe": `<${unsubUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    const email = buildNewsletterEmail({
      subject: "Startupers #1",
      text: "Hello Colorado",
      html: "<p>Hello Colorado</p>",
      unsubscribeUrl: unsubUrl,
    });
    expect(email.text).toContain(NEWSLETTER_POSTAL_ADDRESS);
    expect(email.text).toContain(unsubUrl);
    expect(email.html).toContain(NEWSLETTER_POSTAL_ADDRESS);
    expect(email.html).toContain("Unsubscribe");
    expect(email.html).toContain("/account/#preferences");
  });
});

describe("GET/POST /api/newsletter/unsubscribe (RFC 8058)", () => {
  it("fails closed with 503 when NEWSLETTER_UNSUBSCRIBE_SECRET is unset", async () => {
    const req = new Request(`${ORIGIN}/api/newsletter/unsubscribe?t=invalid`, {
      headers: { "CF-Connecting-IP": `198.51.100.${++ipSeq}` },
    });
    const res = await handleUnsubscribe(req, testEnv({ NEWSLETTER_UNSUBSCRIBE_SECRET: undefined }));
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("GET renders confirmation form without mutating D1 and without inline scripts or PII", async () => {
    const m = await seedMember({ id: "nl-get-1", email: "prefetch@example.org", optIn: 1 });
    const tok = await signUnsubscribeToken(
      { memberId: m.id, emailSha256: m.hash, exp: Math.floor(Date.now() / 1000) + 3600 },
      UNSUB_SECRET,
    );
    const res = await handleUnsubscribe(
      new Request(`${ORIGIN}/api/newsletter/unsubscribe?t=${encodeURIComponent(tok)}`, {
        headers: { "CF-Connecting-IP": `198.51.100.${++ipSeq}` },
      }),
      testEnv(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const html = await res.text();
    expect(html).toContain('<form method="POST" action="/api/newsletter/unsubscribe"');
    expect(html).not.toContain("<script");
    expect(html).not.toContain(m.email);

    const sup = await env.DB.prepare("SELECT 1 FROM email_suppressions WHERE email_sha256 = ?").bind(m.hash).first();
    expect(sup).toBeNull();
    const pref = await env.DB.prepare("SELECT newsletter_opt_in FROM member_preferences WHERE member_id = ?")
      .bind(m.id)
      .first<{ newsletter_opt_in: number }>();
    expect(pref?.newsletter_opt_in).toBe(1);
  });

  it("GET rejects invalid or expired tokens with 400", async () => {
    const m = await seedMember({ id: "nl-get-exp", email: "expired@example.org" });
    const expiredTok = await signUnsubscribeToken(
      { memberId: m.id, emailSha256: m.hash, exp: Math.floor(Date.now() / 1000) - 10 },
      UNSUB_SECRET,
    );
    const resBad = await handleUnsubscribe(
      new Request(`${ORIGIN}/api/newsletter/unsubscribe?t=bad`, {
        headers: { "CF-Connecting-IP": `198.51.100.${++ipSeq}` },
      }),
      testEnv(),
    );
    expect(resBad.status).toBe(400);

    const resExp = await handleUnsubscribe(
      new Request(`${ORIGIN}/api/newsletter/unsubscribe?t=${encodeURIComponent(expiredTok)}`, {
        headers: { "CF-Connecting-IP": `198.51.100.${++ipSeq}` },
      }),
      testEnv(),
    );
    expect(resExp.status).toBe(400);
  });

  it("POST RFC 8058 one-click works without Origin/cookies, appends suppression, updates member, and skips Resend if unsynced", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const m = await seedMember({ id: "nl-post-1", email: "oneclick@example.org", optIn: 1, resendSynced: 0 });
    const tok = await signUnsubscribeToken(
      { memberId: m.id, emailSha256: m.hash, exp: Math.floor(Date.now() / 1000) + 3600 },
      UNSUB_SECRET,
    );
    const req = new Request(`${ORIGIN}/api/newsletter/unsubscribe?t=${encodeURIComponent(tok)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "CF-Connecting-IP": `198.51.100.${++ipSeq}`,
      },
      body: "List-Unsubscribe=One-Click",
    });
    const res = await handleUnsubscribe(req, testEnv());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, unsubscribed: true });
    expect(resend.unsubscribes).toHaveLength(0);

    const sup = await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
      .bind(m.hash)
      .first<{ reason: string }>();
    expect(sup?.reason).toBe("one_click_unsubscribe");

    const memberRow = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(m.id)
      .first<{ resend_sync_status: string }>();
    expect(memberRow?.resend_sync_status).toBe("suppressed");

    const pref = await env.DB.prepare("SELECT newsletter_opt_in FROM member_preferences WHERE member_id = ?")
      .bind(m.id)
      .first<{ newsletter_opt_in: number }>();
    expect(pref?.newsletter_opt_in).toBe(0);

    // Repeat POST is idempotent.
    const res2 = await handleUnsubscribe(
      new Request(`${ORIGIN}/api/newsletter/unsubscribe?t=${encodeURIComponent(tok)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "CF-Connecting-IP": `198.51.100.${++ipSeq}`,
        },
        body: "List-Unsubscribe=One-Click",
      }),
      testEnv(),
    );
    expect(res2.status).toBe(200);
  });

  it("POST HTML form unsubscribes, renders HTML, still suppresses deleted accounts, and syncs Resend when resend_synced = 1", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    const m = await seedMember({
      id: "nl-post-sync",
      email: "synced-unsub@example.org",
      optIn: 1,
      resendSynced: 1,
      syncStatus: "synced",
    });
    const tok = await signUnsubscribeToken(
      { memberId: m.id, emailSha256: m.hash, exp: Math.floor(Date.now() / 1000) + 3600 },
      UNSUB_SECRET,
    );
    const res = await handleUnsubscribe(
      new Request(`${ORIGIN}/api/newsletter/unsubscribe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "text/html",
          "CF-Connecting-IP": `198.51.100.${++ipSeq}`,
        },
        body: new URLSearchParams({ t: tok, "List-Unsubscribe": "One-Click" }).toString(),
      }),
      testEnv(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(await res.text()).toContain("You are unsubscribed");
    expect(resend.unsubscribes).toHaveLength(1);
    expect(resend.unsubscribes[0]?.body).toEqual({ unsubscribed: true });

    // Deleted member token still appends suppression hash.
    const deletedHash = await sha256Hex("gone@example.org");
    const delTok = await signUnsubscribeToken(
      { memberId: "nl-deleted-999", emailSha256: deletedHash, exp: Math.floor(Date.now() / 1000) + 3600 },
      UNSUB_SECRET,
    );
    const resDel = await handleUnsubscribe(
      new Request(`${ORIGIN}/api/newsletter/unsubscribe?t=${encodeURIComponent(delTok)}`, {
        method: "POST",
        headers: { "CF-Connecting-IP": `198.51.100.${++ipSeq}` },
      }),
      testEnv(),
    );
    expect(resDel.status).toBe(200);
    const supDel = await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
      .bind(deletedHash)
      .first<{ reason: string }>();
    expect(supDel?.reason).toBe("one_click_unsubscribe");
  });
});

describe("POST /api/resend/webhook (Svix)", () => {
  it("fails closed when secret is unset, rejects stale timestamps and tampered bodies, and supports key rotation", async () => {
    const raw = JSON.stringify({ type: "email.delivered", data: {} });
    const nowS = Math.floor(Date.now() / 1000);
    expect(await verifySvixWebhookSignature(raw, { id: "msg_1", timestamp: String(nowS - 301), signature: "v1,AAAA" }, WEBHOOK_SECRET, nowS)).toBe(false);

    const oldSig = await signSvix(raw, "msg_1", nowS, ALT_WEBHOOK_SECRET);
    const newSig = await signSvix(raw, "msg_1", nowS, WEBHOOK_SECRET);
    expect(await verifySvixWebhookSignature(raw, { id: "msg_1", timestamp: String(nowS), signature: `${oldSig} ${newSig}` }, WEBHOOK_SECRET, nowS)).toBe(true);
    expect(await verifySvixWebhookSignature(`${raw} `, { id: "msg_1", timestamp: String(nowS), signature: newSig }, WEBHOOK_SECRET, nowS)).toBe(false);

    const resUnset = await handleWebhook(
      new Request(`${ORIGIN}/api/resend/webhook`, { method: "POST", body: raw }),
      testEnv({ RESEND_WEBHOOK_SECRET: undefined }),
    );
    expect(resUnset.status).toBe(503);

    const resBad = await handleWebhook(
      new Request(`${ORIGIN}/api/resend/webhook`, {
        method: "POST",
        body: raw,
        headers: { "svix-id": "msg_1", "svix-timestamp": String(nowS), "svix-signature": "v1,invalid" },
      }),
      testEnv(),
    );
    expect(resBad.status).toBe(400);
  });

  it("suppresses permanent bounces and complaints, ignores transient bounces and other events, and updates newsletter_deliveries", async () => {
    const mBounce = await seedMember({ id: "nl-wh-bounce", email: "bounce@example.org", optIn: 1 });
    const mComplaint = await seedMember({ id: "nl-wh-spam", email: "spam@example.org", optIn: 1 });
    const nowIso = "2026-12-30T12:00:00.000Z";
    const nowS = Math.floor(Date.now() / 1000);

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO newsletter_campaigns (id, subject, from_address, status, dry_run, created_at, updated_at) VALUES ('camp-wh', 'Test', 'a@b.co', 'sent', 0, ?, ?)",
      ).bind(nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO newsletter_deliveries (campaign_id, member_id, email_sha256, batch_index, idempotency_key, status, resend_email_id, created_at, updated_at) VALUES ('camp-wh', ?, ?, 0, 'k0', 'sent', 'em_b1', ?, ?)",
      ).bind(mBounce.id, mBounce.hash, nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO newsletter_deliveries (campaign_id, member_id, email_sha256, batch_index, idempotency_key, status, resend_email_id, created_at, updated_at) VALUES ('camp-wh', ?, ?, 0, 'k0', 'sent', 'em_c1', ?, ?)",
      ).bind(mComplaint.id, mComplaint.hash, nowIso, nowIso),
    ]);

    const sendSigned = async (event: unknown, id: string) => {
      const body = JSON.stringify(event);
      const sig = await signSvix(body, id, nowS, WEBHOOK_SECRET);
      return handleWebhook(
        new Request(`${ORIGIN}/api/resend/webhook`, {
          method: "POST",
          body,
          headers: { "svix-id": id, "svix-timestamp": String(nowS), "svix-signature": sig },
        }),
        testEnv(),
      );
    };

    const resTransient = await sendSigned(
      { type: "email.bounced", data: { email_id: "em_b1", to: [mBounce.email], bounce: { type: "Transient" } } },
      "msg_t",
    );
    expect(resTransient.status).toBe(200);
    expect(await resTransient.json()).toEqual({ received: true, suppressed: 0 });

    const resOther = await sendSigned({ type: "email.delivered", data: { to: [mBounce.email] } }, "msg_o");
    expect(resOther.status).toBe(200);

    const resBounce = await sendSigned(
      { type: "email.bounced", data: { email_id: "em_b1", to: [mBounce.email], bounce: { type: "Permanent" } } },
      "msg_b",
    );
    expect(resBounce.status).toBe(200);
    expect(await resBounce.json()).toEqual({ received: true, suppressed: 1 });

    const resSpam = await sendSigned(
      { type: "email.complained", data: { email_id: "em_c1", to: [mComplaint.email] } },
      "msg_c",
    );
    expect(resSpam.status).toBe(200);
    expect(await resSpam.json()).toEqual({ received: true, suppressed: 1 });

    const bSup = await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
      .bind(mBounce.hash)
      .first<{ reason: string }>();
    const cSup = await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
      .bind(mComplaint.hash)
      .first<{ reason: string }>();
    expect(bSup?.reason).toBe("resend_bounced");
    expect(cSup?.reason).toBe("resend_complained");

    const bDel = await env.DB.prepare("SELECT status FROM newsletter_deliveries WHERE resend_email_id = 'em_b1'").first<{ status: string }>();
    const cDel = await env.DB.prepare("SELECT status FROM newsletter_deliveries WHERE resend_email_id = 'em_c1'").first<{ status: string }>();
    expect(bDel?.status).toBe("bounced");
    expect(cDel?.status).toBe("complained");
  });
});

describe("POST /api/newsletter/send & runNewsletterCampaignBatch", () => {
  const basePayload = {
    campaign_id: "startupers-2026-12-30",
    subject: "Startupers Edition #1",
    text: "Colorado founder notes.",
    html: "<p>Colorado founder notes.</p>",
  };

  it("requires NEWSLETTER_ADMIN_SECRET (503 unset, 401 bad bearer) and blocks live send when gate is unset", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);

    const resUnset = await handleSend(
      new Request(`${ORIGIN}/api/newsletter/send`, { method: "POST", body: JSON.stringify(basePayload) }),
      testEnv({ NEWSLETTER_ADMIN_SECRET: undefined }),
    );
    expect(resUnset.status).toBe(503);

    const resNoAuth = await handleSend(
      new Request(`${ORIGIN}/api/newsletter/send`, { method: "POST", body: JSON.stringify(basePayload) }),
      testEnv(),
    );
    expect(resNoAuth.status).toBe(401);

    const resBlocked = await handleSend(
      new Request(`${ORIGIN}/api/newsletter/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ADMIN_SECRET}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...basePayload, dry_run: false }),
      }),
      testEnv(),
    );
    expect(resBlocked.status).toBe(403);
    expect(await resBlocked.json()).toEqual({ error: "live_send_disabled" });
    expect(resend.batches).toHaveLength(0);
  });

  it("enforces suppressions, verified re-opt-in, hygiene skips, cohort, and persist=false in dry-run with zero PII", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);

    const clean = await seedMember({ id: "nl-d-1", email: "clean@example.org", verified: true, optIn: 1 });
    const importedOpt = await seedMember({ id: "imp_nl-d-2", email: "unver@example.org", verified: false, optIn: 1 });
    const unverifiedSignup = await seedMember({
      id: "nl-d-signup",
      email: "unversignup@example.org",
      passwordHash: "v1$pbkdf2-sha256$100000$fake$hash",
      verified: false,
      optIn: 1,
    });
    const suppressed = await seedMember({ id: "imp_nl-d-3", email: "sup@example.org", verified: false, optIn: 1 });
    const reopted = await seedMember({
      id: "nl-d-4",
      email: "reopt@example.org",
      verified: true,
      optIn: 1,
      reoptedInAt: "2026-12-30T11:00:00.000Z",
    });
    const bounced = await seedMember({
      id: "nl-d-5",
      email: "bounced@example.org",
      verified: true,
      optIn: 1,
      reoptedInAt: "2026-12-30T11:00:00.000Z",
    });
    const hygieneSkip = await seedMember({ id: "nl-d-6", email: "mxbad@example.org", verified: true, optIn: 1 });

    await env.DB.batch([
      env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', '2026-12-20T00:00:00.000Z')").bind(suppressed.hash),
      env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', '2026-12-20T00:00:00.000Z')").bind(reopted.hash),
      env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'resend_bounced', '2026-12-20T00:00:00.000Z')").bind(bounced.hash),
    ]);

    // persist=false leaves D1 clean and excludes unverified web signup (SEC_0001).
    const dryNoPersist = await handleSend(
      new Request(`${ORIGIN}/api/newsletter/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ADMIN_SECRET}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          ...basePayload,
          dry_run: true,
          persist: false,
          exclude_email_sha256: [hygieneSkip.hash],
        }),
      }),
      testEnv(),
    );
    expect(dryNoPersist.status).toBe(200);
    const bodyText = await dryNoPersist.text();
    for (const m of [clean, importedOpt, unverifiedSignup, suppressed, reopted, bounced, hygieneSkip]) {
      expect(bodyText).not.toContain(m.email);
    }
    const json1 = JSON.parse(bodyText);
    expect(json1).toMatchObject({
      ok: true,
      dryRun: true,
      persist: false,
      recipientsEvaluated: 6, // unverifiedSignup excluded in SQL
      recipientsEligible: 3, // clean, importedOpt, reopted
      recipientsDryRun: 3,
      recipientsSkippedSuppressed: 2, // suppressed, bounced
      recipientsSkippedHygiene: 1, // hygieneSkip
      batchesSent: 0,
    });
    expect(resend.batches).toHaveLength(0);
    const campCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM newsletter_campaigns").first<{ n: number }>();
    expect(campCount?.n).toBe(0);
    // Hygiene skip must NOT be added to email_suppressions.
    const hygSup = await env.DB.prepare("SELECT 1 FROM email_suppressions WHERE email_sha256 = ?").bind(hygieneSkip.hash).first();
    expect(hygSup).toBeNull();

    // Cohort verified_only + allowlist.
    const verifiedRes = await runNewsletterCampaignBatch(env.DB, testEnv(), {
      campaignId: "camp-verified",
      subject: "Test",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: true,
      persist: true,
      cohort: "verified_only",
      allowlistEmailSha256: [clean.hash],
    });
    expect(verifiedRes.ok).toBe(true);
    if (verifiedRes.ok) {
      expect(verifiedRes.recipientsEligible).toBe(1);
      expect(verifiedRes.recipientsDryRun).toBe(1);
    }
  });

  it("chunks 105 recipients into 2 /emails/batch calls (100 + 5) with compliance headers and prevents double-send", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);

    const nowIso = "2026-12-30T12:00:00.000Z";
    const stmts: D1PreparedStatement[] = [];
    for (let i = 0; i < 105; i++) {
      const id = `imp_nl-b-${String(i).padStart(3, "0")}`;
      const email = `${id}@example.org`;
      stmts.push(
        env.DB.prepare(
          "INSERT INTO community_members (id, email, email_normalized, password_hash, resend_synced, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, NULL, 0, 'pending', ?, ?)",
        ).bind(id, email, email, nowIso, nowIso),
        env.DB.prepare(
          "INSERT INTO member_preferences (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at) VALUES (?, 1, 0, 0, 'private', ?)",
        ).bind(id, nowIso),
      );
    }
    for (let i = 0; i < stmts.length; i += 100) {
      await env.DB.batch(stmts.slice(i, i + 100));
    }

    const liveEnv = testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "200" });
    const res1 = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-batch-105",
      subject: "Startupers 105",
      text: "Edition body",
      html: "<p>Edition body</p>",
      dryRun: false,
      persist: true,
      maxRecipients: 200,
      batchSize: 100,
    });
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;
    expect(res1.batchesPlanned).toBe(2);
    expect(res1.batchesSent).toBe(2);
    expect(res1.recipientsSent).toBe(105);
    expect(res1.recipientsFailed).toBe(0);
    expect(resend.batches).toHaveLength(2);
    expect(resend.batches[0]?.body).toHaveLength(100);
    expect(resend.batches[1]?.body).toHaveLength(5);
    expect(resend.batches[0]?.idempotencyKey).toBe("newsletter/camp-batch-105/batch-0");
    expect(resend.batches[1]?.idempotencyKey).toBe("newsletter/camp-batch-105/batch-1");

    const sampleItem = resend.batches[0]!.body[0] as {
      headers: Record<string, string>;
      text: string;
      html: string;
    };
    expect(sampleItem.headers["List-Unsubscribe"]).toMatch(/^<https:\/\/coloradostartups\.org\/api\/newsletter\/unsubscribe\?t=/);
    expect(sampleItem.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(sampleItem.text).toContain(NEWSLETTER_POSTAL_ADDRESS);
    expect(sampleItem.html).toContain(NEWSLETTER_POSTAL_ADDRESS);

    // Re-run does not double-send.
    const res2 = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-batch-105",
      subject: "Startupers 105",
      text: "Edition body",
      html: "<p>Edition body</p>",
      dryRun: false,
      persist: true,
      maxRecipients: 200,
      batchSize: 100,
    });
    expect(res2.ok).toBe(true);
    if (res2.ok) {
      expect(res2.recipientsEvaluated).toBe(0);
      expect(res2.batchesSent).toBe(0);
    }
    expect(resend.batches).toHaveLength(2);

    // Marketing contact slots and suppression ledger stay completely untouched.
    const slots = await env.DB.prepare("SELECT COUNT(*) AS n FROM resend_contact_slots").first<{ n: number }>();
    expect(slots?.n).toBe(0);
  });

  it("escalates soft opt-out on permanent bounce/complaint and matches email_normalized = NULL members", async () => {
    const m = await seedMember({ id: "nl-esc-1", email: "escalate@example.org", verified: true, optIn: 1 });
    await env.DB.batch([
      env.DB.prepare("UPDATE community_members SET email_normalized = NULL WHERE id = ?").bind(m.id),
      env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', '2026-12-01T00:00:00.000Z')").bind(m.hash),
      env.DB.prepare("UPDATE member_preferences SET reopted_in_at = '2026-12-25T00:00:00.000Z' WHERE member_id = ?").bind(m.id),
    ]);

    const nowS = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({
      type: "email.bounced",
      data: { email_id: "em_esc_1", to: [m.email], bounce: { type: "Permanent" } },
    });
    const sig = await signSvix(body, "msg_esc_1", nowS, WEBHOOK_SECRET);
    const res = await handleWebhook(
      new Request(`${ORIGIN}/api/resend/webhook`, {
        method: "POST",
        body,
        headers: { "svix-id": "msg_esc_1", "svix-timestamp": String(nowS), "svix-signature": sig },
      }),
      testEnv(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, suppressed: 1 });

    const sup = await env.DB.prepare("SELECT reason FROM email_suppressions WHERE email_sha256 = ?")
      .bind(m.hash)
      .first<{ reason: string }>();
    expect(sup?.reason).toBe("resend_bounced");

    const mem = await env.DB.prepare("SELECT resend_sync_status FROM community_members WHERE id = ?")
      .bind(m.id)
      .first<{ resend_sync_status: string }>();
    expect(mem?.resend_sync_status).toBe("suppressed");

    const pref = await env.DB.prepare("SELECT newsletter_opt_in, reopted_in_at FROM member_preferences WHERE member_id = ?")
      .bind(m.id)
      .first<{ newsletter_opt_in: number; reopted_in_at: string | null }>();
    expect(pref?.newsletter_opt_in).toBe(0);
    expect(pref?.reopted_in_at).toBeNull();
  });

  it("distinguishes confirmed 429 rejection (retryable failed) from ambiguous 500 timeout and blocks non-'1' live gate values", async () => {
    for (const val of ["true", "0", "yes", ""]) {
      const res = await handleSend(
        new Request(`${ORIGIN}/api/newsletter/send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${ADMIN_SECRET}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ...basePayload, dry_run: false }),
        }),
        testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: val }),
      );
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "live_send_disabled" });
    }

    await seedMember({ id: "nl-r-1", email: "retry1@example.org", verified: true, optIn: 1 });
    await seedMember({ id: "nl-r-2", email: "retry2@example.org", verified: true, optIn: 1 });

    // Confirmed 429 rejection -> status 'failed', retryable under fresh monotonic batch_index.
    const rejectMock = resendHandlers({ batchStatus: 429 });
    server.use(...rejectMock.handlers);
    const liveEnv = testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "200" });
    const rejected = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-retry-429",
      subject: "Retry 429",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      batchSize: 100,
    });
    expect(rejected.ok).toBe(true);
    if (!rejected.ok) return;
    expect(rejected.recipientsFailed).toBe(2);
    expect(rejected.unresolvedDeliveries).toBe(2);
    expect(rejectMock.batches[0]!.idempotencyKey).toBe("newsletter/camp-retry-429/batch-0");

    // Dry run against a live/paused campaign must force read-only (BUG_0005).
    const readOnlyPreview = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-retry-429",
      subject: "Retry 429",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: true,
      persist: true,
    });
    expect(readOnlyPreview.ok).toBe(true);
    if (readOnlyPreview.ok) expect(readOnlyPreview.persist).toBe(false);
    const failedRowsStillPresent = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM newsletter_deliveries WHERE campaign_id = 'camp-retry-429' AND status = 'failed'",
    ).first<{ n: number }>();
    expect(failedRowsStillPresent?.n).toBe(2);

    const okMock = resendHandlers({ batchStatus: 200 });
    server.use(...okMock.handlers);
    const second = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-retry-429",
      subject: "Retry 429",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      batchSize: 100,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.recipientsSent).toBe(2);
    expect(second.unresolvedDeliveries).toBe(0);
    expect(okMock.batches[0]!.idempotencyKey).toBe("newsletter/camp-retry-429/batch-1");

    // Ambiguous 500 timeout -> status 'ambiguous', campaign paused, retry refuses duplicate.
    const ambMock = resendHandlers({ batchStatus: 500 });
    server.use(...ambMock.handlers);
    const ambFirst = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-amb-500",
      subject: "Amb 500",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      batchSize: 100,
    });
    expect(ambFirst.ok).toBe(true);
    if (!ambFirst.ok) return;
    expect(ambFirst.unresolvedDeliveries).toBe(2);
    const ambCamp = await env.DB.prepare("SELECT status FROM newsletter_campaigns WHERE id = 'camp-amb-500'").first<{ status: string }>();
    expect(ambCamp?.status).toBe("paused");

    const ambRetryMock = resendHandlers({ batchStatus: 200 });
    server.use(...ambRetryMock.handlers);
    const ambRetry = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-amb-500",
      subject: "Amb 500",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      batchSize: 100,
    });
    expect(ambRetry.ok).toBe(true);
    if (ambRetry.ok) {
      expect(ambRetry.recipientsEvaluated).toBe(0);
      expect(ambRetry.recipientsSent).toBe(0);
      expect(ambRetry.unresolvedDeliveries).toBe(2);
    }
    expect(ambRetryMock.batches).toHaveLength(0);
  });

  it("uses durable next_batch_index after deletion, allows re-opt-in after dry_run_skipped, and drops deleted members safely", async () => {
    const m1 = await seedMember({ id: "nl-del-1", email: "del1@example.org", verified: true, optIn: 1 });
    const m2 = await seedMember({ id: "nl-del-2", email: "del2@example.org", verified: true, optIn: 1 });
    await seedMember({ id: "nl-del-3", email: "del3@example.org", verified: true, optIn: 1 });

    // BUG_0006: preview records 'dry_run_skipped' without blocking verified re-opt-in on live send.
    await env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', '2026-12-01T00:00:00.000Z')")
      .bind(m1.hash)
      .run();
    const preview = await runNewsletterCampaignBatch(env.DB, testEnv(), {
      campaignId: "camp-reopt-after-dry",
      subject: "Reopt Test",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: true,
      persist: true,
      allowlistEmailSha256: [m1.hash],
    });
    expect(preview.ok).toBe(true);
    if (preview.ok) expect(preview.recipientsSkippedSuppressed).toBe(1);
    const skipRow = await env.DB.prepare("SELECT status FROM newsletter_deliveries WHERE campaign_id = 'camp-reopt-after-dry' AND member_id = ?")
      .bind(m1.id)
      .first<{ status: string }>();
    expect(skipRow?.status).toBe("dry_run_skipped");

    await env.DB.prepare("UPDATE member_preferences SET reopted_in_at = '2026-12-29T00:00:00.000Z' WHERE member_id = ?")
      .bind(m1.id)
      .run();
    const okMock = resendHandlers({ batchStatus: 200 });
    server.use(...okMock.handlers);
    const liveEnv = testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "200" });
    const liveReopt = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-reopt-after-dry",
      subject: "Reopt Test",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      allowlistEmailSha256: [m1.hash],
    });
    expect(liveReopt.ok).toBe(true);
    if (liveReopt.ok) expect(liveReopt.recipientsSent).toBe(1);

    // BUG_0003: deleting sole member of batch 0 must not reuse batch-0 key.
    await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(m1.id).run();
    const afterDelete = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-reopt-after-dry",
      subject: "Reopt Test",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      allowlistEmailSha256: [m2.hash],
    });
    expect(afterDelete.ok).toBe(true);
    if (afterDelete.ok) expect(afterDelete.batchPlan[0]?.idempotencyKey).toBe("newsletter/camp-reopt-after-dry/batch-1");

    // BUG_0007 + BUG_0004: deleting a queued member during batch 0 must not throw FK/dereference error.
    const { http, HttpResponse } = await import("msw");
    const sentTo: string[] = [];
    let callNum = 0;
    const mA = await seedMember({ id: "nl-fk-1", email: "fk1@example.org", verified: true, optIn: 1 });
    const mB = await seedMember({ id: "nl-fk-2", email: "fk2@example.org", verified: true, optIn: 1 });
    const mC = await seedMember({ id: "nl-fk-3", email: "fk3@example.org", verified: true, optIn: 1 });
    await env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'user_opt_out', '2026-12-01T00:00:00.000Z')")
      .bind(mB.hash)
      .run();
    await env.DB.prepare("UPDATE member_preferences SET reopted_in_at = '2026-12-29T00:00:00.000Z' WHERE member_id = ?")
      .bind(mB.id)
      .run();

    server.use(
      http.post("https://api.resend.com/emails/batch", async ({ request }) => {
        callNum += 1;
        const items = (await request.json()) as Array<{ to: string[] }>;
        for (const item of items) sentTo.push(...item.to);
        if (callNum === 1) {
          await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(mB.id).run();
        }
        return HttpResponse.json({ data: items.map((_, i) => ({ id: `em_fk_${callNum}_${i}` })) });
      }),
    );
    const fkRun = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-fk-del",
      subject: "FK Safe",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      maxRecipients: 10,
      batchSize: 1,
      allowlistEmailSha256: [mA.hash, mB.hash, mC.hash],
    });
    expect(fkRun.ok).toBe(true);
    if (fkRun.ok) {
      expect(fkRun.recipientsSent).toBe(2);
      expect(fkRun.recipientsSkippedSuppressed).toBe(1);
    }
    expect(sentTo).toEqual([mA.email, mC.email]);
  });

  it("returns original cursor on multi-batch halt and re-checks suppressions before subsequent batches", async () => {
    const m1 = await seedMember({ id: "nl-mb-1", email: "mb1@example.org", verified: true, optIn: 1 });
    const m2 = await seedMember({ id: "nl-mb-2", email: "mb2@example.org", verified: true, optIn: 1 });
    await seedMember({ id: "nl-mb-3", email: "mb3@example.org", verified: true, optIn: 1 });

    // Multi-batch halt: batch 0 fails on a full page -> nextCursor must stay null (input cursor).
    const failFirst = resendHandlers({ batchStatus: 500 });
    server.use(...failFirst.handlers);
    const liveEnv = testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "200" });
    const haltedRes = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-halt-cursor",
      subject: "Halt Cursor",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      maxRecipients: 3,
      batchSize: 1,
    });
    expect(haltedRes.ok).toBe(true);
    if (!haltedRes.ok) return;
    expect(haltedRes.recipientsFailed).toBe(1);
    expect(haltedRes.nextCursor).toBeNull();

    // Multi-batch mid-run unsubscribe: m2 unsubscribes while batch 0 is in flight.
    const { http, HttpResponse } = await import("msw");
    const sentTo: string[] = [];
    let callNum = 0;
    server.use(
      http.post("https://api.resend.com/emails/batch", async ({ request }) => {
        callNum += 1;
        const items = (await request.json()) as Array<{ to: string[] }>;
        for (const item of items) sentTo.push(...item.to);
        if (callNum === 1) {
          await env.DB.batch([
            env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'one_click_unsubscribe', ?)").bind(m2.hash, new Date().toISOString()),
            env.DB.prepare("UPDATE member_preferences SET newsletter_opt_in = 0 WHERE member_id = ?").bind(m2.id),
          ]);
        }
        return HttpResponse.json({ data: items.map((_, i) => ({ id: `em_mb_${callNum}_${i}` })) });
      }),
    );

    const midRun = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-midrun-unsub",
      subject: "Mid-run Unsub",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      maxRecipients: 10,
      batchSize: 1,
    });
    expect(midRun.ok).toBe(true);
    if (!midRun.ok) return;
    expect(sentTo).toContain(m1.email);
    expect(sentTo).not.toContain(m2.email);
    expect(midRun.recipientsSent).toBe(2);
    expect(midRun.recipientsSkippedSuppressed).toBe(1);
  });

  it("enforces UTC daily_cap_reached and monthly_cap_reached with HTTP 429 and zero Resend calls when exhausted", async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    await seedMember({ id: "nl-cap-1", email: "cap1@example.org", verified: true, optIn: 1 });
    await seedMember({ id: "nl-cap-2", email: "cap2@example.org", verified: true, optIn: 1 });

    const nowIso = new Date().toISOString();
    const dayKey = `day:${nowIso.slice(0, 10)}`;
    const monthKey = `month:${nowIso.slice(0, 7)}`;

    // Daily cap exhausted (used_count = 1 >= cap = 1) -> HTTP 429, zero Resend calls.
    await env.DB.prepare("INSERT INTO newsletter_send_quota (period_key, used_count, updated_at) VALUES (?, 1, ?)")
      .bind(dayKey, nowIso)
      .run();
    const dailyRes = await handleSend(
      new Request(`${ORIGIN}/api/newsletter/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ADMIN_SECRET}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...basePayload, campaign_id: "camp-daily-cap", dry_run: false, max_recipients: 10 }),
      }),
      testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "1", NEWSLETTER_MONTHLY_SEND_CAP: "500" }),
    );
    expect(dailyRes.status).toBe(429);
    expect(await dailyRes.json()).toEqual({ error: "daily_cap_reached" });
    expect(resend.batches).toHaveLength(0);

    // Monthly cap exhausted (used_count = 1 >= cap = 1) -> HTTP 429, zero Resend calls.
    await env.DB.prepare(
      "INSERT INTO newsletter_send_quota (period_key, used_count, updated_at) VALUES (?, 1, ?) ON CONFLICT(period_key) DO UPDATE SET used_count = 1, updated_at = excluded.updated_at",
    )
      .bind(monthKey, nowIso)
      .run();
    const monthlyRes = await handleSend(
      new Request(`${ORIGIN}/api/newsletter/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ADMIN_SECRET}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...basePayload, campaign_id: "camp-monthly-cap", dry_run: false, max_recipients: 10 }),
      }),
      testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "50", NEWSLETTER_MONTHLY_SEND_CAP: "1" }),
    );
    expect(monthlyRes.status).toBe(429);
    expect(await monthlyRes.json()).toEqual({ error: "monthly_cap_reached" });
    expect(resend.batches).toHaveLength(0);

    // Malformed explicit cap fails closed to 0 -> HTTP 429.
    const badCapRes = await handleSend(
      new Request(`${ORIGIN}/api/newsletter/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ADMIN_SECRET}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...basePayload, campaign_id: "camp-bad-cap", dry_run: false, max_recipients: 10 }),
      }),
      testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_MONTHLY_SEND_CAP: "not-a-number" }),
    );
    expect(badCapRes.status).toBe(429);
    expect(await badCapRes.json()).toEqual({ error: "monthly_cap_reached" });
    expect(resend.batches).toHaveLength(0);
  });

  it("assigns distinct dry-run preview keys across pages, resolves opted-out failed rows, and refreshes email_sha256 on claim", async () => {
    const m1 = await seedMember({ id: "nl-p-1", email: "prev1@example.org", verified: true, optIn: 1 });
    const m2 = await seedMember({ id: "nl-p-2", email: "prev2@example.org", verified: true, optIn: 1 });
    const liveEnv = testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "200" });

    // Distinct preview batch keys across paginated dry runs.
    const p1 = await runNewsletterCampaignBatch(env.DB, testEnv(), {
      campaignId: "camp-preview-pages",
      subject: "Preview Pages",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: true,
      persist: true,
      maxRecipients: 1,
      batchSize: 1,
    });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;
    expect(p1.batchPlan[0]?.idempotencyKey).toBe("newsletter/camp-preview-pages/dry-run-batch-0");
    const p2 = await runNewsletterCampaignBatch(env.DB, testEnv(), {
      campaignId: "camp-preview-pages",
      subject: "Preview Pages",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: true,
      persist: true,
      maxRecipients: 1,
      batchSize: 1,
      cursor: p1.nextCursor,
    });
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;
    expect(p2.batchPlan[0]?.idempotencyKey).toBe("newsletter/camp-preview-pages/dry-run-batch-1");

    // Opt-out after confirmed 429 rejection resolves failed row to skipped_suppressed so campaign finishes 'sent'.
    const fail429 = resendHandlers({ batchStatus: 429 });
    server.use(...fail429.handlers);
    await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-optout-after-429",
      subject: "Optout 429",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      allowlistEmailSha256: [m1.hash, m2.hash],
    });
    await env.DB.prepare("UPDATE member_preferences SET newsletter_opt_in = 0 WHERE member_id = ?").bind(m1.id).run();
    const okMock = resendHandlers({ batchStatus: 200 });
    server.use(...okMock.handlers);
    const retryDone = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-optout-after-429",
      subject: "Optout 429",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      allowlistEmailSha256: [m1.hash, m2.hash],
    });
    expect(retryDone.ok).toBe(true);
    if (retryDone.ok) expect(retryDone.unresolvedDeliveries).toBe(0);
    const campRow = await env.DB.prepare("SELECT status FROM newsletter_campaigns WHERE id = 'camp-optout-after-429'").first<{ status: string }>();
    expect(campRow?.status).toBe("sent");
    const optedOutRow = await env.DB.prepare("SELECT status FROM newsletter_deliveries WHERE campaign_id = 'camp-optout-after-429' AND member_id = ?").bind(m1.id).first<{ status: string }>();
    expect(optedOutRow?.status).toBe("skipped_suppressed");

    // Address change after dry_run_skipped refreshes email_sha256 on live claim.
    const mSwap = await seedMember({ id: "nl-swap-1", email: "oldswap@example.org", verified: true, optIn: 1 });
    await env.DB.prepare("INSERT INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, 'resend_bounced', '2026-12-01T00:00:00.000Z')")
      .bind(mSwap.hash)
      .run();
    await runNewsletterCampaignBatch(env.DB, testEnv(), {
      campaignId: "camp-swap-hash",
      subject: "Swap Hash",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: true,
      persist: true,
      allowlistEmailSha256: [mSwap.hash],
    });
    const newEmail = "newswap@example.org";
    const newHash = await sha256Hex(normalizeEmail(newEmail));
    await env.DB.prepare("UPDATE community_members SET email = ?, email_normalized = ? WHERE id = ?")
      .bind(newEmail, newEmail, mSwap.id)
      .run();
    const swapOk = resendHandlers({ batchStatus: 200 });
    server.use(...swapOk.handlers);
    const swapSend = await runNewsletterCampaignBatch(env.DB, liveEnv, {
      campaignId: "camp-swap-hash",
      subject: "Swap Hash",
      text: "Body",
      html: "<p>Body</p>",
      dryRun: false,
      persist: true,
      allowlistEmailSha256: [newHash],
    });
    expect(swapSend.ok).toBe(true);
    if (swapSend.ok) expect(swapSend.recipientsSent).toBe(1);
    const swapDeliv = await env.DB.prepare("SELECT email_sha256, status FROM newsletter_deliveries WHERE campaign_id = 'camp-swap-hash' AND member_id = ?")
      .bind(mSwap.id)
      .first<{ email_sha256: string; status: string }>();
    expect(swapDeliv).toEqual({ email_sha256: newHash, status: "sent" });
  });

  it("clamps default batchSize to daily cap, keeps spent quota on member deletion, and refunds only confirmed rejections", async () => {
    const q1 = await seedMember({ id: "nl-q-1", email: "q1@example.org", verified: true, optIn: 1 });
    await seedMember({ id: "nl-q-2", email: "q2@example.org", verified: true, optIn: 1 });
    await seedMember({ id: "nl-q-3", email: "q3@example.org", verified: true, optIn: 1 });
    await seedMember({ id: "nl-q-4", email: "q4@example.org", verified: true, optIn: 1 });

    // Default batchSize (100) clamps to dailyCap (3) and reports haltedReason + nextCursor.
    const okQ = resendHandlers({ batchStatus: 200 });
    server.use(...okQ.handlers);
    const cappedRun = await runNewsletterCampaignBatch(
      env.DB,
      testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "3", NEWSLETTER_MONTHLY_SEND_CAP: "10" }),
      {
        campaignId: "camp-quota-clamp",
        subject: "Clamp",
        text: "Body",
        html: "<p>Body</p>",
        dryRun: false,
        persist: true,
        maxRecipients: 100,
        batchSize: 100,
      },
    );
    expect(cappedRun.ok).toBe(true);
    if (cappedRun.ok) {
      expect(cappedRun.recipientsSent).toBe(3);
      expect(cappedRun.haltedReason).toBe("daily_cap_reached");
      expect(cappedRun.nextCursor).toBe("nl-q-3");
    }

    // Deleting a sent member must NOT restore spent daily/monthly quota.
    await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(q1.id).run();
    const blockedAfterDel = await runNewsletterCampaignBatch(
      env.DB,
      testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "3", NEWSLETTER_MONTHLY_SEND_CAP: "10" }),
      {
        campaignId: "camp-quota-clamp",
        subject: "Clamp",
        text: "Body",
        html: "<p>Body</p>",
        dryRun: false,
        persist: true,
        maxRecipients: 100,
        batchSize: 100,
      },
    );
    expect(blockedAfterDel).toEqual({ ok: false, error: "daily_cap_reached" });

    // Confirmed 429 refunds reserved quota; ambiguous 500 keeps quota consumed.
    const rejMock = resendHandlers({ batchStatus: 429 });
    server.use(...rejMock.handlers);
    const qRej = await runNewsletterCampaignBatch(
      env.DB,
      testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "4", NEWSLETTER_MONTHLY_SEND_CAP: "10" }),
      {
        campaignId: "camp-quota-refund",
        subject: "Refund",
        text: "Body",
        html: "<p>Body</p>",
        dryRun: false,
        persist: true,
      },
    );
    expect(qRej.ok).toBe(true);
    const quotaAfter429 = await env.DB.prepare("SELECT used_count FROM newsletter_send_quota WHERE period_key LIKE 'month:%'").first<{ used_count: number }>();
    expect(quotaAfter429?.used_count).toBe(3);

    const ambMockQ = resendHandlers({ batchStatus: 500 });
    server.use(...ambMockQ.handlers);
    const qAmb = await runNewsletterCampaignBatch(
      env.DB,
      testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "4", NEWSLETTER_MONTHLY_SEND_CAP: "10" }),
      {
        campaignId: "camp-quota-refund",
        subject: "Refund",
        text: "Body",
        html: "<p>Body</p>",
        dryRun: false,
        persist: true,
      },
    );
    expect(qAmb.ok).toBe(true);
    const quotaAfter500 = await env.DB.prepare("SELECT used_count FROM newsletter_send_quota WHERE period_key LIKE 'month:%'").first<{ used_count: number }>();
    expect(quotaAfter500?.used_count).toBe(4);

    // HTTP 409 (idempotency conflict) must stay 'ambiguous' and keep quota consumed.
    await seedMember({ id: "nl-q-409", email: "q409@example.org", verified: true, optIn: 1 });
    const conflictMock = resendHandlers({ batchStatus: 409 });
    server.use(...conflictMock.handlers);
    const qConflict = await runNewsletterCampaignBatch(
      env.DB,
      testEnv({ NEWSLETTER_LIVE_SEND_ENABLED: "1", NEWSLETTER_DAILY_SEND_CAP: "5", NEWSLETTER_MONTHLY_SEND_CAP: "10" }),
      {
        campaignId: "camp-quota-conflict-409",
        subject: "Conflict 409",
        text: "Body",
        html: "<p>Body</p>",
        dryRun: false,
        persist: true,
      },
    );
    expect(qConflict.ok).toBe(true);
    const conflictRow = await env.DB.prepare("SELECT status FROM newsletter_deliveries WHERE campaign_id = 'camp-quota-conflict-409'").first<{ status: string }>();
    expect(conflictRow?.status).toBe("ambiguous");
    const quotaAfter409 = await env.DB.prepare("SELECT used_count FROM newsletter_send_quota WHERE period_key LIKE 'month:%'").first<{ used_count: number }>();
    expect(quotaAfter409?.used_count).toBe(5);
  });
});
