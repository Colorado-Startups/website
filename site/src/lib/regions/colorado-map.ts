// The map drawn at build time, as an SVG with no JavaScript. It lies over a
// shaded-relief image of the same frame (ColoradoMap.astro), and it is what a
// visitor sees before the live map (MapLibre) loads over it.
//
// Three kinds of view, each a frame in data/geo/views.json:
//   state        Colorado: the highways, three interstates by shield, the three
//                zones in their region colors, the cities on their corners,
//                the zone names, two peaks.
//   zone-<id>    one zone: its highways, the roads its line follows by name,
//                its cities by name, its nearby towns as dots.
//   thumb-<id>   the same zone at 16:9 with a state locator, for a card header.
//
// Every view is Web Mercator, as the relief image and the live map are, so the
// three line up. Colors are tokens, never a hex, so the map follows the theme.
import * as Plot from "@observablehq/plot";

import type { RegionId } from "@cs/shared";

import { renderPlot, type ChartText } from "../plot";
import { loadGeo } from "../seats/load";
import { COLORADO, ZONES, type CityPoint, type LonLat, type ZoneFeature } from "./colorado-geo";
import { frameMiles, HIGHWAYS, inFrame, LOOP_ROADS, VIEWS, type Frame, type Highway, type ViewId } from "./colorado-views";
import { REGION_COLORS } from "./map";

/** Twice the signed area of a lon/lat ring: positive when it runs counterclockwise. */
export function signedArea(ring: readonly LonLat[]): number {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i]![0] * ring[i + 1]![1] - ring[i + 1]![0] * ring[i]![1];
  return a;
}

// d3-geo, under Plot, reads winding the opposite way from GeoJSON (RFC 7946):
// an exterior ring must run clockwise, or it fills the whole globe except the
// shape, and the projection fits the globe. data/geo/ keeps RFC order, which
// MapLibre reads; the drawing reverses each counterclockwise ring.
export function clockwise<F extends { geometry: { coordinates: LonLat[][] } }>(feature: F): F {
  const coordinates = feature.geometry.coordinates.map((r) => (signedArea(r) > 0 ? [...r].reverse() : r));
  return { ...feature, geometry: { ...feature.geometry, coordinates } };
}

export const MAP_WIDTH = VIEWS.state.width;
export const MAP_HEIGHT = VIEWS.state.height;
/** Narrow phone widths (px) so 15-unit labels render at >= 15 px inside 360 px viewports (#54, #329). */
export const NARROW_FULL_WIDTH = 310;
export const NARROW_THUMB_WIDTH = 284;

export interface MapView {
  /** Zoom to one zone. Omit for the whole state. */
  zone?: RegionId;
  /** "thumb": the zone at 16:9 with a state locator, for a card header. Needs `zone`. */
  variant?: "full" | "thumb";
  /** True when rendered at phone scale: uses compact coordinates so labels keep >= 15 px height. */
  narrow?: boolean;
}

/** The frame a view draws in: data/geo/views.json, scaled to narrow width when requested. */
export function viewOf({ zone, variant, narrow }: MapView = {}): { id: ViewId; frame: Frame } {
  const id: ViewId = zone ? (variant === "thumb" ? `thumb-${zone}` : `zone-${zone}`) : "state";
  const base = VIEWS[id];
  if (!narrow) return { id, frame: base };
  const width = zone && variant === "thumb" ? NARROW_THUMB_WIDTH : NARROW_FULL_WIDTH;
  return { id, frame: { ...base, width, height: Math.round((width * base.height) / base.width) } };
}

const TEXT = "var(--c-text)";
const DIM = "var(--c-text-dim)";
const GROUND = "var(--c-ground)";
// Plot reads a fontSize string as a field name unless it looks like "18px", so
// a token goes in as a constant channel.
const token = (name: string) => () => `var(${name})`;
const halo = { stroke: GROUND, strokeWidth: 4, paintOrder: "stroke" } as const;

const ROAD: Record<Highway["kind"], { strokeWidth: number; strokeOpacity: number }> = {
  state: { strokeWidth: 0.7, strokeOpacity: 0.4 },
  us: { strokeWidth: 0.9, strokeOpacity: 0.5 },
  interstate: { strokeWidth: 1.7, strokeOpacity: 0.75 },
};
const ROAD_ORDER: Highway["kind"][] = ["state", "us", "interstate"];

// Where the statewide map names an interstate: the point on its line nearest each of these.
const INTERSTATE_LABELS: [string, LonLat][] = [
  ["I-25", [-104.75, 37.72]],
  ["I-70", [-107.75, 39.55]],
  ["I-76", [-102.65, 40.85]],
];
/** A shield's half-width in px: room for two digits at SMALL_PX. */
const SHIELD_R = 14;
/** The path calls a symbol draws with. */
interface PathContext {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  closePath(): void;
}
/** An interstate's sign: a crowned top and a pointed foot. Plot sizes a symbol by its area, so `s` is half the width. */
const SHIELD = {
  draw(context: PathContext, size: number) {
    const s = Math.sqrt(size / Math.PI);
    context.moveTo(-s, -0.85 * s);
    context.quadraticCurveTo(0, -1.1 * s, s, -0.85 * s);
    context.lineTo(s, 0.1 * s);
    context.bezierCurveTo(s, 0.6 * s, 0.45 * s, 0.9 * s, 0, 1.1 * s);
    context.bezierCurveTo(-0.45 * s, 0.9 * s, -s, 0.6 * s, -s, 0.1 * s);
    context.closePath();
  },
};
// A loop's road is named on its line when it runs at least this far: a two-mile link is too short to carry a name.
const NAMED_ROAD_MI = 3;
const SCALE_BAR_MI = { state: 100, zone: 5 };

const inside = (f: Frame, [lon, lat]: LonLat) => lon > f.west && lon < f.east && lat > f.south && lat < f.north;
const milesBetween = (a: LonLat, b: LonLat) => Math.hypot((a[0] - b[0]) * 69.172 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * 68.71);
const lineMiles = (line: readonly LonLat[]) => line.slice(1).reduce((sum, p, i) => sum + milesBetween(line[i]!, p), 0);

function nearest(lines: readonly LonLat[][], to: LonLat): LonLat {
  let best = lines[0]![0]!;
  for (const line of lines) for (const p of line) if (milesBetween(p, to) < milesBetween(best, to)) best = p;
  return best;
}

const ZONE_DASH: Partial<Record<RegionId, string>> = {
  "plasma-prairie": "8 4",
  "fluxon-ridge": "2 3",
  "therma-mesa": "12 4",
  "zeolite-plateau": "4 4",
  "graviton-upland": "8 3 2 3",
  "neuron-basin": "8 3 2 3 2 3",
};

/** A zone's three strokes: a soft glow, a navy casing so a light color holds on light ground, and the line itself. */
function zoneMarks(z: ZoneFeature, focus: boolean): Plot.Markish[] {
  const shape = clockwise(z);
  const color = REGION_COLORS[z.id];
  const dash = ZONE_DASH[z.id];
  const line = { fill: "none", strokeLinejoin: "round", clip: "frame" } as const;
  return [
    Plot.geo(shape, { ...line, stroke: color, strokeWidth: focus ? 13 : 9, strokeOpacity: 0.22 }),
    Plot.geo(shape, { ...line, stroke: TEXT, strokeWidth: focus ? 5.5 : 4.5, strokeOpacity: 0.7 }),
    Plot.geo(shape, {
      ...line,
      fill: color,
      fillOpacity: 0.18,
      stroke: color,
      strokeWidth: focus ? 3 : 2.5,
      ...(dash ? { strokeDasharray: dash } : {}),
    }),
  ];
}

// ---- Label layout: no name over another name, over a dot, or off the frame ----
// e2e/l8.spec.ts checks the same three rules in a real browser.

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
type Px = [number, number];
/** A bold character's width in em: a little wide on purpose, so a real font never runs past its box. */
const CHAR_EM = 0.62;
/** The type scale's two smallest steps, in px (styles/tokens.css): names of places, then everything else. */
export const NAME_PX = 18;
export const SMALL_PX = 15;

const toPx = (frame: Frame, p: LonLat): Px => {
  const [x, y] = inFrame(frame, p);
  return [x * frame.width, y * frame.height];
};
function textBox([x, y]: Px, text: string, size: number, anchor: "start" | "middle" | "end", dx = 0, dy = 0): Box {
  const w = text.length * size * CHAR_EM;
  const left = anchor === "start" ? x + dx : anchor === "end" ? x + dx - w : x + dx - w / 2;
  const cy = y + dy;
  return { left, right: left + w, top: cy - size * 0.62, bottom: cy + size * 0.62 };
}
const overlap = (a: Box, b: Box, gap = 3) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
const covers = (b: Box, [x, y]: Px, gap = 5) => x > b.left - gap && x < b.right + gap && y > b.top - gap && y < b.bottom + gap;
const inFrameBox = (b: Box, f: Frame, gap = 12) => b.left > gap && b.right < f.width - gap && b.top > 6 && b.bottom < f.height - 6;

/** What a view has placed so far: every label's box, and every dot. */
interface Layout {
  frame: Frame;
  boxes: Box[];
  dots: Px[];
}
/** Takes the box when it is clear of the frame's edge, every placed label and every dot but its own. */
function claim(layout: Layout, box: Box, own?: Px): boolean {
  if (!inFrameBox(box, layout.frame) || layout.boxes.some((b) => overlap(b, box)) || layout.dots.some((d) => d !== own && covers(box, d))) return false;
  layout.boxes.push(box);
  return true;
}

/**
 * Each place's name beside its dot: on the side away from `away` (the zone's
 * middle longitude), so a name sits outside the loop, or on the other side
 * when that one is taken. A name with no clear side is left off; the list
 * beside the map still names the place.
 */
function nameMarks(layout: Layout, places: readonly CityPoint[], r: number, away: number, size: number): Plot.Markish[] {
  const groups = new Map<string, { anchor: "start" | "middle" | "end"; dx: number; dy: number; items: CityPoint[] }>();
  const vertical = r + 13;
  for (const p of places) {
    const at = toPx(layout.frame, [p.lon, p.lat]);
    const own = layout.dots.find((d) => d[0] === at[0] && d[1] === at[1]);
    const first = p.lon < away ? "end" : "start";
    const other = first === "end" ? "start" : "end";
    const candidates: readonly { anchor: "start" | "middle" | "end"; dx: number; dy: number }[] = [
      { anchor: first, dx: first === "start" ? r + 5 : -(r + 5), dy: 0 },
      { anchor: other, dx: other === "start" ? r + 5 : -(r + 5), dy: 0 },
      { anchor: first, dx: first === "start" ? r + 5 : -(r + 5), dy: 6 },
      { anchor: other, dx: other === "start" ? r + 5 : -(r + 5), dy: 6 },
      { anchor: first, dx: first === "start" ? r + 5 : -(r + 5), dy: -6 },
      { anchor: other, dx: other === "start" ? r + 5 : -(r + 5), dy: -6 },
      { anchor: first, dx: first === "start" ? r + 5 : -(r + 5), dy: 12 },
      { anchor: other, dx: other === "start" ? r + 5 : -(r + 5), dy: 12 },
      { anchor: first, dx: first === "start" ? r + 5 : -(r + 5), dy: -12 },
      { anchor: other, dx: other === "start" ? r + 5 : -(r + 5), dy: -12 },
      { anchor: "middle", dx: 0, dy: -vertical },
      { anchor: "middle", dx: 0, dy: vertical },
      { anchor: "middle", dx: 0, dy: -vertical * 1.8 },
      { anchor: "middle", dx: 0, dy: vertical * 1.8 },
      { anchor: "start", dx: 0, dy: -vertical },
      { anchor: "end", dx: 0, dy: -vertical },
      { anchor: "start", dx: 0, dy: vertical },
      { anchor: "end", dx: 0, dy: vertical },
    ];
    for (const c of candidates) {
      if (claim(layout, textBox(at, p.name, size, c.anchor, c.dx, c.dy), Math.abs(c.dy) <= 6 ? own : undefined)) {
        const key = `${c.anchor}|${c.dx}|${c.dy}`;
        let bucket = groups.get(key);
        if (!bucket) {
          bucket = { ...c, items: [] };
          groups.set(key, bucket);
        }
        bucket.items.push(p);
        break;
      }
    }
  }
  return [...groups.values()].map((g) =>
    Plot.text(g.items, {
      x: "lon",
      y: "lat",
      text: "name",
      textAnchor: g.anchor,
      ...(g.dx ? { dx: g.dx } : {}),
      ...(g.dy ? { dy: g.dy } : {}),
      fontWeight: 700,
      fontSize: token(size === NAME_PX ? "--t-step-0" : "--t-step--1"),
      fill: TEXT,
      ...halo,
    }),
  );
}

/** The point a share of the way along a line, by distance. */
function pointAlong(line: readonly LonLat[], share: number): LonLat {
  let left = lineMiles(line) * share;
  for (let i = 1; i < line.length; i++) {
    const step = milesBetween(line[i - 1]!, line[i]!);
    if (left <= step) {
      const t = step === 0 ? 0 : left / step;
      return [line[i - 1]![0] + (line[i]![0] - line[i - 1]![0]) * t, line[i - 1]![1] + (line[i]![1] - line[i - 1]![1]) * t];
    }
    left -= step;
  }
  return line.at(-1)!;
}

/** Each long road's name on its own line: at its middle, or the nearest clear spot along it. */
function roadNames(layout: Layout, loop: string): { lon: number; lat: number; name: string }[] {
  const named: { lon: number; lat: number; name: string }[] = [];
  for (const road of LOOP_ROADS.filter((r) => r.loop === loop && lineMiles(r.line) >= NAMED_ROAD_MI)) {
    for (const share of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]) {
      const [lon, lat] = pointAlong(road.line, share);
      if (claim(layout, textBox(toPx(layout.frame, [lon, lat]), road.road, SMALL_PX, "middle"))) {
        named.push({ lon, lat, name: road.road });
        break;
      }
    }
  }
  return named;
}

/** A mile bar in a corner. Its label claims its place first, so no name lands on it. */
function scaleBar(
  layout: Layout,
  miles: number,
  align: "left" | "right" = "left",
  vertical: "bottom" | "top" = "bottom",
): Plot.Markish[] {
  const { frame } = layout;
  const lat = vertical === "top" ? frame.north - 0.085 * (frame.north - frame.south) : frame.south + 0.07 * (frame.north - frame.south);
  const spanLon = miles / (69.172 * Math.cos((lat * Math.PI) / 180));
  const marginLon = (vertical === "top" ? 0.055 : 0.04) * (frame.east - frame.west);
  const lon = align === "right" ? frame.east - marginLon - spanLon : frame.west + marginLon;
  const end = lon + spanLon;
  const [x0, y] = toPx(frame, [lon, lat]);
  const [x1] = toPx(frame, [end, lat]);
  const mid = (x0 + x1) / 2;
  const half = (`${miles} mi`.length * SMALL_PX * CHAR_EM) / 2;
  layout.boxes.push({ left: Math.min(x0, mid - half) - 4, right: Math.max(x1, mid + half) + 4, top: y - 26, bottom: y + 6 });
  return [
    Plot.line(
      [
        [lon, lat],
        [end, lat],
      ],
      { stroke: TEXT, strokeWidth: 2, strokeLinecap: "butt" },
    ),
    Plot.text([[(lon + end) / 2, lat]], { text: () => `${miles} mi`, dy: -9, fontWeight: 700, fill: TEXT, ...halo }),
  ];
}

export interface StateCallout {
  id: RegionId;
  name: string;
  points: Px[];
  swatch: { x: number; y: number; size: number };
  label: { x: number; y: number; anchor: "start" | "end" };
  hitBox: { left: number; top: number; width: number; height: number };
}

function ringPx(frame: Frame, zone: ZoneFeature): Px[] {
  return zone.geometry.coordinates[0]!.map((p) => toPx(frame, p));
}

function edgePoint(pts: readonly Px[], side: "east" | "west" | "north" | "south", targetY?: number): Px {
  if (side === "north") return pts.reduce((best, p) => (p[1] < best[1] ? p : best), pts[0]!);
  if (side === "south") return pts.reduce((best, p) => (p[1] > best[1] ? p : best), pts[0]!);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const midY = targetY ?? (Math.min(...ys) + Math.max(...ys)) / 2;
  const extX = side === "east" ? Math.max(...xs) : Math.min(...xs);
  const near = pts.filter((p) => Math.abs(p[0] - extX) <= 6);
  return (near.length ? near : pts).reduce((best, p) => (Math.abs(p[1] - midY) < Math.abs(best[1] - midY) ? p : best), (near[0] ?? pts[0])!);
}

/**
 * Deterministic, non-overlapping callout layout for the seven regions on the
 * statewide map (wide 640x470 and narrow 310x228). Each region gets a cased
 * leader line from its polygon edge, a Prism-colored swatch square, a haloed
 * label, and an exact clickable hit box for ColoradoMap.astro.
 */
export function stateCallouts(frame: Frame, narrow = false): StateCallout[] {
  const size = narrow ? SMALL_PX : NAME_PX;
  const sw = narrow ? 9 : 12;
  const gap = narrow ? 4 : 5;
  const padX = narrow ? 4 : 6;
  const padY = narrow ? 2 : 5;
  const byId = new Map(ZONES.features.map((z) => [z.id, z]));
  const callouts: StateCallout[] = [];

  const specs: Array<{
    id: RegionId;
    anchorSide: "east" | "west" | "north" | "south";
    targetY?: number;
    labelSide: "east" | "west";
    elbow?: boolean;
    labelY: number;
    swatchEdgeX: number;
  }> = narrow
    ? [
        { id: "plasma-prairie", anchorSide: "west", labelSide: "west", labelY: 34, swatchEdgeX: 165 },
        { id: "photon-mountain", anchorSide: "west", targetY: 66, labelSide: "west", labelY: 66, swatchEdgeX: 162 },
        { id: "neuron-basin", anchorSide: "south", labelSide: "west", elbow: true, labelY: 89, swatchEdgeX: 162 },
        { id: "graviton-upland", anchorSide: "south", labelSide: "west", elbow: true, labelY: 112, swatchEdgeX: 162 },
        { id: "fluxon-ridge", anchorSide: "west", targetY: 130, labelSide: "west", labelY: 135, swatchEdgeX: 165 },
        { id: "zeolite-plateau", anchorSide: "south", labelSide: "east", elbow: true, labelY: 168, swatchEdgeX: 48 },
        { id: "therma-mesa", anchorSide: "east", labelSide: "east", labelY: 210, swatchEdgeX: 78 },
      ]
    : [
        { id: "plasma-prairie", anchorSide: "east", labelSide: "east", labelY: 71, swatchEdgeX: 414 },
        { id: "photon-mountain", anchorSide: "west", targetY: 138, labelSide: "west", labelY: 138, swatchEdgeX: 322 },
        { id: "neuron-basin", anchorSide: "north", labelSide: "east", elbow: true, labelY: 126, swatchEdgeX: 406 },
        { id: "graviton-upland", anchorSide: "east", targetY: 168, labelSide: "east", labelY: 168, swatchEdgeX: 414 },
        { id: "fluxon-ridge", anchorSide: "east", labelSide: "east", labelY: 256, swatchEdgeX: 414 },
        { id: "zeolite-plateau", anchorSide: "east", labelSide: "east", labelY: 226, swatchEdgeX: 108 },
        { id: "therma-mesa", anchorSide: "east", labelSide: "east", labelY: 434, swatchEdgeX: 162 },
      ];

  for (const s of specs) {
    const z = byId.get(s.id);
    if (!z) continue;
    const pts = ringPx(frame, z);
    const start = edgePoint(pts, s.anchorSide, s.targetY);
    const swatchX = s.labelSide === "east" ? s.swatchEdgeX : s.swatchEdgeX - sw;
    const swatchY = s.labelY - sw / 2;
    const labelAnchor = s.labelSide === "east" ? "start" : "end";
    const labelX = s.labelSide === "east" ? swatchX + sw + gap : swatchX - gap;
    const points: Px[] = [start];
    if (s.elbow) {
      points.push([start[0], s.labelY]);
    } else if (Math.abs(start[1] - s.labelY) > 1.5) {
      points.push([s.swatchEdgeX + (s.labelSide === "east" ? -8 : 8), s.labelY]);
    }
    points.push([s.swatchEdgeX, s.labelY]);

    const tBox = textBox([labelX, s.labelY], z.properties.name, size, labelAnchor);
    const left = Math.min(swatchX, tBox.left) - padX;
    const right = Math.max(swatchX + sw, tBox.right) + padX;
    const top = Math.min(swatchY, tBox.top) - padY;
    const bottom = Math.max(swatchY + sw, tBox.bottom) + padY;
    callouts.push({
      id: z.id,
      name: z.properties.name,
      points,
      swatch: { x: swatchX, y: swatchY, size: sw },
      label: { x: labelX, y: s.labelY, anchor: labelAnchor },
      hitBox: { left, top, width: right - left, height: bottom - top },
    });
  }
  return callouts;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(doc: Document, name: string, attrs: Record<string, string | number>): SVGElement {
  const node = doc.createElementNS(SVG_NS, name) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/**
 * Wide statewide Denver Metro zoom inset in the empty southeastern plains.
 * Shows Photon Mountain, Neuron Basin, and Graviton Upland clearly at ~5x scale
 * using only token colors, <path> polygons, and a 15px title (zero <circle>).
 */
function denverMetroInset(layout: Layout, roads: readonly Highway[]): Plot.Markish {
  const { frame } = layout;
  const insetBox = { x: 448, y: 294, w: 164, h: 144 };
  const mapBox = { x: 454, y: 320, w: 152, h: 112 };
  const metro: Frame = { west: -105.34, south: 39.51, east: -104.52, north: 40.06, width: mapBox.w, height: mapBox.h };
  layout.boxes.push({ left: insetBox.x - 4, right: insetBox.x + insetBox.w + 4, top: insetBox.y - 4, bottom: insetBox.y + insetBox.h + 4 });

  const [mLeft, mTop] = toPx(frame, [metro.west, metro.north]);
  const [mRight, mBottom] = toPx(frame, [metro.east, metro.south]);
  const denverZones = ZONES.features.filter((z) => z.id === "photon-mountain" || z.id === "neuron-basin" || z.id === "graviton-upland");

  return (_index: unknown, _scales: unknown, _values: unknown, _dimensions: unknown, context: { document: Document }) => {
    const d = context.document;
    const g = svgEl(d, "g", {});
    // Dashed zoom rectangle on the main map + subtle connector to the inset card.
    g.appendChild(
      svgEl(d, "rect", {
        x: mLeft.toFixed(1),
        y: mTop.toFixed(1),
        width: (mRight - mLeft).toFixed(1),
        height: (mBottom - mTop).toFixed(1),
        fill: "none",
        stroke: DIM,
        "stroke-width": 1,
        "stroke-dasharray": "3 3",
      }),
    );
    g.appendChild(
      svgEl(d, "line", {
        x1: mRight.toFixed(1),
        y1: mBottom.toFixed(1),
        x2: insetBox.x,
        y2: insetBox.y,
        stroke: DIM,
        "stroke-width": 1,
        "stroke-dasharray": "3 3",
        "stroke-opacity": 0.35,
      }),
    );
    // Inset card backdrop.
    g.appendChild(
      svgEl(d, "rect", {
        x: insetBox.x,
        y: insetBox.y,
        width: insetBox.w,
        height: insetBox.h,
        rx: 8,
        fill: GROUND,
        "fill-opacity": 0.94,
        stroke: "var(--c-border)",
        "stroke-width": 1.5,
      }),
    );
    const title = svgEl(d, "text", {
      x: insetBox.x + 10,
      y: insetBox.y + 19,
      "text-anchor": "start",
      "font-weight": 700,
      "font-size": "var(--t-step--1)",
      fill: TEXT,
    });
    title.textContent = "Denver Metro";
    g.appendChild(title);

    const defs = svgEl(d, "defs", {});
    const clip = svgEl(d, "clipPath", { id: "cs-denver-inset-clip" });
    clip.appendChild(svgEl(d, "rect", { x: mapBox.x, y: mapBox.y, width: mapBox.w, height: mapBox.h, rx: 4 }));
    defs.appendChild(clip);
    g.appendChild(defs);

    const mapG = svgEl(d, "g", { "clip-path": "url(#cs-denver-inset-clip)" });
    mapG.appendChild(svgEl(d, "rect", { x: mapBox.x, y: mapBox.y, width: mapBox.w, height: mapBox.h, fill: "var(--c-surface)" }));

    const proj = (p: LonLat): string => {
      const [px, py] = toPx(metro, p);
      return `${(mapBox.x + px).toFixed(1)},${(mapBox.y + py).toFixed(1)}`;
    };

    // Draw major highways clipped inside the metro extent for geographic orientation.
    for (const h of roads) {
      for (const line of h.lines) {
        const inView = line.some(([lon, lat]) => lon >= metro.west - 0.1 && lon <= metro.east + 0.1 && lat >= metro.south - 0.1 && lat <= metro.north + 0.1);
        if (!inView || line.length < 2) continue;
        mapG.appendChild(
          svgEl(d, "path", {
            d: `M${line.map(proj).join("L")}`,
            fill: "none",
            stroke: DIM,
            "stroke-width": h.kind === "interstate" ? 1.3 : 0.8,
            "stroke-opacity": h.kind === "interstate" ? 0.55 : 0.35,
          }),
        );
      }
    }

    // Draw the three Denver Metro regions inside the inset.
    for (const z of denverZones) {
      const dStr = `M${z.geometry.coordinates[0]!.map(proj).join("L")}Z`;
      const color = REGION_COLORS[z.id];
      const dash = ZONE_DASH[z.id];
      mapG.appendChild(svgEl(d, "path", { d: dStr, fill: color, "fill-opacity": 0.24, stroke: TEXT, "stroke-width": 3.5, "stroke-linejoin": "round" }));
      mapG.appendChild(
        svgEl(d, "path", {
          d: dStr,
          fill: "none",
          stroke: color,
          "stroke-width": 2,
          "stroke-linejoin": "round",
          ...(dash ? { "stroke-dasharray": dash } : {}),
        }),
      );
    }
    g.appendChild(mapG);
    g.appendChild(
      svgEl(d, "rect", { x: mapBox.x, y: mapBox.y, width: mapBox.w, height: mapBox.h, rx: 4, fill: "none", stroke: "var(--c-border)", "stroke-width": 1 }),
    );
    return g;
  };
}

function calloutMarks(callouts: readonly StateCallout[], narrow: boolean): Plot.Markish {
  return (_index: unknown, _scales: unknown, _values: unknown, _dimensions: unknown, context: { document: Document }) => {
    const d = context.document;
    const g = svgEl(d, "g", {});
    for (const c of callouts) {
      const pts = c.points.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
      g.appendChild(
        svgEl(d, "polyline", {
          points: pts,
          fill: "none",
          stroke: GROUND,
          "stroke-width": narrow ? 3 : 4,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        }),
      );
      g.appendChild(
        svgEl(d, "polyline", {
          points: pts,
          fill: "none",
          stroke: TEXT,
          "stroke-width": narrow ? 1.4 : 1.75,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        }),
      );
      g.appendChild(
        svgEl(d, "rect", {
          x: c.swatch.x.toFixed(1),
          y: c.swatch.y.toFixed(1),
          width: c.swatch.size,
          height: c.swatch.size,
          rx: 3,
          fill: REGION_COLORS[c.id],
          stroke: TEXT,
          "stroke-width": 1.5,
        }),
      );
    }
    return g;
  };
}

/** A thumbnail's locator: the state in miniature, top right (clear of every city's name), with a dot where the zone is. */
function locator(layout: Layout, zone: ZoneFeature, narrow = false): Plot.Markish {
  const { frame } = layout;
  const [w, h, pad, inset, r, rx] = narrow ? [52, 39, 6, 4, 4, 4] : [78, 58, 8, 6, 5, 6];
  const state = COLORADO.features[0]!.geometry.coordinates[0]!;
  const lons = state.map((p) => p[0]);
  const lats = state.map((p) => p[1]);
  const [west, east, south, north] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const [x0, y0] = [frame.width - w - pad, pad];
  layout.boxes.push({ left: x0, right: x0 + w, top: y0, bottom: y0 + h });
  const at = ([lon, lat]: LonLat) => [x0 + inset + ((lon - west) / (east - west)) * (w - inset * 2), y0 + inset + ((north - lat) / (north - south)) * (h - inset * 2)] as const;
  const ring = zone.geometry.coordinates[0]!;
  const centre = at([ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length]);
  return (_index: unknown, _scales: unknown, _values: unknown, _dimensions: unknown, context: { document: Document }) => {
    const el = (name: string, attrs: Record<string, string | number>) => {
      const node = context.document.createElementNS(SVG_NS, name);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    };
    const g = el("g", {});
    for (const part of [
      el("rect", { x: x0, y: y0, width: w, height: h, rx, fill: GROUND, "fill-opacity": 0.88, stroke: "var(--c-border)", "stroke-width": 1 }),
      el("path", {
        d: `M${state.map((p) => at(p).map((v) => v.toFixed(1)).join(",")).join("L")}Z`,
        fill: "var(--c-surface)",
        stroke: DIM,
        "stroke-width": 1,
      }),
      el("circle", { cx: centre[0].toFixed(1), cy: centre[1].toFixed(1), r, fill: REGION_COLORS[zone.id], stroke: TEXT, "stroke-width": 1.5 }),
    ]) {
      g.appendChild(part);
    }
    return g;
  };
}

/** The no-JavaScript map: the whole state, one zone's view of it, or that zone's thumbnail. An SVG string. */
export function coloradoMapSvg(text: ChartText, view: MapView = {}): string {
  const { frame } = viewOf(view);
  const focus = ZONES.features.find((z) => z.id === view.zone);
  const thumb = Boolean(focus) && view.variant === "thumb";
  const narrow = Boolean(view.narrow);
  const roads = HIGHWAYS.filter((h) => h.view === (focus?.id ?? "state") && (!thumb || h.kind !== "state"));
  const marks: Plot.Markish[] = [];

  if (!focus) {
    // Dim what lies beyond the state line: the frame, with the state cut out of it.
    const [w, s, e, n] = [frame.west - 2, frame.south - 2, frame.east + 2, frame.north + 2];
    const beyond = { type: "Polygon" as const, coordinates: [[[w, s], [w, n], [e, n], [e, s], [w, s]], COLORADO.features[0]!.geometry.coordinates[0]!] };
    marks.push(
      Plot.geo(beyond, { fill: GROUND, fillOpacity: 0.72, stroke: "none", clip: "frame" }),
      Plot.geo(clockwise(COLORADO.features[0]!), { fill: "none", stroke: "var(--c-border)", strokeWidth: 1.5 }),
    );
  }

  for (const kind of ROAD_ORDER) {
    const lines = roads.filter((h) => h.kind === kind).flatMap((h) => h.lines);
    if (lines.length) marks.push(Plot.geo({ type: "MultiLineString", coordinates: lines }, { fill: "none", stroke: DIM, ...ROAD[kind], clip: "frame" }));
  }

  for (const z of focus ? [focus] : ZONES.features) marks.push(...zoneMarks(z, Boolean(focus)));

  const layout: Layout = { frame, boxes: [], dots: [] };
  if (focus) {
    const cities = focus.properties.cityPoints.filter((c) => inside(frame, [c.lon, c.lat]));
    // A core city's name outranks a nearby town's dot: the labels are placed
    // against city dots alone, and a town dot that would sit under a placed
    // name is left off rather than the name (Paul's rule: core cities are
    // always named). Six-region frames crowd the Denver metro, where three
    // towns can ring one core city.
    layout.dots = cities.map((p) => toPx(frame, [p.lon, p.lat]));
    const r = thumb ? 4 : 5;
    const ring = focus.geometry.coordinates[0]!;
    const middle = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
    // Order matters: the mile bar and the locator hold their corners, then the cities, then the roads.
    const corner = thumb ? [locator(layout, focus, narrow)] : scaleBar(layout, SCALE_BAR_MI.zone);
    const names = nameMarks(layout, cities, r, middle, thumb || narrow ? SMALL_PX : NAME_PX);
    const towns = focus.properties.townPoints.filter((t) => {
      if (!inside(frame, [t.lon, t.lat])) return false;
      const at = toPx(frame, [t.lon, t.lat]);
      return !layout.boxes.some((b) => covers(b, at, 2));
    });
    layout.dots.push(...towns.map((p) => toPx(frame, [p.lon, p.lat])));
    marks.push(Plot.dot(towns, { x: "lon", y: "lat", r: 2.5, fill: DIM, stroke: GROUND, strokeWidth: 1, title: "name" }));
    // Name each long road the line follows, on the line.
    if (!thumb) marks.push(Plot.text(roadNames(layout, focus.id), { x: "lon", y: "lat", text: "name", fontWeight: 700, fill: DIM, ...halo }));
    marks.push(Plot.dot(cities, { x: "lon", y: "lat", r, fill: TEXT, stroke: GROUND, strokeWidth: 1.5 }), ...names, ...corner);
  } else {
    const cities = ZONES.features.flatMap((z) => z.properties.cityPoints);
    layout.dots = cities.map((p) => toPx(frame, [p.lon, p.lat]));
    const inset = narrow ? [] : [denverMetroInset(layout, roads)];
    const bar = narrow ? scaleBar(layout, SCALE_BAR_MI.state, "right", "bottom") : scaleBar(layout, SCALE_BAR_MI.state, "left", "top");
    const zoneSize = narrow ? SMALL_PX : NAME_PX;
    const callouts = stateCallouts(frame, narrow);
    for (const c of callouts) {
      layout.boxes.push({
        left: c.hitBox.left,
        right: c.hitBox.left + c.hitBox.width,
        top: c.hitBox.top,
        bottom: c.hitBox.top + c.hitBox.height,
      });
    }
    const labelGroups = new Map<string, { anchor: "start" | "end"; items: { x: number; y: number; name: string }[] }>();
    for (const c of callouts) {
      let group = labelGroups.get(c.label.anchor);
      if (!group) {
        group = { anchor: c.label.anchor, items: [] };
        labelGroups.set(c.label.anchor, group);
      }
      group.items.push({ x: c.label.x, y: c.label.y, name: c.name });
    }
    const peaks = loadGeo().peaks.filter((p) => claim(layout, textBox(toPx(frame, [p.lon, p.lat]), p.name, SMALL_PX, "end", -8)));
    const interstates = INTERSTATE_LABELS.flatMap(([name, near]) => {
      const road = roads.find((h) => h.name === name);
      if (!road) return [];
      const [lon, lat] = nearest(road.lines, near);
      const [x, y] = toPx(frame, [lon, lat]);
      const box = { left: x - SHIELD_R, right: x + SHIELD_R, top: y - 1.1 * SHIELD_R, bottom: y + 1.1 * SHIELD_R };
      return claim(layout, box) ? [{ lon, lat, name, number: name.replace("I-", "") }] : [];
    });
    const toLonLat = ([px, py]: Px): LonLat => {
      const [lon] = [frame.west + (px / frame.width) * (frame.east - frame.west)];
      const mTop = Math.log(Math.tan(Math.PI / 4 + (frame.north * Math.PI) / 360));
      const mBot = Math.log(Math.tan(Math.PI / 4 + (frame.south * Math.PI) / 360));
      const mY = mTop - (py / frame.height) * (mTop - mBot);
      const lat = (Math.atan(Math.exp(mY)) - Math.PI / 4) * (360 / Math.PI);
      return [lon, lat];
    };
    marks.push(
      // The shield carries the number; its title carries the full name, such as "I-25".
      Plot.dot(interstates, { x: "lon", y: "lat", r: SHIELD_R, symbol: SHIELD, fill: TEXT, stroke: GROUND, strokeWidth: 1.5, title: "name" }),
      Plot.text(interstates, { x: "lon", y: "lat", text: "number", dy: -1, fontWeight: 700, fill: GROUND }),
      Plot.dot(peaks, { x: "lon", y: "lat", r: 4, symbol: "triangle", fill: DIM, stroke: GROUND, strokeWidth: 1 }),
      Plot.text(peaks, { x: "lon", y: "lat", text: "name", textAnchor: "end", dx: -8, fill: DIM, ...halo }),
      Plot.dot(cities, { x: "lon", y: "lat", r: 3, fill: TEXT, stroke: GROUND, strokeWidth: 1.5 }),
      ...inset,
      calloutMarks(callouts, narrow),
      ...[...labelGroups.values()].map((g) =>
        Plot.text(
          g.items.map((it) => {
            const [lon, lat] = toLonLat([it.x, it.y]);
            return { lon, lat, name: it.name };
          }),
          {
            x: "lon",
            y: "lat",
            text: "name",
            textAnchor: g.anchor,
            fontWeight: 700,
            fontSize: token(zoneSize === NAME_PX ? "--t-step-0" : "--t-step--1"),
            fill: TEXT,
            ...halo,
          },
        ),
      ),
      ...bar,
    );
  }

  return renderPlot({
    width: frame.width,
    height: frame.height,
    margin: 0,
    ariaLabel: text.label,
    ariaDescription: text.description,
    // The frame's two corners fix the view exactly: Mercator turns them into the frame's own rectangle.
    projection: { type: "mercator", domain: { type: "MultiPoint", coordinates: [[frame.west, frame.south], [frame.east, frame.north]] }, inset: 0 },
    marks,
  });
}

export interface ZoneHitTarget {
  id: RegionId;
  name: string;
  /** Center coordinates as normalized [0, 1] fractions of the frame. */
  x: number;
  y: number;
  /** Circular hit diameter as % of the frame's width. */
  sizePct: number;
}

// The three Front Range metro loops crowd within ~16 px on desktop (8 px on mobile),
// so each anchors inside its geographic lobe (NW Boulder/Golden, central Denver/Aurora,
// SE Centennial/Air & Space Port) while outer zones stay at their centroids.
const METRO_ANCHORS: Partial<Record<RegionId, [number, number]>> = {
  "photon-mountain": [0.54, 0.276],
  "neuron-basin": [0.582, 0.336],
  "graviton-upland": [0.625, 0.375],
};

/**
 * Statewide hit targets sized and positioned so no two hit rings overlap at any viewport,
 * including on hover/focus (scale 1.12).
 */
export function zoneHitTargets(frame: Frame = VIEWS.state): ZoneHitTarget[] {
  const aspect = frame.height / frame.width;
  const anchors = ZONES.features.map((z) => {
    const override = METRO_ANCHORS[z.id];
    if (override) return { id: z.id, name: z.properties.name, x: override[0], y: override[1] };
    const ring = z.geometry.coordinates[0]!;
    const centre: LonLat = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
    const [x, y] = inFrame(frame, centre);
    return { id: z.id, name: z.properties.name, x, y };
  });

  return anchors.map((a, i) => {
    let dMin = Infinity;
    for (let j = 0; j < anchors.length; j++) {
      if (i === j) continue;
      const b = anchors[j]!;
      const d = Math.hypot(a.x - b.x, (a.y - b.y) * aspect);
      if (d < dMin) dMin = d;
    }
    // Max 8.75% (56 px at 640 px); cap at 90% of nearest-neighbor distance so scale(1.12) stays disjoint.
    const sizePct = Math.min(8.75, dMin * 90);
    return { ...a, sizePct };
  });
}

/** Miles across a view, for a caption or a test. */
export function viewMiles(view: MapView = {}): number {
  return frameMiles(viewOf(view).frame);
}
