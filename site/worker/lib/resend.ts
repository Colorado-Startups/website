// Resend REST API client for the site Worker. Zero dependencies: uses native
// fetch with AbortSignal.timeout. Logs only HTTP statuses or error names so
// API keys, recipient addresses, rotating Slack invite URLs and response bodies
// never reach logs.

import { SITE_ORIGIN } from "./config";

export const RESEND_API = "https://api.resend.com";
export const RESEND_TIMEOUT_MS = 8000;
export const RESEND_USER_AGENT = "coloradostartups-site/1.0";
export const RESEND_DEFAULT_FROM = "Colorado Startups <forms@email.coloradostartups.org>";
export const RESEND_REPLY_TO = "info@coloradostartups.org";

export type ResendOutcome = "ok" | "invalid" | "unavailable" | "delivery";

// Maps a Resend HTTP status to what the visitor sees. 400 and 422 mean Resend
// rejected the payload or address. 401, 403 and 404 are configuration problems
// (API key, unverified domain or missing audience id) that a retry cannot fix.
// Everything else (409, 429, 5xx) is worth retrying later.
export function resendStatusOutcome(status: number): ResendOutcome {
  if (status >= 200 && status < 300) return "ok";
  if (status === 400 || status === 422) return "invalid";
  if (status === 401 || status === 403 || status === 404) return "unavailable";
  return "delivery";
}

// Checks that SLACK_INVITE_URL is a valid https:// Slack URL with a non-empty
// path and no whitespace or control characters.
export function isSafeSlackInviteUrl(raw: string | undefined): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\u0000-\u001f\u007f]/.test(trimmed)) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (host !== "slack.com" && !host.endsWith(".slack.com")) return false;
  return parsed.pathname.length > 1;
}

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function resendHeaders(apiKey: string): HeadersInit {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": RESEND_USER_AGENT,
  };
}

export interface ResendContactInput {
  email: string;
  firstName?: string;
  lastName?: string;
}

/**
 * Adds a contact to Resend Global Contacts and assigns it to the segment given
 * by audienceId (RESEND_AUDIENCE_ID holds the Resend Segment ID, formerly
 * Audience ID) with single opt-in (unsubscribed: false). Omits first_name and
 * last_name when not provided so an email-only sign-up never overwrites an
 * existing contact's name.
 */
export async function addResendContact(
  apiKey: string,
  audienceId: string,
  contact: ResendContactInput,
): Promise<ResendOutcome> {
  const body: Record<string, string | boolean | { id: string }[]> = {
    email: contact.email,
    unsubscribed: false,
    segments: [{ id: audienceId }],
  };
  if (contact.firstName) body.first_name = contact.firstName;
  if (contact.lastName) body.last_name = contact.lastName;

  try {
    const res = await fetch(`${RESEND_API}/contacts`, {
      method: "POST",
      headers: resendHeaders(apiKey),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const outcome = resendStatusOutcome(res.status);
    // Status only: Resend error bodies can echo the email address.
    if (outcome !== "ok") console.error(`resend contacts failed: HTTP ${res.status}`);
    return outcome;
  } catch (err) {
    console.error("resend contacts unreachable:", err instanceof Error ? err.name : "error");
    return "delivery";
  }
}

export interface ResendEmailInput {
  from?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}

/** Sends one transactional email via Resend. */
export async function sendResendEmail(apiKey: string, payload: ResendEmailInput): Promise<ResendOutcome> {
  try {
    const res = await fetch(`${RESEND_API}/emails`, {
      method: "POST",
      headers: resendHeaders(apiKey),
      body: JSON.stringify({
        from: payload.from || RESEND_DEFAULT_FROM,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        reply_to: payload.replyTo || RESEND_REPLY_TO,
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const outcome = resendStatusOutcome(res.status);
    // Status only: never log recipient email, invite URL or response body.
    if (outcome !== "ok") console.error(`resend emails failed: HTTP ${res.status}`);
    return outcome;
  } catch (err) {
    console.error("resend emails unreachable:", err instanceof Error ? err.name : "error");
    return "delivery";
  }
}

/** Builds the plain-text and escaped HTML email carrying the rotating Slack invite link. */
export function buildSlackInviteEmail(
  firstName: string,
  inviteUrl: string,
): { subject: string; text: string; html: string } {
  const safeName = firstName.trim() || "there";
  const cocUrl = `${SITE_ORIGIN}/code-of-conduct/`;
  const subject = "Your Colorado Startups Slack invite";
  const text = [
    `Hi ${safeName},`,
    "",
    "Welcome to Colorado Startups. You agreed to our Code of Conduct, Terms of Use and Privacy Policy.",
    "",
    "Use this invite link to join the Slack workspace:",
    inviteUrl,
    "",
    "This invite link rotates periodically. If it has expired, request a fresh link at:",
    `${SITE_ORIGIN}/join/slack/`,
    "",
    `Code of Conduct: ${cocUrl}`,
    `Questions or help: ${RESEND_REPLY_TO}`,
  ].join("\n");

  const htmlName = escapeHtml(safeName);
  const htmlInvite = escapeHtml(inviteUrl);
  const htmlCoc = escapeHtml(cocUrl);
  const htmlJoin = escapeHtml(`${SITE_ORIGIN}/join/slack/`);
  const htmlReply = escapeHtml(RESEND_REPLY_TO);
  const html = [
    `<p>Hi ${htmlName},</p>`,
    `<p>Welcome to Colorado Startups. You agreed to our Code of Conduct, Terms of Use and Privacy Policy.</p>`,
    `<p><a href="${htmlInvite}">Join the Colorado Startups Slack</a></p>`,
    `<p>If the button does not open, paste this link into your browser:<br>${htmlInvite}</p>`,
    `<p>This invite link rotates periodically. If it has expired, request a fresh link at <a href="${htmlJoin}">${htmlJoin}</a>.</p>`,
    `<p>Read the <a href="${htmlCoc}">Code of Conduct</a>. Questions or help: <a href="mailto:${htmlReply}">${htmlReply}</a>.</p>`,
  ].join("\n");

  return { subject, text, html };
}
