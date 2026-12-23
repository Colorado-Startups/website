// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { initColympusCast } from "../../../src/components/colympus/colympus-cast.client";

function fixtureHtml(): string {
  const buttons = ["all", "community", "growth", "build"]
    .map((track) => `<button type="button" data-cast-track="${track}" aria-pressed="${track === "all"}">${track}</button>`)
    .join("");
  const cards = [
    ["assistwen", "build"],
    ["calendriel", "community"],
    ["gameia", "build"],
    ["guildalf", "community"],
    ["leaderbeard", "community"],
    ["legallas", "build"],
    ["linken", "growth"],
    ["perkules", "growth"],
    ["resourzeus", "growth"],
    ["webseidon", "build"],
  ]
    .map(([slug, track]) => `<li data-teammate-card="${slug}" data-cast-track="${track}">${slug}</li>`)
    .join("");

  return `<section data-pantheon>
    <div data-cast-filter>${buttons}</div>
    <p data-cast-count>Showing all 10 AI teammates</p>
    <ul>${cards}</ul>
  </section>`;
}

function mount(search = "") {
  window.history.replaceState(null, "", `/colympus/${search}`);
  document.body.innerHTML = fixtureHtml();
  initColympusCast(document);
  const section = document.querySelector<HTMLElement>("[data-pantheon]")!;
  const cards = [...section.querySelectorAll<HTMLElement>("[data-teammate-card]")];
  const buttons = [...section.querySelectorAll<HTMLButtonElement>("button[data-cast-track]")];
  const counter = section.querySelector<HTMLElement>("[data-cast-count]")!;
  const visible = () => cards.filter((c) => !c.hidden).map((c) => c.dataset.teammateCard);
  const pressed = () => buttons.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.castTrack);
  return { section, cards, buttons, counter, visible, pressed };
}

describe("initColympusCast", () => {
  it("filters community, growth, build, and all tracks while updating aria-pressed and live count", () => {
    const { buttons, counter, visible, pressed } = mount();
    expect(visible()).toHaveLength(10);
    expect(pressed()).toEqual(["all"]);
    expect(counter.textContent).toBe("Showing all 10 AI teammates");

    buttons.find((b) => b.dataset.castTrack === "community")!.click();
    expect(visible()).toEqual(["calendriel", "guildalf", "leaderbeard"]);
    expect(pressed()).toEqual(["community"]);
    expect(counter.textContent).toBe("Showing 3 of 10 AI teammates");

    buttons.find((b) => b.dataset.castTrack === "growth")!.click();
    expect(visible()).toEqual(["linken", "perkules", "resourzeus"]);
    expect(pressed()).toEqual(["growth"]);
    expect(counter.textContent).toBe("Showing 3 of 10 AI teammates");

    buttons.find((b) => b.dataset.castTrack === "build")!.click();
    expect(visible()).toEqual(["assistwen", "gameia", "legallas", "webseidon"]);
    expect(pressed()).toEqual(["build"]);
    expect(counter.textContent).toBe("Showing 4 of 10 AI teammates");

    buttons.find((b) => b.dataset.castTrack === "all")!.click();
    expect(visible()).toHaveLength(10);
    expect(pressed()).toEqual(["all"]);
    expect(counter.textContent).toBe("Showing all 10 AI teammates");
  });

  it("reads a valid initial ?track= query param and falls back to all for invalid values", () => {
    const valid = mount("?track=growth");
    expect(valid.visible()).toEqual(["linken", "perkules", "resourzeus"]);
    expect(valid.pressed()).toEqual(["growth"]);
    expect(valid.counter.textContent).toBe("Showing 3 of 10 AI teammates");

    const invalid = mount("?track=unknown");
    expect(invalid.visible()).toHaveLength(10);
    expect(invalid.pressed()).toEqual(["all"]);
    expect(invalid.counter.textContent).toBe("Showing all 10 AI teammates");
  });

  it("is idempotent when initialized more than once", () => {
    const { section, buttons, visible } = mount();
    initColympusCast(document);
    expect(section.dataset.castReady).toBe("true");
    buttons.find((b) => b.dataset.castTrack === "community")!.click();
    expect(visible()).toHaveLength(3);
  });

  it("leaves data-cast-ready unset when filter bar or cards are absent", () => {
    document.body.innerHTML = `<section data-pantheon></section>`;
    initColympusCast(document);
    const section = document.querySelector<HTMLElement>("[data-pantheon]")!;
    expect(section.dataset.castReady).toBeUndefined();
  });
});
