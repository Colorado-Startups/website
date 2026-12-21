// Monthly ingestion token and storage ceiling guard for AI Search corpus syncs.
// Free ceilings per account (paul-co-startups/Compute#82):
//   - 5,000,000 ingestion tokens per UTC calendar month
//   - 10 GB-month storage (strict decimal 10,000,000,000 bytes)
// Default caps leave headroom for staging + production sharing one account.

import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export const FREE_MONTHLY_INGESTION_TOKENS = 5_000_000;
export const DEFAULT_MONTHLY_INGESTION_TOKEN_CAP = 4_500_000;
export const FREE_STORAGE_BYTES = 10_000_000_000;
export const DEFAULT_STORAGE_BYTES_CAP = 4_000_000_000;

/** UTC calendar month period key: YYYY-MM. */
export function monthPeriodOf(now = new Date()) {
  return now.toISOString().slice(0, 7);
}

/** Default path for the persistent ingestion ledger file. */
export function defaultLedgerPath(env = process.env) {
  if (env.AI_SEARCH_INGESTION_LEDGER) return String(env.AI_SEARCH_INGESTION_LEDGER);
  return path.join(os.homedir(), ".cache", "coloradostartups", "ai-search-ingestion.json");
}

/** Conservative token estimate: 2 UTF-8 bytes per token, minimum 1. Note: AI Search counts cl100k_base tokens on final chunks including overlap. */
export function estimateDocumentTokens(doc) {
  return Math.max(1, Math.ceil(Buffer.byteLength(doc.text, "utf8") / 2));
}

/** Estimated storage footprint of one document plus its serialized metadata. */
export function estimateDocumentBytes(doc) {
  return (
    Buffer.byteLength(doc.text, "utf8") +
    Buffer.byteLength(JSON.stringify(doc.metadata ?? {}), "utf8")
  );
}

function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function validateMonthEntry(entry, period) {
  if (!isPlainObject(entry)) throw new Error(`ledger entry for ${period} must be an object`);
  if (!Number.isSafeInteger(entry.tokens) || entry.tokens < 0) {
    throw new Error(`ledger tokens for ${period} must be a non-negative integer`);
  }
  if (entry.uploads !== undefined && (!Number.isSafeInteger(entry.uploads) || entry.uploads < 0)) {
    throw new Error(`ledger uploads for ${period} must be a non-negative integer`);
  }
  if (entry.byInstance !== undefined) {
    if (!isPlainObject(entry.byInstance)) {
      throw new Error(`ledger byInstance for ${period} must be an object`);
    }
    for (const [instance, value] of Object.entries(entry.byInstance)) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error(`ledger byInstance.${instance} for ${period} must be a non-negative integer`);
      }
    }
  }
}

/** Reads the ledger file. Returns {} on ENOENT; throws on corrupt or invalid JSON. */
export function readLedger(filePath) {
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") return {};
    throw err;
  }
  const parsed = JSON.parse(raw);
  if (!isPlainObject(parsed)) throw new Error("ingestion ledger root must be a JSON object");
  for (const [period, entry] of Object.entries(parsed)) {
    validateMonthEntry(entry, period);
  }
  return parsed;
}

/** Atomically writes the ledger file via temp file + rename in the same directory. */
export function writeLedgerAtomic(filePath, ledger) {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(tmp, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  try {
    renameSync(tmp, filePath);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      // Ignore cleanup errors so the original rename failure surfaces.
    }
    throw err;
  }
}

/** Returns tokens already recorded for the given UTC month, or 0 if absent. */
export function usedTokensForMonth(ledger, period) {
  if (!isPlainObject(ledger)) throw new Error("ingestion ledger must be an object");
  const entry = ledger[period];
  if (entry === undefined) return 0;
  validateMonthEntry(entry, period);
  return entry.tokens;
}

/** Checks planned uploads and total corpus storage against monthly caps. */
export function checkIngestionBudget({ docs, uploadDocs, usedTokens, tokenCap, storageCapBytes }) {
  const uploadTokens = uploadDocs.reduce((sum, doc) => sum + estimateDocumentTokens(doc), 0);
  const corpusBytes = docs.reduce((sum, doc) => sum + estimateDocumentBytes(doc), 0);
  if (corpusBytes > storageCapBytes) {
    return {
      ok: false,
      reason: "storage",
      usedTokens,
      uploadTokens,
      tokenCap,
      corpusBytes,
      storageCapBytes,
    };
  }
  if (usedTokens + uploadTokens > tokenCap) {
    return {
      ok: false,
      reason: "tokens",
      usedTokens,
      uploadTokens,
      tokenCap,
      corpusBytes,
      storageCapBytes,
    };
  }
  return {
    ok: true,
    reason: null,
    usedTokens,
    uploadTokens,
    tokenCap,
    corpusBytes,
    storageCapBytes,
  };
}

/**
 * Acquires an OS-managed exclusive lock on a stable companion file using
 * SQLite `BEGIN EXCLUSIVE` (`busy_timeout = 0`). The kernel releases the lock
 * automatically if the process exits or is killed, avoiding stale lockfiles.
 */
export function acquireLedgerLock(filePath) {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const lockPath = `${filePath}.lock`;
  const db = new DatabaseSync(lockPath);
  try {
    db.exec("PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE;");
  } catch (err) {
    try {
      db.close();
    } catch {
      // Ignore close error so the lock failure surfaces.
    }
    if (err instanceof Error && /locked|busy/i.test(err.message)) {
      throw new Error(`ingestion ledger is locked by another sync (${lockPath})`);
    }
    throw err;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignore rollback error if transaction is already closed.
    } finally {
      try {
        db.close();
      } catch {
        // Ignore close error on cleanup.
      }
    }
  };
}

/** Increments monthly and per-instance ingestion counters on the ledger object. */
export function recordUpload(ledger, { period, instance, tokens }) {
  if (!Number.isSafeInteger(tokens) || tokens < 0) {
    throw new Error(`recordUpload tokens must be a non-negative safe integer`);
  }
  const prev = Object.hasOwn(ledger, period) ? ledger[period] : undefined;
  const entry = prev
    ? {
        tokens: prev.tokens,
        uploads: prev.uploads ?? 0,
        byInstance: { ...(prev.byInstance ?? {}) },
      }
    : { tokens: 0, uploads: 0, byInstance: {} };
  const nextTokens = entry.tokens + tokens;
  const nextUploads = entry.uploads + 1;
  const prevInstance = Object.hasOwn(entry.byInstance, instance) ? entry.byInstance[instance] : 0;
  const nextInstance = prevInstance + tokens;
  if (
    !Number.isSafeInteger(nextTokens) ||
    !Number.isSafeInteger(nextUploads) ||
    !Number.isSafeInteger(nextInstance)
  ) {
    throw new Error(`ingestion ledger overflow for ${period}`);
  }
  entry.tokens = nextTokens;
  entry.uploads = nextUploads;
  entry.byInstance[instance] = nextInstance;
  ledger[period] = entry;
  return ledger;
}
