// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { initAiAppsTab } from "../../../src/components/account/ai-apps-tab.client";
import type { SecurityApiJsonFn } from "../../../src/components/account/security-tab.client";

function mountAiAppsDom(): HTMLElement {
  const clientNames = JSON.stringify({ hermes: "Hermes Desktop", jan: "Jan Desktop", claude: "Claude Desktop / Cowork / Code" });
  document.body.innerHTML = `<div id="root">
    <div data-ai-apps-section data-ai-client-names='${clientNames}'>
      <span data-ai-apps-alignment-badge data-force-alignment="unaligned">Force Alignment: Unaligned</span>
      <span data-ai-apps-connected-badge>0 connected</span>
      <p data-ai-apps-verify-note hidden></p>
      <p data-ai-apps-status hidden></p>
      <button type="button" data-ai-apps-revoke-all-open hidden>Revoke all</button>
      <div data-ai-apps-grants-list></div>
      <button type="button" data-ai-apps-filter="all" aria-pressed="true">All (3)</button>
      <button type="button" data-ai-apps-filter="open" aria-pressed="false">Open-source (2)</button>
      <button type="button" data-ai-apps-filter="desktop" aria-pressed="false">Desktop (1)</button>
      <button type="button" data-ai-apps-filter="connected" aria-pressed="false">Connected (0)</button>
      <p data-ai-apps-empty-filter hidden></p>
      <div data-ai-apps-group="open">
        <li data-ai-app-card="hermes" data-ai-app-group="open" data-ai-app-connected="false">
          <span data-ai-app-connected-badge hidden>Connected</span>
          <button type="button" data-ai-app-pair="hermes" data-ai-app-name="Hermes Desktop">Pair</button>
          <button type="button" data-ai-app-revoke="hermes" hidden>Revoke</button>
        </li>
        <li data-ai-app-card="jan" data-ai-app-group="open" data-ai-app-connected="false">
          <span data-ai-app-connected-badge hidden>Connected</span>
          <button type="button" data-ai-app-pair="jan" data-ai-app-name="Jan Desktop">Pair</button>
          <button type="button" data-ai-app-revoke="jan" hidden>Revoke</button>
        </li>
      </div>
      <div data-ai-apps-group="desktop">
        <li data-ai-app-card="claude" data-ai-app-group="desktop" data-ai-app-connected="false">
          <span data-ai-app-connected-badge hidden>Connected</span>
          <button type="button" data-ai-app-pair="claude" data-ai-app-name="Claude Desktop / Cowork / Code">Pair</button>
          <button type="button" data-ai-app-revoke="claude" hidden>Revoke</button>
        </li>
      </div>
      <dialog id="ai-app-pair-dialog">
        <h2 data-ai-pair-title>Pair</h2>
        <strong data-ai-pair-app-name></strong>
        <p data-ai-pair-status hidden></p>
        <form data-form="ai-app-pair">
          <input id="ai-pair-label" name="label" type="text" />
          <button type="button" data-ai-pair-cancel>Cancel</button>
          <button type="submit" data-ai-pair-submit>Generate</button>
        </form>
        <div data-ai-pair-result hidden>
          <code data-ai-pair-code></code>
          <button type="button" data-ai-pair-copy>Copy code</button>
          <p data-ai-pair-expires></p>
          <button type="button" data-ai-pair-done>Done</button>
        </div>
      </dialog>
      <dialog id="ai-app-revoke-all-dialog">
        <p data-ai-revoke-all-status hidden></p>
        <button type="button" data-ai-revoke-all-cancel>Cancel</button>
        <button type="button" data-ai-revoke-all-confirm>Revoke all</button>
      </dialog>
    </div>
  </div>`;
  const root = document.getElementById("root")!;
  for (const dlg of root.querySelectorAll("dialog")) {
    dlg.showModal = vi.fn(() => dlg.setAttribute("open", ""));
    dlg.close = vi.fn(() => {
      dlg.removeAttribute("open");
      dlg.dispatchEvent(new Event("close"));
    });
  }
  return root;
}

const showFeedback = (el: HTMLElement | null, msg: string | null, kind: "ok" | "error" = "ok") => {
  if (!el) return;
  if (!msg) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = msg;
  el.dataset.kind = kind;
};

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("initAiAppsTab (WEB-2B)", () => {
  it("makes 0 network calls on init before hydrate()", () => {
    const root = mountAiAppsDom();
    const apiJson = vi.fn() as unknown as SecurityApiJsonFn;
    initAiAppsTab(root, { apiJson, formatDate: (v) => String(v ?? ""), showFeedback });
    expect(apiJson).not.toHaveBeenCalled();
  });

  it("disables pairing controls and shows verify note for unverified emails", async () => {
    const root = mountAiAppsDom();
    const apiJson: SecurityApiJsonFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: { grants: [] } as never,
    }));
    const ctrl = initAiAppsTab(root, { apiJson, formatDate: (v) => String(v ?? ""), showFeedback });
    await ctrl.hydrate({ email_verified: false });

    expect(root.querySelector<HTMLElement>("[data-ai-apps-verify-note]")?.hidden).toBe(false);
    expect(root.querySelector<HTMLButtonElement>('[data-ai-app-pair="hermes"]')?.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-ai-app-pair="claude"]')?.disabled).toBe(true);
  });

  it("hydrates grants, filters cards, creates/copies/clears pairing codes, and revokes cleanly", async () => {
    const root = mountAiAppsDom();
    let grants = [
      {
        id: "grant-1",
        ai_client_id: "hermes",
        client_id: null,
        label: "Studio box",
        link_method: "pairing_code" as const,
        scopes: ["mcp:read", "mcp:tools"],
        resource: "https://coloradostartups.org/mcp",
        created_at: "2026-12-26T00:00:00Z",
        updated_at: "2026-12-26T00:00:00Z",
        last_used_at: null,
        access_expires_at: "2026-12-26T01:00:00Z",
        revoked_at: null,
      },
    ];
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const apiJson: SecurityApiJsonFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/ai-apps/grants") {
        return { ok: true, status: 200, data: { grants } as never };
      }
      if (url === "/api/auth/ai-apps/pairing/create") {
        return {
          ok: true,
          status: 201,
          data: {
            ok: true,
            pairing_code: "ABCD-EFGH-JKLM",
            ai_client_id: "jan",
            scopes: ["mcp:read", "mcp:tools"],
            expires_at: "2026-12-26T00:10:00Z",
          } as never,
        };
      }
      if (url === "/api/auth/ai-apps/grants/revoke") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (body.revoke_all) grants = [];
        else if (body.ai_client_id) grants = grants.filter((g) => g.ai_client_id !== body.ai_client_id);
        else if (body.grant_id) grants = grants.filter((g) => g.id !== body.grant_id);
        return { ok: true, status: 200, data: { ok: true, revoked: 1 } as never };
      }
      return { ok: false, status: 404, data: { error: "not_found" } as never };
    });

    const ctrl = initAiAppsTab(root, { apiJson, formatDate: (v) => String(v ?? ""), showFeedback });
    await ctrl.hydrate({ email_verified: true });

    expect(root.querySelector("[data-ai-apps-connected-badge]")?.textContent).toBe("1 connected");
    expect(root.querySelector("[data-ai-apps-alignment-badge]")?.textContent).toBe("Force Alignment: Light Side");
    expect(root.querySelector("[data-ai-apps-alignment-badge]")?.getAttribute("data-force-alignment")).toBe("light");
    expect(
      root.querySelector<HTMLImageElement>('[data-ai-apps-grants-list] img')?.getAttribute("src"),
    ).toBe("/art/clients/hermes.svg");
    expect(root.querySelector<HTMLElement>('[data-ai-app-card="hermes"] [data-ai-app-connected-badge]')?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('[data-ai-app-revoke="hermes"]')?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('[data-ai-app-revoke="jan"]')?.hidden).toBe(true);

    // Filter pills.
    root.querySelector<HTMLButtonElement>('[data-ai-apps-filter="connected"]')!.click();
    expect(root.querySelector<HTMLElement>('[data-ai-app-card="hermes"]')?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('[data-ai-app-card="jan"]')?.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('[data-ai-apps-group="desktop"]')?.hidden).toBe(true);
    root.querySelector<HTMLButtonElement>('[data-ai-apps-filter="all"]')!.click();

    // Create pairing code for Jan, copy it, then wipe via hideSensitive().
    root.querySelector<HTMLButtonElement>('[data-ai-app-pair="jan"]')!.click();
    root.querySelector<HTMLInputElement>("#ai-pair-label")!.value = "Offline Mac";
    root.querySelector<HTMLFormElement>('form[data-form="ai-app-pair"]')!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => {
      expect(root.querySelector("[data-ai-pair-code]")?.textContent).toBe("ABCD-EFGH-JKLM");
    });
    expect(apiJson).toHaveBeenCalledWith(
      "/api/auth/ai-apps/pairing/create",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ ai_client_id: "jan", label: "Offline Mac" }),
      }),
    );

    root.querySelector<HTMLButtonElement>("[data-ai-pair-copy]")!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("ABCD-EFGH-JKLM"));

    ctrl.hideSensitive();
    expect(root.querySelector("[data-ai-pair-code]")?.textContent).toBe("");
    expect(root.querySelector<HTMLElement>("[data-ai-pair-result]")?.hidden).toBe(true);

    // One-click revoke on Hermes card.
    root.querySelector<HTMLButtonElement>('[data-ai-app-revoke="hermes"]')!.click();
    await vi.waitFor(() => {
      expect(root.querySelector("[data-ai-apps-connected-badge]")?.textContent).toBe("0 connected");
    });
    expect(apiJson).toHaveBeenCalledWith(
      "/api/auth/ai-apps/grants/revoke",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ ai_client_id: "hermes" }) }),
    );
  });

  it("ignores stale in-flight pairing responses after hideSensitive() clears the dialog", async () => {
    const root = mountAiAppsDom();
    let resolvePairing!: (value: { ok: boolean; status: number; data: never }) => void;
    const apiJson: SecurityApiJsonFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/ai-apps/grants") {
        return { ok: true, status: 200, data: { grants: [] } as never };
      }
      return new Promise((resolve) => {
        resolvePairing = resolve;
      });
    });

    const ctrl = initAiAppsTab(root, { apiJson, formatDate: (v) => String(v ?? ""), showFeedback });
    await ctrl.hydrate({ email_verified: true });

    root.querySelector<HTMLButtonElement>('[data-ai-app-pair="jan"]')!.click();
    root.querySelector<HTMLFormElement>('form[data-form="ai-app-pair"]')!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => expect(resolvePairing).toBeDefined());

    // Leave tab / close dialog before the pairing response resolves.
    ctrl.hideSensitive();
    resolvePairing({
      ok: true,
      status: 201,
      data: {
        ok: true,
        pairing_code: "STALE-CODE-9999",
        ai_client_id: "jan",
        scopes: ["mcp:read"],
      } as never,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(root.querySelector("[data-ai-pair-code]")?.textContent).toBe("");
    expect(root.querySelector<HTMLElement>("[data-ai-pair-result]")?.hidden).toBe(true);
    expect(root.querySelector<HTMLButtonElement>("[data-ai-pair-submit]")?.disabled).toBe(false);
  });

  it("updates Force Alignment pill across unaligned, light, dark, and balanced grant mixes", async () => {
    const root = mountAiAppsDom();
    const makeGrant = (id: string, ai_client_id: string) => ({
      id,
      ai_client_id,
      client_id: null,
      label: null,
      link_method: "pairing_code" as const,
      scopes: ["mcp:read"],
      resource: "https://coloradostartups.org/mcp",
      created_at: "2026-12-26T00:00:00Z",
      updated_at: "2026-12-26T00:00:00Z",
      last_used_at: null,
      access_expires_at: "2026-12-26T01:00:00Z",
      revoked_at: null,
    });
    let currentGrants: ReturnType<typeof makeGrant>[] = [];
    const apiJson: SecurityApiJsonFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: { grants: currentGrants } as never,
    }));
    const ctrl = initAiAppsTab(root, { apiJson, formatDate: (v) => String(v ?? ""), showFeedback });
    const badge = () => root.querySelector<HTMLElement>("[data-ai-apps-alignment-badge]")!;

    await ctrl.hydrate({ email_verified: true });
    expect(badge().textContent).toBe("Force Alignment: Unaligned");
    expect(badge().dataset.forceAlignment).toBe("unaligned");

    currentGrants = [makeGrant("g-dark", "claude")];
    await ctrl.hydrate({ email_verified: true });
    expect(badge().textContent).toBe("Force Alignment: Dark Side");
    expect(badge().dataset.forceAlignment).toBe("dark");
    expect(badge().className).toContain("hall-badge--fire");

    currentGrants = [makeGrant("g-light", "hermes"), makeGrant("g-dark", "claude")];
    await ctrl.hydrate({ email_verified: true });
    expect(badge().textContent).toBe("Force Alignment: Balanced (Light & Dark)");
    expect(badge().dataset.forceAlignment).toBe("balanced");
    expect(badge().className).toContain("hall-badge--sky");
  });
});
