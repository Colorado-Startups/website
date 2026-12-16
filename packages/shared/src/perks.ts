// Startup perk contracts. The shape follows the Colorado-Startups/perks catalog and
// adds the public category used by the site's open-data export.

import * as z from "zod";

import { SlugSchema } from "./resource";

export const PERK_CATEGORIES = [
  "cloud-gpu",
  "ai-inference",
  "dev-tools",
  "analytics",
  "finance-legal",
  "design-productivity",
  "security",
  "other",
] as const;
export type PerkCategory = (typeof PERK_CATEGORIES)[number];

export const PERK_BUCKETS = ["incorporated", "funded_or_partner"] as const;
export type PerkBucket = (typeof PERK_BUCKETS)[number];

export const PERK_COVERS = ["cpu", "gpu", "inference", "other"] as const;
export type PerkCover = (typeof PERK_COVERS)[number];

export const PerkTrapsSchema = z.object({
  // null when the provider's page does not say.
  card_required: z.boolean().nullable(),
  expiry: z.string().min(1).nullable(),
  // What happens to usage past the credits.
  overage: z.enum(["stops", "bills", "unknown"]),
  // Whether the offer's terms let the provider train on user data; null when they do not say.
  trains_on_data: z.boolean().nullable(),
  other: z.array(z.string().min(1)),
});
export type PerkTraps = z.infer<typeof PerkTrapsSchema>;

export const OpenPerkSchema = z
  .object({
    id: SlugSchema,
    program: z.string().min(1).max(180),
    provider: z.string().min(1).max(120),
    bucket: z.enum(PERK_BUCKETS),
    category: z.enum(PERK_CATEGORIES),
    credit_first: z.number().int().positive().nullable(),
    credit_max: z.number().int().positive().nullable(),
    amount_note: z.string().min(1),
    covers: z.array(z.enum(PERK_COVERS)).min(1),
    requirements: z.array(z.string().min(1)).min(1),
    funding_rule: z.string().min(1),
    term: z.string().min(1).nullable(),
    traps: PerkTrapsSchema,
    link: z.url({ protocol: /^https$/ }),
    source: z.url({ protocol: /^https$/ }),
    checked: z.iso.date(),
    apply_steps: z.array(z.string().min(1)).min(2).max(5),
    // The public page or canonical URL where Colorado Startups presents the perk.
    url: z.string().min(1),
  })
  .refine((p) => p.credit_first === null || p.credit_max === null || p.credit_first <= p.credit_max, {
    message: "credit_first is more than credit_max",
    path: ["credit_first"],
  });
export type OpenPerk = z.infer<typeof OpenPerkSchema>;
