// What each purchase delivers: one row per (Stripe price, OS), naming the R2
// object the buyer downloads. Website#181.
//
// The delivery Worker is shared. Linken Pro's rows come from the linken-pro
// brief ("Delivery": the Worker keys each download on price ID and OS).
// Legallas Pro sends its rows the same way. A row is the whole contract: the
// app's release uploads its file to `key` in the cs-downloads bucket, and the
// download page offers it to anyone whose paid Checkout session bought `price`.
//
// A Stripe sandbox has its own price IDs. Its rows sit here beside the live
// ones while a sandbox purchase is tested, and leave once it passes.

export const OSES = ["mac", "windows", "linux"] as const;
export type Os = (typeof OSES)[number];

/** What the download page calls each OS. */
export const OS_LABELS: Readonly<Record<Os, string>> = {
  mac: "Mac",
  windows: "Windows",
  linux: "Linux",
};

export interface Product {
  /** Shown on the download page. */
  name: string;
  /** Where the install steps are, on this site. */
  install: string;
}

export const PRODUCTS = {
  "linken-pro": { name: "Linken Pro", install: "/linken-pro/#install" },
  // The Legallas Pro brief PR writes /legallas-pro/ (Legallas sync plan session, 2026-12-07).
  "legallas-pro": { name: "Legallas Pro", install: "/legallas-pro/#install" },
} as const satisfies Record<string, Product>;

export type ProductId = keyof typeof PRODUCTS;

export interface Delivery {
  /** A Stripe price ID (price_...). */
  price: string;
  product: ProductId;
  os: Os;
  /** The object's key in the cs-downloads bucket. */
  key: string;
  /** The file name the browser saves. */
  filename: string;
}

/** Linken Pro, $99 once (live product prod_Vld0vsKEzpdo68, linken-pro#76). */
const LINKEN_PRO_LIVE = "price_1Uk5kfJT5I2bDYFtWqSOEL6N";
/** Legallas Pro, $99 once (live product prod_Vle1kSpE3LOPx2). Mac and Windows only (owner, 2026-12-07). */
const LEGALLAS_PRO_LIVE = "price_1Uk6jLJT5I2bDYFt2NWF2QkA";

export const DELIVERIES: readonly Delivery[] = [
  { price: LINKEN_PRO_LIVE, product: "linken-pro", os: "mac", key: "linken-pro/1/Linken-Pro.dmg", filename: "Linken-Pro.dmg" },
  { price: LINKEN_PRO_LIVE, product: "linken-pro", os: "windows", key: "linken-pro/1/Linken-Pro-Setup.exe", filename: "Linken-Pro-Setup.exe" },
  { price: LINKEN_PRO_LIVE, product: "linken-pro", os: "linux", key: "linken-pro/1/Linken-Pro.AppImage", filename: "Linken-Pro.AppImage" },
  { price: LEGALLAS_PRO_LIVE, product: "legallas-pro", os: "mac", key: "legallas-pro/1/Legallas-Pro.dmg", filename: "Legallas-Pro.dmg" },
  { price: LEGALLAS_PRO_LIVE, product: "legallas-pro", os: "windows", key: "legallas-pro/1/Legallas-Pro-Setup.exe", filename: "Legallas-Pro-Setup.exe" },
];

/** The rows a set of purchased prices unlocks, in OSES order. */
export function deliveriesFor(prices: readonly string[], rows: readonly Delivery[] = DELIVERIES): Delivery[] {
  const bought = new Set(prices);
  return rows
    .filter((r) => bought.has(r.price))
    .sort((a, b) => OSES.indexOf(a.os) - OSES.indexOf(b.os));
}

/**
 * The rows grouped by product, in the order they come, with one row per OS in
 * each group (the first one wins).
 */
export function byProduct(rows: readonly Delivery[]): { product: ProductId; rows: Delivery[] }[] {
  const groups = new Map<ProductId, Map<Os, Delivery>>();
  for (const row of rows) {
    const group = groups.get(row.product) ?? new Map<Os, Delivery>();
    if (!group.has(row.os)) group.set(row.os, row);
    groups.set(row.product, group);
  }
  return [...groups].map(([product, group]) => ({ product, rows: [...group.values()] }));
}

/** The one row for a price and OS, if any. */
export function deliveryFor(price: string, os: string, rows: readonly Delivery[] = DELIVERIES): Delivery | undefined {
  return rows.find((r) => r.price === price && r.os === os);
}
