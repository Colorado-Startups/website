import { expect, test } from "@playwright/test";

// L5b: each page's main action sits in the first screen, at a phone's and a
// laptop's size, before any scroll (#218, #723, #724). The design and
// usability reviews found each one below the fold.

const PAGES = [
  // Home's name and Gameia community quest button stay in the first screen above the map.
  { route: "/", action: { role: "link", name: "Join Colorado Startups" } },
  // Step F1: the Founders Guild application link is the main action; the Slack stays beside it.
  { route: "/founders/", action: { role: "link", name: "Apply to join the Guild" } },
  { route: "/founders/", action: { role: "link", name: "Join the Slack" } },
  { route: "/regions/photon-mountain/", action: { role: "link", name: "Join the Slack" } },
  { route: "/regions/fluxon-ridge/", action: { role: "link", name: "Join the Slack" } },
  { route: "/regions/plasma-prairie/", action: { role: "link", name: "Join the Slack" } },
  { route: "/newsletter/", action: { role: "link", name: "Sign in to subscribe" } },
  { route: "/get-involved/apply/", action: { role: "link", name: "Start your application" } },
  // #723 and #724: the calendar's two first-fold actions, and the directory's own task.
  { route: "/event-calendar/", action: { role: "link", name: "Add Your Event" } },
  { route: "/event-calendar/", action: { role: "link", name: "Add to Google Calendar" } },
  // Step F (2026-11-15): the directory opens on its search box, which stays
  // above the picks since step L1b (PR #89 review).
  { route: "/ecosystem-canvas/", action: { role: "searchbox", name: "Search" } },
] as const;

const SCREENS = [
  { name: "phone", width: 375, height: 812 },
  { name: "laptop", width: 1280, height: 800 },
];

for (const screen of SCREENS) {
  test.describe(`first screen at ${screen.name} size`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } });

    for (const { route, action } of PAGES) {
      test(`${route}: "${action.name}" shows without a scroll`, async ({ page }) => {
        await page.goto(route);
        const target = page.locator("main").getByRole(action.role, { name: action.name, exact: true }).first();
        const box = await target.boundingBox();
        expect(box, "the action renders").not.toBeNull();
        expect(box!.y + box!.height).toBeLessThanOrEqual(screen.height);
      });
    }
  });
}

test("/get-involved/apply/: Start your application lands on the form", async ({ page }) => {
  await page.goto("/get-involved/apply/");
  await page.locator("main").getByRole("link", { name: "Start your application" }).click();
  await expect(page).toHaveURL(/#form-title$/);
  await expect(page.locator("#form-title")).toBeInViewport();
});
