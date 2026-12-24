import { expect, test } from "@playwright/test";

// Board #13 Card C4: anonymous visitors on /, /login/, and /account/ must make
// 0 /api/auth/me calls, and unauthenticated /account/ must show the guest
// sign-in prompt without flashing private UI.

for (const route of ["/", "/login/", "/account/"]) {
  test(`${route} makes zero /api/auth/me requests for anonymous visitors`, async ({ page }) => {
    const authCalls: string[] = [];
    page.on("request", (req) => {
      const p = new URL(req.url()).pathname;
      if (p === "/api/auth/me" || p.startsWith("/api/account/")) {
        authCalls.push(p);
      }
    });
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    expect(authCalls).toEqual([]);
  });
}

test("/account/ shows guest prompt without private UI for unauthenticated visitors", async ({ page }) => {
  await page.goto("/account/");
  await expect(page.locator("[data-account-guest]")).toBeVisible();
  await expect(page.locator("[data-account-shell]")).toBeHidden();
});

test("/login/ switches between password, magic-link, and signup modes cleanly", async ({ page }) => {
  await page.goto("/login/");
  await expect(page.locator('[data-mode-panel="password"]')).toBeVisible();
  await page.locator('[data-mode-btn="magic"]').click();
  await expect(page.locator('[data-mode-panel="magic"]')).toBeVisible();
  await page.locator('[data-mode-btn="signup"]').click();
  await expect(page.locator('[data-mode-panel="signup"]')).toBeVisible();
});
