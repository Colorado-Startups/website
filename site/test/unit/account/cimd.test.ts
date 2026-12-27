import {
  fetchCimdClientMetadata,
  isCimdClientId,
  isSafePublicHttpsUrl,
  MAX_CIMD_BODY_BYTES,
  resourceMatches,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { describe, expect, it } from "vitest";

import { sanitizeReturnPath } from "../../../src/lib/auth/return-path";

describe("CIMD SSRF validation", () => {
  it("accepts valid public HTTPS CIMD URLs with non-root paths", () => {
    expect(isCimdClientId("https://demo-mcp.example/oauth/client-metadata.json")).toBe(true);
    expect(isCimdClientId("https://app.coloradobuilder.dev/cimd.json")).toBe(true);
    expect(isSafePublicHttpsUrl("https://demo-mcp.example/")).not.toBeNull();
  });

  it("rejects insecure, private, IP-literal, non-443, root, and traversal URLs", () => {
    const blocked = [
      "http://demo-mcp.example/oauth/client-metadata.json",
      "https://localhost/oauth/client-metadata.json",
      "https://sub.localhost/client.json",
      "https://service.local/client.json",
      "https://api.internal/client.json",
      "https://metadata.google.internal/computeMetadata/v1/",
      "https://router.home.arpa/client.json",
      "https://box.localdomain/client.json",
      "https://127.0.0.1/client.json",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.1/client.json",
      "https://192.168.1.1/client.json",
      "https://[::1]/client.json",
      "https://[fc00::1]/client.json",
      "https://2130706433/client.json",
      "https://0x7f000001/client.json",
      "https://0177.0.0.1/client.json",
      "https://demo-mcp.example:8443/client.json",
      "https://user:pass@demo-mcp.example/client.json",
      "https://demo-mcp.example/client.json#frag",
      "https://demo-mcp.example/",
      "https://demo-mcp.example",
      "https://demo-mcp.example/../admin.json",
      "https://demo-mcp.example/a\\..\\b",
      "https://demo-mcp.example/./client.json",
      "https://demo-mcp.example/%2e%2e/admin.json",
      "https://demo-mcp.example./client.json",
      "https://intranet/client.json",
    ];
    for (const url of blocked) {
      expect(isCimdClientId(url), url).toBe(false);
    }
  });

  it("fetches valid metadata and rejects redirects, non-JSON, oversized bodies, and client_id mismatch", async () => {
    const clientId = "https://demo-mcp.example/oauth/client-metadata.json";
    const okRes = await fetchCimdClientMetadata(clientId, {
      fetchFn: async (input, init) => {
        expect(String(input)).toBe(clientId);
        expect(init?.redirect).toBe("manual");
        expect(init?.credentials).toBe("omit");
        return new Response(
          JSON.stringify({
            client_id: clientId,
            client_name: "Demo MCP App",
            client_uri: "https://demo-mcp.example",
            redirect_uris: ["http://127.0.0.1:43123/callback"],
            token_endpoint_auth_method: "none",
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            scope: "mcp:read mcp:tools",
          }),
          { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } },
        );
      },
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.metadata.clientName).toBe("Demo MCP App");
      expect(okRes.metadata.clientHost).toBe("demo-mcp.example");
      expect(okRes.metadata.allowedScopes).toEqual(["mcp:read", "mcp:tools"]);
    }

    // 3xx redirect must fail without following.
    const redir = await fetchCimdClientMetadata(clientId, {
      fetchFn: async () =>
        new Response(null, { status: 302, headers: { Location: "https://evil.example/meta.json" } }),
    });
    expect(redir).toEqual({ ok: false, code: "cimd_fetch_failed" });

    // Non-JSON content type rejected.
    const html = await fetchCimdClientMetadata(clientId, {
      fetchFn: async () =>
        new Response("{}", { status: 200, headers: { "Content-Type": "text/html" } }),
    });
    expect(html).toEqual({ ok: false, code: "invalid_client_metadata" });

    // Oversized response rejected.
    const big = await fetchCimdClientMetadata(clientId, {
      fetchFn: async () =>
        new Response("x".repeat(MAX_CIMD_BODY_BYTES + 100), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });
    expect(big).toEqual({ ok: false, code: "invalid_client_metadata" });

    // Mismatched client_id rejected.
    const mismatch = await fetchCimdClientMetadata(clientId, {
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            client_id: "https://other.example/meta.json",
            redirect_uris: ["http://127.0.0.1/cb"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    expect(mismatch).toEqual({ ok: false, code: "invalid_client_metadata" });
  });
});

describe("resourceMatches", () => {
  it("matches exact URLs and allows root /mcp grants to cover keeper paths on same origin", () => {
    expect(resourceMatches("https://coloradostartups.org/mcp", "https://coloradostartups.org/mcp")).toBe(true);
    expect(
      resourceMatches("https://coloradostartups.org/mcp", "https://coloradostartups.org/mcp/leaderbeard"),
    ).toBe(true);
    expect(
      resourceMatches(
        "https://coloradostartups.org/mcp/leaderbeard",
        "https://coloradostartups.org/mcp/resourzeus",
      ),
    ).toBe(false);
    expect(resourceMatches("https://coloradostartups.org/mcp", "https://evil.example/mcp")).toBe(false);
    expect(
      resourceMatches("https://coloradostartups.org/mcp?x=1", "https://coloradostartups.org/mcp/leaderbeard"),
    ).toBe(false);
    expect(
      resourceMatches("https://coloradostartups.org/mcp", "https://coloradostartups.org/mcp/leaderbeard#frag"),
    ).toBe(false);
  });
});

describe("sanitizeReturnPath for /oauth/authorize/", () => {
  it("allows /oauth/authorize/ query strings up to 2048 chars while keeping 512 cap elsewhere", () => {
    const longAuthz = `/oauth/authorize/?response_type=code&client_id=${encodeURIComponent(
      "https://demo-mcp.example/oauth/client-metadata.json",
    )}&state=${"a".repeat(600)}`;
    expect(longAuthz.length).toBeGreaterThan(512);
    expect(longAuthz.length).toBeLessThan(2048);
    expect(sanitizeReturnPath(longAuthz)).toBe(longAuthz);

    const tooLong = `/oauth/authorize/?state=${"a".repeat(2100)}`;
    expect(sanitizeReturnPath(tooLong)).toBeNull();

    const longAccount = `/account/?x=${"a".repeat(600)}`;
    expect(sanitizeReturnPath(longAccount)).toBeNull();

    expect(sanitizeReturnPath("https://evil.example/oauth/authorize/")).toBeNull();
    expect(sanitizeReturnPath("//evil.example/oauth/authorize/")).toBeNull();
  });
});
