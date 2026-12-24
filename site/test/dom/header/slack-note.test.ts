// Every "Join the Slack" button in main carries the shared SLACK_JOIN.note
// explaining on-site onboarding. The header's primary gold CTA is "Join"
// (/community/ fallback, Gameia quest dialog via JS) with no Slack note.
import { describe, expect, it } from "vitest";

import { SLACK_JOIN } from "../../../src/lib/communitas/join";
import { contentPages } from "../pages";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

/** The note that describes a link, or "" when its aria-describedby names nothing. */
function noteFor(doc: Document, link: Element | null): string {
  const id = link?.getAttribute("aria-describedby");
  return id ? (doc.getElementById(id)?.textContent?.trim() ?? "") : "";
}

describe("Join the Slack uses the shared onboarding note", () => {
  it("self-test: a button with no note is caught, and one with a note passes", () => {
    const bad = parse('<a href="/join/slack/">Join the Slack</a>');
    const good = parse(`<a href="/join/slack/" aria-describedby="n">Join the Slack</a><span id="n">${SLACK_JOIN.note}</span>`);
    expect(noteFor(bad, bad.querySelector("a"))).toBe("");
    expect(noteFor(good, good.querySelector("a"))).toBe(SLACK_JOIN.note);
  });

  it.each(contentPages().map((p) => [p.route, p] as const))("%s: the header Join button leads to /community/ with no Slack note", (_route, page) => {
    const doc = parse(page.html);
    const cta = doc.querySelector("header #site-nav .cta");
    if (!cta) return;
    expect(cta.getAttribute("href")).toBe("/community/");
    expect(cta.textContent?.trim()).toBe("Join");
    expect(cta.getAttribute("aria-describedby")).toBeNull();
  });

  it.each(["/community/", "/founders/"])("%s: every Join the Slack button has the visible onboarding note", (route) => {
    const page = contentPages().find((p) => p.route === route)!;
    const doc = parse(page.html);
    const joins = [...doc.querySelectorAll("main a.btn")].filter((a) => a.textContent?.trim() === "Join the Slack");
    expect(joins.length).toBeGreaterThan(0);
    for (const join of joins) expect(noteFor(doc, join)).toBe(SLACK_JOIN.note);
  });
});
