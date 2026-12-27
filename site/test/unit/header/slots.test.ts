// S0: the header carries three slots, AskButton (K1, "Ask anywhere"),
// ConnectMcpButton (quick MCP connect popup), and AccountSlot (C4, Log in /
// Account link). They sit in the nav after the links and before "Join".
// K1 filled AskButton (the Search button and the Ask dialog). None changed
// the rest of the header's markup.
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

// The header's markup (template up to its <script>). Updated for the "Join"
// primary gold CTA (/community/ fallback, Gameia quest dialog via JS) merged
// with the grouped top navigation (<details> menus).
const MARKUP_BEFORE_S0 = "8f1fe40baef147b7786a64f70941b85bcccb567c57ca356205f8635ce6178df3";

const SLOTS = [
  { name: "AskButton", step: "K1" },
  { name: "ConnectMcpButton", step: "MCP" },
  { name: "AccountSlot", step: "C4" },
];

const header = read("SiteHeader.astro");

/** A request or a click event: a data-track mark, the track helper, fetch, a beacon or XHR. */
const SENDS = /data-track|dataset\.track|lib\/track|fetch\(|sendBeacon|XMLHttpRequest/;

describe("header slots", () => {
  it("AskButton (K1) renders a link to /ask/, a hidden Search button and the Ask dialog", () => {
    const ask = template(read("header/AskButton.astro"));
    expect(ask).toMatch(/<a class="btn btn--stone ask-trigger" href="\/ask\/" aria-label="Search" title="Search" data-ask-link>/);
    expect(ask).toMatch(/<button class="btn btn--stone ask-trigger" type="button"[^>]* data-ask-open hidden>/);
    expect(ask).toContain('<span class="ask-trigger__label">Search</span>');
    expect(ask).toContain("<AskDialog />");
    // Bundled, never inline: no is:inline script in the slot.
    expect(ask).not.toMatch(/<script[^>]*is:inline/);
  });

  it("ConnectMcpButton (MCP) renders a link to /connect/, a hidden Connect your AI button and the Connect your AI dialog", () => {
    const mcp = template(read("header/ConnectMcpButton.astro"));
    expect(mcp).toMatch(/<a class="btn btn--stone connect-mcp-trigger" href="\/connect\/" aria-label="Connect your AI" title="Connect your AI" data-connect-mcp-link>/);
    expect(mcp).toMatch(/<button class="btn btn--stone connect-mcp-trigger" type="button" aria-label="Connect your AI" title="Connect your AI" aria-haspopup="dialog" data-connect-mcp-open hidden>/);
    expect(mcp).toContain('<span class="connect-mcp-trigger__label">Connect your AI</span>');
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

  it("sit in the nav after the links and before Join, Ask then Connect your AI then AccountSlot", () => {
    const at = (needle: string) => header.indexOf(needle);
    expect(at("</ul>")).toBeGreaterThan(at('<nav id="site-nav"'));
    expect(at("<AskButton />")).toBeGreaterThan(at("</ul>"));
    expect(at("<ConnectMcpButton />")).toBeGreaterThan(at("<AskButton />"));
    expect(at("<AccountSlot />")).toBeGreaterThan(at("<ConnectMcpButton />"));
    expect(at('class="btn btn--gold cta"')).toBeGreaterThan(at("<AccountSlot />"));
    expect(header).not.toContain("YourRegion");
  });

  it("leave the rest of the header markup exactly as before", () => {
    const markup = template(header);
    const withoutSlots = markup
      .slice(0, markup.indexOf("<script>"))
      .replace(/^ *\{\/\* Slots for K1 .*\*\/\}\n/m, "")
      .replace(/^ *<AskButton \/>\n/m, "")
      .replace(/^ *<ConnectMcpButton \/>\n/m, "")
      .replace(/^ *<AccountSlot \/>\n/m, "")
      .replace(' {...joinAttrs("header")}', "");
    expect(createHash("sha256").update(withoutSlots).digest("hex")).toBe(MARKUP_BEFORE_S0);
  });

  it("marks Join as join_click from the header", () => {
    expect(header).toContain('<a class="btn btn--gold cta" href="/community/" data-header-join {...joinAttrs("header")}>Join</a>');
  });
});
