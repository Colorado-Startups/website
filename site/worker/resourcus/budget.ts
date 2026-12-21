// The budget guard. It fails closed: when it cannot prove there is budget
// left, Resourcus does not spend.
//
// Each model call reserves one monthly model call and its conservative Neuron
// ceiling in D1 `usage_counters` atomically BEFORE it runs. Each AI Search
// query reserves one monthly query BEFORE it runs. Conditional UPDATEs ensure
// concurrent questions cannot both take the last unit, and counters never pass
// their cap.
//
// Caps come from RESOURCUS_DAILY_NEURON_CAP (UTC day, clamped strictly below
// 10,000), RESOURCUS_MONTHLY_MODEL_CAP (UTC month), and
// RESOURCUS_MONTHLY_SEARCH_CAP (UTC month, clamped strictly below 1,000) in
// wrangler.jsonc. A missing, empty or malformed cap reads as 0 (no spending).

import { errText } from "../lib/errors";
import type { BudgetGate, BudgetReservation, UsageCounter } from "./deps";

// Account-wide Cloudflare free ceilings (paul-co-startups/Compute#82).
export const FREE_DAILY_NEURON_CEILING = 10_000;
export const FREE_MONTHLY_SEARCH_CEILING = 1_000;

// The monthly budget period a moment falls in: its UTC month, as YYYY-MM.
export function periodOf(now: Date): string {
  return now.toISOString().slice(0, 7); // YYYY-MM in UTC
}

// The daily budget period a moment falls in: its UTC day, as YYYY-MM-DD.
// Workers AI's free Neuron allocation resets at 00:00 UTC.
export function dayPeriodOf(now: Date): string {
  return now.toISOString().slice(0, 10); // YYYY-MM-DD in UTC
}

// Selects the UTC period key for a given counter.
export function periodFor(counter: UsageCounter, now: Date): string {
  return counter === "daily_neurons" ? dayPeriodOf(now) : periodOf(now);
}

// Reads one cap. Anything but a whole number reads as 0, which allows no
// spending.
export function parseCap(value: unknown): number {
  if (typeof value !== "string" && typeof value !== "number") return 0;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return 0;
  const n = Number(text);
  return Number.isSafeInteger(n) ? n : 0;
}

export type Caps = Record<UsageCounter, number>;

export class D1Budget implements BudgetGate {
  constructor(
    private readonly db: D1Database | undefined,
    private readonly caps: Caps,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async reserve(counter: UsageCounter, n = 1): Promise<boolean> {
    const cap = this.caps[counter];
    if (!this.db || cap <= 0 || !Number.isSafeInteger(n) || n <= 0 || n > cap) return false;
    const period = periodFor(counter, this.now());
    try {
      const [, updated] = await this.db.batch<{ count: number }>([
        this.db
          .prepare("INSERT OR IGNORE INTO usage_counters (counter, period, count) VALUES (?1, ?2, 0)")
          .bind(counter, period),
        this.db
          .prepare(
            "UPDATE usage_counters SET count = count + ?3 WHERE counter = ?1 AND period = ?2 AND count + ?3 <= ?4 RETURNING count",
          )
          .bind(counter, period, n, cap),
      ]);
      return (updated?.results?.length ?? 0) > 0;
    } catch (err) {
      console.error("budget reserve failed (refusing spend):", errText(err));
      return false;
    }
  }

  async reserveAll(items: readonly BudgetReservation[]): Promise<boolean> {
    if (!this.db || items.length === 0) return false;
    const merged = new Map<UsageCounter, number>();
    for (const item of items) {
      if (!Number.isSafeInteger(item.amount) || item.amount <= 0) return false;
      const next = (merged.get(item.counter) ?? 0) + item.amount;
      if (!Number.isSafeInteger(next)) return false;
      merged.set(item.counter, next);
    }
    const entries = [...merged.entries()];
    if (entries.length === 1) {
      const [counter, amount] = entries[0]!;
      return this.reserve(counter, amount);
    }

    const now = this.now();
    const rows = entries.map(([counter, amount]) => {
      const cap = this.caps[counter];
      return { counter, period: periodFor(counter, now), amount, cap };
    });
    if (rows.some((r) => r.cap <= 0 || r.amount > r.cap)) return false;

    try {
      const insertValues: string[] = [];
      const insertBindings: unknown[] = [];
      const gateChecks: string[] = [];
      const gateBindings: unknown[] = [];
      const caseClauses: string[] = [];
      const caseBindings: unknown[] = [];
      const whereClauses: string[] = [];
      const whereBindings: unknown[] = [];

      rows.forEach((r, i) => {
        const base = i * 2 + 1;
        insertValues.push(`(?${base}, ?${base + 1}, 0)`);
        insertBindings.push(r.counter, r.period);
      });

      let p = 1;
      for (const r of rows) {
        gateChecks.push(
          `EXISTS (SELECT 1 FROM usage_counters WHERE counter = ?${p} AND period = ?${p + 1} AND count + ?${p + 2} <= ?${p + 3})`,
        );
        gateBindings.push(r.counter, r.period, r.amount, r.cap);
        p += 4;
      }
      for (const r of rows) {
        caseClauses.push(`WHEN counter = ?${p} AND period = ?${p + 1} THEN ?${p + 2}`);
        caseBindings.push(r.counter, r.period, r.amount);
        p += 3;
      }
      for (const r of rows) {
        whereClauses.push(`(counter = ?${p} AND period = ?${p + 1})`);
        whereBindings.push(r.counter, r.period);
        p += 2;
      }

      const insertSql = `INSERT OR IGNORE INTO usage_counters (counter, period, count) VALUES ${insertValues.join(", ")}`;
      const updateSql =
        `WITH gate AS MATERIALIZED (SELECT CASE WHEN ${gateChecks.join(" AND ")} THEN 1 ELSE 0 END AS allowed) ` +
        `UPDATE usage_counters SET count = count + CASE ${caseClauses.join(" ")} ELSE 0 END ` +
        `WHERE (SELECT allowed FROM gate) = 1 AND (${whereClauses.join(" OR ")}) RETURNING counter, count`;

      const [, updated] = await this.db.batch<{ counter: string; count: number }>([
        this.db.prepare(insertSql).bind(...insertBindings),
        this.db.prepare(updateSql).bind(...gateBindings, ...caseBindings, ...whereBindings),
      ]);
      return (updated?.results?.length ?? 0) === rows.length;
    } catch (err) {
      console.error("budget reserveAll failed (refusing spend):", errText(err));
      return false;
    }
  }
}

// Reserves multiple counters atomically when the gate supports reserveAll.
export async function reserveBudget(
  budget: BudgetGate,
  items: readonly BudgetReservation[],
): Promise<boolean> {
  if (budget.reserveAll) return budget.reserveAll(items);
  for (const item of items) {
    if (!(await budget.reserve(item.counter, item.amount))) return false;
  }
  return true;
}

// The daily Neuron and monthly model/search caps from wrangler.jsonc vars,
// through parseCap and clamped strictly below Cloudflare's free ceilings.
export function capsFromEnv(
  env: Pick<Env, "RESOURCUS_MONTHLY_MODEL_CAP" | "RESOURCUS_MONTHLY_SEARCH_CAP" | "RESOURCUS_DAILY_NEURON_CAP">,
): Caps {
  return {
    model_calls: parseCap(env.RESOURCUS_MONTHLY_MODEL_CAP),
    search_queries: Math.min(parseCap(env.RESOURCUS_MONTHLY_SEARCH_CAP), FREE_MONTHLY_SEARCH_CEILING - 1),
    daily_neurons: Math.min(parseCap(env.RESOURCUS_DAILY_NEURON_CAP), FREE_DAILY_NEURON_CEILING - 1),
  };
}

// For tests and the eval harness: a gate that always says yes or always no.
export const OPEN_BUDGET: BudgetGate = {
  reserve: async () => true,
  reserveAll: async () => true,
};
export const CLOSED_BUDGET: BudgetGate = {
  reserve: async () => false,
  reserveAll: async () => false,
};
