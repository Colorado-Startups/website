export interface TeamSceneCastMember {
  slug: string;
  name: string;
  title: string;
  href: string;
}

export interface TeamScenePayload {
  slug: string;
  title: string;
  caption: string;
  alt: string;
  src: string;
  srcset: string;
  width: number;
  height: number;
  cast: TeamSceneCastMember[];
}

const DIALOG_CLOSE_FALLBACK_MS = 2000;

let supportsDisplayTransition: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (
    typeof window === "undefined" ||
    !window.CSS?.supports?.("transition-behavior", "allow-discrete") ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  window.getComputedStyle(probe).display;
  probe.style.display = "none";
  supportsDisplayTransition = window.getComputedStyle(probe).display === "block";
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.CSS?.supports?.("overlay", "auto")) &&
    canTransitionDisplay()
  );
}

async function closeLightboxDialog(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute("data-closing", "");
    const animations =
      typeof dialog.getAnimations === "function" ? dialog.getAnimations({ subtree: true }) : [];
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise<void>((resolve) => window.setTimeout(resolve, DIALOG_CLOSE_FALLBACK_MS)),
      ]);
    }
    if (!dialog.hasAttribute("data-closing")) return;
    dialog.removeAttribute("data-closing");
  }
  dialog.close();
}

function isOutsideRect(e: PointerEvent, dialog: HTMLDialogElement): boolean {
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

const SCENE_ART_DIR = "/art/brand";
const SCENE_ART_EXT = ".webp";
const SAFE_SLUG_RE = /^[a-z0-9-]+$/;
const SAFE_SCENE_SRC_RE = /^\/art\/brand\/scene-([a-z0-9-]+)-(\d+)\.webp(?:\?v=([0-9a-f]{8}))?$/;
const SAFE_SRCSET_ENTRY_RE =
  /^\/art\/brand\/scene-([a-z0-9-]+)-(\d+)\.webp(?:\?v=([0-9a-f]{8}))?\s+(\d+)w$/;
const SAFE_CAST_HREF_RE = /^#teammate-([a-z0-9-]+)$/;

function safeSceneSrc(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = SAFE_SCENE_SRC_RE.exec(value.trim());
  if (!m) return null;
  const [, slug, width, hash] = m;
  return hash
    ? `${SCENE_ART_DIR}/scene-${slug}-${width}${SCENE_ART_EXT}?v=${hash}`
    : `${SCENE_ART_DIR}/scene-${slug}-${width}${SCENE_ART_EXT}`;
}

function safeSceneSrcset(value: unknown): string {
  if (typeof value !== "string") return "";
  const valid: string[] = [];
  for (const part of value.split(",")) {
    const m = SAFE_SRCSET_ENTRY_RE.exec(part.trim());
    if (!m) continue;
    const [, slug, width, hash, descriptor] = m;
    const url = hash
      ? `${SCENE_ART_DIR}/scene-${slug}-${width}${SCENE_ART_EXT}?v=${hash}`
      : `${SCENE_ART_DIR}/scene-${slug}-${width}${SCENE_ART_EXT}`;
    valid.push(`${url} ${descriptor}w`);
  }
  return valid.join(", ");
}

function safeCastHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = SAFE_CAST_HREF_RE.exec(value.trim());
  return m ? `#teammate-${m[1]}` : null;
}

function sanitizeCastMember(raw: unknown): TeamSceneCastMember | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const slug = typeof row.slug === "string" && SAFE_SLUG_RE.test(row.slug) ? row.slug : null;
  const href = safeCastHref(row.href);
  if (!slug || !href || typeof row.name !== "string" || typeof row.title !== "string") {
    return null;
  }
  return { slug, name: row.name, title: row.title, href };
}

function parsePayload(el: HTMLScriptElement | null): TeamScenePayload[] {
  if (!el?.textContent) return [];
  try {
    const parsed = JSON.parse(el.textContent);
    if (!Array.isArray(parsed)) return [];
    const scenes: TeamScenePayload[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const slug = typeof row.slug === "string" && SAFE_SLUG_RE.test(row.slug) ? row.slug : null;
      const src = safeSceneSrc(row.src);
      if (
        !slug ||
        !src ||
        typeof row.title !== "string" ||
        typeof row.caption !== "string" ||
        typeof row.alt !== "string" ||
        typeof row.width !== "number" ||
        typeof row.height !== "number"
      ) {
        continue;
      }
      const cast = Array.isArray(row.cast)
        ? row.cast.map(sanitizeCastMember).filter((m): m is TeamSceneCastMember => m !== null)
        : [];
      scenes.push({
        slug,
        title: row.title,
        caption: row.caption,
        alt: row.alt,
        src,
        srcset: safeSceneSrcset(row.srcset),
        width: row.width,
        height: row.height,
        cast,
      });
    }
    return scenes;
  } catch {
    return [];
  }
}

export function initTeamScenesLightbox(root: Document | HTMLElement = document): () => void {
  const container = root.querySelector<HTMLElement>("[data-team-scenes]");
  if (!container || container.getAttribute("data-scenes-init") === "true") {
    return () => {};
  }

  const dialog = container.querySelector<HTMLDialogElement>("[data-scenes-dialog]");
  const payloadEl = container.querySelector<HTMLScriptElement>("[data-scenes-payload]");
  const scenes = parsePayload(payloadEl);
  if (!dialog || scenes.length === 0) {
    return () => {};
  }

  const imgEl = dialog.querySelector<HTMLImageElement>("[data-lightbox-img]");
  const titleEl = dialog.querySelector<HTMLElement>("[data-lightbox-title]");
  const captionEl = dialog.querySelector<HTMLElement>("[data-lightbox-caption]");
  const castEl = dialog.querySelector<HTMLElement>("[data-lightbox-cast]");
  const counterEl = dialog.querySelector<HTMLElement>("[data-lightbox-counter]");
  const prevBtn = dialog.querySelector<HTMLButtonElement>("[data-lightbox-prev]");
  const nextBtn = dialog.querySelector<HTMLButtonElement>("[data-lightbox-next]");
  const closeBtn = dialog.querySelector<HTMLButtonElement>("[data-lightbox-close]");
  const triggers = [...container.querySelectorAll<HTMLButtonElement>("[data-scene-open]")];

  container.setAttribute("data-scenes-init", "true");
  const ownerDoc = container.ownerDocument;
  const controller = new AbortController();
  const { signal } = controller;

  let activeIndex = 0;
  let lastTrigger: HTMLButtonElement | null = null;
  let pressedOutside = false;

  const renderScene = (index: number) => {
    const safeIndex = ((index % scenes.length) + scenes.length) % scenes.length;
    activeIndex = safeIndex;
    const scene = scenes[safeIndex]!;

    if (imgEl) {
      const checkedSrc = safeSceneSrc(scene.src);
      if (checkedSrc) {
        imgEl.setAttribute("src", checkedSrc);
      }
      const checkedSrcset = safeSceneSrcset(scene.srcset);
      if (checkedSrcset) {
        imgEl.setAttribute("srcset", checkedSrcset);
      } else {
        imgEl.removeAttribute("srcset");
      }
      imgEl.width = scene.width;
      imgEl.height = scene.height;
      imgEl.alt = scene.alt;
    }
    if (titleEl) {
      titleEl.textContent = scene.title;
    }
    if (captionEl) {
      captionEl.textContent = scene.caption;
    }
    if (counterEl) {
      counterEl.textContent = `Scene ${safeIndex + 1} of ${scenes.length}`;
    }
    if (castEl) {
      const focusWasInCast = castEl.contains(ownerDoc.activeElement);
      castEl.replaceChildren(
        ...scene.cast.flatMap((member) => {
          const checkedHref = safeCastHref(member.href);
          if (!checkedHref) return [];
          const li = ownerDoc.createElement("li");
          const a = ownerDoc.createElement("a");
          a.className = "team-scenes__cast-link";
          a.setAttribute("href", checkedHref);
          a.textContent = member.name;
          a.addEventListener(
            "click",
            () => {
              // Prevent the queued close event from returning focus/scroll to the gallery trigger.
              lastTrigger = null;
              if (dialog.open) {
                dialog.close();
              }
            },
            { signal },
          );
          li.appendChild(a);
          return [li];
        }),
      );
      if (focusWasInCast) {
        const nextFocus =
          castEl.querySelector<HTMLAnchorElement>("a") ?? closeBtn ?? nextBtn ?? prevBtn;
        nextFocus?.focus();
      }
    }
  };

  const openAt = (index: number, trigger: HTMLButtonElement | null) => {
    lastTrigger = trigger;
    dialog.removeAttribute("data-closing");
    renderScene(index);
    if (!dialog.open) {
      dialog.showModal();
    }
    closeBtn?.focus();
  };

  for (const btn of triggers) {
    btn.addEventListener(
      "click",
      () => {
        const idx = Number.parseInt(btn.dataset.sceneOpen ?? "0", 10);
        openAt(Number.isFinite(idx) ? idx : 0, btn);
      },
      { signal },
    );
  }

  prevBtn?.addEventListener(
    "click",
    () => {
      renderScene(activeIndex - 1);
    },
    { signal },
  );

  nextBtn?.addEventListener(
    "click",
    () => {
      renderScene(activeIndex + 1);
    },
    { signal },
  );

  closeBtn?.addEventListener(
    "click",
    () => {
      void closeLightboxDialog(dialog);
    },
    { signal },
  );

  dialog.addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      if (!dialog.open) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        renderScene(activeIndex - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        renderScene(activeIndex + 1);
      }
    },
    { signal },
  );

  dialog.addEventListener(
    "cancel",
    (e: Event) => {
      e.preventDefault();
      void closeLightboxDialog(dialog);
    },
    { signal },
  );

  dialog.addEventListener(
    "close",
    () => {
      dialog.removeAttribute("data-closing");
      dialog.returnValue = "";
      if (lastTrigger && ownerDoc.contains(lastTrigger)) {
        lastTrigger.focus();
      }
    },
    { signal },
  );

  // Safari fallback for <dialog closedby="any"> light dismiss (press + release outside).
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    dialog.addEventListener(
      "pointerdown",
      (e: PointerEvent) => {
        pressedOutside = isOutsideRect(e, dialog);
      },
      { signal },
    );
    dialog.addEventListener(
      "pointerup",
      (e: PointerEvent) => {
        if (pressedOutside && isOutsideRect(e, dialog)) {
          void closeLightboxDialog(dialog);
        }
        pressedOutside = false;
      },
      { signal },
    );
  }

  return () => {
    controller.abort();
    container.removeAttribute("data-scenes-init");
  };
}
