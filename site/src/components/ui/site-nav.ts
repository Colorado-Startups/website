// The phone menu behind the header's toggle (SiteHeader.astro). The toggle's
// label says what a press will do, and Escape closes the open menu and puts
// focus back on the toggle, so a keyboard user always has a way out.
// test/unit/header/menu-toggle.test.ts covers both.
//
// The Escape listener sits on document, and only while the menu is open. On
// the header alone it missed Escape once focus left the header, as it does in
// Safari, which does not focus a clicked button (#321). A closed menu listens
// to nothing, and an Escape another handler already took is left alone.

export const MENU_LABELS = { closed: "Menu", open: "Close menu" } as const;

export function initSiteNav(header: HTMLElement): void {
  const toggle = header.querySelector<HTMLButtonElement>(".menu-toggle");
  const nav = header.querySelector<HTMLElement>("#site-nav");
  if (!toggle || !nav) return;

  const groups = [...nav.querySelectorAll<HTMLDetailsElement>("details.nav-group")];
  const closeGroups = (except?: HTMLDetailsElement) => {
    for (const group of groups) {
      if (group !== except && group.open) group.open = false;
    }
  };

  let pointerInNav = false;
  nav.addEventListener("pointerdown", () => {
    pointerInNav = true;
  });
  const clearPointer = () => {
    pointerInNav = false;
  };
  window.addEventListener("pointerup", clearPointer);
  window.addEventListener("pointercancel", clearPointer);
  window.addEventListener("blur", clearPointer);

  for (const group of groups) {
    group.addEventListener("toggle", () => {
      if (group.open) closeGroups(group);
    });
    group.addEventListener("focusout", (event) => {
      // Do not collapse narrow accordion menus or mid-click targets before click fires.
      if (isOpen() || pointerInNav) return;
      const next = event.relatedTarget;
      if (next instanceof Node && !group.contains(next)) group.open = false;
    });
  }

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    for (const group of groups) {
      if (group.open && !group.contains(target)) group.open = false;
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const openGroup = groups.find((g) => g.open);
    if (!openGroup) return;
    const hadFocus = openGroup.contains(document.activeElement);
    openGroup.open = false;
    if (hadFocus) openGroup.querySelector<HTMLElement>("summary")?.focus();
    event.preventDefault();
  });

  const isOpen = () => toggle.getAttribute("aria-expanded") === "true";
  const onKeydown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    setOpen(false);
    toggle.focus();
  };
  const setOpen = (open: boolean) => {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? MENU_LABELS.open : MENU_LABELS.closed;
    nav.dataset.open = String(open);
    if (!open) closeGroups();
    if (open) document.addEventListener("keydown", onKeydown);
    else document.removeEventListener("keydown", onKeydown);
  };

  toggle.addEventListener("click", () => setOpen(!isOpen()));

  const joinBtn = header.querySelector<HTMLAnchorElement>("[data-header-join]");
  if (joinBtn) {
    joinBtn.addEventListener("click", (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const npc = document.querySelector<HTMLElement>('[data-npc-instance="home-hero"]');
      const npcTrigger = npc?.querySelector<HTMLElement>("[data-npc-open]");
      event.preventDefault();
      if (npc && npcTrigger) {
        if (isOpen()) setOpen(false);
        if (!joinBtn.id) joinBtn.id = "header-join-cta";
        const dialog = document.getElementById("npc-quest-dialog-home-hero") as HTMLDialogElement | null;
        if (dialog) dialog.dataset.npcReturnFocus = joinBtn.id;
        if (npc.dataset.npcInit === "true") {
          npcTrigger.click();
        } else if (dialog) {
          dialog.hidden = false;
          if (typeof dialog.showModal === "function") {
            if (!dialog.open) dialog.showModal();
          } else {
            dialog.setAttribute("open", "");
          }
        }
      } else {
        window.location.assign("/#join");
      }
    });
  }
}
