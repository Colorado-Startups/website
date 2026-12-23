import { describe, expect, it } from "vitest";

import {
  RESOURZEUS_DISCLOSURE,
  RESOURZEUS_PAGE,
  RESOURZEUS_REPO,
  CHECKOUT,
  isPlaceholder,
  storeProblem,
  STORES,
} from "../../../src/lib/resourzeus-app/resourzeus-app";

describe("resourzeus-app data & store URL validation", () => {
  it("keeps disclosure, repo link, and Open State metadata valid", () => {
    expect(RESOURZEUS_DISCLOSURE).toContain("AI agent");
    expect(RESOURZEUS_REPO).toMatch(/^https:\/\/github\.com\/Colorado-Startups\//);
    expect(RESOURZEUS_PAGE.slug).toBe("resourzeus");
    expect(RESOURZEUS_PAGE.openState.privacyLine).toBe("No one but you sees your data.");
    expect(CHECKOUT.mode).toBe("closed");
  });

  it("validates Mac App Store and Microsoft Store URLs strictly", () => {
    expect(STORES.every(isPlaceholder)).toBe(true);
    expect(storeProblem({ os: "mac", computer: "Mac", store: "Mac App Store", action: "Download", url: "https://apps.apple.com/us/app/test/id1234567890" })).toBeNull();
    expect(storeProblem({ os: "mac", computer: "Mac", store: "Mac App Store", action: "Download", url: "https://example.com/bad" })).not.toBeNull();
    expect(storeProblem({ os: "windows", computer: "Windows", store: "Microsoft Store", action: "Get", url: "https://apps.microsoft.com/detail/9N8JFFB6R9CN" })).toBeNull();
    expect(storeProblem({ os: "windows", computer: "Windows", store: "Microsoft Store", action: "Get", url: "https://apps.microsoft.com/detail/bad" })).not.toBeNull();
  });
});
