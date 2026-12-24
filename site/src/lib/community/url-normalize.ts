// Browser- and Worker-safe text-only URL normalizers (zero zod imports).
// Shared by join-community.client.ts and join-schema.ts so client and server
// apply identical scheme insertion, hostname checks, and 300-char caps.
// Nothing fetches, unfurls, or previews user-supplied URLs.

export const COMMUNITY_URL_MAX = 300;

const HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

/**
 * Text-only normalizer for LinkedIn profile links.
 * Accepts linkedin.com or subdomains with a non-empty path, prepending
 * https:// when omitted, rejecting whitespace and non-default ports, and
 * enforcing COMMUNITY_URL_MAX after normalization.
 */
export function normalizeLinkedInUrl(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned || /\s/.test(cleaned)) return null;
  const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.port) return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) return null;
  if (parsed.pathname.length <= 1) return null;
  const normalized = parsed.toString();
  return normalized.length <= COMMUNITY_URL_MAX ? normalized : null;
}

/**
 * Text-only normalizer for company websites.
 * Accepts http/https URLs (or bare domains, prepending https://) with a valid
 * dotted hostname, no whitespace, no non-default ports, and no embedded
 * credentials, enforcing COMMUNITY_URL_MAX after normalization.
 */
export function normalizeWebsiteUrl(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned || /\s/.test(cleaned)) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(cleaned) ? cleaned : `https://${cleaned}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.port) return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname || !HOSTNAME_RE.test(parsed.hostname)) return null;
  const normalized = parsed.toString();
  return normalized.length <= COMMUNITY_URL_MAX ? normalized : null;
}
