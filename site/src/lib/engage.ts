// First-party, cookieless engagement telemetry: section scroll visibility
// (IntersectionObserver with dwell timer and tall-section fallback) plus
// lightweight rage-click and dead-click friction detection.
//
// Zero cookies, zero web storage, zero third-party deps, zero extra CSP hosts.
// Respects canSend() (PROD build, live host only, GPC/DNT opt-out) and sends
// strictly through track() -> POST /api/e. Never throws into the page.

import { canSend, track } from "./track";
import { shortSlug, whereOf } from "./track-attrs";

const INTERACTIVE_SELECTOR = [
  "a",
  "button",
  "input",
  "select",
  "textarea",
  "summary",
  "label",
  "details",
  "dialog",
  "canvas",
  "video",
  "audio",
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[tabindex]:not([tabindex="-1"]):not(main)',
  "[data-npc-open]",
  "[data-track]",
].join(", ");

const AFFORDANCE_SELECTOR = [
  ".panel",
  ".hq-brief-card",
  ".karma-ladder__item",
  ".hero__pill",
  ".hall-badge",
  ".hq-band__stage",
  ".leaderbeard-karma__stage",
].join(", ");

const RAGE_CLICK_COUNT = 3;
const RAGE_WINDOW_MS = 1000;
const RAGE_RADIUS_PX = 32;
const TALL_RATIO = 0.85;
const TALL_THRESHOLD = 0.15;
const STANDARD_THRESHOLD = 0.5;

const frictionDocs = new WeakSet<Document>();

export function viewportBucket(width: number = window.innerWidth): "mobile" | "desktop" {
  return width < 768 ? "mobile" : "desktop";
}

function sectionWhere(el: Element): string {
  const slug = el.closest("[data-engage-section]")?.getAttribute("data-engage-section") ?? "page";
  return shortSlug(`${whereOf(location.pathname)}-${slug}`);
}

/**
 * Observes every [data-engage-section] element and fires section_seen once per
 * section after it stays visible for dwellMs. Tall sections (greater than 85%
 * of the viewport height, common on mobile) trigger at 15% intersection ratio.
 */
export function observeSections(doc: Document = document, dwellMs = 800): () => void {
  try {
    if (!canSend() || typeof IntersectionObserver !== "function") return () => {};
    const sections = [...doc.querySelectorAll("[data-engage-section]")];
    if (sections.length === 0) return () => {};

    const seen = new Set<string>();
    const inViewEls = new Map<Element, string>();
    const timers = new Map<Element, ReturnType<typeof setTimeout>>();

    const clearTimer = (el: Element) => {
      const id = timers.get(el);
      if (id !== undefined) {
        clearTimeout(id);
        timers.delete(el);
      }
    };

    const schedule = (el: Element, slug: string) => {
      if (!slug || seen.has(slug) || doc.visibilityState === "hidden" || timers.has(el)) return;
      const timer = setTimeout(() => {
        timers.delete(el);
        if (seen.has(slug) || doc.visibilityState === "hidden") return;
        seen.add(slug);
        inViewEls.delete(el);
        observer.unobserve(el);
        track("section_seen", {
          where: shortSlug(`${whereOf(location.pathname)}-${viewportBucket()}`),
          section: shortSlug(slug),
        });
      }, dwellMs);
      timers.set(el, timer);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        try {
          const vh = window.innerHeight || 0;
          for (const entry of entries) {
            const el = entry.target;
            const slug = el.getAttribute("data-engage-section") ?? "";
            if (!slug || seen.has(slug)) {
              inViewEls.delete(el);
              clearTimer(el);
              continue;
            }
            const height = entry.boundingClientRect?.height ?? 0;
            const isTall = vh > 0 && height > vh * TALL_RATIO;
            const needed = isTall ? TALL_THRESHOLD : STANDARD_THRESHOLD;
            const inView = entry.isIntersecting && entry.intersectionRatio >= needed;

            if (inView) {
              inViewEls.set(el, slug);
              schedule(el, slug);
            } else {
              inViewEls.delete(el);
              clearTimer(el);
            }
          }
        } catch {
          // Never interrupt page scrolling.
        }
      },
      { threshold: [TALL_THRESHOLD, STANDARD_THRESHOLD] },
    );

    const onVisibilityChange = () => {
      try {
        if (doc.visibilityState === "hidden") {
          for (const id of timers.values()) clearTimeout(id);
          timers.clear();
        } else {
          for (const [el, slug] of inViewEls.entries()) {
            schedule(el, slug);
          }
        }
      } catch {
        // Never interrupt tab switching.
      }
    };

    doc.addEventListener("visibilitychange", onVisibilityChange);
    for (const el of sections) observer.observe(el);

    return () => {
      doc.removeEventListener("visibilitychange", onVisibilityChange);
      for (const id of timers.values()) clearTimeout(id);
      timers.clear();
      inViewEls.clear();
      observer.disconnect();
    };
  } catch {
    return () => {};
  }
}

interface ClickPoint {
  t: number;
  x: number;
  y: number;
}

/**
 * Installs an idempotent capture-phase listener that detects rage clicks
 * (3 clicks within 1s and 32px) and dead clicks on non-interactive visual
 * cards/badges. Reports at most one rage_click and one dead_click per section.
 */
export function installFrictionDetector(doc: Document = document): () => void {
  try {
    if (frictionDocs.has(doc)) return () => {};
    frictionDocs.add(doc);

    const recentByWhere = new Map<string, ClickPoint[]>();
    const reportedRage = new Set<string>();
    const reportedDead = new Set<string>();

    const onClick = (event: Event) => {
      try {
        if (!canSend()) return;
        const target = event.target;
        if (!(target instanceof Element)) return;

        const me = event as MouseEvent;
        // Skip keyboard-synthesized click events (Enter/Space have detail === 0 and coords 0,0).
        if (me.detail === 0) return;

        const where = sectionWhere(target);
        const now = Date.now();
        const x = typeof me.clientX === "number" ? me.clientX : 0;
        const y = typeof me.clientY === "number" ? me.clientY : 0;

        let recent = recentByWhere.get(where);
        if (!recent) {
          recent = [];
          recentByWhere.set(where, recent);
        }
        while (recent.length > 0 && now - recent[0]!.t > RAGE_WINDOW_MS) {
          recent.shift();
        }
        recent.push({ t: now, x, y });
        if (recent.length > 5) recent.shift();

        if (!reportedRage.has(where) && recent.length >= RAGE_CLICK_COUNT) {
          const anchor = recent[recent.length - RAGE_CLICK_COUNT]!;
          let clustered = 0;
          for (const pt of recent) {
            if (now - pt.t <= RAGE_WINDOW_MS && Math.hypot(pt.x - anchor.x, pt.y - anchor.y) <= RAGE_RADIUS_PX) {
              clustered += 1;
            }
          }
          if (clustered >= RAGE_CLICK_COUNT) {
            reportedRage.add(where);
            track("ui_friction", { where, kind: "rage_click" });
          }
        }

        if (reportedDead.has(where)) return;
        if (target.closest(INTERACTIVE_SELECTOR)) return;
        const selected = typeof window.getSelection === "function" ? window.getSelection()?.toString().trim() : "";
        if (selected) return;
        if (!target.closest(AFFORDANCE_SELECTOR)) return;

        reportedDead.add(where);
        track("ui_friction", { where, kind: "dead_click" });
      } catch {
        // Never break user clicks.
      }
    };

    doc.addEventListener("click", onClick, { capture: true, passive: true });
    return () => {
      doc.removeEventListener("click", onClick, { capture: true });
      frictionDocs.delete(doc);
    };
  } catch {
    return () => {};
  }
}

export function installEngage(doc: Document = document): () => void {
  const stopSections = observeSections(doc);
  const stopFriction = installFrictionDetector(doc);
  return () => {
    stopSections();
    stopFriction();
  };
}
