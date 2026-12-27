import { expect, test } from "@playwright/test";

// Board #13 Card C4 & WEB-1C: anonymous visitors on /, /login/, /account/, and
// /account/#security must make 0 /api/auth/* or /api/account/* calls, and
// unauthenticated /account/ must show the guest sign-in prompt without flashing
// private UI.

for (const route of ["/", "/login/", "/account/", "/account/#security", "/account/#ai-apps"]) {
  test(`${route} makes zero /api/auth/* or /api/account/* requests for anonymous visitors`, async ({ page }) => {
    const authCalls: string[] = [];
    page.on("request", (req) => {
      const p = new URL(req.url()).pathname;
      if (p.startsWith("/api/auth/") || p.startsWith("/api/account/")) {
        authCalls.push(p);
      }
    });
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    expect(authCalls).toEqual([]);
  });
}

test("/account/#ai-apps guest login link preserves ?tab=ai-apps", async ({ page }) => {
  await page.goto("/account/#ai-apps");
  await expect(page.locator("[data-account-guest]")).toBeVisible();
  await expect(page.locator("[data-account-shell]")).toBeHidden();
  await expect(page.locator("[data-guest-login-link]")).toHaveAttribute("href", "/login/?tab=ai-apps");
});

test("/account/#security guest login link preserves ?tab=security", async ({ page }) => {
  await page.goto("/account/#security");
  await expect(page.locator("[data-account-guest]")).toBeVisible();
  await expect(page.locator("[data-account-shell]")).toBeHidden();
  await expect(page.locator("[data-guest-login-link]")).toHaveAttribute("href", "/login/?tab=security");
});

test("/account/ shows guest prompt without private UI for unauthenticated visitors", async ({ page }) => {
  await page.goto("/account/");
  await expect(page.locator("[data-account-guest]")).toBeVisible();
  await expect(page.locator("[data-account-shell]")).toBeHidden();
});

test("/login/ renders Open Core 7 primary providers without the AI desktop grid", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/login/");
  const primary = await page.locator('[data-oauth-group="primary"] [data-provider]').evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-provider")),
  );
  expect(primary).toEqual(["huggingface", "github", "civitai", "gitlab", "orcid", "bluesky", "discord"]);
  await expect(page.locator('[data-oauth-group="ai-apps"]')).toHaveCount(0);
  await expect(page.locator("#mcp-app-panel")).toHaveCount(0);
  const overflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflows).toBe(false);
});

test("/login/ switches between password, magic-link, and signup modes cleanly", async ({ page }) => {
  await page.goto("/login/");
  await expect(page.locator('[data-mode-panel="password"]')).toBeVisible();
  await page.locator('[data-mode-btn="magic"]').click();
  await expect(page.locator('[data-mode-panel="magic"]')).toBeVisible();
  await page.locator('[data-mode-btn="signup"]').click();
  await expect(page.locator('[data-mode-panel="signup"]')).toBeVisible();
});

test("anonymous /oauth/authorize/ redirects to /login/?next=... with zero auth API calls", async ({ page }) => {
  const apiCalls: string[] = [];
  page.on("request", (req) => {
    const p = new URL(req.url()).pathname;
    if (p.startsWith("/api/auth/") || p.startsWith("/api/ai-oauth/")) {
      apiCalls.push(p);
    }
  });
  const authzPath =
    "/oauth/authorize/?response_type=code&client_id=https%3A%2F%2Fdemo-mcp.example%2Fmeta.json";
  await page.goto(authzPath);
  await page.waitForURL(/\/login\/\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toBe(authzPath);
  expect(apiCalls).toEqual([]);
});
