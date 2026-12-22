// Accessible dropdown and mobile menu behavior for regional headers,
// matching site/src/components/ui/site-nav.ts.

export const MENU_LABELS = { closed: "Menu", open: "Close menu" } as const;

export function initRegionNav(header: HTMLElement): void {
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

  const isOpen = () => toggle.getAttribute("aria-expanded") === "true";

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
}
