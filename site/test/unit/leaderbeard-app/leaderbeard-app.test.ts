import { describe, expect, it } from "vitest";

import {
  LEADERBEARD_DISCLOSURE,
  LEADERBEARD_PAGE,
  LEADERBEARD_REPO,
  CHECKOUT,
  isPlaceholder,
  storeProblem,
  STORES,
} from "../../../src/lib/leaderbeard-app/leaderbeard-app";

describe("leaderbeard-app data & store URL validation", () => {
  it("keeps disclosure, repo link, and Open State metadata valid", () => {
    expect(LEADERBEARD_DISCLOSURE).toContain("AI agent");
    expect(LEADERBEARD_REPO).toMatch(/^https:\/\/github\.com\/Colorado-Startups\//);
    expect(LEADERBEARD_PAGE.slug).toBe("leaderbeard");
    expect(LEADERBEARD_PAGE.openState.privacyLine).toBe("No one but you sees your data.");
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
