import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

// #724, the Startup Resources consistency row: the canonical perks & credits
// catalog links back to Startup Resources by its one name (#141).

describe("/perks/", () => {
  const main = new DOMParser().parseFromString(readDist("perks/index.html"), "text/html").querySelector("main")!;

  it("calls the directory Startup Resources and omits circular guide links", () => {
    expect(main.textContent).not.toMatch(/Map Room/);
    expect(main.querySelector('section a[href="/ecosystem-canvas/"]')?.textContent?.trim()).toBe("Startup Resources");
    expect(main.querySelector('a[href="/guides/startup-credits/"]')).toBeNull();
  });
});
