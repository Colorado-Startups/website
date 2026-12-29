// Pure cross-site search configuration, URL safety, and Pagefind excerpt token helpers.
export interface EcosystemSearchSite {
  id: string;
  name: string;
  origin: string;
  accent: string;
  scopeLabel: string;
}

export const ECOSYSTEM_SEARCH_SITES: readonly EcosystemSearchSite[] = [
  {
    id: "main",
    name: "Colorado Startups",
    origin: "https://coloradostartups.org",
    accent: "#001970",
    scopeLabel: "All 7 Regions",
  },
  {
    id: "photon-mountain",
    name: "Photon Mountain",
    origin: "https://photonmountain.co",
    accent: "#0568A4",
    scopeLabel: "Denver North Metro",
  },
  {
    id: "plasma-prairie",
    name: "Plasma Prairie",
    origin: "https://plasma-prairie.coloradostartups.org",
    accent: "#067272",
    scopeLabel: "Boulder & Northern Front Range",
  },
  {
    id: "fluxon-ridge",
    name: "Fluxon Ridge",
    origin: "https://fluxon-ridge.coloradostartups.org",
    accent: "#384C8F",
    scopeLabel: "Colorado Springs & Fountain",
  },
  {
    id: "neuron-basin",
    name: "Neuron Basin",
    origin: "https://neuron-basin.coloradostartups.org",
    accent: "#9A4901",
    scopeLabel: "Denver South & Aurora",
  },
  {
    id: "graviton-upland",
    name: "Graviton Upland",
    origin: "https://graviton-upland.coloradostartups.org",
    accent: "#7A3B8E",
    scopeLabel: "Eastern Plains & Airport",
  },
  {
    id: "therma-mesa",
    name: "Therma Mesa",
    origin: "https://thermamesa.co",
    accent: "#269836",
    scopeLabel: "Southwest Colorado",
  },
  {
    id: "zeolite-plateau",
    name: "Zeolite Plateau",
    origin: "https://zeolite-plateau.coloradostartups.org",
    accent: "#0689D7",
    scopeLabel: "Grand Valley & Western Slope",
  },
];

const ORIGIN_SET = new Set(ECOSYSTEM_SEARCH_SITES.map((s) => s.origin));

export function findSearchSite(siteId: string): EcosystemSearchSite | undefined {
  return ECOSYSTEM_SEARCH_SITES.find((s) => s.id === siteId);
}

export function otherSearchSites(currentSiteId: string): EcosystemSearchSite[] {
  return ECOSYSTEM_SEARCH_SITES.filter((s) => s.id !== currentSiteId);
}

export function buildSiteSearchUrl(origin: string, query: string): string {
  const url = new URL("/search/", origin);
  const q = query.trim();
  if (q) url.searchParams.set("q", q);
  return url.toString();
}

export function isTrustedEcosystemOrigin(origin: string): boolean {
  if (ORIGIN_SET.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

export function resolveResultUrl(rawUrl: string, fallbackOrigin: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null;
  try {
    const fallback = new URL(fallbackOrigin);
    const resolved = new URL(trimmed, fallback);
    if (resolved.origin !== fallback.origin && !isTrustedEcosystemOrigin(resolved.origin)) {
      return null;
    }
    if (resolved.protocol === "https:") return resolved.toString();
    if (resolved.protocol === "http:" && (resolved.hostname === "127.0.0.1" || resolved.hostname === "localhost")) {
      return resolved.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function identifySiteForUrl(url: string, currentSiteId: string): EcosystemSearchSite {
  try {
    const origin = new URL(url).origin;
    const match = ECOSYSTEM_SEARCH_SITES.find((s) => s.origin === origin);
    if (match) return match;
  } catch {
    // Fall back to current site below.
  }
  return findSearchSite(currentSiteId) ?? ECOSYSTEM_SEARCH_SITES[0];
}

export interface ExcerptSegment {
  text: string;
  highlighted: boolean;
}

const ENTITY_DECODE: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&nbsp;": " ",
  "&amp;": "&",
};

function decodeBasicEntities(text: string): string {
  return text.replace(/&(?:lt|gt|quot|#39|#x27|nbsp|amp);/gi, (ent) => ENTITY_DECODE[ent.toLowerCase()] ?? ent);
}

/** Splits a Pagefind HTML excerpt safely in O(n) without HTML tag regexes or HTML execution. */
export function parseExcerptSegments(rawExcerpt: string): ExcerptSegment[] {
  const segments: ExcerptSegment[] = [];
  let highlighted = false;
  let cursor = 0;

  const pushText = (chunk: string) => {
    const cleaned = decodeBasicEntities(chunk);
    if (!cleaned) return;
    const prev = segments.at(-1);
    if (prev && prev.highlighted === highlighted) {
      prev.text += cleaned;
    } else {
      segments.push({ text: cleaned, highlighted });
    }
  };

  while (cursor < rawExcerpt.length) {
    const lt = rawExcerpt.indexOf("<", cursor);
    if (lt === -1) {
      pushText(rawExcerpt.slice(cursor));
      break;
    }
    if (lt > cursor) {
      pushText(rawExcerpt.slice(cursor, lt));
    }
    const gt = rawExcerpt.indexOf(">", lt + 1);
    if (gt === -1) {
      pushText(rawExcerpt.slice(lt));
      break;
    }
    const tag = rawExcerpt.slice(lt + 1, gt).trim().toLowerCase();
    if (tag === "mark") highlighted = true;
    else if (tag === "/mark") highlighted = false;
    cursor = gt + 1;
  }

  return segments;
}
