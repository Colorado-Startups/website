// Header Connect MCP icon button and quick-connect popup. Runs against the built site.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Connect MCP" });
const opener = (page: Page) => page.locator(".site-header [data-connect-mcp-open]");

test.use({ viewport: { width: 1440, height: 900 } });

test("opens the Connect MCP popup with 5 focused pills, switches clients, copies URL, and closes with Escape", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(opener(page)).toBeVisible();
  await opener(page).click();

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-url")).toHaveText("https://coloradostartups.org/mcp");
  await expect(dialog(page).getByRole("link", { name: "Full setup guide" })).toHaveAttribute("href", "/connect/");

  const pillLabels = await dialog(page).locator("[data-mcp-client]").allTextContents();
  const expectedClients = [
    { id: "hermes", name: "Hermes" },
    { id: "zed", name: "Zed" },
    { id: "opencode", name: "OpenCode" },
    { id: "openhands", name: "OpenHands" },
    { id: "goose", name: "Goose" },
  ];
  expect(pillLabels.map((s) => s.trim())).toEqual(expectedClients.map((c) => c.name));
  for (const client of expectedClients) {
    const icon = dialog(page).locator(`[data-mcp-client='${client.id}'] .connect-mcp-dialog__pill-icon`);
    await expect(icon).toHaveAttribute("style", new RegExp(`/art/clients/${client.id}\\.svg`));
  }
  await expect(dialog(page).locator(".connect-mcp-dialog__foot")).toContainText("Need Devin, Antigravity,");

  // Hermes is selected by default.
  await expect(dialog(page).locator("#connect-mcp-code-hermes")).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-code-hermes")).toContainText("hermes mcp add coloradostartups --url");

  await dialog(page).getByRole("button", { name: "Zed", exact: true }).click();
  await expect(dialog(page).locator("[data-mcp-panel='zed']")).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-code-zed")).toContainText("https://coloradostartups.org/mcp");
  await expect(dialog(page).locator("#connect-mcp-code-zed")).toContainText("context_servers");
  await expect(dialog(page).locator("#connect-mcp-code-zed")).toContainText("settings.json");
  await expect(dialog(page).locator("[data-mcp-panel='zed'] button[data-mcp-copy]")).toHaveText("Copy prompt");
  await expect(dialog(page).locator("[data-mcp-panel='zed']")).not.toContainText("Settings › AI › MCP Servers");
  await expect(dialog(page).locator("[data-mcp-panel='zed']")).not.toContainText("Copy config");

  await dialog(page).getByRole("button", { name: "OpenCode", exact: true }).click();
  await expect(dialog(page).locator("#connect-mcp-code-opencode")).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-code-opencode")).toContainText("opencode mcp add coloradostartups --url");

  await dialog(page).getByRole("button", { name: "OpenHands", exact: true }).click();
  await expect(dialog(page).locator("#connect-mcp-code-openhands")).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-code-openhands")).toContainText("openhands mcp add coloradostartups --transport http");

  await dialog(page).getByRole("button", { name: "Goose", exact: true }).click();
  await expect(dialog(page).locator("[data-mcp-panel='goose']")).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-code-goose")).toContainText("https://coloradostartups.org/mcp");
  await expect(dialog(page).locator("#connect-mcp-code-goose")).toContainText("streamable_http");
  await expect(dialog(page).locator("#connect-mcp-code-goose")).toContainText("config.yaml");
  await expect(dialog(page).locator("[data-mcp-panel='goose'] button[data-mcp-copy]")).toHaveText("Copy prompt");
  await expect(dialog(page).locator("[data-mcp-panel='goose']")).not.toContainText("Open the sidebar");
  await expect(dialog(page).locator("[data-mcp-panel='goose']")).not.toContainText("Copy config");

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
        ".site-header .brand, #site-nav > ul > li > a, #site-nav > ul > li > details > summary, .site-header [data-ask-open], .site-header [data-connect-mcp-open], #site-nav [data-account-link], #site-nav .cta",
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

test("/connect/ hero fits cleanly inside 375 px mobile viewport with zero overflow", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto("/connect/");
  const metrics = await page.evaluate(() => {
    const copy = document.querySelector(".connect-hero__copy")?.getBoundingClientRect();
    const stage = document.querySelector(".connect-hero__stage")?.getBoundingClientRect();
    return {
      scrollWidth: document.documentElement.scrollWidth,
      copyRight: copy ? Math.round(copy.right) : 0,
      stageRight: stage ? Math.round(stage.right) : 0,
    };
  });
  expect(metrics.scrollWidth).toBeLessThanOrEqual(375);
  expect(metrics.copyRight).toBeLessThanOrEqual(376);
  expect(metrics.stageRight).toBeLessThanOrEqual(376);
});
