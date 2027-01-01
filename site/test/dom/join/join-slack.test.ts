// Automated Slack onboarding over the built site (run `npm run build` first;
// test:content does): /join/slack/ renders the fields and consent boxes the
// Worker parses, stays indexable and in the sitemap, leaks no invite URL, and
// /join/slack/thanks/ remains noindex and out of the sitemap.
import { WAYS_IN } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { BASED_CHOICES, DESCRIBES_CHOICES, HEARD_CHOICES, JOIN_FIELDS as F } from "../../../src/components/join/fields";
import { axeViolations } from "../l9/axe";
import { readDist, sitemapPaths } from "../pages";

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/join/slack/", () => {
  const source = readDist("join/slack/index.html");
  const page = doc(source);
  const formEl = page.querySelector<HTMLFormElement>("form[data-join-form]")!;
  const control = (name: string) => formEl.querySelector<HTMLInputElement | HTMLSelectElement>(`[name='${name}']`);
  const labelOf = (name: string) => text(formEl.querySelector(`label[for='${control(name)?.id}']`));

  it("shows the guest sign-in gate by default and keeps the form hidden until verified", () => {
    const guestGate = page.querySelector<HTMLElement>("[data-slack-guest-gate]");
    const unverifiedGate = page.querySelector<HTMLElement>("[data-slack-unverified-gate]");
    expect(guestGate).not.toBeNull();
    expect(guestGate?.hasAttribute("hidden")).toBe(false);
    expect(guestGate?.querySelector('a[href="/login/?next=%2Fjoin%2Fslack%2F"]')).not.toBeNull();
    expect(guestGate?.querySelector('a[href="/login/?mode=signup&next=%2Fjoin%2Fslack%2F"]')).not.toBeNull();
    expect(guestGate?.querySelector('a[href="/login/?mode=magic&next=%2Fjoin%2Fslack%2F"]')).not.toBeNull();
    expect(unverifiedGate?.hasAttribute("hidden")).toBe(true);
    expect(unverifiedGate?.querySelector('a[href="/account/?next=%2Fjoin%2Fslack%2F#settings"]')).not.toBeNull();
    expect(formEl.hasAttribute("hidden")).toBe(true);
  });

  it("posts to /api/join with the speed stamp and the honeypot", () => {
    expect(formEl.getAttribute("action")).toBe("/api/join");
    expect(formEl.getAttribute("method")).toBe("post");
    expect(formEl.querySelector("input[type='hidden'][name='ts']")).not.toBeNull();
    expect(formEl.querySelector(".hp[aria-hidden='true'] input[name='website']")?.getAttribute("tabindex")).toBe("-1");
  });

  it("ties a label to every field including all three consent checkboxes", () => {
    const labels = {
      [F.firstName]: "First name",
      [F.lastName]: "Last name",
      [F.email]: "Email",
      [F.linkedin]: "LinkedIn profile",
      [F.based]: "Where are you based?",
      [F.city]: "City or region",
      [F.describes]: "What best describes you?",
      [F.heard]: "How did you hear about Colorado Startups? (optional)",
      [F.newsletter]: "Also subscribe me to the Startupers newsletter",
      [F.consentCodeOfConduct]: "I agree to follow the Colorado Startups Code of Conduct.",
      [F.consentTerms]: "I agree to the Colorado Startups Terms of Use.",
      [F.consentPrivacy]: "I have read and agree to the Colorado Startups Privacy Policy.",
    };
    for (const [name, label] of Object.entries(labels)) expect(labelOf(name), name).toBe(label);
  });

  it("links Code of Conduct, Terms of Use and Privacy Policy inside their required consent labels", () => {
    const links = [...formEl.querySelectorAll<HTMLAnchorElement>("fieldset:last-of-type a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(links).toEqual(["/code-of-conduct/", "/terms/", "/privacy/"]);
  });

  it("requires core fields and all three agreement boxes, and leaves city, heard and newsletter optional", () => {
    for (const name of [
      F.firstName,
      F.lastName,
      F.email,
      F.linkedin,
      F.based,
      F.describes,
      F.consentCodeOfConduct,
      F.consentTerms,
      F.consentPrivacy,
    ]) {
      expect(control(name)?.hasAttribute("required"), name).toBe(true);
    }
    for (const name of [F.city, F.heard, F.newsletter]) expect(control(name)?.hasAttribute("required"), name).toBe(false);
  });

  it("leaves the newsletter and consent checkboxes unticked", () => {
    for (const name of [F.newsletter, F.consentCodeOfConduct, F.consentTerms, F.consentPrivacy]) {
      const box = control(name) as HTMLInputElement;
      expect(box.type, name).toBe("checkbox");
      expect(box.hasAttribute("checked"), name).toBe(false);
    }
  });

  it("offers each choice list in order", () => {
    const options = (name: string) => [...formEl.querySelectorAll<HTMLOptionElement>(`select[name='${name}'] option`)].map((o) => o.value);
    expect(options(F.based)).toEqual(["", ...BASED_CHOICES.map(([id]) => id)]);
    expect(options(F.describes)).toEqual(["", ...DESCRIBES_CHOICES.map(([id]) => id)]);
    expect(options(F.heard)).toEqual(["", ...HEARD_CHOICES.map(([id]) => id)]);
  });

  it("says where the invite goes and why LinkedIn is asked", () => {
    const hint = (name: string) => text(page.getElementById(control(name)?.getAttribute("aria-describedby") ?? ""));
    expect(hint(F.email)).toBe("Your Slack invite goes to this address.");
    expect(hint(F.linkedin)).toContain("It helps us check you are a real person in the ecosystem.");
  });

  it("names the submit button for automated email delivery and never exposes a Slack invite URL", () => {
    expect(text(formEl.querySelector("button[type='submit']"))).toBe("Send my Slack invite");
    expect(source).not.toMatch(/join\.slack\.com|shared_invite|SLACK_INVITE_URL/i);
  });

  it("carries one alert per error code, hidden until the Worker sends one back", () => {
    const codes = [...page.querySelectorAll<HTMLElement>("[data-error]")].map((e) => e.dataset.error);
    expect(codes).toEqual(["invalid", "verification", "ratelimit", "delivery", "unavailable"]);
    for (const el of page.querySelectorAll("[data-error]")) {
      expect(el.getAttribute("role")).toBe("alert");
      expect(el.hasAttribute("hidden")).toBe(true);
    }
  });

  it("is indexable and included in the sitemap", () => {
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe(
      "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",
    );
    expect(page.querySelector("link[rel='canonical']")?.getAttribute("href")).toBe(
      "https://coloradostartups.org/join/slack/",
    );
    expect(sitemapPaths()).toContain("/join/slack/");
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});

describe("/join/slack/thanks/", () => {
  const source = readDist("join/slack/thanks/index.html");
  const page = doc(source);

  it("says the invite was emailed and links the LinkedIn Group and events", () => {
    expect(text(page.querySelector("h1"))).toBe("Check your inbox");
    expect(text(page.querySelector("main"))).toContain("We emailed your Colorado Startups Slack invite link.");
    expect(source).not.toMatch(/join\.slack\.com|shared_invite|SLACK_INVITE_URL/i);
    const hrefs = [...page.querySelectorAll<HTMLAnchorElement>("main a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain(WAYS_IN["linkedin-group"]);
    expect(hrefs).toContain(WAYS_IN.events);
  });

  it("stays out of search and out of the sitemap", () => {
    expect(page.querySelector("meta[name='robots']")?.getAttribute("content")).toBe("noindex, nofollow");
    expect(sitemapPaths()).not.toContain("/join/slack/thanks/");
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});
