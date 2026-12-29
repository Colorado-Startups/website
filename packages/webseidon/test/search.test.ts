import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildSiteSearchUrl,
  ECOSYSTEM_SEARCH_SITES,
  identifySiteForUrl,
  otherSearchSites,
  parseExcerptSegments,
  resolveResultUrl,
} from "../src/search.ts";

test("ECOSYSTEM_SEARCH_SITES covers main site plus 7 regional domains", () => {
  assert.equal(ECOSYSTEM_SEARCH_SITES.length, 8);
  assert.equal(ECOSYSTEM_SEARCH_SITES[0]?.origin, "https://coloradostartups.org");
  assert.equal(otherSearchSites("main").length, 7);
  assert.equal(otherSearchSites("photon-mountain").some((s) => s.id === "photon-mountain"), false);
});

test("buildSiteSearchUrl appends trimmed query string cleanly", () => {
  assert.equal(buildSiteSearchUrl("https://fluxon-ridge.coloradostartups.org", "  aerospace  "), "https://fluxon-ridge.coloradostartups.org/search/?q=aerospace");
  assert.equal(buildSiteSearchUrl("https://fluxon-ridge.coloradostartups.org", "   "), "https://fluxon-ridge.coloradostartups.org/search/");
});

test("resolveResultUrl accepts first-party and staging same-origin paths while rejecting unsafe or off-network URLs", () => {
  assert.equal(resolveResultUrl("/startups/acme/", "https://photonmountain.co"), "https://photonmountain.co/startups/acme/");
  assert.equal(resolveResultUrl("/startups/acme/", "https://preview-123.coloradostartups.workers.dev"), "https://preview-123.coloradostartups.workers.dev/startups/acme/");
  assert.equal(resolveResultUrl("https://neuron-basin.coloradostartups.org/events/", "https://coloradostartups.org"), "https://neuron-basin.coloradostartups.org/events/");
  assert.equal(resolveResultUrl("http://127.0.0.1:4321/search/", "http://127.0.0.1:4321"), "http://127.0.0.1:4321/search/");
  assert.equal(resolveResultUrl("ftp://localhost/file", "https://coloradostartups.org"), null);
  assert.equal(resolveResultUrl("http://photonmountain.co/startups/", "https://coloradostartups.org"), null);
  assert.equal(resolveResultUrl("javascript:alert(1)", "https://coloradostartups.org"), null);
  assert.equal(resolveResultUrl("https://evil.example/phish", "https://coloradostartups.org"), null);
});

test("identifySiteForUrl matches exact origin badge or falls back cleanly", () => {
  assert.equal(identifySiteForUrl("https://thermamesa.co/startups/", "main").id, "therma-mesa");
  assert.equal(identifySiteForUrl("http://127.0.0.1:4321/events/", "photon-mountain").id, "photon-mountain");
});

test("parseExcerptSegments keeps mark highlights, drops tags in O(n), and decodes basic entities in one pass", () => {
  const segs = parseExcerptSegments("Lead <b>bold</b> &amp; <mark>quantum</mark> &amp;lt;tag&amp;gt; <img src=x>");
  assert.deepEqual(segs, [
    { text: "Lead bold & ", highlighted: false },
    { text: "quantum", highlighted: true },
    { text: " &lt;tag&gt; ", highlighted: false },
  ]);

  const tricky = parseExcerptSegments("A <scr<script>ipt> <MARK>one</MARK> <mark>unclosed <<< text");
  assert.deepEqual(tricky, [
    { text: "A ipt> ", highlighted: false },
    { text: "one", highlighted: true },
    { text: " ", highlighted: false },
    { text: "unclosed <<< text", highlighted: true },
  ]);
});
