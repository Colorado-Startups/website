// What each purchase delivers: one row per (Stripe price, OS), naming the R2
// object the buyer downloads. Website#181.
//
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

export const PRODUCTS = {} as const satisfies Record<string, Product>;

export type ProductId = keyof typeof PRODUCTS;

export interface Delivery<P extends string = ProductId> {
  /** A Stripe price ID (price_...). */
  price: string;
  product: P;
  os: Os;
  /** The object's key in the cs-downloads bucket. */
  key: string;
  /** The file name the browser saves. */
  filename: string;
}

export interface Catalog<P extends string = ProductId> {
  products: Readonly<Record<P, Product>>;
  rows: readonly Delivery<P>[];
}

export const DELIVERIES: readonly Delivery[] = [];

export const CATALOG: Catalog = { products: PRODUCTS, rows: DELIVERIES };

/** The rows a set of purchased prices unlocks, in OSES order. */
export function deliveriesFor<P extends string>(prices: readonly string[], rows: readonly Delivery<P>[]): Delivery<P>[] {
  const bought = new Set(prices);
  return rows
    .filter((r) => bought.has(r.price))
    .sort((a, b) => OSES.indexOf(a.os) - OSES.indexOf(b.os));
}

/**
 * The rows grouped by product, in the order they come, with one row per OS in
 * each group (the first one wins).
 */
export function byProduct<P extends string>(rows: readonly Delivery<P>[]): { product: P; rows: Delivery<P>[] }[] {
  const groups = new Map<P, Map<Os, Delivery<P>>>();
  for (const row of rows) {
    const group = groups.get(row.product) ?? new Map<Os, Delivery<P>>();
    if (!group.has(row.os)) group.set(row.os, row);
    groups.set(row.product, group);
  }
  return [...groups].map(([product, group]) => ({ product, rows: [...group.values()] }));
}

/** The one row for a price and OS, if any. */
export function deliveryFor<P extends string>(price: string, os: string, rows: readonly Delivery<P>[]): Delivery<P> | undefined {
  return rows.find((r) => r.price === price && r.os === os);
}
