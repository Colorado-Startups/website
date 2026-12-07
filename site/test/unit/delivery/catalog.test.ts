// Website#181: the delivery catalog and the privacy promise about its records.
// The catalog is the contract with each app's release: one R2 object per
// (price, OS). If the privacy test fails, the code changed under a promise in
// data/legal/privacy.md: fix the code or the policy in the same PR.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { byProduct, DELIVERIES, deliveriesFor, deliveryFor, OSES, PRODUCTS, type Delivery, type ProductId } from "../../../worker/delivery/catalog";
import { DELIVERY_RETENTION_DAYS } from "../../../worker/delivery/store";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (rel: string) => readFileSync(path.join(SITE, rel), "utf8");
const LINKEN_PRO_LIVE = "price_1Uk5kfJT5I2bDYFtWqSOEL6N";
const LEGALLAS_PRO_LIVE = "price_1Uk6jLJT5I2bDYFt2NWF2QkA";

describe("the delivery catalog", () => {
  it("has one row per (price, OS) and one object per row", () => {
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

  it("groups a checkout's rows by product, one row per OS, so a two-product checkout loses neither", () => {
    const linken = DELIVERIES.filter((r) => r.product === "linken-pro");
    // A second product, as Legallas Pro's rows will be, made up for the test.
    const other: Delivery[] = [
      { price: "price_Other", product: "other-pro" as ProductId, os: "mac", key: "other-pro/1/Other.dmg", filename: "Other.dmg" },
      { price: "price_Other", product: "other-pro" as ProductId, os: "windows", key: "other-pro/1/Other.exe", filename: "Other.exe" },
    ];
    const groups = byProduct([...linken, ...other, linken[0]!]);
    expect(groups.map((g) => [g.product, g.rows.map((r) => r.os)])).toEqual([
      ["linken-pro", ["linux"]],
      ["other-pro", ["mac", "windows"]],
    ]);
  });

  it("points each product at install steps on this site", () => {
    for (const p of Object.values(PRODUCTS)) expect(p.install).toMatch(/^\/[a-z0-9/-]*(#[a-z-]+)?$/);
  });

  it("delivers Linken Pro's live price on linux only: Mac and Windows sell in the app stores", () => {
    expect(deliveriesFor([LINKEN_PRO_LIVE]).map((r) => r.os)).toEqual(["linux"]);
    expect(deliveryFor(LINKEN_PRO_LIVE, "linux")?.filename).toBe("Linken-Pro.AppImage");
    expect(deliveryFor(LINKEN_PRO_LIVE, "mac")).toBeUndefined();
    expect(deliveryFor(LINKEN_PRO_LIVE, "windows")).toBeUndefined();
  });

  it("delivers Legallas Pro's live price on mac and windows only", () => {
    expect(deliveriesFor([LEGALLAS_PRO_LIVE]).map((r) => r.os)).toEqual(["mac", "windows"]);
    expect(deliveryFor(LEGALLAS_PRO_LIVE, "linux")).toBeUndefined();
  });

  it("finds nothing for a price it does not sell, or an OS it does not know", () => {
    expect(deliveriesFor(["price_unknown"])).toEqual([]);
    expect(deliveryFor(LINKEN_PRO_LIVE, "android")).toBeUndefined();
  });
});

describe("the privacy policy's buying section", () => {
  const POLICY = read("../data/legal/privacy.md");
  const index = read("worker/index.ts");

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
