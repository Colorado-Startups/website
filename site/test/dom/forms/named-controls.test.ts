// Every rendered form control on /directory/, /investors/, /angel-investors/,
// /styleguide/, and /ecosystem-canvas/category/* carries a unique id and name (#558).
import { describe, expect, it } from "vitest";

import { contentPages, readDist } from "../pages";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

const TARGET_FILES = [
  "directory/index.html",
  "investors/index.html",
  "angel-investors/index.html",
  "styleguide/index.html",
] as const;

const FIXED_BOTH_ID_AND_NAME: Record<string, readonly string[]> = {
  "/directory/": ["[data-dir-search]", "[data-dir-region]", "[data-dir-role]", "[data-dir-badge]"],
  "/investors/": ["[data-investor-search]", "[data-investor-type]", "[data-investor-stage]", "[data-investor-city]"],
  "/angel-investors/": ["[data-angel-search]", "[data-angel-stage]", "[data-angel-check]"],
  "/styleguide/": ["#sg-email", "#sg-stage", "#sg-focus-input", "#sg-focus-checkbox"],
};

describe("named form controls (#558)", () => {
  it("gives every fixed control both id and name and keeps unique ids on target pages", () => {
    const categoryPages = contentPages().filter((p) => p.route.startsWith("/ecosystem-canvas/category/"));
    expect(categoryPages.length).toBeGreaterThan(0);

    const targets = [
      ...TARGET_FILES.map((file) => ({ label: `/${file.replace(/index\.html$/, "")}`, html: readDist(file) })),
      ...categoryPages.map((p) => ({ label: p.route, html: p.html })),
    ];

    for (const target of targets) {
      const doc = parse(target.html);
      const controls = [...doc.querySelectorAll("input, select, textarea")];
      expect(controls.length, `${target.label} should have form controls`).toBeGreaterThan(0);

      const seenIds = new Set<string>();
      for (const el of controls) {
        const id = el.getAttribute("id")?.trim() ?? "";
        const name = el.getAttribute("name")?.trim() ?? "";
        const desc = `${target.label}: <${el.tagName.toLowerCase()}> ${el.outerHTML.slice(0, 120)}`;
        expect(Boolean(id || name), `missing both id and name on ${desc}`).toBe(true);
        if (id) {
          expect(seenIds.has(id), `duplicate id="${id}" on ${desc}`).toBe(false);
          seenIds.add(id);
        }
      }

      const requiredSelectors = target.label.startsWith("/ecosystem-canvas/category/")
        ? ["[data-resource-filter]"]
        : (FIXED_BOTH_ID_AND_NAME[target.label] ?? []);
      for (const selector of requiredSelectors) {
        const el = doc.querySelector(selector);
        expect(el, `missing ${selector} on ${target.label}`).not.toBeNull();
        expect(el!.getAttribute("id")?.trim(), `missing id on ${target.label} ${selector}`).toBeTruthy();
        expect(el!.getAttribute("name")?.trim(), `missing name on ${target.label} ${selector}`).toBeTruthy();
      }
    }
  });

  it("ensures every visible form control across all built pages has id or name", () => {
    const violations: string[] = [];
    for (const page of contentPages()) {
      const doc = parse(page.html);
      for (const el of doc.querySelectorAll("input, select, textarea")) {
        if (el.getAttribute("type") === "hidden") continue;
        const id = el.getAttribute("id")?.trim() ?? "";
        const name = el.getAttribute("name")?.trim() ?? "";
        if (!id && !name) {
          violations.push(`${page.route}: <${el.tagName.toLowerCase()}> ${el.outerHTML.slice(0, 100)}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
