const VALID_TRACKS = new Set(["all", "community", "growth", "build"]);

function normalizeTrack(value: string | null | undefined): string {
  return value && VALID_TRACKS.has(value) ? value : "all";
}

function countLabel(visible: number, total: number, track: string): string {
  if (track === "all" && visible === total) return `Showing all ${total} AI teammates`;
  return `Showing ${visible} of ${total} AI teammates`;
}

/**
 * Wires the Pantheon track filter buttons on /colympus/.
 * Safe to call repeatedly; sections marked with data-cast-ready are skipped.
 */
export function initColympusCast(root: ParentNode = document): void {
  const section = root.querySelector<HTMLElement>("[data-pantheon]");
  if (!section || section.dataset.castReady === "true") return;

  const filterBar = section.querySelector<HTMLElement>("[data-cast-filter]");
  const buttons = filterBar ? [...filterBar.querySelectorAll<HTMLButtonElement>("button[data-cast-track]")] : [];
  const cards = [...section.querySelectorAll<HTMLElement>("[data-teammate-card]")];
  const counter = section.querySelector<HTMLElement>("[data-cast-count]");
  if (!filterBar || buttons.length === 0 || cards.length === 0) return;

  section.dataset.castReady = "true";

  const applyTrack = (requested: string | null | undefined) => {
    const track = normalizeTrack(requested);
    for (const btn of buttons) {
      btn.setAttribute("aria-pressed", btn.dataset.castTrack === track ? "true" : "false");
    }
    let visible = 0;
    for (const card of cards) {
      const show = track === "all" || card.dataset.castTrack === track;
      card.hidden = !show;
      if (show) visible += 1;
    }
    if (counter) {
      counter.textContent = countLabel(visible, cards.length, track);
    }
  };

  for (const btn of buttons) {
    btn.addEventListener("click", () => {
      applyTrack(btn.dataset.castTrack);
    });
  }

  const search = typeof window !== "undefined" ? window.location.search : "";
  const initialTrack = search ? new URLSearchParams(search).get("track") : null;
  applyTrack(initialTrack);
}
