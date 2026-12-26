import { describe, expect, it } from "vitest";

import { AngelInvestorEntrySchema } from "../../../packages/shared/src/angel-investors";

const BASE = {
  id: "alex-example",
  name: "Alex Example",
  website: "https://example.org/alex",
  hq_city: "Boulder",
  region: "photon-mountain" as const,
  stages: ["seed" as const],
  sectors: ["Software"],
  description: "Colorado founder investing personally in early software teams.",
  sources: ["https://example.org/alex"],
};

describe("AngelInvestorEntrySchema linkedin validation", () => {
  it("accepts valid https linkedin.com/in/ URLs and optional omission", () => {
    expect(AngelInvestorEntrySchema.safeParse(BASE).success).toBe(true);
    expect(
      AngelInvestorEntrySchema.safeParse({ ...BASE, linkedin: "https://www.linkedin.com/in/alex-example/" }).success,
    ).toBe(true);
    expect(
      AngelInvestorEntrySchema.safeParse({ ...BASE, linkedin: "https://linkedin.com/in/alex-example" }).success,
    ).toBe(true);
  });

  it("rejects malformed, empty, non-https, userinfo, non-profile, and encoded URLs without throwing", () => {
    const invalid = [
      "",
      "not-a-url",
      "http://www.linkedin.com/in/alex-example",
      "https://user:pass@www.linkedin.com/in/alex-example",
      "https://www.linkedin.com/company/example",
      "https://www.linkedin.com/in/alex-example/extra",
      "https://www.linkedin.com/in/alex-example?trk=foo",
      "https://www.linkedin.com/in/alex%20example",
      "https://www.linkedin.com/in/alex%40example",
      "https://example.org/in/alex-example",
    ];
    for (const url of invalid) {
      const result = AngelInvestorEntrySchema.safeParse({ ...BASE, linkedin: url });
      expect(result.success, url).toBe(false);
    }
  });
});
