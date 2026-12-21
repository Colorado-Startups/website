// The corpus sync: document building, the diff, the Items API client and a
// dry run over the full committed data set. Every network call goes to a fake.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { tempDirs } from "../temp-dirs";
import {
  buildDocuments,
  documentText,
  hashText,
  idFromKey,
  keyFor,
  KEY_PREFIX,
  planSync,
  readRecords,
} from "../../../../scripts/canvas/lib/corpus.mjs";
import { itemsClient } from "../../../../scripts/canvas/lib/items-api.mjs";
import { main } from "../../../../scripts/canvas/sync-corpus.mjs";
import { recordUpload } from "../../../../scripts/canvas/lib/ingestion-budget.mjs";

const tempDir = tempDirs();

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const DATA = path.join(ROOT, "data/resources");

const rec = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Name ${id}`,
  url: `https://${id}.example/`,
  stage: "launch",
  substage: "develop",
  city: "Denver",
  type: "accelerator",
  description: "Mentorship-driven accelerator program in Denver.",
  tags: ["accelerator"],
  source: "canvas-2026",
  status: "active",
  ...extra,
});

describe("documents", () => {
  it("hold no URL, so the model never sees a link it could repeat", () => {
    const text = documentText(rec("acme"));
    expect(text).not.toMatch(/https?:|www\.|\.example/);
    expect(text).toContain("Resource id: acme");
  });

  it("are keyed by id and content hash, and the key round-trips to the id", () => {
    const [doc] = buildDocuments([rec("acme")]);
    expect(doc.key).toBe(keyFor("acme", hashText(doc.text)));
    expect(doc.key).toMatch(/^cs-resource--acme--[0-9a-f]{16}\.md$/);
    expect(idFromKey(doc.key)).toBe("acme");
    expect(idFromKey("notes.md")).toBeNull();
    expect(doc.metadata).toEqual({ resource_id: "acme", stage: "launch", type: "accelerator", city: "Denver" });
  });

  it("change key when the content changes, and only then", () => {
    const a = buildDocuments([rec("acme")])[0].key;
    expect(buildDocuments([rec("acme")])[0].key).toBe(a);
    expect(buildDocuments([rec("acme", { city: "Boulder" })])[0].key).not.toBe(a);
  });

  it("cover active records only and refuse a broken one", () => {
    const docs = buildDocuments([rec("a"), rec("b", { status: "review" }), rec("c", { status: "dead" })]);
    expect(docs.map((d: { id: string }) => d.id)).toEqual(["a"]);
    expect(() => buildDocuments([rec("x", { description: "" })])).toThrow(/missing description/);
    expect(() => buildDocuments([rec("x"), rec("x")])).toThrow(/duplicate/);
  });
});

describe("planSync", () => {
  const docs = buildDocuments([rec("keep"), rec("change", { city: "Golden" }), rec("new"), rec("broken")]);
  const key = (id: string): string => docs.find((d: { id: string }) => d.id === id)?.key ?? "";
  const remote = [
    { id: "i1", key: key("keep"), status: "completed" },
    { id: "i2", key: keyFor("change", "0000000000000000"), status: "completed" },
    { id: "i3", key: keyFor("gone", "1111111111111111"), status: "completed" },
    { id: "i4", key: key("broken"), status: "error" },
    { id: "i5", key: "handbook.md", status: "completed" },
  ];
  const plan = planSync(docs, remote);

  it("uploads what is missing or failed, and deletes orphans and stale versions", () => {
    expect(plan.upload.map((d: { id: string }) => d.id).sort()).toEqual(["broken", "change", "new"]);
    expect(plan.remove.map((i: { id: string }) => i.id).sort()).toEqual(["i2", "i3"]);
    expect(plan.retry.map((i: { id: string }) => i.id)).toEqual(["i4"]);
    expect(plan.unchanged).toBe(1);
  });

  it("never touches a key without its prefix", () => {
    expect(plan.ignored).toBe(1);
    expect([...plan.remove, ...plan.retry].every((i: { key: string }) => i.key.startsWith(KEY_PREFIX))).toBe(true);
  });
});

type Call = { method: string; url: string; body?: FormData };
function fakeApi(pages: unknown[][]) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: { method: string; body?: FormData }) => {
    calls.push({ method: init.method, url, body: init.body });
    if (init.method === "GET") {
      const page = Number(new URL(url).searchParams.get("page"));
      const result = pages[page - 1] ?? [];
      return new Response(JSON.stringify({ success: true, result, result_info: { total_count: pages.flat().length } }));
    }
    return new Response(JSON.stringify({ success: true, result: { warnings: [{ code: "custom_metadata_field_not_filterable", field: "stage" }] } }));
  };
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

describe("itemsClient", () => {
  it("pages through the list and uploads multipart with a key and metadata", async () => {
    const page1 = Array.from({ length: 50 }, (_, i) => ({ id: `p1-${i}`, key: `k${i}` }));
    const api = fakeApi([page1, [{ id: "p2-0", key: "last" }]]);
    const client = itemsClient({ accountId: "acct", token: "t", instance: "resourcus-staging", fetchImpl: api.fetchImpl });
    expect((await client.list()).length).toBe(51);
    expect(api.calls[0].url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/acct/ai-search/namespaces/default/instances/resourcus-staging/items?page=1&per_page=50",
    );
    const warnings = await client.upload("cs-resource--a--0123456789abcdef.md", "# A\n", { resource_id: "a" });
    expect(warnings[0].code).toBe("custom_metadata_field_not_filterable");
    const up = api.calls.at(-1);
    expect(up?.method).toBe("POST");
    expect((up?.body?.get("file") as File).name).toBe("cs-resource--a--0123456789abcdef.md");
    expect(JSON.parse(String(up?.body?.get("metadata")))).toEqual({ resource_id: "a" });
  });

  it("refuses an instance name the API would reject", () => {
    expect(() => itemsClient({ accountId: "a", token: "t", instance: "../x" })).toThrow(/not valid/);
  });
});

describe("sync-corpus main()", () => {
  const quiet = () => {};
  const tempLedger = () => path.join(tempDir("l3-ledger-"), "ledger.json");

  function writeOneResource(dir: string, id = "acme", description = "Accelerator in Denver.") {
    const stage = path.join(dir, "launch");
    return import("node:fs").then(({ mkdirSync }) => {
      mkdirSync(stage, { recursive: true });
      writeFileSync(
        path.join(stage, `${id}.yaml`),
        `id: ${id}\nname: ${id}\nurl: https://${id}.example/\nstage: launch\nsubstage: develop\ncity: Denver\ntype: accelerator\ndescription: ${description}\ntags: []\nsource: cs\nstatus: active\n`,
      );
    });
  }

  it("passes a dry run over the full data set without credentials", async () => {
    const lines: string[] = [];
    const code = await main(["resourcus-staging", "--dry-run"], {
      env: {},
      log: (s) => lines.push(s),
      ledgerPath: tempLedger(),
    });
    expect(code).toBe(0);
    const active = readRecords(DATA).filter((r: { status: string }) => r.status === "active").length;
    expect(lines.join("\n")).toContain(`dry run of ${active} active resources against an empty instance`);
    const docs = buildDocuments(readRecords(DATA));
    expect(new Set(docs.map((d: { key: string }) => d.key)).size).toBe(docs.length);
    expect(docs.every((d: { key: string }) => d.key.length <= 128)).toBe(true);
  });

  it("makes no write call in a dry run, even with credentials", async () => {
    const api = fakeApi([[{ id: "x", key: keyFor("gone", "1111111111111111"), status: "completed" }]]);
    const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "t" };
    expect(
      await main(["resourcus-staging", "--dry-run"], {
        env,
        fetchImpl: api.fetchImpl,
        log: quiet,
        ledgerPath: tempLedger(),
      }),
    ).toBe(0);
    expect(api.calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("uploads before it deletes on a real sync and records monthly ingestion tokens", async () => {
    const dir = tempDir("l3-corpus-");
    const ledgerPath = tempLedger();
    await writeOneResource(dir);
    const api = fakeApi([[{ id: "old", key: keyFor("gone", "1111111111111111"), status: "completed" }]]);
    const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "t" };
    expect(
      await main(["resourcus-staging"], {
        env,
        fetchImpl: api.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now: () => new Date("2026-10-15T12:00:00Z"),
      }),
    ).toBe(0);
    expect(api.calls.map((c) => c.method)).toEqual(["GET", "POST", "DELETE"]);
    expect(api.calls[2].url).toMatch(/\/items\/old$/);
    const ledger = JSON.parse((await import("node:fs")).readFileSync(ledgerPath, "utf8")) as Record<
      string,
      { tokens: number; uploads: number }
    >;
    expect(ledger["2026-10"]?.tokens).toBeGreaterThan(0);
    expect(ledger["2026-10"]?.uploads).toBe(1);
  });

  it("refuses sync before any write when monthly ingestion cap would be exceeded, then resets next UTC month", async () => {
    const dir = tempDir("l3-corpus-");
    const ledgerPath = tempLedger();
    await writeOneResource(dir);
    const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "t" };

    const firstApi = fakeApi([[{ id: "old", key: keyFor("gone", "1111111111111111"), status: "completed" }]]);
    expect(
      await main(["resourcus-staging", "--token-cap", "120"], {
        env,
        fetchImpl: firstApi.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now: () => new Date("2026-10-15T12:00:00Z"),
      }),
    ).toBe(0);
    expect(firstApi.calls.map((c) => c.method)).toEqual(["GET", "POST", "DELETE"]);

    // Second upload in same month exceeds cap: exit 4, zero POST/DELETE.
    await writeOneResource(dir, "acme", "Updated accelerator description in Denver.");
    const blockedApi = fakeApi([[{ id: "old", key: keyFor("gone", "1111111111111111"), status: "completed" }]]);
    expect(
      await main(["resourcus-staging", "--token-cap", "120"], {
        env,
        fetchImpl: blockedApi.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now: () => new Date("2026-10-31T23:59:59Z"),
      }),
    ).toBe(4);
    expect(blockedApi.calls.every((c) => c.method === "GET")).toBe(true);

    // Next UTC month starts fresh.
    const nextMonthApi = fakeApi([[]]);
    expect(
      await main(["resourcus-staging", "--token-cap", "120"], {
        env,
        fetchImpl: nextMonthApi.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now: () => new Date("2026-11-01T00:00:00Z"),
      }),
    ).toBe(0);
    expect(nextMonthApi.calls.map((c) => c.method)).toEqual(["GET", "POST"]);
  });

  it("refuses sync before any write when corpus exceeds storage cap", async () => {
    const dir = tempDir("l3-corpus-");
    await writeOneResource(dir);
    const api = fakeApi([[]]);
    const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "t" };
    expect(
      await main(["resourcus-staging", "--storage-cap", "50"], {
        env,
        fetchImpl: api.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath: tempLedger(),
      }),
    ).toBe(4);
    expect(api.calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("fails closed when the ingestion ledger is corrupt or has bad byInstance values", async () => {
    const dir = tempDir("l3-corpus-");
    await writeOneResource(dir);
    const api = fakeApi([[]]);
    const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "t" };

    const corruptPath = tempLedger();
    writeFileSync(corruptPath, "{not-valid-json");
    expect(
      await main(["resourcus-staging"], {
        env,
        fetchImpl: api.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath: corruptPath,
      }),
    ).toBe(3);

    const badInstancePath = tempLedger();
    writeFileSync(
      badInstancePath,
      JSON.stringify({ "2026-10": { tokens: 10, uploads: 1, byInstance: { "resourcus-staging": "oops" } } }),
    );
    expect(
      await main(["resourcus-staging"], {
        env,
        fetchImpl: api.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath: badInstancePath,
      }),
    ).toBe(3);
    expect(api.calls.every((c) => c.method === "GET")).toBe(true);
    expect(() => recordUpload({}, { period: "2026-10", instance: "resourcus-staging", tokens: -5 })).toThrow();
    expect(() => recordUpload({}, { period: "2026-10", instance: "resourcus-staging", tokens: Number.MAX_SAFE_INTEGER + 1 })).toThrow();
  });

  it("serializes overlapping staging and production syncs so both uploads stay in the ledger", async () => {
    const dir = tempDir("l3-corpus-");
    const ledgerPath = tempLedger();
    await writeOneResource(dir, "acme", "Accelerator in Denver.");
    const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "t" };
    const now = () => new Date("2026-10-15T12:00:00Z");

    let markUploadStarted!: () => void;
    const uploadStarted = new Promise<void>((resolve) => {
      markUploadStarted = resolve;
    });
    let releaseUpload!: () => void;
    const uploadGate = new Promise<void>((resolve) => {
      releaseUpload = resolve;
    });

    const stagingFetch = async (_url: string, init: { method: string }) => {
      if (init.method === "GET") {
        return new Response(JSON.stringify({ success: true, result: [], result_info: { total_count: 0 } }));
      }
      markUploadStarted();
      await uploadGate;
      return new Response(JSON.stringify({ success: true, result: { warnings: [] } }));
    };

    const stagingPromise = main(["resourcus-staging"], {
      env,
      fetchImpl: stagingFetch as unknown as typeof fetch,
      dataDir: dir,
      log: quiet,
      ledgerPath,
      now,
    });
    await uploadStarted;

    // While staging holds the lock mid-upload, an overlapping production sync fails closed (exit 3) with zero writes.
    const overlapApi = fakeApi([[]]);
    expect(
      await main(["resourcus"], {
        env,
        fetchImpl: overlapApi.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now,
      }),
    ).toBe(3);
    expect(overlapApi.calls.every((c) => c.method === "GET")).toBe(true);

    releaseUpload();
    expect(await stagingPromise).toBe(0);

    // Once staging releases the lock, production sync runs and preserves both instances' counts.
    const prodApi = fakeApi([[]]);
    expect(
      await main(["resourcus"], {
        env,
        fetchImpl: prodApi.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now,
      }),
    ).toBe(0);
    const ledger = JSON.parse((await import("node:fs")).readFileSync(ledgerPath, "utf8")) as Record<
      string,
      { tokens: number; uploads: number; byInstance: Record<string, number> }
    >;
    const entry = ledger["2026-10"]!;
    expect(entry.uploads).toBe(2);
    expect(entry.byInstance["resourcus-staging"]).toBeGreaterThan(0);
    expect(entry.byInstance.resourcus).toBeGreaterThan(0);
    expect(entry.tokens).toBe(entry.byInstance["resourcus-staging"]! + entry.byInstance.resourcus!);
  });

  it("recovers the ledger lock after SIGINT and SIGKILL in child processes", async () => {
    const dir = tempDir("l3-corpus-");
    const ledgerPath = tempLedger();
    await writeOneResource(dir, "acme", "Accelerator in Denver.");
    const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "t" };
    const now = () => new Date("2026-10-15T12:00:00Z");
    const budgetModuleUrl = pathToFileURL(path.join(ROOT, "scripts/canvas/lib/ingestion-budget.mjs")).href;
    const holderScript = `
      import(${JSON.stringify(budgetModuleUrl)}).then(({ acquireLedgerLock }) => {
        acquireLedgerLock(process.argv[1]);
        process.stdout.write("LOCKED\\n");
        setTimeout(() => {}, 30_000);
      });
    `;

    const spawnHolder = async () => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", holderScript, ledgerPath], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      await new Promise<void>((resolve, reject) => {
        let out = "";
        child.stdout.on("data", (chunk) => {
          out += String(chunk);
          if (out.includes("LOCKED\n")) resolve();
        });
        child.once("error", reject);
        child.once("exit", (code) => reject(new Error(`lock holder exited early with code ${code}`)));
      });
      return child;
    };

    const killAndWait = async (child: ReturnType<typeof spawn>, signal: NodeJS.Signals) => {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill(signal);
      await exited;
    };

    // 1. Live child holds the OS lock: overlapping sync fails closed (exit 3) with zero writes.
    const sigintChild = await spawnHolder();
    const blockedApi = fakeApi([[]]);
    expect(
      await main(["resourcus-staging"], {
        env,
        fetchImpl: blockedApi.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now,
      }),
    ).toBe(3);
    expect(blockedApi.calls.every((c) => c.method === "GET")).toBe(true);

    // 2. SIGINT (Ctrl+C): kernel releases the lock immediately so the next sync succeeds.
    await killAndWait(sigintChild, "SIGINT");
    const afterSigintApi = fakeApi([[]]);
    expect(
      await main(["resourcus-staging"], {
        env,
        fetchImpl: afterSigintApi.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now,
      }),
    ).toBe(0);
    expect(afterSigintApi.calls.map((c) => c.method)).toEqual(["GET", "POST"]);

    // 3. SIGKILL (hard crash): kernel releases the lock immediately with no stale recovery needed.
    const sigkillChild = await spawnHolder();
    await killAndWait(sigkillChild, "SIGKILL");
    const afterSigkillApi = fakeApi([[]]);
    expect(
      await main(["resourcus-staging"], {
        env,
        fetchImpl: afterSigkillApi.fetchImpl,
        dataDir: dir,
        log: quiet,
        ledgerPath,
        now,
      }),
    ).toBe(0);
    expect(afterSigkillApi.calls.map((c) => c.method)).toEqual(["GET", "POST"]);
  });

  it("refuses caps at or above the free ceilings, empty ledger path, CI writes, and missing credentials", async () => {
    expect(await main(["resourcus-staging", "--dry-run", "--ledger", ""], { env: {}, log: quiet })).toBe(2);
    expect(await main(["resourcus-staging", "--dry-run", "--token-cap", "5000000"], { env: {}, log: quiet })).toBe(2);
    expect(await main(["resourcus-staging", "--dry-run", "--storage-cap", "10000000000"], { env: {}, log: quiet })).toBe(2);
    expect(await main(["resourcus-staging"], { env: { CI: "true", CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t" }, log: quiet })).toBe(2);
    expect(await main(["resourcus-staging"], { env: {}, log: quiet })).toBe(2);
    expect(await main(["Bad Name", "--dry-run"], { env: {}, log: quiet })).toBe(2);
  });
});
