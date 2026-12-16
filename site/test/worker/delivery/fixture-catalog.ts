import type { Catalog, Delivery } from "../../../worker/delivery/catalog";

export const FIXTURE_PRICE = "price_FixtureLinux";
export const FIXTURE_OTHER_PRICE = "price_FixtureOther";

export const FIXTURE_PRODUCTS = {
  "fixture-pro": { name: "Fixture App", install: "/fixture-app/#install" },
  "fixture-other": { name: "Fixture Other", install: "/fixture-other/#install" },
} as const;

export type FixtureProductId = keyof typeof FIXTURE_PRODUCTS;

export const FIXTURE_ROWS: readonly Delivery<FixtureProductId>[] = [
  { price: FIXTURE_PRICE, product: "fixture-pro", os: "linux", key: "fixture-pro/1/Fixture.AppImage", filename: "Fixture.AppImage" },
  { price: FIXTURE_OTHER_PRICE, product: "fixture-other", os: "mac", key: "fixture-other/1/Fixture.dmg", filename: "Fixture.dmg" },
  { price: FIXTURE_OTHER_PRICE, product: "fixture-other", os: "windows", key: "fixture-other/1/Fixture.exe", filename: "Fixture.exe" },
];

export const FIXTURE_CATALOG: Catalog<FixtureProductId> = { products: FIXTURE_PRODUCTS, rows: FIXTURE_ROWS };
