import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { AiSearchRetriever, idFromChunk, searchFilters, type AiSearchLike } from "../../../worker/resourcus/ai-search";
import {
  capsFromEnv,
  dayPeriodOf,
  FREE_DAILY_NEURON_CEILING,
  FREE_MONTHLY_SEARCH_CEILING,
  parseCap,
  periodFor,
  periodOf,
} from "../../../worker/resourcus/budget";
import {
  estimateGenerationNeurons,
  estimateGuardNeurons,
  estimateNeurons,
} from "../../../worker/resourcus/neurons";
import { isUsableSessionId, sha256Hex } from "../../../worker/resourcus/session";

const chunk = (key: string, score: number, metadata?: Record<string, unknown>) => ({
  score,
  text: `text for ${key}`,
  item: { key, metadata },
});

describe("idFromChunk", () => {
  it("prefers metadata resource_id, else the key without extension", () => {
    expect(idFromChunk(chunk("anything.md", 1, { resource_id: "fx-ore-cart-coworking" }))).toBe("fx-ore-cart-coworking");
    expect(idFromChunk(chunk("resources/launch/fx-ore-cart-coworking.md", 1))).toBe("fx-ore-cart-coworking");
  });

  it("reads L3's corpus keys, cs-resource--<id>--<sha256-16>.md", () => {
    expect(idFromChunk(chunk("cs-resource--fx-ore-cart-coworking--0123456789abcdef.md", 1))).toBe("fx-ore-cart-coworking");
    expect(idFromChunk(chunk("cs-resource--fx-a--0123456789abcdef.md", 1, { resource_id: "fx-b" }))).toBe("fx-b");
  });

  it("rejects ids that are not slugs", () => {
    expect(idFromChunk(chunk("Bad Name.md", 1))).toBeNull();
    expect(idFromChunk(chunk("x.md", 1, { resource_id: "../etc" }))).toBeNull();
  });
});

describe("searchFilters", () => {
  it("sends stage and type, never city", () => {
    expect(searchFilters({ stage: "launch", type: "investor", city: "Denver" })).toEqual({
      stage: "launch",
      type: "investor",
    });
    expect(searchFilters({ city: "Denver" })).toBeUndefined();
    expect(searchFilters(undefined)).toBeUndefined();
  });
});

describe("AiSearchRetriever", () => {
  it("asks for hybrid retrieval without rewrite or rerank, then dedupes by resource", async () => {
    const seen: unknown[] = [];
    const fake: AiSearchLike = {
      search: async (params) => {
        seen.push(params);
        return {
          chunks: [
            chunk("b.md", 0.5),
            chunk("a.md", 0.7),
            chunk("a.md", 0.9),
            chunk("Not A Slug.md", 0.99),
            chunk("c.md", 0.2),
          ],
        };
      },
    };
    const hits = await new AiSearchRetriever(fake).search("cowork", { limit: 2, filters: { stage: "launch" } });
    expect(hits.map((h) => [h.id, h.score])).toEqual([
      ["a", 0.9],
      ["b", 0.5],
    ]);
    expect(seen[0]).toMatchObject({
      query: "cowork",
      ai_search_options: {
        retrieval: { retrieval_type: "hybrid", filters: { stage: "launch" }, return_on_failure: false },
        query_rewrite: { enabled: false },
        reranking: { enabled: false },
      },
    });
  });

  it("lets a search error reach the caller", async () => {
    const fake: AiSearchLike = { search: async () => Promise.reject(new Error("instance not found")) };
    await expect(new AiSearchRetriever(fake).search("x", { limit: 3 })).rejects.toThrow(/not found/);
  });
});

describe("budget helpers", () => {
  it("reads caps as whole numbers and anything else as zero (fail closed)", () => {
    expect(parseCap("3000")).toBe(3000);
    expect(parseCap(" 300 ")).toBe(300);
    expect(parseCap(12)).toBe(12);
    for (const bad of [undefined, "", "-1", "1e3", "abc", "3.5", null]) expect(parseCap(bad)).toBe(0);
  });

  it("counts by UTC calendar month", () => {
    expect(periodOf(new Date("2026-10-31T23:59:59Z"))).toBe("2026-10");
    expect(periodOf(new Date("2026-11-01T00:00:00Z"))).toBe("2026-11");
  });

  it("resets daily_neurons at 00:00 UTC and keeps monthly counters on YYYY-MM", () => {
    const before = new Date("2026-10-15T23:59:59Z");
    const after = new Date("2026-10-16T00:00:00Z");
    expect(dayPeriodOf(before)).toBe("2026-10-15");
    expect(dayPeriodOf(after)).toBe("2026-10-16");
    expect(periodFor("daily_neurons", before)).toBe("2026-10-15");
    expect(periodFor("daily_neurons", after)).toBe("2026-10-16");
    expect(periodFor("model_calls", before)).toBe("2026-10");
    expect(periodFor("search_queries", after)).toBe("2026-10");
  });

  it("clamps capsFromEnv strictly below the Cloudflare free ceilings", () => {
    const clamped = capsFromEnv({
      RESOURCUS_DAILY_NEURON_CAP: "99999",
      RESOURCUS_MONTHLY_MODEL_CAP: "1600",
      RESOURCUS_MONTHLY_SEARCH_CAP: "5000",
    } as unknown as Env);
    expect(clamped.daily_neurons).toBe(FREE_DAILY_NEURON_CEILING - 1);
    expect(clamped.search_queries).toBe(FREE_MONTHLY_SEARCH_CEILING - 1);
    expect(clamped.model_calls).toBe(1600);
  });

  it("keeps production + staging wrangler caps strictly below account free ceilings", () => {
    const wranglerPath = path.resolve(import.meta.dirname, "../../../wrangler.jsonc");
    const raw = readFileSync(wranglerPath, "utf8");
    const withoutComments = raw.replace(/^\s*\/\/.*$/gm, "");
    const cfg = JSON.parse(withoutComments) as {
      vars: Record<string, string>;
      env: { staging: { vars: Record<string, string> } };
    };
    const prodNeurons = parseCap(cfg.vars.RESOURCUS_DAILY_NEURON_CAP);
    const stagingNeurons = parseCap(cfg.env.staging.vars.RESOURCUS_DAILY_NEURON_CAP);
    const prodSearch = parseCap(cfg.vars.RESOURCUS_MONTHLY_SEARCH_CAP);
    const stagingSearch = parseCap(cfg.env.staging.vars.RESOURCUS_MONTHLY_SEARCH_CAP);
    const prodModel = parseCap(cfg.vars.RESOURCUS_MONTHLY_MODEL_CAP);
    const stagingModel = parseCap(cfg.env.staging.vars.RESOURCUS_MONTHLY_MODEL_CAP);

    expect(prodNeurons).toBeGreaterThan(0);
    expect(stagingNeurons).toBeGreaterThan(0);
    expect(prodSearch).toBeGreaterThan(0);
    expect(stagingSearch).toBeGreaterThan(0);
    expect(prodModel).toBeGreaterThan(0);
    expect(stagingModel).toBeGreaterThan(0);
    expect(prodNeurons + stagingNeurons).toBeLessThan(FREE_DAILY_NEURON_CEILING);
    expect(prodSearch + stagingSearch).toBeLessThan(FREE_MONTHLY_SEARCH_CEILING);
  });
});

describe("Neuron estimation", () => {
  it("computes conservative positive ceilings for all configured models and unknown fallback", () => {
    const models = [
      "@cf/meta/llama-guard-3-8b",
      "@cf/qwen/qwen3-30b-a3b-fp8",
      "@cf/zai-org/glm-4.7-flash",
      "@cf/openai/gpt-oss-20b",
      "@cf/unknown/future-model",
    ];
    for (const model of models) {
      const est = estimateNeurons(model, ["Find startup accelerators in Denver"], 400);
      expect(Number.isSafeInteger(est)).toBe(true);
      expect(est).toBeGreaterThan(0);
    }
    const known = estimateNeurons("@cf/qwen/qwen3-30b-a3b-fp8", ["hello"], 400);
    const unknown = estimateNeurons("@cf/unknown/future-model", ["hello"], 400);
    expect(unknown).toBeGreaterThan(known);
  });

  it("estimates guard and generation calls conservatively", () => {
    const guardEst = estimateGuardNeurons("Where can I find coworking in Boulder?");
    const genEst = estimateGenerationNeurons("@cf/qwen/qwen3-30b-a3b-fp8", [
      { role: "system", content: "You are Resourcus." },
      { role: "user", content: "Where can I find coworking in Boulder?" },
    ]);
    expect(guardEst).toBeGreaterThanOrEqual(50);
    expect(genEst).toBeGreaterThanOrEqual(12);
  });

  it("counts UTF-8 bytes so multi-byte CJK input cannot under-reserve Neurons", () => {
    const ascii = "a".repeat(100);
    const cjk = "漢".repeat(100); // 100 UTF-16 code units, 300 UTF-8 bytes
    const asciiGuard = estimateGuardNeurons(ascii);
    const cjkGuard = estimateGuardNeurons(cjk);
    expect(cjkGuard).toBeGreaterThan(asciiGuard);
  });

  it("treats inherited Object prototype keys as unknown models", () => {
    const protoEst = estimateNeurons("toString", ["hello"], 400);
    const unknownEst = estimateNeurons("@cf/unknown/future-model", ["hello"], 400);
    expect(Number.isSafeInteger(protoEst)).toBe(true);
    expect(protoEst).toBe(unknownEst);
  });
});

describe("session ids", () => {
  it("accepts random UUIDs and rejects short or odd ids", () => {
    expect(isUsableSessionId(crypto.randomUUID())).toBe(true);
    for (const bad of [undefined, "", "short", "has spaces in it okay", "x".repeat(65), "<script>alert(1)</script>"]) {
      expect(isUsableSessionId(bad)).toBe(false);
    }
  });

  it("hashes with SHA-256", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
