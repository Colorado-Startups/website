import { expect, test, type Page } from "@playwright/test";

// Home leads with Colorado (Paul, 2026-11-16: "they're supposed to be seeing
// the map, they're supposed to be seeing where they can engage"). In the first
// screen: the name and the two join buttons, then the statewide map, its relief
// the largest paint, with the three regions' counts beside it on a laptop and
// under it on a phone. Golden's painting sits at the end, in the Keepers band,
// and fetches nothing until a visitor nears it.
// test/dom/home/map-first.test.ts checks the built HTML.

const MAP = "#home-map .colorado-map__box";
const ROWS = "table[data-zone-counts] tbody tr";

const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;
const joinBox = async (page: Page, name: string) => (await page.locator("main").getByRole("link", { name, exact: true }).first().boundingBox())!;

// Keeps each largest-contentful-paint candidate's element, before any of the
// page's scripts run. The last candidate is the LCP.
function observeLcp() {
  const seen: string[] = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const el = (e as PerformanceEntry & { element?: Element | null }).element;
      seen.push(el ? `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}` : "");
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });
  Object.defineProperty(window, "__lcpElements", { value: seen });
}

async function lcpElement(page: Page): Promise<string> {
  await page.addInitScript(observeLcp);
  await page.goto("/", { waitUntil: "load" });
  await page.waitForTimeout(1000);
  return page.evaluate(() => (window as unknown as { __lcpElements: string[] }).__lcpElements.at(-1) ?? "");
}

test.describe("home at 1280 px", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the full-width map and Region Games scoreboard render cleanly after the join buttons", async ({ page }) => {
    await page.goto("/");
    const map = await box(page, MAP);
    const slack = await joinBox(page, "Join the Slack");
    const linkedin = await joinBox(page, "Join the LinkedIn Group");
    expect(slack.y + slack.height, "Join the Slack in the first screen").toBeLessThanOrEqual(800);
    expect(map.width, "map spans full width").toBeGreaterThanOrEqual(1000);
    expect(map.y, "the map follows the join buttons").toBeGreaterThanOrEqual(Math.max(slack.y + slack.height, linkedin.y + linkedin.height));
    const rows = page.locator(ROWS);
    await expect(rows).toHaveCount(6);
    for (const row of await rows.all()) {
      const r = (await row.boundingBox())!;
      expect(r.y, "Region Games rows sit beneath the full-width map").toBeGreaterThanOrEqual(map.y + map.height - 2);
    }
    await expect(page.locator("#home-map .colorado-map__wide")).toBeVisible();
    await expect(page.locator("#home-map .colorado-map__wide svg")).toContainText("Denver Metro");
  });

  test("focusing each map callout reveals its card without covering the focused link", async ({ page }) => {
    await page.goto("/");
    const hits = page.locator("#home-map a.colorado-map__hit--zone");
    const count = await hits.count();
    expect(count).toBe(6);
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      if (await hits.first().evaluate((a) => a === document.activeElement)) break;
    }
    for (let i = 0; i < count; i++) {
      if (i > 0) await page.keyboard.press("Tab");
      const hit = hits.nth(i);
      await expect(hit).toBeFocused();
      const zoneId = await hit.getAttribute("data-zone");
      const card = page.locator(`#home-map .colorado-map__card[data-zone='${zoneId}']`);
      await expect(card).toBeVisible();
      const hitRect = (await hit.boundingBox())!;
      const cardRect = (await card.boundingBox())!;
      const overlaps =
        hitRect.x < cardRect.x + cardRect.width &&
        cardRect.x < hitRect.x + hitRect.width &&
        hitRect.y < cardRect.y + cardRect.height &&
        cardRect.y < hitRect.y + hitRect.height;
      expect(overlaps, `${zoneId} card vs hit at 1280px`).toBe(false);
    }
  });

  test("focusing each map callout at 500 px places the card below the map without covering the focused link", async ({ page }) => {
    await page.setViewportSize({ width: 500, height: 800 });
    await page.goto("/");
    const hits = page.locator("#home-map a.colorado-map__hit--zone");
    const count = await hits.count();
    expect(count).toBe(6);
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      if (await hits.first().evaluate((a) => a === document.activeElement)) break;
    }
    for (let i = 0; i < count; i++) {
      if (i > 0) await page.keyboard.press("Tab");
      const hit = hits.nth(i);
      await expect(hit).toBeFocused();
      const zoneId = await hit.getAttribute("data-zone");
      const card = page.locator(`#home-map .colorado-map__card[data-zone='${zoneId}']`);
      await expect(card).toBeVisible();
      const hitRect = (await hit.boundingBox())!;
      const cardRect = (await card.boundingBox())!;
      const captionRect = (await page.locator("#home-map figcaption").boundingBox())!;
      const tableRect = (await page.locator("table[data-zone-counts]").boundingBox())!;
      for (const [label, target] of [
        ["hit", hitRect],
        ["caption", captionRect],
        ["table", tableRect],
      ] as const) {
        const overlaps =
          target.x < cardRect.x + cardRect.width &&
          cardRect.x < target.x + target.width &&
          target.y < cardRect.y + cardRect.height &&
          cardRect.y < target.y + target.height;
        expect(overlaps, `${zoneId} card vs ${label} at 500px`).toBe(false);
      }
    }
  });

  test("the map's relief is the largest paint", async ({ page }) => {
    expect(await lcpElement(page)).toMatch(/^img\.(?:[\w-]+\.)*colorado-map__relief(?:\.|$)/);
  });
});

test.describe("home at 375 px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the map comes right under the join buttons, before Region Games", async ({ page }) => {
    await page.goto("/");
    const map = await box(page, MAP);
    const linkedin = await joinBox(page, "Join the LinkedIn Group");
    const title = await box(page, "#where");
    expect(map.y, "the map follows the join buttons").toBeGreaterThanOrEqual(linkedin.y + linkedin.height);
    expect(title.y, "only the map's heading between them").toBeGreaterThanOrEqual(linkedin.y + linkedin.height);
    expect(map.y, "the map starts in the first screen").toBeLessThan(812);
    expect(map.y + map.height / 2, "most of the map in the first screen").toBeLessThan(812);
    const first = await box(page, ROWS);
    expect(first.y, "Region Games rows follow the map").toBeGreaterThanOrEqual(map.y + map.height - 1);
  });

  test("the map's relief is the largest paint", async ({ page }) => {
    expect(await lcpElement(page)).toMatch(/^img\.(?:[\w-]+\.)*colorado-map__relief(?:\.|$)/);
  });
});

test("on a laptop, the map's relief is asked for at high priority", async ({ page }) => {
  const asked: { url: string; priority: string }[] = [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  cdp.on("Network.requestWillBeSent", (e) => {
    if (/relief-state/.test(e.request.url)) asked.push({ url: e.request.url, priority: e.request.initialPriority });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/", { waitUntil: "load" });
  await page.waitForTimeout(500);
  const relief = asked.findIndex((r) => /relief-state/.test(r.url));
  expect(relief, "the relief is asked for").toBe(0);
  expect(asked[relief]!.priority, "the relief's priority").toMatch(/^(?:High|VeryHigh)$/);
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
]) {
  test(`clicking every #home-map region hit target at ${viewport.width} px opens its own region page`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const regions = ["photon-mountain", "space-peak", "fusion-canyon", "genome-basin", "aero-plateau", "therma-caldera"];
    for (const id of regions) {
      await page.goto("/");
      const hit = page.locator(`#home-map a.colorado-map__hit[href="/regions/${id}/"]`);
      await hit.scrollIntoViewIfNeeded();
      await hit.click();
      await expect(page, `${id} at ${viewport.width} px`).toHaveURL(new RegExp(`/regions/${id}/$`));
    }
  });
}
