import { createHash } from "node:crypto";
import { join } from "node:path";

import { loadData, loadSite } from "../site.ts";

export const prerender = true;

const CRLF = "\r\n";
const encoder = new TextEncoder();

function escapeText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function foldLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > 75) {
      out.push(current);
      current = " ";
      octets = 1;
    }
    current += char;
    octets += size;
  }
  out.push(current);
  return out.join(CRLF);
}

function utcStamp(value: string): string | null {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function validUrl(url: string | null): string | null {
  if (!url || !/^https?:\/\/[^\s\u0000-\u001f\u007f]+$/.test(url)) return null;
  return url;
}

const DENVER_VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:America/Denver",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:-0700",
  "TZOFFSETTO:-0600",
  "TZNAME:MDT",
  "DTSTART:19700308T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:-0600",
  "TZOFFSETTO:-0700",
  "TZNAME:MST",
  "DTSTART:19701101T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

export function GET() {
  const site = loadSite(join(process.cwd(), ".."), process.env.CS_SITE_ID ?? "genome-basin");
  const data = loadData(join(process.cwd(), ".data"));
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const regional = data.events.filter((e) => e.region === site.region);

  const vevents = regional.flatMap((e) => {
    const dtstart = utcStamp(e.start);
    if (!dtstart) return [];
    const uidHash = createHash("sha256").update(e.id).digest("hex").slice(0, 16);
    const lines = [
      "BEGIN:VEVENT",
      `UID:${e.start.slice(0, 10)}-${uidHash}@${site.domain}`,
      `DTSTAMP:${stamp}`,
    ];
    if (e.allDay && /^\d{4}-\d{2}-\d{2}$/.test(e.start)) {
      lines.push(`DTSTART;VALUE=DATE:${e.start.replace(/-/g, "")}`);
      if (e.end && /^\d{4}-\d{2}-\d{2}$/.test(e.end)) {
        const nextDay = new Date(Date.parse(`${e.end}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
        lines.push(`DTEND;VALUE=DATE:${nextDay}`);
      }
    } else {
      lines.push(`DTSTART:${dtstart}`);
      const dtend = utcStamp(e.end);
      if (dtend && Date.parse(e.end) > Date.parse(e.start)) lines.push(`DTEND:${dtend}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    const place = e.location ?? e.address;
    if (place) lines.push(`LOCATION:${escapeText(place)}`);
    if (typeof e.lat === "number" && Number.isFinite(e.lat) && typeof e.lon === "number" && Number.isFinite(e.lon)) {
      lines.push(`GEO:${e.lat};${e.lon}`);
    }
    const u = validUrl(e.url);
    if (u) lines.push(`URL:${u}`);
    lines.push("END:VEVENT");
    return lines;
  });

  const body = vevents.length > 0 ? vevents : DENVER_VTIMEZONE;
  const ics =
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      `PRODID:-//Colorado Startups//${site.name} Calendar//EN`,
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      `X-WR-CALNAME:${escapeText(`${site.name} Startup Events`)}`,
      "X-WR-TIMEZONE:America/Denver",
      "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
      ...body,
      "END:VCALENDAR",
    ]
      .map(foldLine)
      .join(CRLF) + CRLF;

  return new Response(ics, {
    headers: { "Content-Type": "text/calendar; charset=utf-8" },
  });
}
