// The five tabs of a region site, and how each dataset becomes a row on one.
// Pure, so region/test/tabs.test.ts runs it in plain Node. The records are the
// main site's open data, pulled by scripts/sources/pull.mjs.

export const MAIN_SITE = "https://coloradostartups.org";

interface Listed {
  id: string;
  name: string;
  hq_city: string;
  description: string;
  region: string;
  website?: string | null;
  address?: string | null;
  lat?: number;
  lon?: number;
  placement?: "inside" | "surrounding" | "statewide" | "elsewhere";
  distance_km?: number;
}
export interface Data {
  startups: (Listed & { sector: string })[];
  investors: (Listed & { investor_type: string; stages: string[] })[];
  "angel-investors": (Listed & { stages: string[]; check_size?: string; role_headline?: string; firm_affiliation?: string })[];
  sponsors: (Listed & { sponsor_type: string })[];
  mentors: (Listed & { mentor_type: string; focus_areas?: string[] })[];
  resources: {
    id: string;
    name: string;
    url: string;
    stage: string;
    city: string;
    type: string;
    description: string;
    region: string;
    address?: string | null;
    lat?: number;
    lon?: number;
    placement?: "inside" | "surrounding" | "statewide" | "elsewhere";
    distance_km?: number;
  }[];
  events: {
    id: string;
    title: string;
    start: string;
    end: string;
    allDay: boolean;
    location: string | null;
    url: string | null;
    inPerson: boolean;
    region: string;
    address?: string | null;
    lat?: number;
    lon?: number;
    placement?: "inside" | "surrounding" | "statewide" | "elsewhere";
    distance_km?: number;
  }[];
}
export type TabId = keyof Data;

export interface Row {
  id: string;
  title: string;
  href: string | null;
  facts: string[];
  text: string;
  region: string;
  placement?: "inside" | "surrounding" | "statewide" | "elsewhere";
  distanceKm?: number;
}

export interface Tab {
  id: TabId;
  label: string;
  /** What the page lists, as the sentence under its heading says it. */
  noun: string;
  more: { label: string; href: string };
  nominate: { label: string; href: string };
  rate?: { label: string; href: string };
}

// Each tab links to the main site's full page and its own submission page. /sponsors/ there is
// GitHub Sponsors, so the sponsor directory is /sponsor-leaderboard/.
const tab = (
  id: TabId,
  label: string,
  noun: string,
  more: string,
  morePath: string,
  nominate: string,
  nominatePath: string,
  ratePath?: string,
): Tab => ({
  id,
  label,
  noun,
  more: { label: more, href: `${MAIN_SITE}${morePath}` },
  nominate: { label: nominate, href: `${MAIN_SITE}${nominatePath}` },
  ...(ratePath ? { rate: { label: "Rate World Impact Karma", href: `${MAIN_SITE}${ratePath}` } } : {}),
});

export const TABS: readonly Tab[] = [
  tab("startups", "Startups", "startups", "The Colorado Startup Leaderboard", "/startups/", "Submit or nominate a startup", "/leaderboard/nominate/", "/leaderboard/rate/"),
  tab("investors", "Investment Firms", "investment firms", "The Colorado investment firms directory", "/investors/", "Submit or nominate a firm", "/investors/nominate/", "/investors/rate/"),
  tab("angel-investors", "Angel Investors", "angel investors", "The Colorado angel investors directory", "/angel-investors/", "Submit or nominate an angel investor", "/angel-investors/nominate/", "/angel-investors/rate/"),
  tab("sponsors", "Sponsors", "community sponsors", "The Colorado sponsor directory", "/sponsor-leaderboard/", "Submit sponsor $", "/sponsor-leaderboard/nominate/", "/sponsor-leaderboard/rate/"),
  tab("mentors", "Mentors", "community mentors", "The Colorado mentor directory", "/mentors/", "Submit mentoring hours", "/mentors/nominate/", "/mentors/rate/"),
  tab("resources", "Resources", "startup resources", "The Colorado Ecosystem Canvas", "/ecosystem-canvas/", "Suggest a resource", "/ecosystem-canvas/suggest/"),
  tab("events", "Events", "upcoming events", "The Colorado startup calendar", "/event-calendar/", "Suggest an event", "/event-calendar/submit/"),
];

const SPELLED: Record<string, string> = { vc: "Venture capital", cvc: "Corporate venture", "series-a": "Series A", "series-b": "Series B", "pre-seed": "Pre-seed", sbdc: "SBDC", "sbdc-office": "SBDC Office" };
/** "economic-development" reads as "Economic development". */
const words = (slug: string): string => SPELLED[slug] ?? slug.split("-").map((part, i) => (part === "sbdc" ? "SBDC" : i === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part)).join(" ");
const facts = (...parts: (string | null | undefined)[]): string[] => parts.filter((p): p is string => Boolean(p));

const DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "America/Denver" });
const TIME = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Denver" });
// A date with no time is that calendar day, wherever the build runs.
const day = (iso: string): string => DAY.format(new Date(iso.length === 10 ? `${iso}T12:00:00-07:00` : iso));

/** A link from pulled data, only when it is http(s); anything else (javascript:, data:) is dropped. */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

const placementProps = (row: { placement?: Row["placement"]; distance_km?: number }) => ({
  ...(row.placement !== undefined ? { placement: row.placement } : {}),
  ...(row.distance_km !== undefined ? { distanceKm: row.distance_km } : {}),
});

/** One dataset as the rows of its tab, in the order the main site publishes it. */
export function tabRows(id: TabId, data: Data): Row[] {
  if (id === "events") {
    return data.events.map((e) => ({
      id: e.id,
      title: e.title,
      href: safeHref(e.url),
      facts: facts(day(e.start), e.allDay ? null : TIME.format(new Date(e.start)), e.location ?? e.address ?? (e.inPerson ? null : "Online")),
      text: "",
      region: e.region,
      ...placementProps(e),
    }));
  }
  if (id === "resources") {
    return data.resources.map((r) => ({
      id: r.id,
      title: r.name,
      href: safeHref(r.url),
      facts: facts(words(r.type), r.address ?? r.city),
      text: r.description,
      region: r.region,
      ...placementProps(r),
    }));
  }
  const listed = (row: Listed, ...lead: string[]): Row => ({
    id: row.id,
    title: row.name,
    href: safeHref(row.website),
    facts: facts(...lead, row.address ?? row.hq_city),
    text: row.description,
    region: row.region,
    ...placementProps(row),
  });
  if (id === "startups") return data.startups.map((c) => listed(c, c.sector));
  if (id === "investors") return data.investors.map((i) => listed(i, words(i.investor_type), i.stages.map(words).join(", ")));
  if (id === "angel-investors") {
    return data["angel-investors"].map((a) =>
      listed(a, a.role_headline ?? a.firm_affiliation ?? "Angel investor", a.stages.map(words).join(", ")),
    );
  }
  if (id === "mentors") return data.mentors.map((m) => listed(m, words(m.mentor_type)));
  return data.sponsors.map((s) => listed(s, words(s.sponsor_type)));
}
