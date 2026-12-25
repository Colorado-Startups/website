// /directory/ over the built site: confirms guest sign-in CTAs preserve
// ?next=%2Fdirectory%2F through /login/ (#557).
import { describe, expect, it } from "vitest";

import { readDist } from "./pages";

const page = new DOMParser().parseFromString(readDist("directory/index.html"), "text/html");

describe("/directory/", () => {
  it("preserves ?next=/directory/ on guest sign-in CTAs and keeps claim link (#557)", () => {
    const guest = page.querySelector<HTMLElement>("[data-dir-guest]");
    expect(guest).not.toBeNull();
    const links = [...guest!.querySelectorAll<HTMLAnchorElement>(".btn-row a")].map((a) => ({
      text: a.textContent?.trim(),
      href: a.getAttribute("href"),
    }));
    expect(links).toEqual([
      { text: "Log in", href: "/login/?next=%2Fdirectory%2F" },
      { text: "Send 1-click email link", href: "/login/?mode=magic&next=%2Fdirectory%2F" },
      { text: "Claim your profile", href: "/account/?claim=startuper#claims" },
    ]);
  });
});
