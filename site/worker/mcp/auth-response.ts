// Shared OAuth 2.1 Bearer parsing, Vary deduplication, and RFC 9728 challenge
// response builders for /mcp, /mcp/<keeper>, and A2A /mcp/message:send.
import { buildWwwAuthenticateHeader } from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";

export type BearerParseResult =
  | { status: "missing" }
  | { status: "malformed" }
  | { status: "ok"; token: string };

export function extractBearerToken(authHeader: string | null): BearerParseResult {
  if (authHeader === null) return { status: "missing" };
  const trimmed = authHeader.trim();
  if (!/^Bearer\s+/i.test(trimmed)) return { status: "malformed" };
  const token = trimmed.replace(/^Bearer\s+/i, "").trim();
  if (!token || /\s/.test(token)) return { status: "malformed" };
  return { status: "ok", token };
}

export function appendVaryToken(headers: Headers, token: string): void {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", token);
    return;
  }
  const parts = existing
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.some((part) => part.toLowerCase() === token.toLowerCase())) return;
  parts.push(token);
  headers.set("Vary", parts.join(", "));
}

export interface AuthChallengeOptions {
  status: 401 | 403;
  prmUrl: string;
  origin: string;
  error?: "invalid_token" | "insufficient_scope";
  errorDescription?: string;
  scope?: string;
  extraHeaders?: HeadersInit;
}

export function buildMcpAuthChallengeResponse(opts: AuthChallengeOptions): Response {
  const loginUrl = `${opts.origin}/login/?mode=signup&next=%2Fconnect%2F`;
  const connectUrl = `${opts.origin}/connect/`;
  const errorDescription =
    opts.errorDescription ??
    "A free Colorado Startups account is required to connect an AI application. Sign in or create an account via OAuth 2.1.";

  const headers = new Headers(opts.extraHeaders);
  headers.set(
    "WWW-Authenticate",
    buildWwwAuthenticateHeader({
      resourceMetadataUrl: opts.prmUrl,
      ...(opts.error ? { error: opts.error } : {}),
      ...(opts.error && opts.errorDescription ? { errorDescription: opts.errorDescription } : {}),
      ...(opts.scope ? { scope: opts.scope } : {}),
    }),
  );
  if (!headers.has("Access-Control-Allow-Origin")) {
    headers.set("Access-Control-Allow-Origin", "*");
  }
  if (!headers.has("Access-Control-Expose-Headers")) {
    headers.set("Access-Control-Expose-Headers", "WWW-Authenticate");
  }
  headers.set("Cache-Control", "no-store");
  appendVaryToken(headers, "Authorization");

  return Response.json(
    {
      error: opts.error ?? "unauthorized",
      error_description: errorDescription,
      login_url: loginUrl,
      connect_url: connectUrl,
    },
    { status: opts.status, headers },
  );
}
