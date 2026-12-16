// Website#181: the delivery catalog and the privacy promise about its records.
// The catalog is the contract with each app's release: one R2 object per
// (price, OS). If the privacy test fails, the code changed under a promise in
// data/legal/privacy.md: fix the code or the policy in the same PR.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { byProduct, DELIVERIES, deliveriesFor, deliveryFor, OSES, PRODUCTS, type Product } from "../../../worker/delivery/catalog";
import { DELIVERY_RETENTION_DAYS } from "../../../worker/delivery/store";
import { FIXTURE_CATALOG, FIXTURE_OTHER_PRICE, FIXTURE_PRICE, FIXTURE_ROWS } from "../../worker/delivery/fixture-catalog";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (rel: string) => readFileSync(path.join(SITE, rel), "utf8");
const RETIRED_LINKEN_PRICE = "price_1Uk5kfJT5I2bDYFtWqSOEL6N";

describe("the production delivery catalog", () => {
  it("is empty after the retired Linken Linux row leaves", () => {
    expect(PRODUCTS).toEqual({});
    expect(DELIVERIES).toEqual([]);
  });

  it("delivers nothing for the retired Linken price", () => {
    expect(deliveriesFor([RETIRED_LINKEN_PRICE], DELIVERIES)).toEqual([]);
    expect(deliveryFor(RETIRED_LINKEN_PRICE, "linux", DELIVERIES)).toBeUndefined();
  });

  it("has one row per (price, OS) and one object per row when rows exist", () => {
    const pairs = DELIVERIES.map((r) => `${r.price}/${r.os}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    const keys = DELIVERIES.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("uses only known OSes, real products, Stripe price IDs and plain file names", () => {
    for (const r of DELIVERIES) {
      expect(OSES).toContain(r.os);
      expect(PRODUCTS[r.product]).toBeDefined();
      expect(r.price).toMatch(/^price_[A-Za-z0-9]+$/);
      expect(r.filename).toMatch(/^[A-Za-z0-9._-]+$/);
      expect(r.key.startsWith(`${r.product}/`), r.key).toBe(true);
    }
  });

  it("points each product at install steps on this site", () => {
    for (const p of Object.values<Product>(PRODUCTS)) expect(p.install).toMatch(/^\/[a-z0-9/-]*(#[a-z-]+)?$/);
  });
});

describe("the catalog helpers with a fictional typed catalog", () => {
  it("groups a checkout's rows by product, one row per OS, so a two-product checkout loses neither", () => {
    const first = FIXTURE_ROWS.filter((r) => r.product === "fixture-pro");
    const other = FIXTURE_ROWS.filter((r) => r.product === "fixture-other");
    const groups = byProduct([...first, ...other, first[0]!]);
    expect(groups.map((g) => [g.product, g.rows.map((r) => r.os)])).toEqual([
      ["fixture-pro", ["linux"]],
      ["fixture-other", ["mac", "windows"]],
    ]);
  });

  it("finds fixture rows only through explicit fixture rows", () => {
    expect(deliveriesFor([FIXTURE_PRICE], FIXTURE_ROWS).map((r) => r.os)).toEqual(["linux"]);
    expect(deliveriesFor([FIXTURE_PRICE], DELIVERIES)).toEqual([]);
    expect(deliveryFor(FIXTURE_OTHER_PRICE, "mac", FIXTURE_ROWS)?.filename).toBe("Fixture.dmg");
    expect(deliveryFor(FIXTURE_OTHER_PRICE, "linux", FIXTURE_ROWS)).toBeUndefined();
  });

  it("uses product metadata from the same typed fixture catalog", () => {
    expect(FIXTURE_CATALOG.products["fixture-pro"].name).toBe("Fixture App");
    expect(FIXTURE_CATALOG.rows.every((r) => FIXTURE_CATALOG.products[r.product])).toBe(true);
  });
});

describe("the privacy policy's buying section", () => {
  const POLICY = read("../data/legal/privacy.md");
  const index = read("worker/index.ts");

  it("does not describe the retired Linken Linux checkout as current", () => {
    expect(POLICY).not.toContain("Linken App for Linux");
    expect(POLICY).toContain("No download is currently listed for sale on this site.");
  });

  it("states the code's retention limit, and the limit plus one week", () => {
    expect(DELIVERY_RETENTION_DAYS).toBe(365);
    expect(POLICY).toContain(`A weekly job deletes each checkout record ${DELIVERY_RETENTION_DAYS} days after you buy.`);
    expect(POLICY).toContain(`No record stays in our database longer than ${DELIVERY_RETENTION_DAYS + 7} days (our commitment).`);
  });

  it("is backed by a purge in the weekly RETENTION table", () => {
    const table = index.slice(index.indexOf("const RETENTION"), index.indexOf("\n];\n", index.indexOf("const RETENTION")));
    expect(table).toContain("purgeDeliveryCheckouts(db)");
  });

  it("matches the table: no name, email or IP address column", () => {
    const sql = read("migrations/0600_delivery_checkouts.sql").replace(/--[^\n]*/g, "");
    expect(sql).toContain("session_id");
    expect(sql).not.toMatch(/email|name|\bip/i);
    expect(POLICY).toContain("with no name, email or IP address");
  });

  it("says how long a link lasts, as delivery/link.ts sets it", () => {
    const ttl = Number(read("worker/delivery/link.ts").match(/export const LINK_TTL_S = (\d+);/)?.[1]);
    expect(POLICY).toContain(`Each download link works for ${ttl / 60} minutes`);
    expect(read("src/pages/download.astro")).toContain(`Each link works for ${ttl / 60} minutes.`);
  });
});
