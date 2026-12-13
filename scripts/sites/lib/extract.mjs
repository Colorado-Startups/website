// Pure readers: one page's HTML in, the few facts the site contract grades on out.
// No fetch and no file access here, so every rule has a sample in test/extract.test.mjs.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

// Drops every tag by walking the characters, so a nested or unclosed tag leaves nothing behind.
// A quoted attribute value and a comment are skipped whole: a "<" or ">" inside one is no delimiter.
function untagged(fragment) {
  let out = "";
  let depth = 0;
  let quote = null;
  let afterEquals = false;
  for (let i = 0; i < fragment.length; i += 1) {
    const ch = fragment[i];
    if (depth === 0) {
      if (fragment.startsWith("<!--", i)) {
        const end = fragment.indexOf("-->", i + 4);
        if (end === -1) break;
        i = end + 2;
      } else if (ch === "<") depth = 1;
      else out += ch;
    } else if (quote) {
      if (ch === quote) quote = null;
    } else {
      // Only a quote that follows "=" opens a value. An apostrophe elsewhere is text.
      if (afterEquals && (ch === '"' || ch === "'")) quote = ch;
      else if (ch === "<") depth += 1;
      else if (ch === ">") depth -= 1;
      afterEquals = ch === "=" || (afterEquals && /\s/.test(ch));
    }
  }
  return out;
}

function text(fragment) {
  return untagged(fragment)
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, name) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return String.fromCodePoint(code);
    })
    .replace(/\s+/g, " ")
    .trim();
}

// An opening tag's attributes. A quoted value is taken whole, so a ">" inside one does not end the tag.
const ATTRS = `((?:[^>"']|"[^"]*"|'[^']*')*)`;
const LINK = new RegExp(`<a\\b${ATTRS}>([\\s\\S]*?)</a>`, "gi");
const NAV = new RegExp(`<nav\\b${ATTRS}>([\\s\\S]*?)</nav>`, "gi");
// One attribute with its value. A value is matched whole, so a name inside one is never an attribute.
const ATTR = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** The value of one attribute of an opening tag, by its whole name. Null when the tag has none. */
function attr(attrs, name) {
  for (const m of attrs.matchAll(ATTR)) {
    if (m[1].toLowerCase() === name) return m[2] ?? m[3] ?? m[4] ?? "";
  }
  return null;
}

function links(html) {
  const found = [];
  for (const m of html.matchAll(LINK)) {
    const href = attr(m[1], "href");
    if (href !== null) found.push({ label: text(m[2]), href });
  }
  return found;
}

/** The links of the first <nav> whose aria-label starts with "Main". */
export function mainNav(html) {
  for (const nav of html.matchAll(NAV)) {
    if (/^main\b/i.test(attr(nav[1], "aria-label") ?? "")) return links(nav[2]);
  }
  return [];
}

/** What the home page says about the nav, the two community links and site search. */
export function homeFacts(html) {
  const hrefs = links(html).map((l) => l.href.toLowerCase());
  return {
    nav: mainNav(html),
    slack: hrefs.some((h) => /(^|\/)slack(\/|$)|slack\.com/.test(h)),
    linkedinGroup: hrefs.some((h) => h.includes("linkedin.com/groups")),
    siteSearch: /\btype="search"|\brole="search"/i.test(html),
  };
}

/** What any other page says: a live map, and a filter a visitor can use. */
export function pageFacts(html) {
  return {
    liveMap: /\sdata-(live-)?map[\s=>]|maplibre/i.test(html),
    filter: /<input\b|\baria-pressed=/i.test(html),
  };
}
