#!/usr/bin/env node
// $0 real-address extraction, US Census / OSM Nominatim geocoding, and polygon placement pipeline.
// Classifies Colorado startups, investors, sponsors, mentors, resources, and events against data/geo/regions.geojson.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import YAML from "yaml";

import { classifyAddressPlacement, normalizePlaceKey } from "../../packages/webseidon/src/map/placement.ts";

const here = dirname(fileURLToPath(import.meta.url));
function detectWorkspaceRoot(websiteRoot) {
  let cur = resolve(websiteRoot, "..");
  for (let i = 0; i < 4; i += 1) {
    if (existsSync(join(cur, "Leaderboard Startups"))) return cur;
    const parent = resolve(cur, "..");
    if (parent === cur) break;
    cur = parent;
  }
  return resolve(websiteRoot, "..");
}

export const WEBSITE_ROOT = resolve(here, "../..");
export const WORKSPACE_ROOT = detectWorkspaceRoot(WEBSITE_ROOT);

export const SURROUNDING_RADIUS_KM = {
  "photon-mountain": 40,
  "neuron-basin": 40,
  "graviton-upland": 40,
  "plasma-prairie": 40,
  "fluxon-ridge": 55,
  "therma-mesa": 95,
  "zeolite-plateau": 95,
};

const METRO_DENVER_CITIES = new Set([
  "denver",
  "aurora",
  "glendale",
  "cherry hills village",
  "englewood",
  "littleton",
  "centennial",
  "greenwood village",
  "lone tree",
  "lakewood",
  "arvada",
  "westminster",
  "thornton",
  "northglenn",
  "broomfield",
  "wheat ridge",
  "sheridan",
  "commerce city",
  "golden",
  "parker",
  "highlands ranch",
]);

const SKIP_HOSTS = new Set([
  "meetup.com",
  "www.meetup.com",
  "facebook.com",
  "www.facebook.com",
  "linkedin.com",
  "www.linkedin.com",
  "x.com",
  "twitter.com",
  "instagram.com",
  "eventbrite.com",
  "www.eventbrite.com",
  "luma.com",
  "lu.ma",
  "youtube.com",
  "www.youtube.com",
  "github.com",
  "docs.google.com",
  "thingsreview.com",
]);

const CO_BBOX = { minLat: 36.98, maxLat: 41.05, minLon: -109.1, maxLon: -102.0 };
const USER_AGENT = "colorado-startups-geo/1.0 (+https://coloradostartups.org/map/)";
const CONTACT_SUFFIXES = ["", "/contact", "/contact-us", "/about", "/privacy", "/locations"];
const LINK_HINT_RX = /<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>/gi;
const RELEVANT_PATH_RX = /(?:contact|about|location|office|privacy|legal|terms|find-us|visit)/i;
const MAPS_URL_RX =
  /href\s*=\s*["']https?:\/\/(?:www\.|maps\.)?google\.com\/maps[^"']*(?:[?&](?:q|query|destination)=|\/place\/)([^"'&#]+)[^"']*["']/gi;
const STREET_SUFFIX_RX =
  "(?:St(?:reet)?|Ave(?:nue)?|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Pkwy|Parkway|Ct|Court|Pl|Place|Cir|Circle|Ter|Terrace|Trl|Trail|Loop|Mall|Broadway|Colfax|Plaza|Square|Sq|Pike|Hwy|Highway)";
const PO_BOX_RX = /\b(?:p\.?\s*o\.?\s*box|post\s+office\s+box)\b/i;
const UNIT_SUFFIX_RX =
  /,?\s*\b(?:Suite|Ste\.?|Apt\.?|Apartment|Unit|Floor|Fl\.?|Bldg\.?|Building|Room|Rm\.?|#)\s*[A-Za-z0-9-]+(?=\s*,|$)/gi;

export function stripUnitSuffix(address) {
  return cleanText(String(address ?? "").replace(UNIT_SUFFIX_RX, "")).replace(/\s+,/g, ",");
}

export function inColoradoBbox(lat, lon) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= CO_BBOX.minLat &&
    lat <= CO_BBOX.maxLat &&
    lon >= CO_BBOX.minLon &&
    lon <= CO_BBOX.maxLon
  );
}

const HTML_ENTITY_MAP = {
  "&amp;": "&",
  "&nbsp;": " ",
  "&#39;": "'",
  "&#x27;": "'",
  "&apos;": "'",
  "&quot;": '"',
};

function decodeHtmlEntities(raw) {
  return String(raw ?? "").replace(
    /&(amp|nbsp|#39|#x27|apos|quot);/gi,
    (match) => HTML_ENTITY_MAP[match.toLowerCase()] ?? match,
  );
}

function collapseWs(raw) {
  return String(raw ?? "").replace(/\s+/g, " ").trim();
}

function cleanText(raw) {
  return collapseWs(decodeHtmlEntities(raw));
}

export function isBlockedHostname(hostname) {
  const h = String(hostname ?? "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (SKIP_HOSTS.has(h)) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "::1" || h === "::") return true;
  if (h.includes(":")) {
    if (/^f[cd][0-9a-f]{2}:/i.test(h) || h.startsWith("fe80:") || h.startsWith("::ffff:")) {
      return true;
    }
  }
  const m4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m4) {
    const [a, b] = [Number(m4[1]), Number(m4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function sameApexHost(a, b) {
  const norm = (h) => String(h ?? "").toLowerCase().replace(/^www\./, "");
  const ha = norm(a);
  const hb = norm(b);
  if (!ha || !hb) return false;
  return ha === hb || ha.endsWith(`.${hb}`) || hb.endsWith(`.${ha}`);
}

export function cleanAddressString(raw, { spellState = true } = {}) {
  let s = cleanText(raw);
  if (!s) return "";
  s = s.replace(/\/@[-0-9.,z/a-zA-Z?=&_%+]+.*$/i, "").replace(/\/data=.*$/i, "").trim();
  s = s.replace(/^(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}[\s,/-]+/, "");
  s = s.replace(/^20\d{2}\s+[A-Za-z][^.]{0,40}\.\s*(?=\d{1,6}\s)/, "");
  s = s.replace(/^\d{1,3}\s+[A-Za-z][A-Za-z\s.&'-]{1,40}\b(?:LLC|Inc\.?|Corp\.?|LP|LLP)\s*,?\s*(?=\d{1,6}\s)/i, "");
  s = s.replace(/^(?:Fort\s+Collins|Colorado\s+Springs|Boulder|Denver|Golden|Aurora|Littleton|Englewood)\s+(?=\d{1,6}\s)/i, "");
  s = s.replace(/^\d{3,5}\s+(?=\d{3,5}\s+[A-Za-z])/, "");
  s = s.replace(/^\d+\s*\|\s*/, "");
  s = collapseWs(s).replace(/\s+,/g, ",").replace(/\s+([#])/g, " $1").replace(/,\s*$/, "");
  s = s.replace(/\bCO\s+Springs\b/gi, "Colorado Springs");
  if (spellState) {
    s = s.replace(/,?\s*\b(?:CO|Colorado)\b\s*,?\s*(8[01]\d{3}(?:-\d{4})?)\b/gi, ", Colorado $1");
  } else {
    s = s.replace(/,?\s*\b(?:CO|Colorado)\b\s*,?\s*(8[01]\d{3}(?:-\d{4})?)\b/gi, ", CO $1");
  }
  s = collapseWs(s).replace(/,\s*,+/g, ",");
  if (!s || /\/@|https?:|@|[\u2013\u2014]|\u00a9/i.test(s) || PO_BOX_RX.test(s)) return "";
  if (spellState && /\bCO\b/.test(s)) return "";
  if (/\b(?:copyright|inc\.|llc)\b/i.test(s)) return "";
  return s;
}

export function isValidAddressCandidate(addr) {
  const s = cleanAddressString(addr, { spellState: false });
  if (s.length < 10 || s.length > 120) return false;
  if (!/^\d{1,6}\s+[A-Za-z0-9]/.test(s)) return false;
  if (!/\b8[01]\d{3}(?:-\d{4})?\b/.test(s)) return false;
  return true;
}

/** Extracts street address candidates from event location strings (dropping venue prefixes). */
export function extractAddressFromLocation(location) {
  const s = cleanText(location);
  if (!s || /\b(zoom|virtual|online|remote|teams|webex|tbd|tba)\b/i.test(s)) return null;
  if (/^\d{1,6}\s+/.test(s) && /\b(?:CO|Colorado)\b/i.test(s)) {
    return s.replace(/,\s*USA$/i, "").trim();
  }
  const idx = s.search(/\b\d{1,6}\s+[A-Za-z0-9.\-'\s#]+,\s*[A-Za-z\s.'-]+,\s*(?:CO|Colorado)\b/i);
  if (idx >= 0) {
    return s.slice(idx).replace(/,\s*USA$/i, "").trim();
  }
  return null;
}

function walkJsonLdAddresses(node, out) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkJsonLdAddresses(item, out);
    return;
  }
  if (
    typeof node.streetAddress === "string" &&
    typeof node.addressLocality === "string" &&
    /^(?:CO|Colorado)$/i.test(String(node.addressRegion ?? "").trim())
  ) {
    const zip = String(node.postalCode ?? "").trim();
    const formatted = cleanAddressString(`${node.streetAddress}, ${node.addressLocality}, CO ${zip}`.trim(), {
      spellState: false,
    });
    if (isValidAddressCandidate(formatted)) {
      out.push({ address: formatted, city: cleanText(node.addressLocality), confidence: 3 });
    }
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === "object") walkJsonLdAddresses(val, out);
  }
}

/** Extracts Colorado PostalAddress / street addresses from HTML with confidence scoring. */
export function extractColoradoAddressesFromHtml(html, expectedCity = "") {
  const candidates = [];
  const raw = String(html ?? "");
  const expectedKey = normalizePlaceKey(expectedCity);

  const ldRx = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = ldRx.exec(raw)) !== null) {
    try {
      walkJsonLdAddresses(JSON.parse(m[1]), candidates);
    } catch {
      // Ignore invalid JSON-LD blocks on external sites.
    }
  }

  const addrTagRx = /<address\b[^>]*>([\s\S]*?)<\/address>/gi;
  const lineRx = new RegExp(
    `(\\d{1,6}\\s+[A-Za-z0-9.\\-'\\s#,]{2,80}?${STREET_SUFFIX_RX}(?:,\\s*|\\s+)[A-Za-z0-9.\\-'\\s#]{0,30}?(?:,\\s*|\\s+)[A-Za-z .'-]{2,35},\\s*(?:CO|Colorado)\\s+8[01]\\d{3}(?:-\\d{4})?)`,
    "gi",
  );

  const normalizeHtmlBlocks = (fragment) =>
    cleanText(
      String(fragment)
        .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
        .replace(/<br\s*\/?>|<\/(?:p|div|li|td|th|tr|address|section|h[1-6])\s*>/gi, ", ")
        .replace(/<[^>]+>/g, " "),
    ).replace(/(?:,\s*){2,}/g, ", ");

  let gHit;
  while ((gHit = MAPS_URL_RX.exec(raw)) !== null) {
    try {
      const decoded = cleanAddressString(decodeURIComponent(gHit[1]).replace(/\+/g, " "), { spellState: false });
      if (isValidAddressCandidate(decoded)) {
        const cityMatch = decoded.match(/,\s*([A-Za-z .'-]+),\s*CO\b/i);
        candidates.push({ address: decoded, city: cityMatch?.[1]?.trim() ?? "", confidence: 2 });
      }
    } catch {
      // Ignore malformed URL escapes.
    }
  }

  while ((m = addrTagRx.exec(raw)) !== null) {
    const text = normalizeHtmlBlocks(m[1]);
    let hit;
    while ((hit = lineRx.exec(text)) !== null) {
      const addr = cleanAddressString(hit[1], { spellState: false });
      if (isValidAddressCandidate(addr)) {
        const cityMatch = addr.match(/(?:,\s*|\s)([A-Za-z .'-]{2,35}),\s*CO\b/i);
        candidates.push({ address: addr, city: cityMatch?.[1]?.trim() ?? "", confidence: 2 });
      }
    }
  }

  const visible = normalizeHtmlBlocks(raw);
  while ((m = lineRx.exec(visible)) !== null) {
    const addr = cleanAddressString(m[1], { spellState: false });
    if (isValidAddressCandidate(addr)) {
      const cityMatch = addr.match(/(?:,\s*|\s)([A-Za-z .'-]{2,35}),\s*CO\b/i);
      candidates.push({ address: addr, city: cityMatch?.[1]?.trim() ?? "", confidence: 1 });
    }
  }

  const bestByAddr = new Map();
  for (const c of candidates) {
    const key = c.address.toLowerCase();
    const cityKeyVal = normalizePlaceKey(c.city);
    let score = c.confidence * 10;
    if (expectedKey && cityKeyVal === expectedKey) score += 20;
    else if (expectedKey && METRO_DENVER_CITIES.has(expectedKey) && METRO_DENVER_CITIES.has(cityKeyVal)) score += 10;
    const prev = bestByAddr.get(key);
    if (!prev || score > prev.score) {
      bestByAddr.set(key, { ...c, score });
    }
  }

  return [...bestByAddr.values()].sort((a, b) => b.score - a.score || a.address.length - b.address.length);
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export async function geocodeCensus(address, fetchImpl = fetch) {
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(
    address,
  )}&benchmark=Public_AR_Current&format=json`;
  const res = await fetchImpl(url, {
    signal: AbortSignal.timeout(8000),
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
  });
  if (!res.ok) return null;
  const data = await res.json();
  const match = data?.result?.addressMatches?.[0];
  if (!match?.coordinates) return null;
  const lat = Number(match.coordinates.y);
  const lon = Number(match.coordinates.x);
  if (!inColoradoBbox(lat, lon)) return null;
  return {
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    matchedAddress: cleanText(match.matchedAddress || address),
    provider: "census",
    geo_source_fallback: "https://geocoding.geo.census.gov/",
  };
}

let nominatimChain = Promise.resolve();
let lastNominatimMs = 0;

export async function geocodeNominatim(address, fetchImpl = fetch) {
  const run = nominatimChain.then(async () => {
    const wait = 1100 - (Date.now() - lastNominatimMs);
    if (wait > 0) await delay(wait);
    lastNominatimMs = Date.now();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=us&limit=1&q=${encodeURIComponent(
      address,
    )}`;
    const res = await fetchImpl(url, {
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
    });
    if (!res.ok) return null;
    const rows = await res.json();
    const hit = Array.isArray(rows) ? rows[0] : null;
    if (!hit) return null;
    const lat = Number(hit.lat);
    const lon = Number(hit.lon);
    if (!inColoradoBbox(lat, lon)) return null;
    if (typeof hit.display_name === "string" && !/\bColorado\b/i.test(hit.display_name)) return null;
    return {
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      matchedAddress: cleanText(address),
      provider: "nominatim",
      geo_source_fallback: "https://nominatim.openstreetmap.org/",
    };
  });
  nominatimChain = run.catch(() => null);
  return run;
}

export async function geocodeAddress(address, fetchImpl = fetch, cache = null) {
  const cacheKey = `geo:${address.toLowerCase()}`;
  if (cache && cache[cacheKey] !== undefined) return cache[cacheKey];
  const stripped = stripUnitSuffix(address);
  const queries = stripped && stripped.toLowerCase() !== address.toLowerCase() ? [address, stripped] : [address];
  let result = null;
  for (const q of queries) {
    try {
      result = await geocodeCensus(q, fetchImpl);
      if (result) break;
    } catch {
      result = null;
    }
  }
  if (!result) {
    for (const q of queries) {
      try {
        result = await geocodeNominatim(q, fetchImpl);
        if (result) break;
      } catch {
        result = null;
      }
    }
  }
  if (cache) cache[cacheKey] = result;
  return result;
}

function collectRelevantLinks(html, baseUrl) {
  const found = [];
  const baseOrigin = new URL(baseUrl).origin;
  let m;
  LINK_HINT_RX.lastIndex = 0;
  while ((m = LINK_HINT_RX.exec(html)) !== null) {
    try {
      const resolved = new URL(m[1], baseUrl);
      if (resolved.origin !== baseOrigin) continue;
      if (/\/events?\//i.test(resolved.pathname)) continue;
      if (RELEVANT_PATH_RX.test(resolved.pathname) && !found.includes(resolved.href)) {
        found.push(resolved.href);
      }
    } catch {
      // Ignore invalid relative hrefs.
    }
  }
  return found;
}

export async function discoverAddressFromWebsite(websiteUrl, expectedCity = "", fetchImpl = fetch, cache = null) {
  if (!websiteUrl) return null;
  let parsed;
  try {
    parsed = new URL(websiteUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (isBlockedHostname(parsed.hostname)) return null;

  const cacheKey = `site2:${parsed.origin}${parsed.pathname}|${normalizePlaceKey(expectedCity)}`;
  if (cache && cache[cacheKey] !== undefined) return cache[cacheKey];

  const queue = [parsed.href];
  const tried = new Set();
  let best = null;
  let suffixesQueued = false;

  const queueCandidate = (u) => {
    if (!tried.has(u) && !queue.includes(u)) queue.push(u);
  };

  while (queue.length > 0 && tried.size < 5) {
    const targetUrl = queue.shift();
    tried.add(targetUrl);
    try {
      let currentUrl = targetUrl;
      let res = null;
      for (let hop = 0; hop < 5; hop += 1) {
        const hopParsed = new URL(currentUrl);
        if ((hopParsed.protocol !== "https:" && hopParsed.protocol !== "http:") || isBlockedHostname(hopParsed.hostname)) {
          res = null;
          break;
        }
        res = await fetchImpl(currentUrl, {
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
          headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location) {
            res = null;
            break;
          }
          const nextParsed = new URL(location, currentUrl);
          if ((nextParsed.protocol !== "https:" && nextParsed.protocol !== "http:") || isBlockedHostname(nextParsed.hostname)) {
            res = null;
            break;
          }
          currentUrl = nextParsed.href;
          continue;
        }
        break;
      }
      if (!res || !res.ok) continue;
      const finalUrl = res.url || currentUrl;
      const finalHost = new URL(finalUrl).hostname.toLowerCase();
      if (isBlockedHostname(finalHost) || (!sameApexHost(finalHost, parsed.hostname) && !/\.edu$|\.gov$/.test(finalHost))) {
        continue;
      }
      if (/\/events?\//i.test(new URL(finalUrl).pathname)) continue;
      const ctype = res.headers.get("content-type") ?? "";
      if (!/text\/html|application\/xhtml/i.test(ctype)) continue;
      const html = await res.text();
      if (!suffixesQueued) {
        suffixesQueued = true;
        for (const discovered of collectRelevantLinks(html, finalUrl)) queueCandidate(discovered);
        for (const suffix of CONTACT_SUFFIXES) {
          if (suffix) queueCandidate(`${parsed.origin}${suffix}`);
        }
      }
      const hits = extractColoradoAddressesFromHtml(html, expectedCity);
      if (hits.length > 0 && (!best || hits[0].score > best.score)) {
        best = { ...hits[0], sourceUrl: finalUrl };
        if (hits[0].score >= 40) break;
      }
    } catch {
      // Skip unreachable pages cleanly.
    }
  }

  const out = best ? { address: best.address, geo_source: best.sourceUrl, city: best.city } : null;
  if (cache) cache[cacheKey] = out;
  return out;
}

export function loadRegionFeatures(websiteRoot = WEBSITE_ROOT) {
  const geo = JSON.parse(readFileSync(join(websiteRoot, "data/geo/regions.geojson"), "utf8"));
  return geo.features.map((f) => ({
    id: f.properties?.id || f.id,
    properties: {
      id: f.properties?.id || f.id,
      name: f.properties?.name,
      cityPoints: f.properties?.cityPoints ?? [],
      townPoints: f.properties?.townPoints ?? [],
      cities: f.properties?.cities ?? [],
      nearby: f.properties?.nearby ?? [],
    },
    geometry: f.geometry,
  }));
}

export function buildCityLookup(features) {
  const lookup = new Map();
  for (const f of features) {
    const id = f.properties?.id || f.id;
    for (const c of [...(f.properties?.cities ?? []), ...(f.properties?.cityPoints ?? []).map((p) => p.name)]) {
      const k = normalizePlaceKey(c);
      if (k && !lookup.has(k)) lookup.set(k, { region: id, placement: "inside" });
    }
    for (const t of [...(f.properties?.nearby ?? []), ...(f.properties?.townPoints ?? []).map((p) => p.name)]) {
      const k = normalizePlaceKey(t);
      if (k && !lookup.has(k)) lookup.set(k, { region: id, placement: "surrounding" });
    }
  }
  return lookup;
}

export function classifyCoords(record, features, cityLookup) {
  return classifyAddressPlacement(
    {
      id: record.id,
      city: record.city,
      lat: record.lat,
      lon: record.lon,
      statewide: record.statewide,
      online: record.online,
    },
    features,
    { surroundingMaxKm: SURROUNDING_RADIUS_KM, cityLookup },
  );
}

function collectYamlRecords(dir, dataset, mapDoc) {
  if (!existsSync(dir)) return [];
  const rows = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      rows.push(...collectYamlRecords(full, dataset, mapDoc));
    } else if (entry.name.endsWith(".yaml") && entry.name !== "README.md") {
      const doc = YAML.parse(readFileSync(full, "utf8"));
      if (doc && typeof doc === "object") {
        rows.push(mapDoc(doc, full, dataset));
      }
    }
  }
  return rows;
}

export function loadAllRecords(workspaceRoot = WORKSPACE_ROOT) {
  const startups = collectYamlRecords(
    join(workspaceRoot, "Leaderboard Startups/data/companies"),
    "startups",
    (d, path) => ({
      dataset: "startups",
      path,
      id: d.id,
      name: d.name,
      city: d.hq_city ?? "",
      website: d.website ?? d.sources?.[0] ?? "",
      address: d.address ?? null,
      lat: d.lat ?? null,
      lon: d.lon ?? null,
      geo_source: d.geo_source ?? null,
      currentRegion: d.corridor ?? d.region ?? null,
    }),
  );

  const investors = collectYamlRecords(
    join(workspaceRoot, "Leaderboard Investors/data/investors"),
    "investors",
    (d, path) => ({
      dataset: "investors",
      path,
      id: d.id,
      name: d.name,
      city: d.hq_city ?? "",
      website: d.website ?? d.sources?.[0] ?? "",
      address: d.address ?? null,
      lat: d.lat ?? null,
      lon: d.lon ?? null,
      geo_source: d.geo_source ?? null,
      currentRegion: d.corridor ?? d.region ?? null,
    }),
  );

  const sponsors = collectYamlRecords(
    join(workspaceRoot, "Leaderboard Sponsors/data/sponsors"),
    "sponsors",
    (d, path) => ({
      dataset: "sponsors",
      path,
      id: d.id,
      name: d.name,
      city: d.hq_city ?? "",
      website: d.website ?? d.sources?.[0] ?? "",
      address: d.address ?? null,
      lat: d.lat ?? null,
      lon: d.lon ?? null,
      geo_source: d.geo_source ?? null,
      currentRegion: d.region ?? null,
    }),
  );

  const mentors = collectYamlRecords(
    join(workspaceRoot, "Leaderboard Mentors/data/mentors"),
    "mentors",
    (d, path) => ({
      dataset: "mentors",
      path,
      id: d.id,
      name: d.name,
      city: d.hq_city ?? "",
      website: d.website ?? d.sources?.[0] ?? "",
      address: d.address ?? null,
      lat: d.lat ?? null,
      lon: d.lon ?? null,
      geo_source: d.geo_source ?? null,
      currentRegion: d.region ?? null,
    }),
  );

  const resources = collectYamlRecords(
    join(workspaceRoot, "Resources/data/resources"),
    "resources",
    (d, path) => ({
      dataset: "resources",
      path,
      id: d.id,
      name: d.name,
      city: d.city ?? "",
      website: d.url ?? "",
      address: d.address ?? null,
      lat: d.lat ?? null,
      lon: d.lon ?? null,
      geo_source: d.geo_source ?? null,
      statewide: /^(?:statewide|online)$/i.test(String(d.city ?? "")),
      currentRegion: null,
    }),
  );

  const eventsFiles = [
    join(workspaceRoot, "Events/data/community-events.json"),
    join(workspaceRoot, "Website/data/events/upcoming.json"),
  ];
  const venueGeoFile = join(workspaceRoot, "Events/data/venue-geo.json");
  const existingVenues = existsSync(venueGeoFile)
    ? JSON.parse(readFileSync(venueGeoFile, "utf8")).venues ?? {}
    : {};
  const seenLocations = new Map();
  for (const eventsFile of eventsFiles) {
    const eventsRaw = existsSync(eventsFile) ? JSON.parse(readFileSync(eventsFile, "utf8")) : { events: [] };
    for (const ev of eventsRaw.events ?? []) {
      if (!ev.inPerson || !ev.location) continue;
      const locKey = cleanText(ev.location).toLowerCase();
      if (seenLocations.has(locKey)) continue;
      const existing = existingVenues[locKey] ?? existingVenues[ev.location];
      seenLocations.set(locKey, {
        dataset: "events",
        path: venueGeoFile,
        id: ev.id,
        name: ev.title,
        location: ev.location,
        locKey,
        city: "",
        website: ev.url ?? "",
        address: existing?.address ?? extractAddressFromLocation(ev.location),
        lat: existing?.lat ?? null,
        lon: existing?.lon ?? null,
        geo_source: existing?.geo_source ?? null,
        currentRegion: existing?.region ?? null,
      });
    }
  }

  return [...startups, ...investors, ...sponsors, ...mentors, ...resources, ...seenLocations.values()];
}

export function isWave1Record(rec) {
  if (rec.dataset === "events" || rec.dataset === "mentors") return true;
  if (METRO_DENVER_CITIES.has(normalizePlaceKey(rec.city))) return true;
  if (rec.currentRegion === "photon-mountain" || rec.currentRegion === "neuron-basin" || rec.currentRegion === "graviton-upland") {
    return true;
  }
  return false;
}

export async function runPipeline({
  wave = "all",
  dryRun = false,
  concurrency = 10,
  cachePath = null,
  seedsPath = null,
  auditOut = null,
  fetchImpl = fetch,
  websiteRoot = WEBSITE_ROOT,
  workspaceRoot = WORKSPACE_ROOT,
} = {}) {
  const features = loadRegionFeatures(websiteRoot);
  const cityLookup = buildCityLookup(features);
  const all = loadAllRecords(workspaceRoot);
  const selected =
    wave === "1" ? all.filter(isWave1Record) : wave === "2" ? all.filter((r) => !isWave1Record(r)) : all;

  const cache = cachePath && existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : {};
  const seeds = seedsPath && existsSync(seedsPath) ? JSON.parse(readFileSync(seedsPath, "utf8")) : {};
  const results = new Array(selected.length);
  let cursor = 0;

  async function processOne(rec) {
    const seedHit =
      seeds[`${rec.dataset}:${rec.id}`] ??
      (rec.locKey ? seeds[`${rec.dataset}:${rec.locKey}`] : undefined) ??
      undefined;
    let address = rec.address || seedHit?.address || null;
    let geoSource = rec.geo_source || seedHit?.geo_source || null;
    let lat = typeof rec.lat === "number" ? rec.lat : seedHit?.lat ?? null;
    let lon = typeof rec.lon === "number" ? rec.lon : seedHit?.lon ?? null;
    let status = "unresolved";

    if (rec.statewide) {
      status = "statewide";
    } else {
      if (!address && rec.website && !dryRun) {
        const found = await discoverAddressFromWebsite(rec.website, rec.city, fetchImpl, cache);
        if (found) {
          const expectedCityKey = normalizePlaceKey(rec.city);
          const foundCityKey = normalizePlaceKey(found.city);
          const cityMismatchBlocked =
            rec.dataset === "resources" &&
            expectedCityKey &&
            rec.id !== "centennial-airport" &&
            foundCityKey &&
            foundCityKey !== expectedCityKey;
          if (!cityMismatchBlocked) {
            address = found.address;
            geoSource = found.geo_source;
          }
        }
      }
      if (address) {
        const cleaned = cleanAddressString(address, { spellState: true });
        if (cleaned) {
          address = cleaned;
        } else {
          address = null;
          geoSource = null;
        }
      }
      if (address && (typeof lat !== "number" || typeof lon !== "number") && !dryRun) {
        const geocoded = await geocodeAddress(address, fetchImpl, cache);
        if (geocoded) {
          lat = geocoded.lat;
          lon = geocoded.lon;
          geoSource = geoSource || geocoded.geo_source_fallback;
          address = address || geocoded.matchedAddress;
        }
      }
    }

    const hasCoords = typeof lat === "number" && typeof lon === "number";
    const classified = hasCoords
      ? classifyCoords({ id: rec.id, city: rec.city, lat, lon, statewide: rec.statewide }, features, cityLookup)
      : classifyCoords({ id: rec.id, city: rec.city, statewide: rec.statewide }, features, cityLookup);

    const denverAmbiguous = !hasCoords && normalizePlaceKey(rec.city) === "denver";
    const safeRegion = hasCoords ? classified.region : rec.currentRegion ?? (denverAmbiguous ? "denver" : classified.region);
    const safePlacement = hasCoords ? classified.placement : rec.currentRegion ? "inside" : classified.placement;

    if (hasCoords && address && geoSource) {
      status = "mapped";
    } else if (address) {
      status = "address-unplaced";
    }

    return {
      dataset: rec.dataset,
      id: rec.id,
      name: rec.name,
      city: rec.city,
      location: rec.location ?? null,
      locKey: rec.locKey ?? null,
      website: rec.website,
      address: address ?? null,
      lat: lat ?? null,
      lon: lon ?? null,
      geo_source: geoSource ?? null,
      previousRegion: rec.currentRegion,
      region: safeRegion,
      placement: safePlacement,
      ...(typeof classified.distanceKm === "number" ? { distance_km: classified.distanceKm } : {}),
      status,
      sourcePath: rec.path,
    };
  }

  const workerCount = dryRun ? 1 : Math.min(concurrency, Math.max(1, selected.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < selected.length) {
        const idx = cursor++;
        results[idx] = await processOne(selected[idx]);
      }
    }),
  );

  if (cachePath) {
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, `${JSON.stringify(cache, null, 2)}\n`);
  }

  const summary = {
    wave,
    total: results.length,
    mapped: results.filter((r) => r.status === "mapped").length,
    statewide: results.filter((r) => r.status === "statewide").length,
    unresolved: results.filter((r) => r.status === "unresolved" || r.status === "address-unplaced").length,
    reassigned: results.filter((r) => r.status === "mapped" && r.previousRegion && r.previousRegion !== r.region).length,
    byDataset: {},
  };
  for (const r of results) {
    const bucket = (summary.byDataset[r.dataset] ??= { total: 0, mapped: 0, inside: 0, surrounding: 0, elsewhere: 0 });
    bucket.total += 1;
    if (r.status === "mapped") bucket.mapped += 1;
    if (r.placement === "inside") bucket.inside += 1;
    else if (r.placement === "surrounding") bucket.surrounding += 1;
    else if (r.placement === "elsewhere") bucket.elsewhere += 1;
  }

  const report = { generatedAt: new Date().toISOString(), summary, records: results };
  if (auditOut) {
    mkdirSync(dirname(auditOut), { recursive: true });
    writeFileSync(auditOut, `${JSON.stringify(report, null, 2)}\n`);
  }
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flagVal = (prefix, def = null) => {
    const hit = args.find((a) => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length) : def;
  };
  const wave = flagVal("--wave=", "all");
  const dryRun = args.includes("--dry-run");
  const workspaceRoot = flagVal("--workspace=", WORKSPACE_ROOT);
  const cachePath = flagVal("--cache=", join(tmpdir(), "cs-geo-cache.json"));
  const seedsPath = flagVal("--seeds=", null);
  const auditOut = flagVal("--audit-out=", null);
  const report = await runPipeline({ wave, dryRun, cachePath, seedsPath, auditOut, workspaceRoot });
  console.log(JSON.stringify(report.summary, null, 2));
}
