// What each purchase delivers: one row per (Stripe price, OS), naming the R2
// object the buyer downloads. Website#181.
//
// The shared delivery Worker's legacy Linken App row comes from linken-app#76.
// Current distribution is paid Mac/Windows stores plus free OSS Linux.
// Audit existing purchases and R2 uploads before retiring the legacy paid row.
// Current product decisions live in linken-app/docs/brief.md.
// Another product sends its rows the same way. A row is the whole contract: the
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

// The legacy product id and R2 object names are delivery identities, not the
// repository name. Reconcile purchase obligations before changing these keys.
export const PRODUCTS = {
  "linken-pro": { name: "Linken App", install: "/linken-app/#install" },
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

/** Legacy Linken App delivery price (linken-app#76). */
const LINKEN_APP_LIVE = "price_1Uk5kfJT5I2bDYFtWqSOEL6N";

export const DELIVERIES: readonly Delivery[] = [
  { price: LINKEN_APP_LIVE, product: "linken-pro", os: "linux", key: "linken-pro/1/Linken-Pro.AppImage", filename: "Linken-Pro.AppImage" },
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
