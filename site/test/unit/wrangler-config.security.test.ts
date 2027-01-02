import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseJsonc } from "../jsonc.mjs";

const cfg = parseJsonc(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8")) as Record<string, any>;
const staging = cfg.env?.staging ?? {};

describe("wrangler.jsonc", () => {
  it("runs the Worker only for /api/*, the MCP paths, /download/, /calendar.ics, /data/events.json, /.well-known/jwks.json, OAuth discovery, the server card alias, and MP4 byte-range paths", () => {
    expect(cfg.assets.run_worker_first).toEqual([
      "/api/*",
      "/mcp",
      "/mcp/*",
      "/download",
      "/download/",
      "/calendar.ics",
      "/data/events.json",
      "/.well-known/jwks.json",
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/*",
      "/.well-known/oauth-authorization-server",
      "/.well-known/mcp/server-card.json",
      "/_astro/*.mp4",
      "/art/brand/*.mp4",
    ]);
  });

  it("minifies the Worker, which keeps its gzipped bundle under the 150 KB goal", () => {
    expect(cfg.minify).toBe(true);
  });

  it("enables webcrypto_modern_algorithms for native ML-KEM-768 and ML-DSA-65", () => {
    expect(cfg.compatibility_flags).toContain("webcrypto_modern_algorithms");
  });

  it("keeps production off workers.dev and preview URLs", () => {
    expect(cfg.workers_dev).toBe(false);
    expect(cfg.preview_urls).toBe(false);
  });

  it("declares every binding in both production and staging", () => {
    for (const env of [cfg, staging]) {
      expect(env.ai?.binding).toBe("AI");
      expect(env.ai_search?.[0]?.binding).toBe("RESOURCUS_SEARCH");
      expect(env.d1_databases?.[0]?.binding).toBe("DB");
      expect(env.ratelimits?.map((r: { name: string }) => r.name).sort()).toEqual([
        "ASK_RATE_LIMIT",
        "AUTH_RATE_LIMIT",
        "DOWNLOAD_RATE_LIMIT",
        "EVENT_RATE_LIMIT",
        "FORM_RATE_LIMIT",
        "MCP_RATE_LIMIT",
      ]);
      expect(env.send_email?.[0]?.name).toBe("FORM_EMAIL");
      expect(env.r2_buckets?.[0]).toEqual({ binding: "DOWNLOADS", bucket_name: "cs-downloads" });
    }
  });

  it("gives staging its own database and search instance", () => {
    expect(staging.d1_databases[0].database_name).not.toBe(cfg.d1_databases[0].database_name);
    expect(staging.ai_search[0].instance_name).not.toBe(cfg.ai_search[0].instance_name);
  });

  it("never inlines a secret", () => {
    const text = JSON.stringify(cfg);
    for (const name of [
      "TURNSTILE_SECRET_KEY",
      "RESEND_API_KEY",
      "RESEND_AUDIENCE_ID",
      "SLACK_INVITE_URL",
      "SLACK_BOT_TOKEN",
      "SLACK_SIGNING_SECRET",
      "POSTHOG_PROJECT_TOKEN",
      "ANON_ID_SALT",
      "STRIPE_API_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "STRIPE_TEST_API_KEY",
      "STRIPE_TEST_WEBHOOK_SECRET",
      "DOWNLOAD_LINK_SECRET",
      "PASSWORD_PEPPER",
      "OAUTH_STATE_SECRET",
      "PQ_KEM_PRIVATE_SEED_V1",
      "PQ_KEM_PRIVATE_SEED_V2",
      "PQ_KEM_ACTIVE_KID",
      "HUGGINGFACE_CLIENT_ID",
      "HUGGINGFACE_CLIENT_SECRET",
      "APPLE_CLIENT_ID",
      "APPLE_TEAM_ID",
      "APPLE_KEY_ID",
      "APPLE_PRIVATE_KEY",
      "GITHUB_OAUTH_CLIENT_ID",
      "GITHUB_OAUTH_CLIENT_SECRET",
      "CLAUDE_CLIENT_ID",
      "CLAUDE_CLIENT_SECRET",
      "OPENAI_CLIENT_ID",
      "OPENAI_CLIENT_SECRET",
      "GOOGLE_OAUTH_CLIENT_ID",
      "GOOGLE_OAUTH_CLIENT_SECRET",
      "MICROSOFT_OAUTH_CLIENT_ID",
      "MICROSOFT_OAUTH_CLIENT_SECRET",
      "CIVITAI_CLIENT_ID",
      "CIVITAI_CLIENT_SECRET",
      "DISCORD_CLIENT_ID",
      "DISCORD_CLIENT_SECRET",
      "GITLAB_CLIENT_ID",
      "GITLAB_CLIENT_SECRET",
      "KAGGLE_CLIENT_ID",
      "KAGGLE_CLIENT_SECRET",
      "LINKEDIN_OAUTH_CLIENT_ID",
      "LINKEDIN_OAUTH_CLIENT_SECRET",
      "SLACK_OAUTH_CLIENT_ID",
      "SLACK_OAUTH_CLIENT_SECRET",
      "ORCID_CLIENT_ID",
      "ORCID_CLIENT_SECRET",
    ]) {
      expect(text).not.toContain(`"${name}"`);
    }
  });
});
