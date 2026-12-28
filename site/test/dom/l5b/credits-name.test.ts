import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

// #724, the Startup Resources consistency row: the separated perks and credits
// catalogs link back to Startup Resources by its one name (#141).

describe.each([
  ["/perks/", "perks/index.html"],
  ["/startup-credits/", "startup-credits/index.html"],
] as const)("%s", (_route, file) => {
  const main = new DOMParser().parseFromString(readDist(file), "text/html").querySelector("main")!;

  it("calls the directory Startup Resources and omits circular guide links", () => {
    expect(main.textContent).not.toMatch(/Map Room/);
    expect(main.querySelector('section a[href="/ecosystem-canvas/"]')?.textContent?.trim()).toBe("Startup Resources");
    expect(main.querySelector('a[href="/guides/startup-credits/"]')).toBeNull();
  });
});
