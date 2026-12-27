// L9: Team, Get involved and Dispatches in a real browser against the built
// site. Full axe (color contrast included, which jsdom cannot check) at
// desktop width and at 375 px, and no sideways scroll on a phone.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = ["/team/", "/get-involved/", "/dispatches/"];

for (const width of [1280, 375]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const path of PAGES) {
      test(`${path} passes axe and fits the screen`, async ({ page }) => {
        await page.goto(path);
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      });
    }
  });
}

test.describe("/team/", () => {
  test("shows all 10 Colympus Hero Agents with disclosures, track filters, and click-to-talk dialogs", async ({ page }) => {
    await page.goto("/team/");
    const grid = page.locator("#colympus-team");
    const cards = grid.locator("[data-colympus-teammate]");
    await expect(cards).toHaveCount(10);
    for (const card of await cards.all()) {
      const disclosure = card.locator(".colympus-team__disclosure[data-disclosure]");
      await expect(disclosure).toBeVisible();
      await expect(disclosure).toContainText("Hero Agent");
    }

    await grid.locator('button[data-team-track="growth"]').click();
    await expect(grid.locator("[data-team-cast-count]")).toContainText("Showing 3 of 10 Hero Agents");
    await expect(grid.locator("[data-colympus-teammate]:visible")).toHaveCount(3);

    await grid.locator('button[data-team-track="all"]').click();
    await expect(grid.locator("[data-team-cast-count]")).toContainText("Showing all 10 Hero Agents");

    const linkenCard = grid.locator('[data-colympus-teammate="linken"]');
    await linkenCard.locator("[data-npc-open]").click();
    const dialog = linkenCard.locator("dialog[data-npc-dialog]");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-disclosure]")).toContainText("Hero Agent");
    await dialog.locator("[data-npc-close]").click();
    await expect(dialog).toBeHidden();
  });

  test("shows all 10 unified Hero Agents with site links and disclosures on /agents/", async ({ page }) => {
    await page.goto("/agents/");
    const cards = page.locator('[data-group="project"] [data-agent]');
    await expect(cards).toHaveCount(10);
    for (const card of await cards.all()) {
      await expect(card.locator("[data-disclosure]")).toBeVisible();
      await expect(card.locator("[data-disclosure]")).toContainText("Hero Agent");
      await expect(card.locator("[data-site-links]")).toBeVisible();
    }
  });

  test("links to the open positions", async ({ page }) => {
    await page.goto("/team/");
    await page.getByRole("link", { name: "See the open positions" }).first().click();
    await expect(page).toHaveURL(/\/get-involved\/$/);
  });
});

test.describe("/get-involved/", () => {
  test("sends all open seats to the form with zero mailto seat links (L19)", async ({ page }) => {
    await page.goto("/get-involved/");
    await expect(page.locator("[data-position] a[data-raise-hand]")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Apply for this seat (Slack Basecamp Captain)" })).toHaveAttribute(
      "href",
      "/get-involved/apply/?role=slack-community-lead",
    );
    await expect(page.getByRole("link", { name: "Apply for this seat (LinkedIn Network Captain)" })).toHaveAttribute(
      "href",
      "/get-involved/apply/?role=linkedin-network-captain",
    );
    await expect(page.getByRole("link", { name: "Apply for this seat (Statewide Community Captain)" })).toHaveAttribute(
      "href",
      "/get-involved/apply/?role=community-organizer",
    );
    await expect(page.getByRole("link", { name: "Apply for this seat (Golden Host)" })).toHaveAttribute(
      "href",
      "/get-involved/apply/?role=golden-host",
    );
    await expect(page.getByRole("link", { name: "Apply for this seat (Startups Maintainer)" })).toHaveAttribute(
      "href",
      "/get-involved/apply/?role=startups-maintainer",
    );
    await expect(page.getByRole("link", { name: "Apply for this seat (Perks Maintainer)" })).toHaveAttribute(
      "href",
      "/get-involved/apply/?role=perks-maintainer",
    );
    await expect(page.getByRole("link", { name: "Apply for this seat (Website Maintainer)" })).toHaveAttribute(
      "href",
      "/get-involved/apply/?role=website-maintainer",
    );
  });
});

test.describe("/dispatches/", () => {
  test("opens a dispatch from the log", async ({ page }) => {
    await page.goto("/dispatches/");
    await page.locator("[data-dispatch] h3 a").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "All dispatches" })).toHaveAttribute("href", "/dispatches/");
  });
});
