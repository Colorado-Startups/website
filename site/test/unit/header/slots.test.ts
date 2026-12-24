// S0: the header carries three slots, AskButton (K1, "Ask anywhere"),
// ConnectMcpButton (quick MCP connect popup), and YourRegion (W8, the
// visitor's region crest). They sit in the nav after the links and before
// "Download Colympus". K1 filled AskButton (the Search button and the Ask
// dialog). W8 filled YourRegion (the Pick your region link, the chooser and
// the picked region's crest). None changed the rest of the header's markup.
// The unit project runs in plain Node and cannot compile .astro, so these
// checks read the source.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const UI = path.resolve(__dirname, "../../../src/components/ui");
const read = (file: string) => readFileSync(path.join(UI, file), "utf8");

// Frontmatter, then the template: Astro emits only what follows the second fence.
const template = (source: string) => source.split("---").slice(2).join("---");

// The header's markup (template up to its <script>). Updated for Board #13
// Card #1 ("Download Colympus" primary gold CTA) merged with the 7-item
// grouped top navigation (<details> menus) from PR #354.
const MARKUP_BEFORE_S0 = "a7a7d8e6a6b54ae7a27c1255f44b65f6f145083d0195863e724e7c4baf315ab9";

const SLOTS = [
  { name: "AskButton", step: "K1" },
  { name: "ConnectMcpButton", step: "MCP" },
  { name: "YourRegion", step: "W8" },
  { name: "AccountSlot", step: "C4" },
];

const header = read("SiteHeader.astro");

/** A request or a click event: a data-track mark, the track helper, fetch, a beacon or XHR. */
const SENDS = /data-track|dataset\.track|lib\/track|fetch\(|sendBeacon|XMLHttpRequest/;

describe("header slots", () => {
  it("YourRegion (W8) renders a link to /regions/, a hidden chooser button, a hidden picked state and the chooser", () => {
    const region = template(read("header/YourRegion.astro"));
    expect(region).toMatch(/<a class="btn btn--stone your-region__pick" href="\/regions\/" aria-label="Pick your region" title="Pick your region" data-region-link>/);
    expect(region).toMatch(/<button class="btn btn--stone your-region__pick" type="button" aria-label="Pick your region" title="Pick your region" aria-haspopup="dialog" data-region-open hidden>/);
    expect(region).toContain('<span class="your-region__label">Pick your region</span>');
    expect(region).toMatch(/<div class="your-region__mine" data-region-mine hidden>/);
    expect(region).toMatch(/<template data-region-template>\s*<dialog class="region-chooser"/);
    // Bundled, never inline: no is:inline script.
    expect(region).not.toMatch(/<script[^>]*is:inline/);
  });

  // The pick never leaves the browser: no fetch, no beacon and no click mark
  // in the slot's template, its island or the pick's store.
  for (const [file, source] of [
    ["header/YourRegion.astro", () => template(read("header/YourRegion.astro"))],
    ["header/region-slot.ts", () => read("header/region-slot.ts")],
    ["lib/your-region.ts", () => readFileSync(path.resolve(UI, "../../lib/your-region.ts"), "utf8")],
  ] as const) {
    it(`YourRegion (W8): ${file} sends nothing`, () => {
      const code = source();
      expect(code.length).toBeGreaterThan(0);
      expect(code).not.toMatch(SENDS);
    });
  }

  it("AskButton (K1) renders a link to /ask/, a hidden Search button and the Ask dialog", () => {
    const ask = template(read("header/AskButton.astro"));
    expect(ask).toMatch(/<a class="btn btn--stone ask-trigger" href="\/ask\/" aria-label="Search" title="Search" data-ask-link>/);
    expect(ask).toMatch(/<button class="btn btn--stone ask-trigger" type="button"[^>]* data-ask-open hidden>/);
    expect(ask).toContain('<span class="ask-trigger__label">Search</span>');
    expect(ask).toContain("<AskDialog />");
    // Bundled, never inline: no is:inline script in the slot.
    expect(ask).not.toMatch(/<script[^>]*is:inline/);
  });

  it("ConnectMcpButton (MCP) renders a link to /connect/, a hidden Connect MCP button and the Connect MCP dialog", () => {
    const mcp = template(read("header/ConnectMcpButton.astro"));
    expect(mcp).toMatch(/<a class="btn btn--stone connect-mcp-trigger" href="\/connect\/" aria-label="Connect MCP" title="Connect MCP" data-connect-mcp-link>/);
    expect(mcp).toMatch(/<button class="btn btn--stone connect-mcp-trigger" type="button" aria-label="Connect MCP" title="Connect MCP" aria-haspopup="dialog" data-connect-mcp-open hidden>/);
    expect(mcp).toContain('<span class="connect-mcp-trigger__label">Connect MCP</span>');
    expect(mcp).toContain("<ConnectMcpDialog />");
    // Bundled, never inline: no is:inline script in the slot.
    expect(mcp).not.toMatch(/<script[^>]*is:inline/);
  });

  it("AccountSlot (C4) renders a progressive-enhancement Log in link with no inline script", () => {
    const account = template(read("header/AccountSlot.astro"));
    expect(account).toMatch(/<a class="btn btn--stone account-slot__link" href="\/login\/" aria-label="Log in" title="Log in" data-account-link>/);
    expect(account).toContain('<span class="account-slot__label" data-account-label>Log in</span>');
    expect(account).not.toMatch(/<script[^>]*is:inline/);
  });

  for (const [file, source] of [
    ["header/AccountSlot.astro", () => template(read("header/AccountSlot.astro"))],
    ["header/account-slot.ts", () => read("header/account-slot.ts")],
  ] as const) {
    it(`AccountSlot (C4): ${file} sends nothing`, () => {
      const code = source();
      expect(code.length).toBeGreaterThan(0);
      expect(code).not.toMatch(SENDS);
    });
  }

  for (const { name, step } of SLOTS) {
    it(`${name} (${step}) is imported once and used once`, () => {
      const imports = header.match(new RegExp(`^import ${name} from "\\./header/${name}\\.astro";$`, "gm")) ?? [];
      expect(imports).toHaveLength(1);
      expect(header.match(new RegExp(`<${name}\\b`, "g")) ?? []).toHaveLength(1);
    });
  }

  it("sit in the nav after the links and before Download Colympus, Ask then Connect MCP then YourRegion then AccountSlot", () => {
    const at = (needle: string) => header.indexOf(needle);
    expect(at("</ul>")).toBeGreaterThan(at('<nav id="site-nav"'));
    expect(at("<AskButton />")).toBeGreaterThan(at("</ul>"));
    expect(at("<ConnectMcpButton />")).toBeGreaterThan(at("<AskButton />"));
    expect(at("<YourRegion />")).toBeGreaterThan(at("<ConnectMcpButton />"));
    expect(at("<AccountSlot />")).toBeGreaterThan(at("<YourRegion />"));
    expect(at('class="btn btn--gold cta"')).toBeGreaterThan(at("<AccountSlot />"));
  });

  it("leave the rest of the header markup exactly as before", () => {
    const markup = template(header);
    const withoutSlots = markup
      .slice(0, markup.indexOf("<script>"))
      .replace(/^ *\{\/\* Slots for K1 .*\*\/\}\n/m, "")
      .replace(/^ *<AskButton \/>\n/m, "")
      .replace(/^ *<ConnectMcpButton \/>\n/m, "")
      .replace(/^ *<YourRegion \/>\n/m, "")
      .replace(/^ *<AccountSlot \/>\n/m, "")
      .replace(' {...joinAttrs("header")}', "");
    expect(createHash("sha256").update(withoutSlots).digest("hex")).toBe(MARKUP_BEFORE_S0);
  });

  it("marks Download Colympus as join_click from the header", () => {
    expect(header).toContain('<a class="btn btn--gold cta" href="/colympus/" {...joinAttrs("header")}>Download Colympus</a>');
  });
});
