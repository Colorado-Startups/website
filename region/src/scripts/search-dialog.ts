// Separated Search dialog and "/" keyboard shortcut for regional sites,
// matching site/src/components/ask/shortcut.ts and ask-dialog.ts (#361).
// Pure shortcut helpers are exported for Node unit tests.

export const ASK_KEY = "/";
export const ASK_KEY_STORE = "cs-ask-key";

type Store = Pick<Storage, "getItem" | "setItem">;

/** True unless this device turned the "/" key off. Never throws. */
export function readSearchKeyOn(store: () => Store | null | undefined): boolean {
  try {
    return store()?.getItem(ASK_KEY_STORE) !== "off";
  } catch {
    return true;
  }
}

/** Saves the choice on this device, when storage allows it. Never throws. */
export function saveSearchKeyOn(store: () => Store | null | undefined, on: boolean): void {
  try {
    store()?.setItem(ASK_KEY_STORE, on ? "on" : "off");
  } catch {
    // Blocked storage: the choice lasts for this page view only.
  }
}

const EDITABLE = '[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';

/** True when the element takes typed text: an input, textarea, select or editable element. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof Element === "undefined" || !(target instanceof Element)) return false;
  if (target.closest("input, textarea, select")) return true;
  if (typeof HTMLElement !== "undefined" && target instanceof HTMLElement && target.isContentEditable) return true;
  return target.closest(EDITABLE) !== null;
}

export type SearchKeyEvent = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "defaultPrevented" | "target"
> & { composedPath?: () => EventTarget[] };

/** True when this keydown should open the Search dialog. */
export function opensSearchDialog(event: SearchKeyEvent): boolean {
  if (event.key !== ASK_KEY) return false;
  if (event.defaultPrevented || event.isComposing) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const origin = event.composedPath?.()[0] ?? event.target;
  return !isTypingTarget(origin) && !isTypingTarget(event.target);
}

const deviceStore = () => window.localStorage;

/**
 * Progressive enhancement for the header Search slot: swaps the fallback link
 * for a button, clones the dialog from its <template> onto <body> on first open,
 * and handles the "/" shortcut with WCAG 2.1.4 opt-out.
 */
export function initRegionSearchDialog(
  root: HTMLElement,
  store: () => Pick<Storage, "getItem" | "setItem"> = deviceStore,
): () => void {
  const link = root.querySelector<HTMLAnchorElement>("[data-search-link]");
  const button = root.querySelector<HTMLButtonElement>("[data-search-open]");
  const template = root.querySelector<HTMLTemplateElement>("template[data-search-template]");
  if (!link || !button || !template) return () => {};

  let dialog: HTMLDialogElement | null = null;
  let returnTo: HTMLElement | null = null;
  let keyOn = readSearchKeyOn(store);

  const setKeyOn = (on: boolean) => {
    keyOn = on;
    root.dataset.searchKey = on ? "on" : "off";
    button.toggleAttribute("aria-keyshortcuts", on);
    if (on) button.setAttribute("aria-keyshortcuts", "/");
    button.title = on ? "Search (keyboard shortcut: press /)" : "Search";
  };
  setKeyOn(keyOn);

  const build = (): HTMLDialogElement | null => {
    const made = template.content.firstElementChild?.cloneNode(true);
    if (!(made instanceof HTMLDialogElement)) return null;
    document.body.appendChild(made);

    const keyBox = made.querySelector<HTMLInputElement>("input[data-search-key-toggle]");
    if (keyBox) {
      keyBox.checked = keyOn;
      keyBox.addEventListener("change", () => {
        setKeyOn(keyBox.checked);
        saveSearchKeyOn(store, keyBox.checked);
      });
    }

    made.addEventListener("keydown", (event) => {
      if (event.key === "Escape") event.stopPropagation();
    });

    made.addEventListener("close", () => {
      if (returnTo?.isConnected && (document.activeElement === document.body || !document.activeElement)) {
        returnTo.focus();
      }
      returnTo = null;
    });

    // Safari fallback for closedby="any".
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (event: PointerEvent) => {
        const box = made.getBoundingClientRect();
        return (
          event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
        );
      };
      let pressedOutside = false;
      made.addEventListener("pointerdown", (event) => {
        pressedOutside = outside(event);
      });
      made.addEventListener("pointerup", (event) => {
        if (pressedOutside && outside(event)) made.close();
      });
    }
    return made;
  };

  const open = () => {
    dialog ??= build();
    if (!dialog || dialog.open) return;
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>("input[name='q']")?.focus();
  };

  link.hidden = true;
  button.hidden = false;
  button.addEventListener("click", open);

  const onKey = (event: KeyboardEvent) => {
    if (!keyOn || dialog?.open || !opensSearchDialog(event)) return;
    event.preventDefault();
    open();
  };
  document.addEventListener("keydown", onKey);
  return () => document.removeEventListener("keydown", onKey);
}
