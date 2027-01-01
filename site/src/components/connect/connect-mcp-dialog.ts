// The header's Connect MCP button and quick-connect popup.
// The page ships a plain link to /connect/; this swaps in the <button>, and
// on first click copies the dialog out of its <template> onto <body> so it
// escapes the phone menu and keeps the initial DOM light.
import { copyText } from "../kit/copy";
import { hasLoggedInCookie } from "../ui/header/account-slot";

const defaultClipboard = () => navigator.clipboard;
const defaultCookie = () => (typeof document !== "undefined" ? document.cookie : "");

interface CommandLikeEvent extends Event {
  command?: string;
  source?: Element | null;
}

export function initConnectMcpDialog(
  root: HTMLElement,
  getClipboard: () => Pick<Clipboard, "writeText"> | undefined = defaultClipboard,
  getCookie: () => string = defaultCookie,
): () => void {
  const link = root.querySelector<HTMLAnchorElement>("[data-connect-mcp-link]");
  const button = root.querySelector<HTMLButtonElement>("[data-connect-mcp-open]");
  const template = root.querySelector<HTMLTemplateElement>("template[data-connect-mcp-template]");
  if (!link || !button || !template) return () => {};

  let dialog: HTMLDialogElement | null = null;
  let returnTo: HTMLElement | null = null;
  let lastMessage = "";
  const timers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>();

  const report = (copyBtn: HTMLButtonElement, status: HTMLElement | null, ok: boolean) => {
    const original = copyBtn.dataset.originalLabel ?? copyBtn.textContent?.trim() ?? "";
    copyBtn.dataset.originalLabel = original;
    const prev = timers.get(copyBtn);
    if (prev) clearTimeout(prev);

    copyBtn.textContent = ok ? "Copied" : "Copy blocked";
    copyBtn.removeAttribute("data-copied");
    copyBtn.removeAttribute("data-failed");
    copyBtn.setAttribute(ok ? "data-copied" : "data-failed", "");

    let message = ok ? "Copied." : "Copy blocked. Text selected.";
    if (message === lastMessage) message += "\u00A0";
    lastMessage = message;
    if (status) status.textContent = message;

    timers.set(
      copyBtn,
      setTimeout(() => {
        copyBtn.textContent = original;
        copyBtn.removeAttribute("data-copied");
        copyBtn.removeAttribute("data-failed");
        if (status) status.textContent = "";
      }, 2000),
    );
  };

  const runCopy = async (copyBtn: HTMLButtonElement, targetEl: HTMLElement, status: HTMLElement | null) => {
    const text = (targetEl.textContent ?? "").trim();
    if (!text) return;
    const ok = await copyText(text, getClipboard());
    if (!ok) {
      const range = document.createRange();
      range.selectNodeContents(targetEl);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    report(copyBtn, status, ok);
  };

  const build = (): HTMLDialogElement | null => {
    const made = template.content.firstElementChild?.cloneNode(true);
    if (!(made instanceof HTMLDialogElement)) return null;
    // appendChild, not append: the Workers types give body.append another shape.
    document.body.appendChild(made);

    const status = made.querySelector<HTMLElement>("[data-mcp-copy-status]");
    const section = made.querySelector<HTMLElement>(".connect-mcp-dialog__section");
    const meter = made.querySelector<HTMLElement>("[data-alignment-meter]");
    const pills = [...made.querySelectorAll<HTMLButtonElement>("button[data-mcp-client]")];
    const panels = [...made.querySelectorAll<HTMLElement>("[data-mcp-panel]")];

    const selectClient = (id: string) => {
      let activeSide: string | undefined;
      for (const pill of pills) {
        const matched = pill.dataset.mcpClient === id;
        pill.setAttribute("aria-pressed", String(matched));
        if (matched) activeSide = pill.dataset.mcpSide;
      }
      if (activeSide) {
        section?.setAttribute("data-active-side", activeSide);
        meter?.setAttribute("data-active-side", activeSide);
      }
      for (const panel of panels) {
        panel.hidden = panel.dataset.mcpPanel !== id;
      }
    };

    for (const pill of pills) {
      pill.addEventListener("click", () => {
        const id = pill.dataset.mcpClient;
        if (id) selectClient(id);
      });
    }

    for (const nudgeBtn of made.querySelectorAll<HTMLButtonElement>("button[data-mcp-switch-light]")) {
      nudgeBtn.addEventListener("click", () => {
        const targetId = nudgeBtn.dataset.mcpSwitchLight || "opencode";
        selectClient(targetId);
        pills.find((pill) => pill.dataset.mcpClient === targetId)?.focus();
      });
    }

    // Escape belongs to the dialog. Stopping propagation keeps the phone menu
    // (site-nav.ts) open behind it.
    made.addEventListener("keydown", (event) => {
      if (event.key === "Escape") event.stopPropagation();
    });

    // Browsers return focus on close; this covers any that leave it on <body>.
    made.addEventListener("close", () => {
      if (returnTo?.isConnected && (document.activeElement === document.body || !document.activeElement)) {
        returnTo.focus();
      }
      returnTo = null;
    });

    // closedby="any" closes on click outside; Safari lacks it, so test the
    // pointer box on press and release.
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

    // Register one copy path only so a click never copies twice.
    if ("CommandEvent" in window) {
      made.addEventListener(
        "command",
        (event) => {
          const cmdEvent = event as CommandLikeEvent;
          if (cmdEvent.command !== "--copy") return;
          const copyBtn = cmdEvent.source instanceof HTMLButtonElement ? cmdEvent.source : null;
          const targetEl = cmdEvent.target instanceof HTMLElement ? cmdEvent.target : null;
          if (copyBtn && targetEl && made.contains(copyBtn) && made.contains(targetEl)) {
            void runCopy(copyBtn, targetEl, status);
          }
        },
        true,
      );
    } else {
      made.addEventListener("click", (event) => {
        if (event.defaultPrevented) return;
        const copyBtn =
          event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-mcp-copy]") : null;
        if (!copyBtn) return;
        const targetId = copyBtn.dataset.mcpCopy;
        if (!targetId) return;
        const targetEl = made.querySelector<HTMLElement>(`#${CSS.escape(targetId)}`);
        if (targetEl) void runCopy(copyBtn, targetEl, status);
      });
    }

    return made;
  };

  // Intentionally uses the cs_logged_in=1 presence cookie hint for zero-latency
  // dialog open without an extra /api/auth/me round-trip. Server-side /mcp*
  // endpoints enforce verified OAuth 2.1 tokens on every request.
  const syncAuthView = (el: HTMLDialogElement) => {
    const loggedIn = hasLoggedInCookie(getCookie());
    const gate = el.querySelector<HTMLElement>("[data-mcp-auth-gate]");
    const content = el.querySelector<HTMLElement>("[data-mcp-auth-content]");
    const accountLink = el.querySelector<HTMLAnchorElement>("[data-mcp-account-link]");
    if (gate) gate.hidden = loggedIn;
    if (content) content.hidden = !loggedIn;
    if (accountLink) accountLink.hidden = !loggedIn;
  };

  const open = () => {
    dialog ??= build();
    if (!dialog || dialog.open) return;
    syncAuthView(dialog);
    // Safari does not focus clicked buttons, so focus the trigger explicitly
    // before opening so closing returns keyboard focus to the launch point.
    button.focus();
    returnTo = button;
    dialog.showModal();
    dialog.scrollTop = 0;
    (
      dialog.querySelector<HTMLButtonElement>(".connect-mcp-dialog__close") ??
      dialog.querySelector<HTMLButtonElement>('button[data-mcp-client][aria-pressed="true"]') ??
      dialog.querySelector<HTMLButtonElement>("button[data-mcp-client]")
    )?.focus({ preventScroll: true });
  };

  link.hidden = true;
  button.hidden = false;
  button.addEventListener("click", open);

  return () => button.removeEventListener("click", open);
}
