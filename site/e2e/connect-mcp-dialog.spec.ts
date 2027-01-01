// Header Connect your AI icon button and quick-connect popup. Runs against the built site.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Connect your AI" });
const opener = (page: Page) => page.locator(".site-header [data-connect-mcp-open]");

test.use({ viewport: { width: 1440, height: 900 } });

test("opens the Connect your AI popup with guest login gate first, then unlocks benefits, Open State note, Top 7 pill groups, and /account/#ai-apps shortcut when signed in", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(opener(page)).toBeVisible();
  await opener(page).click();

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator("#connect-mcp-url")).toHaveCount(0);
  await expect(dialog(page).locator(".connect-mcp-dialog__label")).toHaveCount(0);
  await expect(dialog(page).locator(".connect-mcp-dialog__close")).toBeFocused();
  expect(await dialog(page).evaluate((el) => el.scrollTop)).toBe(0);

  // Guest state: login/signup gate visible, setup content and account link hidden.
  const gate = dialog(page).locator("[data-mcp-auth-gate]");
  await expect(gate).toBeVisible();
  await expect(gate.getByRole("link", { name: "Create free account" })).toHaveAttribute(
    "href",
    "/login/?mode=signup&next=%2Fconnect%2F",
  );
  await expect(gate.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login/?next=%2Fconnect%2F");
  await expect(dialog(page).locator("[data-mcp-auth-content]")).toBeHidden();
  await expect(dialog(page).locator("[data-mcp-account-link]")).toBeHidden();
  await expect(dialog(page).getByRole("link", { name: "Full setup guide" })).toHaveAttribute("href", "/connect/");

  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();

  // Signed-in cookie hint unlocks setup panels and /account/#ai-apps shortcut without extra requests.
  await page.evaluate(() => {
    document.cookie = "cs_logged_in=1; path=/";
  });
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(gate).toBeHidden();
  await expect(dialog(page).locator("[data-mcp-auth-content]")).toBeVisible();

  const manageLink = dialog(page).locator("[data-mcp-account-link]");
  await expect(manageLink).toBeVisible();
  await expect(manageLink).toHaveAttribute("href", "/account/#ai-apps");

  const details = dialog(page).locator(".connect-mcp-dialog__details");
  await expect(details).not.toHaveAttribute("open", "");
  await details.locator(".connect-mcp-dialog__details-summary").click();
  await expect(details).toHaveAttribute("open", "");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Live Colorado data");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Contribute to the community");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("GitHub repos");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Leaderboards");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Resources");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Events");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Colympus");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("Founders Guild");
  await expect(dialog(page).locator(".connect-mcp-dialog__benefits")).toContainText("OAuth 2.1 setup");
  await details.locator(".connect-mcp-dialog__details-summary").click();
  await expect(details).not.toHaveAttribute("open", "");

  const openState = dialog(page).locator(".connect-mcp-dialog__open-state");
  await expect(openState).toContainText("Colorado is the Open State.");
  await expect(openState).toContainText("Colorado Startups open-sources everything we build.");
  await expect(openState).not.toContainText("steady nudge");
  await expect(dialog(page).locator("[data-alignment-meter]")).toHaveAttribute("data-active-side", "light");
  await expect(dialog(page).locator("[data-dark-side-note]")).toContainText(
    "Using closed models? Well that's your choice, we're here to give you a steady nudge back toward the Light Side.",
  );
  const sectionChildren = await dialog(page)
    .locator(".connect-mcp-dialog__section > *")
    .evaluateAll((els) => els.map((el) => el.className));
  expect(sectionChildren.slice(0, 3)).toEqual([
    "connect-mcp-dialog__open-state",
    "connect-mcp-dialog__group",
    "connect-mcp-dialog__group",
  ]);

  const openClients = [
    { id: "opencode", name: "OpenCode", copyLabel: "Copy prompt", snippet: ["opencode.json", "OAuth 2.1"] },
    { id: "zed", name: "Zed", copyLabel: "Copy prompt", snippet: ["context_servers", "settings.json"] },
    { id: "deepseek-harness", name: "DeepSeek Harness", copyLabel: "Copy prompt", snippet: ["@deepseek-ai/dsh-mcp-client", "streamable-http"] },
    { id: "cline", name: "Cline", copyLabel: "Copy prompt", snippet: ["cline_mcp_settings.json", "streamableHttp"] },
    { id: "open-webui", name: "Open WebUI", copyLabel: "Copy prompt", snippet: ["Open WebUI", "OAuth 2.1"] },
    { id: "goose", name: "Goose", copyLabel: "Copy prompt", snippet: ["streamable_http", "config.yaml"] },
    { id: "hermes", name: "Hermes", copyLabel: "Copy prompt", snippet: ["~/.hermes/config.yaml", "mcp_servers"] },
  ];
  const closedClients = [
    { id: "openai", name: "ChatGPT", copyLabel: "Copy prompt", snippet: ["ChatGPT", "https://coloradostartups.org/mcp"] },
    { id: "gemini", name: "Gemini", copyLabel: "Copy prompt", snippet: ["Gemini", "https://coloradostartups.org/mcp"] },
    { id: "claude", name: "Claude", copyLabel: "Copy prompt", snippet: ["Claude", "https://coloradostartups.org/mcp"] },
    { id: "codex", name: "Codex", copyLabel: "Copy prompt", snippet: ["~/.codex/config.toml", "mcp_servers"] },
    { id: "github-copilot", name: "GitHub Copilot", copyLabel: "Copy prompt", snippet: ["GitHub Copilot", "https://coloradostartups.org/mcp"] },
    { id: "m365-copilot", name: "Microsoft Copilot", copyLabel: "Copy prompt", snippet: ["Microsoft Copilot", "https://coloradostartups.org/mcp"] },
    { id: "grok-chat", name: "Grok", copyLabel: "Copy prompt", snippet: ["grok.com/connectors", "https://coloradostartups.org/mcp"] },
  ];
  const allClients = [...openClients, ...closedClients];

  const openLabels = await dialog(page).locator('[data-mcp-pill-group="open"] [data-mcp-client]').allTextContents();
  const closedLabels = await dialog(page).locator('[data-mcp-pill-group="desktop"] [data-mcp-client]').allTextContents();
  expect(openLabels.map((s) => s.trim())).toEqual(openClients.map((c) => c.name));
  expect(closedLabels.map((s) => s.trim())).toEqual(closedClients.map((c) => c.name));

  for (const client of allClients) {
    const img = dialog(page).locator(`[data-mcp-client='${client.id}'] .connect-mcp-dialog__pill-icon img`);
    const expectedIcon = client.id === "grok-chat" ? "/art/clients/grok.svg" : `/art/clients/${client.id}.svg`;
    await expect(img).toHaveAttribute("src", expectedIcon);
  }
  await expect(dialog(page).locator(".connect-mcp-dialog__foot")).toContainText(
    "Need CLI commands, more MCP apps, or Hero Agent servers?",
  );
  await expect(dialog(page)).not.toContainText("Copy command");
  await expect(dialog(page)).not.toContainText("Copy config");

  for (const client of [openClients[0]!, openClients[1]!, openClients[4]!, openClients[6]!, closedClients[2]!, closedClients[6]!]) {
    if (client.id !== "opencode") {
      await dialog(page).getByRole("button", { name: client.name, exact: true }).click();
    }
    const panel = dialog(page).locator(`[data-mcp-panel='${client.id}']`);
    await expect(panel).toBeVisible();
    await expect(dialog(page).locator(`#connect-mcp-code-${client.id}`)).toContainText("https://coloradostartups.org/mcp");
    for (const token of client.snippet) {
      await expect(dialog(page).locator(`#connect-mcp-code-${client.id}`)).toContainText(token);
    }
    await expect(panel.locator("button[data-mcp-copy]")).toHaveText(client.copyLabel);
  }

  await expect(dialog(page).locator("[data-mcp-panel='zed']")).not.toContainText("Settings › AI › MCP Servers");
  await expect(dialog(page).locator("[data-mcp-panel='goose']")).not.toContainText("Open the sidebar");

  await dialog(page).getByRole("button", { name: "Claude", exact: true }).click();
  await expect(dialog(page).locator("[data-alignment-meter]")).toHaveAttribute("data-active-side", "dark");
  await dialog(page).locator("[data-mcp-panel='claude'] [data-mcp-switch-light='opencode']").click();
  await expect(dialog(page).locator("[data-alignment-meter]")).toHaveAttribute("data-active-side", "light");
  await expect(dialog(page).locator("[data-mcp-panel='opencode']")).toBeVisible();

  await dialog(page).getByRole("button", { name: "Zed", exact: true }).click();
  const copyBtn = dialog(page).locator("[data-mcp-panel='zed'] button[data-mcp-copy]");
  await copyBtn.click();
  await expect(copyBtn).toHaveText("Copied");

  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await page.evaluate(() => {
    document.cookie = "cs_logged_in=; Max-Age=0; path=/";
  });
});

for (const width of [1200, 1280, 1440]) {
  test(`at ${width} px the header stays one row with Search and Connect your AI`, async ({ page }) => {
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

test("at 1280x900 desktop the guest gate and signed-in quick-connect flow fit above the fold with zero vertical scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator(".connect-mcp-dialog__close")).toBeFocused();
  const guestMetrics = await dialog(page).evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
    };
  });
  expect(guestMetrics.scrollTop).toBe(0);
  expect(guestMetrics.scrollHeight).toBeLessThanOrEqual(guestMetrics.clientHeight);
  expect(guestMetrics.top).toBeGreaterThanOrEqual(0);
  expect(guestMetrics.bottom).toBeLessThanOrEqual(900);
  await page.keyboard.press("Escape");

  await page.evaluate(() => {
    document.cookie = "cs_logged_in=1; path=/";
  });
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator("[data-mcp-auth-content]")).toBeVisible();

  const metrics = await dialog(page).evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const footCopy = el.querySelector<HTMLElement>(".connect-mcp-dialog__foot-copy")!;
    const range = document.createRange();
    range.selectNodeContents(footCopy);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const lineTops = new Set(rects.map((r) => Math.round(r.top)));
    const selectors = [
      "#connect-mcp-dialog-title",
      ".connect-mcp-dialog__lede",
      ".connect-mcp-dialog__open-state",
      '[data-mcp-pill-group="open"]',
      '[data-mcp-pill-group="desktop"]',
      "[data-mcp-panel]:not([hidden]) .connect-mcp-dialog__code",
      "[data-mcp-panel]:not([hidden]) [data-mcp-copy]",
      ".connect-mcp-dialog__foot",
    ];
    const bottoms = Object.fromEntries(
      selectors.map((sel) => [sel, Math.round(el.querySelector(sel)!.getBoundingClientRect().bottom)]),
    );
    return {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
      footCopyLines: lineTops.size,
      bottoms,
    };
  });

  expect(metrics.scrollTop).toBe(0);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(900);
  expect(metrics.footCopyLines).toBe(1);
  for (const [, bottom] of Object.entries(metrics.bottoms)) {
    expect(bottom).toBeLessThanOrEqual(900);
  }
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    document.cookie = "cs_logged_in=; Max-Age=0; path=/";
  });
});

test("in the phone menu, Escape closes Connect your AI and keeps the menu open", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator(".connect-mcp-dialog__close")).toBeFocused();
  expect(await dialog(page).evaluate((el) => el.scrollTop)).toBe(0);
  const mobileMetrics = await dialog(page).evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(mobileMetrics.scrollWidth).toBeLessThanOrEqual(mobileMetrics.clientWidth);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Close menu" })).toBeVisible();

  await page.evaluate(() => {
    document.cookie = "cs_logged_in=1; path=/";
  });
  await opener(page).click();
  await expect(dialog(page).locator("[data-mcp-auth-content]")).toBeVisible();
  const signedInMetrics = await dialog(page).evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    minPillHeight: Math.min(...[...el.querySelectorAll(".connect-mcp-dialog__pill")].map((p) => p.getBoundingClientRect().height)),
    summaryHeight: el.querySelector(".connect-mcp-dialog__details-summary")!.getBoundingClientRect().height,
  }));
  expect(signedInMetrics.scrollWidth).toBeLessThanOrEqual(signedInMetrics.clientWidth);
  expect(signedInMetrics.minPillHeight).toBeGreaterThanOrEqual(44);
  expect(signedInMetrics.summaryHeight).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Close menu" })).toBeVisible();
  await page.evaluate(() => {
    document.cookie = "cs_logged_in=; Max-Age=0; path=/";
  });
});

test("the open Connect your AI dialog passes axe for both guest and signed-in views", async ({ page }) => {
  await page.goto("/");
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator("[data-mcp-auth-gate]")).toBeVisible();
  const guestResults = await new AxeBuilder({ page }).include(".connect-mcp-dialog").analyze();
  expect(guestResults.violations).toEqual([]);
  await page.keyboard.press("Escape");

  await page.evaluate(() => {
    document.cookie = "cs_logged_in=1; path=/";
  });
  await opener(page).click();
  await expect(dialog(page).locator("[data-mcp-auth-content]")).toBeVisible();
  const memberResults = await new AxeBuilder({ page }).include(".connect-mcp-dialog").analyze();
  expect(memberResults.violations).toEqual([]);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    document.cookie = "cs_logged_in=; Max-Age=0; path=/";
  });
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
