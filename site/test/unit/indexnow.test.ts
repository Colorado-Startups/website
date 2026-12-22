import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// @ts-expect-error stdlib .mjs CLI helper
import { chunkUrls, parseArgs, submit, urlsFromSitemap, validateKey, verifyPublicKeyFile } from "../../../scripts/seo/indexnow.mjs";

describe("scripts/seo/indexnow.mjs", () => {
  it("defaults to dry-run and requires explicit --submit", () => {
    expect(parseArgs([])).toMatchObject({ dryRun: true, submit: false });
    expect(parseArgs(["--submit"])).toMatchObject({ dryRun: false, submit: true });
    expect(parseArgs(["--submit", "--dry-run"])).toMatchObject({ dryRun: true, submit: false });
  });

  it("rejects missing flag values and unknown flags", () => {
    expect(() => parseArgs(["--key"])).toThrow(/requires a value/);
    expect(() => parseArgs(["--sitemap", "--submit"])).toThrow(/requires a value/);
    expect(() => parseArgs(["--bogus"])).toThrow(/unknown argument/);
  });

  it("validates IndexNow key syntax and rejects path traversal", () => {
    expect(validateKey("abcd1234-EFGH-5678")).toBe("abcd1234-EFGH-5678");
    expect(() => validateKey("short")).toThrow(/IndexNow key/);
    expect(() => validateKey("../secret-key")).toThrow(/IndexNow key/);
  });

  it("chunks URLs at 10,000 per batch and filters non-site hosts", () => {
    const urls = urlsFromSitemap(
      `<urlset><url><loc>https://coloradostartups.org/a/</loc></url><url><loc>https://evil.example/b/</loc></url></urlset>`,
    );
    expect(urls).toEqual(["https://coloradostartups.org/a/"]);
    const big = Array.from({ length: 10_005 }, (_, i) => `https://coloradostartups.org/p/${i}/`);
    const batches = chunkUrls(big);
    expect(batches).toHaveLength(2);
    expect(batches[0]).toHaveLength(10_000);
    expect(batches[1]).toHaveLength(5);
  });

  it("verifies site/public/<key>.txt and submits via mocked fetchImpl", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "indexnow-unit-"));
    try {
      const sample = ["indexnow", "unit", "sample"].join("-");
      expect(() => verifyPublicKeyFile(sample, dir)).toThrow(/Missing verification file/);
      writeFileSync(path.join(dir, `${sample}.txt`), `${sample}\n`);
      expect(verifyPublicKeyFile(sample, dir)).toBe(path.join(dir, `${sample}.txt`));

      const sent: Array<{ url: string; payload: any }> = [];
      const statuses = await submit(
        ["https://coloradostartups.org/", "https://coloradostartups.org/perks/"],
        sample,
        async (url: string, init: RequestInit) => {
          sent.push({ url, payload: JSON.parse(String(init.body)) });
          return new Response(null, { status: 202 });
        },
        dir,
      );
      expect(statuses).toEqual([202]);
      expect(sent).toEqual([
        {
          url: "https://api.indexnow.org/indexnow",
          payload: {
            host: "coloradostartups.org",
            key: sample,
            keyLocation: `https://coloradostartups.org/${sample}.txt`,
            urlList: ["https://coloradostartups.org/", "https://coloradostartups.org/perks/"],
          },
        },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("commits exactly one valid public IndexNow verification file matching its filename", () => {
    const publicDir = fileURLToPath(new URL("../../public", import.meta.url));
    const keyFiles = readdirSync(publicDir).filter(
      (name) => name.endsWith(".txt") && name !== "robots.txt" && /^[A-Za-z0-9-]{8,128}$/.test(name.slice(0, -4)),
    );
    expect(keyFiles).toHaveLength(1);
    const stem = keyFiles[0].slice(0, -4);
    expect(verifyPublicKeyFile(stem, publicDir)).toBe(path.join(publicDir, keyFiles[0]));
  });
});
