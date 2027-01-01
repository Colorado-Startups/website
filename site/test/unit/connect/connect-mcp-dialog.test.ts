// @vitest-environment jsdom
// Quick-connect MCP popup in the header: swaps the fallback link for a button,
// clones the dialog onto <body> lazily on first click, switches client pills,
// handles clipboard copy + fallback + VoiceOver repeat-announcement spacing,
// stops Escape from bubbling to the phone menu, and restores focus on close.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { initConnectMcpDialog } from "../../../src/components/connect/connect-mcp-dialog";

const MCP_URL = "https://coloradostartups.org/mcp";
const HERMES_PROMPT = `Connect the Colorado Startups remote MCP server (${MCP_URL}, no auth required) to my Hermes setup (~/.hermes/config.yaml under "mcp_servers" as "coloradostartups").`;
const ZED_PROMPT = `Add the Colorado Startups remote MCP server (${MCP_URL}, no auth required) to my Zed settings.json under "context_servers" as "coloradostartups".`;

const SLOT = `
<div data-connect-mcp-slot>
  <a href="/connect/" data-connect-mcp-link>Connect your AI</a>
  <button type="button" data-connect-mcp-open hidden>Connect your AI</button>
  <template data-connect-mcp-template>
    <dialog class="connect-mcp-dialog" aria-labelledby="connect-mcp-dialog-title" closedby="any">
      <h2 id="connect-mcp-dialog-title">Connect your AI</h2>
      <form method="dialog">
        <button type="submit" class="btn btn--stone connect-mcp-dialog__close">Close</button>
      </form>
      <div data-mcp-auth-gate>
        <a href="/login/?mode=signup&next=%2Fconnect%2F">Create free account</a>
        <a href="/login/?next=%2Fconnect%2F">Sign in</a>
      </div>
      <div class="connect-mcp-dialog__section" data-active-side="light" data-mcp-auth-content hidden>
        <div class="connect-mcp-dialog__open-state">
          <p class="connect-mcp-dialog__anchor">Colorado is the Open State.</p>
          <div class="connect-mcp-dialog__gauge" data-alignment-meter data-active-side="light" aria-hidden="true"></div>
        </div>
        <div role="group">
          <button type="button" data-mcp-client="hermes" data-mcp-side="light" aria-pressed="true">
            <span class="connect-mcp-dialog__pill-icon" aria-hidden="true"></span>
            <span>Hermes</span>
          </button>
          <button type="button" data-mcp-client="zed" data-mcp-side="light" aria-pressed="false">
            <span class="connect-mcp-dialog__pill-icon" aria-hidden="true"></span>
            <span>Zed</span>
          </button>
          <button type="button" data-mcp-client="claude" data-mcp-side="dark" aria-pressed="false">
            <span class="connect-mcp-dialog__pill-icon" aria-hidden="true"></span>
            <span>Claude</span>
          </button>
        </div>
        <div data-mcp-panel="hermes">
          <p>Paste into Hermes Desktop chat so Hermes sets it up for you:</p>
          <pre><code id="connect-mcp-code-hermes">${HERMES_PROMPT}</code></pre>
          <button type="button" command="--copy" commandfor="connect-mcp-code-hermes" data-mcp-copy="connect-mcp-code-hermes">Copy prompt</button>
        </div>
        <div data-mcp-panel="zed" hidden>
          <p>Paste into Zed Agent Panel so Zed sets it up for you:</p>
          <pre><code id="connect-mcp-code-zed">${ZED_PROMPT}</code></pre>
          <button type="button" command="--copy" commandfor="connect-mcp-code-zed" data-mcp-copy="connect-mcp-code-zed">Copy prompt</button>
        </div>
        <div data-mcp-panel="claude" hidden>
          <p>Paste into Claude:</p>
          <pre><code id="connect-mcp-code-claude">${MCP_URL}</code></pre>
          <button type="button" command="--copy" commandfor="connect-mcp-code-claude" data-mcp-copy="connect-mcp-code-claude">Copy URL</button>
          <button type="button" data-mcp-switch-light="hermes">Try Hermes (Light Side)</button>
        </div>
      </div>
      <a href="/account/#ai-apps" data-mcp-account-link hidden>Manage paired AI apps</a>
      <p role="status" data-mcp-copy-status></p>
    </dialog>
  </template>
</div>`;

describe("Connect your AI dialog", () => {
  let stop = () => {};

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    };
  });

  afterEach(() => {
    stop();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  const setUp = (clipboard?: Pick<Clipboard, "writeText">, cookie = "cs_logged_in=1") => {
    document.body.innerHTML = SLOT;
    const slot = document.querySelector<HTMLElement>("[data-connect-mcp-slot]")!;
    stop = initConnectMcpDialog(slot, () => clipboard, () => cookie);
    return slot;
  };

  it("swaps the fallback link for the button, focuses the Close button without scrolling, and remembers selection on reopen", () => {
    const slot = setUp({ writeText: vi.fn().mockResolvedValue(undefined) });
    const link = slot.querySelector<HTMLAnchorElement>("[data-connect-mcp-link]")!;
    const open = slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!;

    expect(link.hidden).toBe(true);
    expect(open.hidden).toBe(false);
    expect(document.querySelector("body > dialog")).toBeNull();

    // Even if a browser (Safari) does not focus the clicked button before click,
    // focus returns to the opener when closing leaves focus on body.
    open.blur();
    expect(document.activeElement).toBe(document.body);
    open.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;
    const closeBtn = dialog.querySelector<HTMLButtonElement>(".connect-mcp-dialog__close")!;
    expect(dialog.open).toBe(true);
    expect(dialog.scrollTop).toBe(0);
    expect(document.activeElement).toBe(closeBtn);
    expect(document.activeElement).not.toBe(dialog.querySelector("[data-mcp-copy='connect-mcp-code-hermes']"));

    // Focus returns to the opener if closing leaves focus on body.
    closeBtn.blur();
    expect(document.activeElement).toBe(document.body);
    dialog.close();
    expect(document.activeElement).toBe(open);

    // Switching to Zed, scrolling down, and reopening keeps Zed selected while
    // resetting scrollTop to 0 and focusing the top Close button.
    open.click();
    dialog.querySelector<HTMLButtonElement>("[data-mcp-client='zed']")!.click();
    dialog.scrollTop = 120;
    dialog.close();
    open.click();
    expect(dialog.scrollTop).toBe(0);
    expect(dialog.querySelector<HTMLElement>("[data-mcp-panel='zed']")!.hidden).toBe(false);
    expect(document.activeElement).toBe(closeBtn);
    expect(document.activeElement).not.toBe(dialog.querySelector("[data-mcp-copy='connect-mcp-code-zed']"));
  });

  it("switches client pills and toggles panel visibility", () => {
    const slot = setUp({ writeText: vi.fn().mockResolvedValue(undefined) });
    slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;

    const hermesPill = dialog.querySelector<HTMLButtonElement>("[data-mcp-client='hermes']")!;
    const zedPill = dialog.querySelector<HTMLButtonElement>("[data-mcp-client='zed']")!;
    const hermesPanel = dialog.querySelector<HTMLElement>("[data-mcp-panel='hermes']")!;
    const zedPanel = dialog.querySelector<HTMLElement>("[data-mcp-panel='zed']")!;

    expect(hermesPill.getAttribute("aria-pressed")).toBe("true");
    expect(zedPill.getAttribute("aria-pressed")).toBe("false");
    expect(hermesPanel.hidden).toBe(false);
    expect(zedPanel.hidden).toBe(true);

    zedPill.querySelector<HTMLSpanElement>("span:last-child")!.click();
    expect(hermesPill.getAttribute("aria-pressed")).toBe("false");
    expect(zedPill.getAttribute("aria-pressed")).toBe("true");
    expect(hermesPanel.hidden).toBe(true);
    expect(zedPanel.hidden).toBe(false);
  });

  it("syncs alignment meter and section side state, and switches back to Hermes on nudge click", () => {
    const slot = setUp({ writeText: vi.fn().mockResolvedValue(undefined) });
    slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;

    const section = dialog.querySelector<HTMLElement>(".connect-mcp-dialog__section")!;
    const meter = dialog.querySelector<HTMLElement>("[data-alignment-meter]")!;
    const hermesPill = dialog.querySelector<HTMLButtonElement>("[data-mcp-client='hermes']")!;
    const claudePill = dialog.querySelector<HTMLButtonElement>("[data-mcp-client='claude']")!;
    const claudePanel = dialog.querySelector<HTMLElement>("[data-mcp-panel='claude']")!;
    const nudgeBtn = dialog.querySelector<HTMLButtonElement>("[data-mcp-switch-light='hermes']")!;

    expect(section.dataset.activeSide).toBe("light");
    expect(meter.dataset.activeSide).toBe("light");

    claudePill.click();
    expect(section.dataset.activeSide).toBe("dark");
    expect(meter.dataset.activeSide).toBe("dark");
    expect(claudePanel.hidden).toBe(false);

    nudgeBtn.click();
    expect(section.dataset.activeSide).toBe("light");
    expect(meter.dataset.activeSide).toBe("light");
    expect(hermesPill.getAttribute("aria-pressed")).toBe("true");
    expect(claudePanel.hidden).toBe(true);
    expect(document.activeElement).toBe(hermesPill);
  });

  it("copies prompt text, appends a no-break space on repeat announcement, and restores the label", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const slot = setUp({ writeText });
    slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;
    const copyBtn = dialog.querySelector<HTMLButtonElement>("[data-mcp-copy='connect-mcp-code-hermes']")!;
    const status = dialog.querySelector<HTMLElement>("[data-mcp-copy-status]")!;

    copyBtn.click();
    await vi.waitFor(() => expect(copyBtn.textContent).toBe("Copied"));
    expect(writeText).toHaveBeenCalledWith(HERMES_PROMPT);
    expect(status.textContent).toBe("Copied.");

    vi.advanceTimersByTime(2000);
    expect(copyBtn.textContent).toBe("Copy prompt");
    expect(status.textContent).toBe("");

    copyBtn.click();
    await vi.waitFor(() => expect(copyBtn.textContent).toBe("Copied"));
    expect(status.textContent).toBe("Copied.\u00A0");
  });

  it("selects the target prompt text and reports Copy blocked when clipboard rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const slot = setUp({ writeText });
    slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;
    const copyBtn = dialog.querySelector<HTMLButtonElement>("[data-mcp-copy='connect-mcp-code-hermes']")!;
    const status = dialog.querySelector<HTMLElement>("[data-mcp-copy-status]")!;

    copyBtn.click();
    await vi.waitFor(() => expect(copyBtn.textContent).toBe("Copy blocked"));
    expect(status.textContent).toBe("Copy blocked. Text selected.");
    expect(window.getSelection()?.toString()).toBe(HERMES_PROMPT);
  });

  it("stops Escape from bubbling to document", () => {
    const slot = setUp({ writeText: vi.fn().mockResolvedValue(undefined) });
    slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;

    const onDocEscape = vi.fn();
    document.addEventListener("keydown", onDocEscape);
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    document.removeEventListener("keydown", onDocEscape);

    expect(onDocEscape).not.toHaveBeenCalled();
  });

  it("gates setup content for guests and unlocks content plus /account/#ai-apps shortcut when cs_logged_in=1 with zero fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    let cookie = "";
    document.body.innerHTML = SLOT;
    const slot = document.querySelector<HTMLElement>("[data-connect-mcp-slot]")!;
    stop = initConnectMcpDialog(slot, () => ({ writeText: vi.fn() }), () => cookie);

    const open = slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!;
    open.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;
    const gate = dialog.querySelector<HTMLElement>("[data-mcp-auth-gate]")!;
    const content = dialog.querySelector<HTMLElement>("[data-mcp-auth-content]")!;
    const manageLink = dialog.querySelector<HTMLAnchorElement>("[data-mcp-account-link]")!;
    expect(gate.hidden).toBe(false);
    expect(content.hidden).toBe(true);
    expect(manageLink.hidden).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    dialog.close();
    cookie = "cs_logged_in=1";
    open.click();
    expect(gate.hidden).toBe(true);
    expect(content.hidden).toBe(false);
    expect(manageLink.hidden).toBe(false);
    expect(manageLink.getAttribute("href")).toBe("/account/#ai-apps");
    expect(fetchSpy).not.toHaveBeenCalled();

    dialog.close();
    cookie = "cs_logged_in=0";
    open.click();
    expect(gate.hidden).toBe(false);
    expect(content.hidden).toBe(true);
    expect(manageLink.hidden).toBe(true);

    fetchSpy.mockRestore();
  });
});
