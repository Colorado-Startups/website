// @vitest-environment jsdom
// Quick-connect MCP popup in the header: swaps the fallback link for a button,
// clones the dialog onto <body> lazily on first click, switches client pills,
// handles clipboard copy + fallback + VoiceOver repeat-announcement spacing,
// stops Escape from bubbling to the phone menu, and restores focus on close.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { initConnectMcpDialog } from "../../../src/components/connect/connect-mcp-dialog";

const MCP_URL = "https://coloradostartups.org/mcp";

const SLOT = `
<div data-connect-mcp-slot>
  <a href="/connect/" data-connect-mcp-link>Connect MCP</a>
  <button type="button" data-connect-mcp-open hidden>Connect MCP</button>
  <template data-connect-mcp-template>
    <dialog class="connect-mcp-dialog" aria-labelledby="connect-mcp-dialog-title" closedby="any">
      <h2 id="connect-mcp-dialog-title">Connect MCP</h2>
      <pre><code id="connect-mcp-url">${MCP_URL}</code></pre>
      <button type="button" command="--copy" commandfor="connect-mcp-url" data-mcp-copy="connect-mcp-url">Copy URL</button>
      <div role="group">
        <button type="button" data-mcp-client="opencode" aria-pressed="true">OpenCode</button>
        <button type="button" data-mcp-client="claude" aria-pressed="false">Claude</button>
      </div>
      <div data-mcp-panel="opencode">
        <pre><code id="connect-mcp-code-opencode">opencode mcp add coloradostartups --url ${MCP_URL}</code></pre>
        <button type="button" command="--copy" commandfor="connect-mcp-code-opencode" data-mcp-copy="connect-mcp-code-opencode">Copy command</button>
      </div>
      <div data-mcp-panel="claude" hidden>
        <ol><li>Customize</li></ol>
      </div>
      <p role="status" data-mcp-copy-status></p>
    </dialog>
  </template>
</div>`;

describe("Connect MCP dialog", () => {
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

  const setUp = (clipboard?: Pick<Clipboard, "writeText">) => {
    document.body.innerHTML = SLOT;
    const slot = document.querySelector<HTMLElement>("[data-connect-mcp-slot]")!;
    stop = initConnectMcpDialog(slot, () => clipboard);
    return slot;
  };

  it("swaps the fallback link for the button and builds the dialog on first click", () => {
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
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(dialog.querySelector("[data-mcp-copy='connect-mcp-url']"));

    // Focus returns to the opener if closing leaves focus on body.
    dialog.querySelector<HTMLButtonElement>("[data-mcp-copy='connect-mcp-url']")!.blur();
    expect(document.activeElement).toBe(document.body);
    dialog.close();
    expect(document.activeElement).toBe(open);
  });

  it("switches client pills and toggles panel visibility", () => {
    const slot = setUp({ writeText: vi.fn().mockResolvedValue(undefined) });
    slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;

    const opencodePill = dialog.querySelector<HTMLButtonElement>("[data-mcp-client='opencode']")!;
    const claudePill = dialog.querySelector<HTMLButtonElement>("[data-mcp-client='claude']")!;
    const opencodePanel = dialog.querySelector<HTMLElement>("[data-mcp-panel='opencode']")!;
    const claudePanel = dialog.querySelector<HTMLElement>("[data-mcp-panel='claude']")!;

    expect(opencodePill.getAttribute("aria-pressed")).toBe("true");
    expect(claudePill.getAttribute("aria-pressed")).toBe("false");
    expect(opencodePanel.hidden).toBe(false);
    expect(claudePanel.hidden).toBe(true);

    claudePill.click();
    expect(opencodePill.getAttribute("aria-pressed")).toBe("false");
    expect(claudePill.getAttribute("aria-pressed")).toBe("true");
    expect(opencodePanel.hidden).toBe(true);
    expect(claudePanel.hidden).toBe(false);
  });

  it("copies text, appends a no-break space on repeat announcement, and restores the label", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const slot = setUp({ writeText });
    slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;
    const copyBtn = dialog.querySelector<HTMLButtonElement>("[data-mcp-copy='connect-mcp-url']")!;
    const status = dialog.querySelector<HTMLElement>("[data-mcp-copy-status]")!;

    copyBtn.click();
    await vi.waitFor(() => expect(copyBtn.textContent).toBe("Copied"));
    expect(writeText).toHaveBeenCalledWith(MCP_URL);
    expect(status.textContent).toBe("Copied.");

    vi.advanceTimersByTime(2000);
    expect(copyBtn.textContent).toBe("Copy URL");
    expect(status.textContent).toBe("");

    copyBtn.click();
    await vi.waitFor(() => expect(copyBtn.textContent).toBe("Copied"));
    expect(status.textContent).toBe("Copied.\u00A0");
  });

  it("selects the target text and reports Copy blocked when clipboard rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const slot = setUp({ writeText });
    slot.querySelector<HTMLButtonElement>("[data-connect-mcp-open]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("body > dialog")!;
    const copyBtn = dialog.querySelector<HTMLButtonElement>("[data-mcp-copy='connect-mcp-url']")!;
    const status = dialog.querySelector<HTMLElement>("[data-mcp-copy-status]")!;

    copyBtn.click();
    await vi.waitFor(() => expect(copyBtn.textContent).toBe("Copy blocked"));
    expect(status.textContent).toBe("Copy blocked. Text selected.");
    expect(window.getSelection()?.toString()).toBe(MCP_URL);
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
});
