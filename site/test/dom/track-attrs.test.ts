// M1c over the built site (run `npm run build` first; test:content does):
// every engagement control carries the click mark the one listener reads
// (src/lib/track.ts), and every mark is one the event list allows
// (packages/shared/src/events.ts). Removing a mark from a required control
// fails here, and so does a mark the Worker would refuse or drop.
//
// The marks: data-track="<event>" and one data-track-<prop> per prop, on the
// control itself (a link, a button or a door's summary), never on a box
// around it, where it would count every click inside. A posted form, and its
// thanks page, name their submit event in data-submit-event instead
// (form-status.ts), since a click on a form is not a submit.
import { EVENT_PROPS, isEventName, PROP_TOKEN, REGION_IDS, WAYS_IN } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { STARTUP_COMMUNITY_PROJECT_URL } from "../../src/components/hall/channels";
import { THEME_REGION_IDS } from "../../src/components/home/theme-regions";
import { eventSource, shortSlug } from "../../src/lib/track-attrs";
import { contentPages, readDist } from "./pages";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
const pages = contentPages().map((p) => ({ route: p.route, doc: parse(p.html) }));
const page = (route: string) => {
  const found = pages.find((p) => p.route === route);
  if (!found) throw new Error(`no built page at ${route}`);
  return found.doc;
};

/** Matches in the page and inside its <template>s (the Ask dialog ships in one). */
function all(doc: Document | Element, selector: string): Element[] {
  const inTemplates = [...doc.querySelectorAll("template")].flatMap((t) => [
    ...(t as HTMLTemplateElement).content.querySelectorAll(selector),
  ]);
  return [...doc.querySelectorAll(selector), ...inTemplates];
}

/** An element's mark as { event, ...props }, or null. */
function mark(el: Element | null | undefined): Record<string, string> | null {
  const event = el?.getAttribute("data-track");
  if (!el || !event) return null;
  const out: Record<string, string> = { event };
  for (const attr of el.getAttributeNames()) {
    if (attr.startsWith("data-track-")) out[attr.slice("data-track-".length)] = el.getAttribute(attr) ?? "";
  }
  return out;
}

const describe1 = (el: Element) => el.outerHTML.slice(0, 120);
const CONTROLS = new Set(["A", "BUTTON", "SUMMARY"]);

describe("every click mark on every built page", () => {
  it("finds marks on the built pages", () => {
    expect(pages.length).toBeGreaterThan(10);
    expect(pages.filter((p) => all(p.doc, "[data-track]").length > 0).length).toBeGreaterThan(10);
  });

  it("names an event on the list, with only the props it lists, each a short slug", () => {
    for (const { route, doc } of pages) {
      for (const el of all(doc, "[data-track]")) {
        const m = mark(el)!;
        expect(isEventName(m.event), `${route}: ${describe1(el)}`).toBe(true);
        const listed: readonly string[] = EVENT_PROPS[m.event as keyof typeof EVENT_PROPS];
        for (const [key, value] of Object.entries(m)) {
          if (key === "event") continue;
          expect(listed, `${route}: ${m.event} carries "${key}"`).toContain(key);
          expect(value, `${route}: ${m.event} ${key}`).toMatch(PROP_TOKEN);
        }
        expect(m.where, `${route}: ${describe1(el)} has no where`).toBeTruthy();
      }
    }
  });

  it("sits on the control itself, never on a box around controls or inside another mark", () => {
    for (const { route, doc } of pages) {
      for (const el of all(doc, "[data-track]")) {
        expect(CONTROLS.has(el.tagName), `${route}: ${describe1(el)}`).toBe(true);
        expect(el.parentElement?.closest("[data-track]") ?? null, `${route}: ${describe1(el)}`).toBeNull();
      }
    }
  });

  it("leaves no data-track-<prop> without its data-track", () => {
    for (const { route, doc } of pages) {
      const stray = all(doc, "*").filter(
        (el) => !el.hasAttribute("data-track") && el.getAttributeNames().some((a) => a.startsWith("data-track-")),
      );
      expect(stray.map(describe1), route).toEqual([]);
    }
  });

  it("names only a submit event that carries ok in data-submit-event", () => {
    for (const { route, doc } of pages) {
      for (const el of all(doc, "[data-submit-event]")) {
        expect(["join_submit", "newsletter_submit"], `${route}: ${describe1(el)}`).toContain(el.getAttribute("data-submit-event"));
      }
    }
  });
});

// The controls that must carry a mark. Each row: the page, a selector for the
// control, and the mark it carries. A missing control fails too.
type Need = { route: string; selector: string; want: Record<string, string> };
const NEEDS: Need[] = [
  { route: "/", selector: `.hero [data-hero-quest-open]`, want: { event: "join_click", where: "home-hero" } },
  { route: "/", selector: `[data-home-quest-giver="home-search"] form[role="search"] button[type="submit"]`, want: { event: "ask_used", where: "home-ask", kind: "search" } },
  {
    route: "/",
    selector: `#mcp-quest .hq-band__actions a[href="/connect/"]`,
    want: { event: "connect_click", where: "home-mcp", target: "connect-page" },
  },
  {
    route: "/",
    selector: `#resources-quest .hq-band__actions a[data-home-quest-cta="explore_resources"]`,
    want: { event: "quest_click", where: "home-quest", quest: "explore_resources" },
  },
  {
    route: "/",
    selector: `#perks-quest .hq-band__actions a[data-home-quest-cta="explore_perks"]`,
    want: { event: "quest_click", where: "home-quest", quest: "explore_perks" },
  },
  {
    route: "/",
    selector: `#events-quest .hq-band__actions a[data-home-quest-cta="explore_events"]`,
    want: { event: "quest_click", where: "home-quest", quest: "explore_events" },
  },
  {
    route: "/",
    selector: `#credit-programs-quest .hq-band__actions a[data-home-quest-cta="explore_credit_programs"]`,
    want: { event: "quest_click", where: "home-quest", quest: "explore_credit_programs" },
  },
  {
    route: "/",
    selector: `[data-karma-quest-rate="karma_startups"]`,
    want: { event: "quest_click", where: "home-karma", quest: "karma_startups" },
  },
  { route: "/connect/", selector: `button[data-copy="mcp-url"]`, want: { event: "connect_copy", where: "connect", target: "mcp-url" } },
  {
    route: "/connect/",
    selector: `button[data-copy="alt-claude-cli"]`,
    want: { event: "connect_copy", where: "connect", target: "claude-cli" },
  },
  {
    route: "/connect/",
    selector: `button[data-copy="prompt-claude"]`,
    want: { event: "connect_copy", where: "connect", target: "claude-desktop" },
  },
  {
    route: "/connect/",
    selector: `button[data-copy="plugin-claude"]`,
    want: { event: "connect_copy", where: "connect", target: "claude-plugin" },
  },
  { route: "/connect/", selector: `button[data-copy="prompt-opencode"]`, want: { event: "connect_copy", where: "connect", target: "opencode-desktop" } },
  { route: "/connect/", selector: `button[data-copy="alt-opencode-cli"]`, want: { event: "connect_copy", where: "connect", target: "opencode-cli" } },
  {
    route: "/connect/",
    selector: `button[data-copy="prompt-zed"]`,
    want: { event: "connect_copy", where: "connect", target: "zed-desktop" },
  },
  {
    route: "/connect/",
    selector: `[data-client="claude"] a[href$=".zip"]`,
    want: { event: "connect_click", where: "connect", target: "claude-skill" },
  },
  {
    route: "/ask/",
    selector: `#connect a[href="/connect/"]`,
    want: { event: "connect_click", where: "ask", target: "connect-page" },
  },
  {
    route: "/event-calendar/",
    selector: "a[data-subscribe-feed]",
    want: { event: "event_out", where: "event-calendar-list", source: "calendar-feed" },
  },
  { route: "/links/", selector: `[data-slack-entry] a[href="${WAYS_IN.slack}"]`, want: { event: "join_click", where: "links" } },
  {
    route: "/links/",
    selector: `a.row[href="${STARTUP_COMMUNITY_PROJECT_URL}"]`,
    want: { event: "event_out", where: "links", source: eventSource(STARTUP_COMMUNITY_PROJECT_URL) },
  },
  {
    route: "/team/",
    selector: `#startup-community-project a[href="${STARTUP_COMMUNITY_PROJECT_URL}"]`,
    want: { event: "event_out", where: "team-scp", source: eventSource(STARTUP_COMMUNITY_PROJECT_URL) },
  },
  {
    route: "/founders/",
    selector: `a.btn[aria-describedby="slack-form-note-top"]`,
    want: { event: "join_click", where: "founders" },
  },
  {
    route: "/event-calendar/",
    selector: "[data-cal-primary-cta]",
    want: { event: "event_out", where: "event-calendar-widget", source: "google-calendar" },
  },
  {
    route: "/event-calendar/",
    selector: `[aria-labelledby="more-ways"] a[href^="https://luma.com/coloradostartups"]`,
    want: { event: "event_out", where: "event-calendar-more", source: "luma" },
  },
  {
    route: "/event-calendar/",
    selector: `#meetup-groups a[href^="https://www.meetup.com/"]`,
    want: { event: "event_out", where: "event-calendar-more", source: "meetup" },
  },
  { route: "/contact/", selector: `.doors a[href="${WAYS_IN.slack}"]`, want: { event: "join_click", where: "contact" } },
  { route: "/community/", selector: `[data-channel="slack"] a.btn`, want: { event: "join_click", where: "community" } },
  {
    route: "/community/",
    selector: `[data-channel="linkedin-group"] a.btn`,
    want: { event: "join_click", where: "community-linkedin" },
  },
  ...REGION_IDS.flatMap((id): Need[] => [
    {
      route: `/regions/${id}/`,
      selector: `a.btn[aria-describedby="slack-note-top"]`,
      want: { event: "join_click", where: `regions-${id}-hero` },
    },
    {
      route: `/regions/${id}/`,
      selector: `a.btn[aria-describedby="slack-note"]`,
      want: { event: "join_click", where: `regions-${id}-meet` },
    },
    {
      route: `/regions/${id}/`,
      selector: `.this-week a[data-link="slack"]`,
      want: { event: "join_click", where: `regions-${id}-week` },
    },
    {
      route: "/",
      selector: `.colorado-map__hit--zone[data-zone="${id}"]`,
      want: { event: "map_region_open", where: "home-map", region: id },
    },
    {
      route: "/",
      selector: `tr[data-zone-row="${id}"] a.region-link`,
      want: { event: "map_region_open", where: "home-map-list", region: id },
    },
    {
      route: "/regions/",
      selector: `#regions-map a.colorado-map__hit[href="/regions/${id}/"]`,
      want: { event: "map_region_open", where: "regions-map", region: id },
    },
  ]),
  ...THEME_REGION_IDS.flatMap((id): Need[] => [
    {
      route: "/regions/",
      selector: `section[aria-labelledby="builds"] a.colorado-map--thumb[data-zone="${id}"]`,
      want: { event: "map_region_open", where: "regions-themes", region: id },
    },
  ]),
];

describe("the required controls", () => {
  it.each(NEEDS.map((n) => [`${n.route} ${n.selector}`, n] as const))("%s carries its mark", (_label, need) => {
    const found = all(page(need.route), need.selector);
    expect(found.length, `${need.route} has no ${need.selector}`).toBeGreaterThan(0);
    for (const el of found) expect(mark(el), describe1(el)).toEqual(need.want);
  });

  it("marks the header's and the footer's joins on every page", () => {
    for (const { route, doc } of pages) {
      expect(mark(doc.querySelector("header a.cta")), route).toEqual({ event: "join_click", where: "header" });
      const footer = doc.querySelector("footer");
      expect(mark(footer?.querySelector(`a[href="${WAYS_IN.slack}"]`)), route).toEqual({ event: "join_click", where: "footer" });
      expect(mark(footer?.querySelector(`a[href="${WAYS_IN["linkedin-group"]}"]`)), route).toEqual({
        event: "join_click",
        where: "footer-linkedin",
      });
    }
  });

  it("marks every link to the Slack or the LinkedIn Group as join_click", () => {
    for (const { route, doc } of pages) {
      for (const el of all(doc, `a[href="${WAYS_IN.slack}"], a[href="${WAYS_IN["linkedin-group"]}"]`)) {
        expect(mark(el)?.event, `${route}: ${describe1(el)}`).toBe("join_click");
      }
    }
  });

  it("marks every way out to Luma, Meetup, or calendar apps on /event-calendar/", () => {
    const doc = page("/event-calendar/");
    const outs = all(doc, `[data-cal-primary-cta], [aria-labelledby="more-ways"] .cards a`);
    expect(outs.length).toBeGreaterThanOrEqual(10);
    for (const a of outs) {
      const m = mark(a);
      expect(m?.event, describe1(a)).toBe("event_out");
      expect(["event-calendar-widget", "event-calendar-more"]).toContain(m?.where);
      expect(["luma", "meetup", "google-calendar", "ical", "outlook-365", "outlook-com", "ics"]).toContain(m?.source);
    }
  });

  it("marks each door on /community/ as door_pick", () => {
    const summaries = all(page("/community/"), "details.door > summary");
    expect(summaries.length).toBeGreaterThan(0);
    for (const s of summaries) expect(mark(s)?.event, describe1(s)).toBe("door_pick");
  });

  it("marks the Search dialog's search and omits Resourcus and Connect your AI links", () => {
    const doc = page("/");
    const [dialog] = all(doc, "dialog.ask-dialog");
    expect(dialog).toBeTruthy();
    expect(mark(dialog!.querySelector(".ask-dialog__search button[type='submit']"))).toEqual({
      event: "ask_used",
      where: "ask-dialog",
      kind: "search",
    });
    // That mark counts when its form submits (track.ts), and an empty box never submits.
    const search = dialog!.querySelector(".ask-dialog__search button[type='submit']")!.closest("form");
    expect(search?.querySelector<HTMLInputElement>("input[name='q']")?.required).toBe(true);
    expect(dialog!.querySelector(".ask-dialog__resourcus")).toBeNull();
    expect(dialog!.querySelector(".ask-dialog__connect")).toBeNull();
    expect(dialog!.querySelector("[data-ask-ai]")).toBeNull();
  });

  it("enforces required and enterkeyhint='search' on the homepage Search quest input", () => {
    const doc = page("/");
    const input = doc.querySelector<HTMLInputElement>(
      '[data-home-quest-giver="home-search"] form[role="search"] input#home-q[name="q"]',
    );
    expect(input).not.toBeNull();
    expect(input?.required).toBe(true);
    expect(input?.getAttribute("enterkeyhint")).toBe("search");
  });

  it("marks the Connect MCP dialog's copy buttons and full setup guide link", () => {
    const doc = page("/");
    const [dialog] = all(doc, "dialog.connect-mcp-dialog");
    expect(dialog).toBeTruthy();
    const copies = [...dialog!.querySelectorAll("button[data-mcp-copy]")];
    expect(copies).toHaveLength(14);
    for (const btn of copies) {
      expect(mark(btn)?.event, describe1(btn)).toBe("connect_copy");
      expect(mark(btn)?.where, describe1(btn)).toBe("connect-dialog");
    }
    expect(mark(dialog!.querySelector('a[href="/account/#ai-apps"]'))).toEqual({
      event: "connect_click",
      where: "connect-dialog",
      target: "account-ai-apps",
    });
    expect(mark(dialog!.querySelector('a[href="/connect/"]'))).toEqual({
      event: "connect_click",
      where: "connect-dialog",
      target: "connect-page",
    });
  });

  it("marks every copy button on /connect/, and each ask's Copy prompt action", () => {
    const doc = page("/connect/");
    const copies = all(doc, "button[data-copy]");
    expect(copies.length).toBeGreaterThanOrEqual(6);
    for (const b of copies) expect(mark(b)?.event, describe1(b)).toBe("connect_copy");
    const asks = all(doc, "[data-asks] [data-ask-ai]");
    expect(asks.length).toBe(5);
    for (const row of asks) {
      expect(mark(row.querySelector("[data-ask-copy]"))).toEqual({ event: "connect_copy", where: "connect-asks", target: "prompt" });
      expect(row.querySelector("[data-ask-claude]")).toBeNull();
    }
  });

  it("marks every Ask-your-AI row: Copy prompt and Connect your AI on non-compact rows", () => {
    for (const { route, doc } of pages) {
      for (const row of doc.querySelectorAll("[data-ask-ai]")) {
        expect(mark(row.querySelector("[data-ask-copy]"))?.event, route).toBe("connect_copy");
        expect(row.querySelector("[data-ask-claude]"), route).toBeNull();
        if (route !== "/connect/") {
          expect(mark(row.querySelector("[data-ask-connect]")), route).toEqual({
            event: "connect_click",
            where: expect.any(String),
            target: "connect-page",
          });
        }
      }
    }
  });

  it("marks every resource's own link on Startup Resources with its id, cut to fit, and each id once", () => {
    const doc = page("/ecosystem-canvas/");
    const rows = all(doc, "[data-resource]");
    expect(rows.length).toBeGreaterThan(100);
    const seen = new Set<string>();
    for (const row of rows) {
      const id = row.getAttribute("data-id")!;
      const m = mark(row.querySelector("h3 a"));
      expect(m, id).toEqual({ event: "resource_out", where: "ecosystem-canvas", resource: shortSlug(id) });
      expect(seen.has(m!.resource!), `two resources share ${m!.resource}`).toBe(false);
      seen.add(m!.resource!);
    }
    const picks = all(doc, "[data-pick]");
    expect(picks.length).toBeGreaterThan(0);
    for (const pick of picks) {
      const id = pick.getAttribute("data-id")!;
      expect(mark(pick.querySelector(".hall-card__title a")), id).toEqual({
        event: "resource_out",
        where: "ecosystem-canvas-picks",
        resource: shortSlug(id),
      });
    }
  });

  it("marks every event's own link and every Add to calendar on /event-calendar/", () => {
    const doc = page("/event-calendar/");
    const own = all(doc, ".ev__title a, .ev-card__title a");
    expect(own.length).toBeGreaterThan(0);
    for (const a of own) {
      const m = mark(a);
      expect(m?.event, describe1(a)).toBe("event_out");
      expect(["event-calendar-list", "event-calendar-next"]).toContain(m?.where);
      expect(m?.source, describe1(a)).not.toBe("ics");
    }
    const ics = all(doc, "a[data-add-ics]");
    expect(ics.length).toBe(all(doc, "[data-event-list] li.ev").length);
    for (const a of ics) expect(mark(a)).toEqual({ event: "event_out", where: "event-calendar-list", source: "ics" });
  });

  it("names the submit event on each posted form and on its thanks page", () => {
    const pairs = [
      ["join/slack/index.html", "form[data-join-form]", "join/slack/thanks/index.html", "join_submit"],
      ["founders/index.html", "form[data-waitlist-form]", "founders/waitlist/thanks/index.html", "join_submit"],
      ["newsletter/index.html", "form[data-newsletter]", "newsletter/thanks/index.html", "newsletter_submit"],
    ] as const;
    for (const [formPage, selector, thanksPage, event] of pairs) {
      const form = parse(readDist(formPage)).querySelector(selector);
      expect(form?.getAttribute("data-submit-event"), formPage).toBe(event);
      const thanks = parse(readDist(thanksPage)).querySelectorAll("[data-submit-event]");
      expect(thanks.length, thanksPage).toBe(1);
      expect(thanks[0]!.getAttribute("data-submit-event"), thanksPage).toBe(event);
    }
  });

  it("marks all 12 homepage sections with data-engage-section for cookieless scroll reach", () => {
    const doc = page("/");
    const sections = [...doc.querySelectorAll("main > section[data-engage-section]")].map((s) =>
      s.getAttribute("data-engage-section"),
    );
    expect(sections).toEqual([
      "hero",
      "where",
      "karma_quests",
      "explore",
      "explore_resources",
      "explore_perks",
      "explore_events",
      "join_linkedin_group",
      "explore_credit_programs",
      "connect_mcp",
      "quest_givers",
      "team_agents",
    ]);
  });
});
