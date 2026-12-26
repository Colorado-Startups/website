// Header Connect MCP icon button and quick-connect popup. Runs against the built site.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Connect MCP" });
const opener = (page: Page) => page.locator(".site-header [data-connect-mcp-open]");

test.use({ viewport: { width: 1440, height: 900 } });

test("opens the Connect MCP popup with benefits, 5 desktop AI prompts, Open State note, and Full setup guide button", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(opener(page)).toBeVisible();
  await opener(page).click();

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-url")).toHaveCount(0);
  await expect(dialog(page).getByRole("button", { name: "Copy URL" })).toHaveCount(0);
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Live Colorado data");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Zero manual setup");
  await expect(dialog(page).locator(".connect-mcp-dialog__open-state")).toContainText("Colorado is the Open State.");
  await expect(dialog(page).locator(".connect-mcp-dialog__open-state")).toContainText(
    "Open Weight Models and Open Source Training Data",
  );
  await expect(dialog(page).getByRole("link", { name: "Full setup guide" })).toHaveAttribute("href", "/connect/");

  const pillLabels = await dialog(page).locator("[data-mcp-client]").allTextContents();
  const expectedClients = [
    { id: "hermes", name: "Hermes", snippet: ["~/.hermes/config.yaml", "mcp_servers"] },
    { id: "zed", name: "Zed", snippet: ["context_servers", "settings.json"] },
    { id: "opencode", name: "OpenCode", snippet: ["opencode.json", "oauth: false"] },
    { id: "openhands", name: "OpenHands", snippet: ["Customize > MCP Servers > Add custom server", "Authentication: None"] },
    { id: "goose", name: "Goose", snippet: ["streamable_http", "config.yaml"] },
  ];
  expect(pillLabels.map((s) => s.trim())).toEqual(expectedClients.map((c) => c.name));
  for (const client of expectedClients) {
    const icon = dialog(page).locator(`[data-mcp-client='${client.id}'] .connect-mcp-dialog__pill-icon`);
    await expect(icon).toHaveAttribute("style", new RegExp(`/art/clients/${client.id}\\.svg`));
  }
  await expect(dialog(page).locator(".connect-mcp-dialog__foot")).toContainText("Using another AI desktop app like Devin, Antigravity,");
  await expect(dialog(page)).not.toContainText("Copy command");
  await expect(dialog(page)).not.toContainText("Copy config");

  for (const client of expectedClients) {
    if (client.id !== "hermes") {
      await dialog(page).getByRole("button", { name: client.name, exact: true }).click();
    }
    const panel = dialog(page).locator(`[data-mcp-panel='${client.id}']`);
    await expect(panel).toBeVisible();
    await expect(dialog(page).locator(`#connect-mcp-code-${client.id}`)).toContainText("https://coloradostartups.org/mcp");
    for (const token of client.snippet) {
      await expect(dialog(page).locator(`#connect-mcp-code-${client.id}`)).toContainText(token);
    }
    await expect(panel.locator("button[data-mcp-copy]")).toHaveText("Copy prompt");
  }

  await expect(dialog(page).locator("[data-mcp-panel='zed']")).not.toContainText("Settings › AI › MCP Servers");
  await expect(dialog(page).locator("[data-mcp-panel='goose']")).not.toContainText("Open the sidebar");

  const copyBtn = dialog(page).locator("[data-mcp-panel='goose'] button[data-mcp-copy]");
  await copyBtn.click();
  await expect(copyBtn).toHaveText("Copied");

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
