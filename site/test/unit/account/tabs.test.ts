// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { initAccountTabs } from "../../../src/components/account/account-tabs";

const MARKUP = `
<div id="portal">
  <div role="tablist" aria-label="Account sections">
    <button type="button" id="tab-settings" role="tab" aria-selected="true" tabindex="0" data-tab="settings">Account Settings</button>
    <button type="button" id="tab-preferences" role="tab" aria-selected="false" tabindex="-1" data-tab="preferences">Preferences</button>
    <button type="button" id="tab-quests" role="tab" aria-selected="false" tabindex="-1" data-tab="quests">Quests</button>
    <button type="button" id="tab-profile" role="tab" aria-selected="false" tabindex="-1" data-tab="profile">Profile &amp; Region</button>
    <button type="button" id="tab-karma" role="tab" aria-selected="false" tabindex="-1" data-tab="karma">Karma &amp; Activity</button>
    <button type="button" id="tab-privacy" role="tab" aria-selected="false" tabindex="-1" data-tab="privacy">Privacy &amp; Sessions</button>
  </div>
  <section role="tabpanel" aria-labelledby="tab-settings" data-panel="settings">Settings body</section>
  <section role="tabpanel" aria-labelledby="tab-preferences" data-panel="preferences" hidden>Preferences body</section>
  <section role="tabpanel" aria-labelledby="tab-quests" data-panel="quests" hidden>Quests body</section>
  <section role="tabpanel" aria-labelledby="tab-profile" data-panel="profile" hidden>Profile body</section>
  <section role="tabpanel" aria-labelledby="tab-karma" data-panel="karma" hidden>Karma body</section>
  <section role="tabpanel" aria-labelledby="tab-privacy" data-panel="privacy" hidden>Privacy body</section>
</div>`;

const tab = (id: string) => document.querySelector<HTMLButtonElement>(`[data-tab="${id}"]`)!;
const panel = (id: string) => document.querySelector<HTMLElement>(`[data-panel="${id}"]`)!;
const press = (el: HTMLElement, key: string) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

describe("account portal tabs", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/account/");
    document.body.innerHTML = MARKUP;
  });

  it("supports ArrowRight, ArrowLeft wrapping, Home, and End with roving tabindex and ARIA state", () => {
    const ctrl = initAccountTabs(document.getElementById("portal")!);
    expect(ctrl?.getSelectedId()).toBe("settings");
    expect(tab("settings").getAttribute("tabindex")).toBe("0");
    expect(tab("preferences").getAttribute("tabindex")).toBe("-1");
    expect(panel("settings").hidden).toBe(false);
    expect(panel("preferences").hidden).toBe(true);

    tab("settings").focus();
    press(tab("settings"), "ArrowRight");
    expect(document.activeElement).toBe(tab("preferences"));
    expect(tab("preferences").getAttribute("aria-selected")).toBe("true");
    expect(tab("preferences").getAttribute("tabindex")).toBe("0");
    expect(tab("settings").getAttribute("aria-selected")).toBe("false");
    expect(tab("settings").getAttribute("tabindex")).toBe("-1");
    expect(panel("preferences").hidden).toBe(false);
    expect(panel("settings").hidden).toBe(true);
    expect(window.location.hash).toBe("#preferences");

    press(tab("preferences"), "End");
    expect(document.activeElement).toBe(tab("privacy"));
    expect(panel("privacy").hidden).toBe(false);

    // Wraps forward from last tab to first tab.
    press(tab("privacy"), "ArrowRight");
    expect(document.activeElement).toBe(tab("settings"));
    expect(panel("settings").hidden).toBe(false);

    // Wraps backward from first tab to last tab.
    press(tab("settings"), "ArrowLeft");
    expect(document.activeElement).toBe(tab("privacy"));
    expect(panel("privacy").hidden).toBe(false);

    press(tab("privacy"), "Home");
    expect(document.activeElement).toBe(tab("settings"));
    expect(panel("settings").hidden).toBe(false);

    ctrl?.destroy();
  });

  it("selects initial tab from URL hash and switches on click", () => {
    window.history.replaceState(null, "", "/account/#quests");
    const ctrl = initAccountTabs(document.getElementById("portal")!);
    expect(ctrl?.getSelectedId()).toBe("quests");
    expect(tab("quests").getAttribute("aria-selected")).toBe("true");
    expect(panel("quests").hidden).toBe(false);
    expect(panel("settings").hidden).toBe(true);

    tab("karma").click();
    expect(ctrl?.getSelectedId()).toBe("karma");
    expect(panel("karma").hidden).toBe(false);
    expect(panel("quests").hidden).toBe(true);
    expect(window.location.hash).toBe("#karma");

    ctrl?.destroy();
  });
});
