import assert from "node:assert/strict";
import { test } from "node:test";

import { homeFacts, mainNav, pageFacts } from "../lib/extract.mjs";

test("mainNav reads the nav labelled Main and skips the others", () => {
  const html = `
    <nav aria-label="Community"><a href="/slack/">Slack</a></nav>
    <nav id="n" aria-label="Main navigation" class="x">
      <a href="/map/"><span>Map</span></a>
      <a class="y" href="/ai/">AI &amp; MCP</a>
    </nav>`;
  assert.deepEqual(mainNav(html), [
    { label: "Map", href: "/map/" },
    { label: "AI & MCP", href: "/ai/" },
  ]);
});

test("a label never keeps a tag, whole, nested or unclosed", () => {
  const nav = (inner) => mainNav(`<nav aria-label="Main"><a href="/map/">${inner}</a></nav>`)[0].label;
  assert.equal(nav("<b>Map</b>"), "Map");
  assert.equal(nav("<<i>b>Map"), "Map");
  assert.equal(nav("Map<script"), "Map");
  assert.equal(nav("Fish &gt; chips"), "Fish > chips");
});

test("mainNav is empty when no nav is labelled Main", () => {
  assert.deepEqual(mainNav(`<nav aria-label="About"><a href="/team/">Team</a></nav>`), []);
  assert.deepEqual(mainNav("<main>no nav</main>"), []);
});

test("homeFacts finds the Slack link, the LinkedIn group and a site search", () => {
  const html = `<nav aria-label="Main"><a href="/community/">Community</a></nav>
    <a href="/slack/">Join the Slack</a>
    <a href="https://www.linkedin.com/groups/6786402">LinkedIn Group</a>
    <form role="search"><input type="search" name="q"></form>`;
  assert.deepEqual(homeFacts(html), {
    nav: [{ label: "Community", href: "/community/" }],
    slack: true,
    linkedinGroup: true,
    siteSearch: true,
  });
});

test("homeFacts does not count a LinkedIn company page or the word slack in prose", () => {
  const html = `<p>We cut the team some slack.</p><a href="https://www.linkedin.com/company/x">Page</a>`;
  assert.deepEqual(homeFacts(html), { nav: [], slack: false, linkedinGroup: false, siteSearch: false });
});

test("pageFacts sees a live map by its data attribute or the library name", () => {
  assert.equal(pageFacts(`<div class="live-map" data-live-map hidden></div>`).liveMap, true);
  assert.equal(pageFacts(`<div class="mapbox" data-map data-astro-cid-x></div>`).liveMap, true);
  assert.equal(pageFacts(`<link href="/maplibre-gl.css">`).liveMap, true);
  assert.equal(pageFacts(`<figure class="map-frame"><svg></svg></figure>`).liveMap, false);
  assert.equal(pageFacts(`<div data-mapping="x"></div>`).liveMap, false);
});

test("pageFacts sees a filter by an input or a pressed-state button", () => {
  assert.equal(pageFacts(`<input type="search">`).filter, true);
  assert.equal(pageFacts(`<button aria-pressed="false">Labs</button>`).filter, true);
  assert.equal(pageFacts(`<ul><li>One</li></ul>`).filter, false);
});

// A "<" or ">" in a quoted attribute value or a comment is not a tag delimiter.
test("a < or > inside a quoted attribute or a comment does not hide the label", () => {
  const nav = (inner) => mainNav(`<nav aria-label="Main"><a href="/investors/">${inner}</a></nav>`)[0].label;
  assert.equal(nav(`<span title="Teams with < 50 staff">Investors</span>`), "Investors");
  assert.equal(nav(`<span title='a > b'>Investors</span>`), "Investors");
  assert.equal(nav(`<!-- 2 > 1 and 1 < 2 -->Investors`), "Investors");
  assert.equal(nav(`<span data-x=it's>Investors</span>`), "Investors");
});

// The same rule for the link's and the nav's own opening tag.
test("a > inside a link's or a nav's own attribute does not end its tag early", () => {
  const html = `<nav class="a>b" aria-label="Main"><a href="/investors/" title="a > b">Investors</a><a title='x>y' href='/map/'>Map</a></nav>`;
  assert.deepEqual(mainNav(html), [
    { label: "Investors", href: "/investors/" },
    { label: "Map", href: "/map/" },
  ]);
});

// An attribute is read by its name, never found inside another attribute's value.
test("href and aria-label are whole attributes, in either quote or none", () => {
  const nav = (attrs) => mainNav(`<nav aria-label="Main"><a ${attrs}>Map</a></nav>`).map((l) => l.href);
  assert.deepEqual(nav(`data-x="href='/evil/'" href="/good/"`), ["/good/"]);
  assert.deepEqual(nav(`data-x='href="/evil/"' href='/good/'`), ["/good/"]);
  assert.deepEqual(nav(`data-href="/evil/" HREF=/good/`), ["/good/"]);
  assert.deepEqual(nav(`title="no link here"`), []);
  assert.deepEqual(mainNav(`<nav data-x="aria-label='Main'"><a href="/x/">X</a></nav>`), []);
});
