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

function parsePayload(el: HTMLScriptElement | null): TeamScenePayload[] {
  if (!el?.textContent) return [];
  try {
    const parsed = JSON.parse(el.textContent);
    return Array.isArray(parsed) ? (parsed as TeamScenePayload[]) : [];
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
      imgEl.src = scene.src;
      imgEl.srcset = scene.srcset;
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
      castEl.replaceChildren(
        ...scene.cast.map((member) => {
          const li = ownerDoc.createElement("li");
          const a = ownerDoc.createElement("a");
          a.className = "team-scenes__cast-link";
          a.href = member.href;
          a.textContent = member.name;
          a.addEventListener(
            "click",
            () => {
              if (dialog.open) {
                dialog.close();
              }
            },
            { signal },
          );
          li.appendChild(a);
          return li;
        }),
      );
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
