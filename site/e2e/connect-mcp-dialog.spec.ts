// Header Connect MCP icon button and quick-connect popup. Runs against the built site.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Connect MCP" });
const opener = (page: Page) => page.locator(".site-header [data-connect-mcp-open]");

test.use({ viewport: { width: 1440, height: 900 } });

test("opens the Connect MCP popup, switches clients, copies URL, and closes with Escape", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(opener(page)).toBeVisible();
  await opener(page).click();

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-url")).toHaveText("https://coloradostartups.org/mcp");
  await expect(dialog(page).getByRole("link", { name: "Full setup guide" })).toHaveAttribute("href", "/connect/");

  await dialog(page).getByRole("button", { name: "Claude Code", exact: true }).click();
  await expect(dialog(page).locator("#connect-mcp-code-claude-code")).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-code-claude-code")).toContainText("claude mcp add --transport http");

  await dialog(page).getByRole("button", { name: "Claude", exact: true }).click();
  await expect(dialog(page).locator("[data-mcp-panel='claude']")).toBeVisible();
  await expect(dialog(page).locator("[data-mcp-panel='claude']")).toContainText("No sign in");

  await dialog(page).getByRole("button", { name: "Claude Code JSON", exact: true }).click();
  const claudeJson = JSON.parse((await dialog(page).locator("#connect-mcp-code-claude-code-json").textContent()) ?? "{}");
  expect(claudeJson.mcpServers.coloradostartups).toEqual({
    type: "http",
    url: "https://coloradostartups.org/mcp",
  });

  await dialog(page).getByRole("button", { name: "Gemini JSON", exact: true }).click();
  const geminiJson = JSON.parse((await dialog(page).locator("#connect-mcp-code-gemini-json").textContent()) ?? "{}");
  expect(geminiJson.mcpServers.coloradostartups).toEqual({
    httpUrl: "https://coloradostartups.org/mcp",
  });

  const copyBtn = dialog(page).getByRole("button", { name: "Copy URL" });
  await copyBtn.click();
  await expect(dialog(page).locator("[data-mcp-copy='connect-mcp-url']")).toHaveText("Copied");

  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();
});

for (const width of [1200, 1280, 1440]) {
  test(`at ${width} px the header stays one row with Search and Connect MCP`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.locator(".site-header .menu-toggle")).toBeHidden();
    const middles = await page
      .locator(
        ".site-header .brand, #site-nav > ul > li > a, #site-nav > ul > li > details > summary, .site-header [data-ask-open], .site-header [data-connect-mcp-open], .site-header [data-region-open], #site-nav .cta",
      )
      .evaluateAll((els) =>
        els.map((el) => {
          const box = el.getBoundingClientRect();
          return Math.round(box.top + box.height / 2);
        }),
      );
    for (const middle of middles) expect(Math.abs(middle - middles[0]!)).toBeLessThanOrEqual(6);
  });
}

test("in the phone menu, Escape closes Connect MCP and keeps the menu open", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Close menu" })).toBeVisible();
});

test("the open Connect MCP dialog passes axe", async ({ page }) => {
  await page.goto("/");
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  const results = await new AxeBuilder({ page }).include(".connect-mcp-dialog").analyze();
  expect(results.violations).toEqual([]);
});
