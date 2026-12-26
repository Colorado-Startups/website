// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  initSecurityTab,
  type SecurityApiJsonFn,
} from "../../../src/components/account/security-tab.client";

function mountSecurityDom(): HTMLElement {
  document.body.innerHTML = `<div id="root">
    <div data-security-summary>
      <span data-security-passkey-badge></span>
      <span data-security-totp-badge></span>
      <span data-security-recovery-badge></span>
      <p data-security-verify-note hidden></p>
    </div>
    <div data-passkey-section>
      <p data-passkey-status hidden></p>
      <p data-passkey-unsupported hidden></p>
      <form data-form="passkey-register">
        <input id="passkey-nickname" name="nickname" type="text" />
        <button type="submit" data-passkey-add>Add a passkey</button>
      </form>
      <div data-passkeys-list></div>
    </div>
    <div data-totp-section>
      <p data-totp-status hidden></p>
      <p data-totp-unconfigured hidden></p>
      <div data-totp-idle><button type="button" data-totp-start>Set up</button></div>
      <div data-totp-pending-resume hidden>
        <button type="button" data-totp-restart>Restart</button>
        <button type="button" data-totp-cancel-pending>Cancel pending</button>
      </div>
      <div data-totp-enroll-box hidden>
        <div data-totp-qr></div>
        <code data-totp-secret></code>
        <button type="button" data-totp-copy-secret>Copy key</button>
        <form data-form="totp-confirm">
          <input id="totp-confirm-code" name="code" type="text" />
          <button type="submit">Verify</button>
          <button type="button" data-totp-cancel>Cancel</button>
        </form>
      </div>
      <div data-totp-enabled-box hidden>
        <p data-totp-meta></p>
        <button type="button" data-totp-disable-open>Disable</button>
      </div>
    </div>
    <div data-recovery-section>
      <p data-recovery-status hidden></p>
      <p data-recovery-requires-totp></p>
      <div data-recovery-controls hidden>
        <p data-recovery-count></p>
        <button type="button" data-recovery-generate hidden>Generate</button>
        <button type="button" data-recovery-regen-open hidden>Regenerate</button>
      </div>
      <div data-recovery-codes-box hidden>
        <ol data-recovery-codes-list></ol>
        <button type="button" data-recovery-copy>Copy all</button>
        <button type="button" data-recovery-download>Download</button>
        <button type="button" data-recovery-dismiss>Done</button>
      </div>
    </div>
    <dialog id="delete-passkey-dialog">
      <strong data-delete-passkey-name></strong>
      <p data-delete-passkey-status hidden></p>
      <button type="button" data-delete-passkey-confirm>Remove passkey</button>
    </dialog>
    <dialog id="disable-totp-dialog">
      <form data-form="totp-disable">
        <input type="radio" name="disable_method" value="totp" checked />
        <input type="radio" name="disable_method" value="recovery" />
        <div data-disable-totp-wrap><input id="disable-totp-code" name="code" type="text" /></div>
        <div data-disable-recovery-wrap hidden><input id="disable-recovery-code" name="recovery_code" type="text" disabled /></div>
        <p data-disable-totp-status hidden></p>
        <button type="button" data-disable-totp-cancel>Cancel</button>
        <button type="submit" data-disable-totp-submit>Disable</button>
      </form>
    </dialog>
    <dialog id="regen-recovery-dialog">
      <form data-form="recovery-regen">
        <input id="regen-totp-code" name="code" type="text" />
        <p data-regen-recovery-status hidden></p>
        <button type="button" data-regen-recovery-cancel>Cancel</button>
        <button type="submit" data-regen-recovery-submit>Replace</button>
      </form>
    </dialog>
  </div>`;
  const root = document.getElementById("root")!;
  for (const dlg of root.querySelectorAll("dialog")) {
    dlg.showModal = vi.fn(() => dlg.setAttribute("open", ""));
    dlg.close = vi.fn(() => dlg.removeAttribute("open"));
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

describe("initSecurityTab", () => {
  it("hides TOTP enrollment when configured is false", async () => {
    const root = mountSecurityDom();
    const apiJson: SecurityApiJsonFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/passkey/list") {
        return { ok: true, status: 200, data: { passkeys: [], rp_id: "coloradostartups.org", user_id: "dGVzdA" } as never };
      }
      if (url === "/api/auth/totp/status") {
        return { ok: true, status: 200, data: { configured: false, enabled: false, pending: false } as never };
      }
      return { ok: true, status: 200, data: { enabled: false, remaining: 0, total: 0 } as never };
    });

    const ctrl = initSecurityTab(root, { apiJson, formatDate: () => "Dec 25, 2026", showFeedback });
    await ctrl.hydrate({ email_verified: true });

    expect(root.querySelector<HTMLElement>("[data-totp-unconfigured]")?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>("[data-totp-idle]")?.hidden).toBe(true);
    expect(root.querySelector<HTMLButtonElement>("[data-totp-start]")?.disabled).toBe(true);
  });

  it("renders passkey AAGUID hints, zero-AAGUID fallback, and runs Signal API on load", async () => {
    const signalAll = vi.fn(async () => undefined);
    function FakePkc() {}
    (FakePkc as unknown as Record<string, unknown>).signalAllAcceptedCredentials = signalAll;
    (FakePkc as unknown as Record<string, unknown>).getClientCapabilities = async () => ({
      passkeyPlatformAuthenticator: true,
    });
    Object.defineProperty(window, "PublicKeyCredential", { value: FakePkc, configurable: true });
    Object.defineProperty(navigator, "credentials", {
      value: { create: vi.fn(), get: vi.fn() },
      configurable: true,
    });

    const root = mountSecurityDom();
    const apiJson: SecurityApiJsonFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/passkey/list") {
        return {
          ok: true,
          status: 200,
          data: {
            rp_id: "coloradostartups.org",
            user_id: "bWVtYmVyLTE",
            passkeys: [
              {
                credential_id: "Y3JlZC0x",
                cose_alg: -49,
                post_quantum: true,
                nickname: null,
                aaguid: "fbfc3007-154e-4ecc-8c0b-6e020557d7bd",
                transports: ["internal"],
                backup_eligible: true,
                backup_state: true,
                created_at: "2026-12-25T00:00:00Z",
                updated_at: "2026-12-25T00:00:00Z",
                last_used_at: null,
              },
              {
                credential_id: "Y3JlZC0y",
                cose_alg: -7,
                post_quantum: false,
                nickname: null,
                aaguid: "00000000-0000-0000-0000-000000000000",
                transports: ["usb"],
                backup_eligible: false,
                backup_state: false,
                created_at: "2026-12-25T00:00:00Z",
                updated_at: "2026-12-25T00:00:00Z",
                last_used_at: null,
              },
            ],
          } as never,
        };
      }
      if (url === "/api/auth/totp/status") {
        return { ok: true, status: 200, data: { configured: true, enabled: false, pending: false } as never };
      }
      return { ok: true, status: 200, data: { enabled: false, remaining: 0, total: 0 } as never };
    });

    const ctrl = initSecurityTab(root, { apiJson, formatDate: () => "Dec 25, 2026", showFeedback });
    await ctrl.hydrate({ email_verified: true });

    const text = root.querySelector("[data-passkeys-list]")?.textContent ?? "";
    expect(text).toContain("iCloud Keychain");
    expect(text).toContain("Post-quantum");
    expect(text).toContain("Saved passkey");
    expect(signalAll).toHaveBeenCalledWith({
      rpId: "coloradostartups.org",
      userId: "bWVtYmVyLTE",
      allAcceptedCredentialIds: ["Y3JlZC0x", "Y3JlZC0y"],
    });
  });

  it("enrolls TOTP with local QR SVG, confirms, auto-generates recovery codes, and wipes on dismiss", async () => {
    const codes = Array.from({ length: 10 }, (_, i) => `CODE-${String(i).padStart(4, "0")}`);
    let totpEnabled = false;
    let recoveryTotal = 0;

    const apiJson: SecurityApiJsonFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/passkey/list") {
        return { ok: true, status: 200, data: { passkeys: [], rp_id: "coloradostartups.org", user_id: "dGVzdA" } as never };
      }
      if (url === "/api/auth/totp/status") {
        return {
          ok: true,
          status: 200,
          data: {
            configured: true,
            enabled: totpEnabled,
            pending: false,
            verified_at: totpEnabled ? "2026-12-25T00:00:00Z" : null,
            algorithm: "SHA-1",
            digits: 6,
            period: 30,
            recovery_codes_remaining: recoveryTotal,
          } as never,
        };
      }
      if (url === "/api/auth/recovery-codes/status") {
        return { ok: true, status: 200, data: { enabled: totpEnabled, remaining: recoveryTotal, total: recoveryTotal } as never };
      }
      if (url === "/api/auth/totp/enroll") {
        return {
          ok: true,
          status: 200,
          data: {
            ok: true,
            secret: "JBSWY3DPEHPK3PXP",
            otpauth_uri: "otpauth://totp/Colorado%20Startups:a%40b.org?secret=JBSWY3DPEHPK3PXP&issuer=Colorado%20Startups",
          } as never,
        };
      }
      if (url === "/api/auth/totp/confirm") {
        totpEnabled = true;
        return { ok: true, status: 200, data: { ok: true, enabled: true, recovery_codes_remaining: 0 } as never };
      }
      if (url === "/api/auth/recovery-codes/generate") {
        recoveryTotal = 10;
        return { ok: true, status: 201, data: { ok: true, codes, remaining: 10 } as never };
      }
      return { ok: true, status: 200, data: { ok: true } as never };
    });

    const root = mountSecurityDom();
    const ctrl = initSecurityTab(root, { apiJson, formatDate: () => "Dec 25, 2026", showFeedback });
    await ctrl.hydrate({ email_verified: true });

    root.querySelector<HTMLButtonElement>("[data-totp-start]")!.click();
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLElement>("[data-totp-enroll-box]")?.hidden).toBe(false);
    });
    expect(root.querySelector("[data-totp-qr] svg")).not.toBeNull();
    expect(root.querySelector("[data-totp-secret]")?.textContent).toBe("JBSWY3DPEHPK3PXP");

    const codeInput = root.querySelector<HTMLInputElement>("#totp-confirm-code")!;
    codeInput.value = "123456";
    root.querySelector<HTMLFormElement>('form[data-form="totp-confirm"]')!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => {
      expect(root.querySelector<HTMLElement>("[data-recovery-codes-box]")?.hidden).toBe(false);
    });
    expect(root.querySelectorAll("[data-recovery-codes-list] li")).toHaveLength(10);
    // Secret and QR are cleared from DOM after confirm.
    expect(root.querySelector("[data-totp-secret]")?.textContent).toBe("");
    expect(root.querySelector("[data-totp-qr] svg")).toBeNull();

    // Dismiss wipes plaintext recovery codes from DOM.
    root.querySelector<HTMLButtonElement>("[data-recovery-dismiss]")!.click();
    expect(root.querySelector<HTMLElement>("[data-recovery-codes-box]")?.hidden).toBe(true);
    expect(root.querySelectorAll("[data-recovery-codes-list] li")).toHaveLength(0);
  });

  it("calls signalUnknownCredential only on HTTP 400 registration verify errors, never on 409 conflict", async () => {
    const signalUnknown = vi.fn(async () => undefined);
    const fakeCred = {
      id: "Y3JlZC1jb25mbGljdA",
      rawId: new Uint8Array([1, 2]).buffer,
      type: "public-key",
      response: {
        clientDataJSON: new Uint8Array([3, 4]).buffer,
        attestationObject: new Uint8Array([5, 6]).buffer,
        getTransports: () => ["internal"],
      },
      toJSON: () => ({
        id: "Y3JlZC1jb25mbGljdA",
        rawId: "AQI",
        type: "public-key",
        response: { clientDataJSON: "AwQ", attestationObject: "BQY", transports: ["internal"] },
      }),
    };
    function FakePkc() {}
    (FakePkc as unknown as Record<string, unknown>).signalUnknownCredential = signalUnknown;
    (FakePkc as unknown as Record<string, unknown>).getClientCapabilities = async () => ({
      passkeyPlatformAuthenticator: true,
    });
    Object.defineProperty(window, "PublicKeyCredential", { value: FakePkc, configurable: true });
    Object.defineProperty(navigator, "credentials", {
      value: { create: vi.fn(async () => fakeCred), get: vi.fn() },
      configurable: true,
    });

    let verifyStatus = 409;
    const apiJson: SecurityApiJsonFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/passkey/list") {
        return { ok: true, status: 200, data: { passkeys: [], rp_id: "coloradostartups.org", user_id: "dGVzdA" } as never };
      }
      if (url === "/api/auth/totp/status") {
        return { ok: true, status: 200, data: { configured: true, enabled: false, pending: false } as never };
      }
      if (url === "/api/auth/recovery-codes/status") {
        return { ok: true, status: 200, data: { enabled: false, remaining: 0, total: 0 } as never };
      }
      if (url === "/api/auth/passkey/register/options") {
        return {
          ok: true,
          status: 200,
          data: {
            options: {
              challenge: "dGVzdC1jaGFsbGVuZ2UtMTIzNDU2Nzg5MDEyMzQ1Ng",
              rp: { id: "coloradostartups.org", name: "Colorado Startups" },
              user: { id: "dGVzdA", name: "a@b.org", displayName: "A" },
            },
          } as never,
        };
      }
      return {
        ok: false,
        status: verifyStatus,
        data: { error: verifyStatus === 409 ? "conflict" : "invalid_challenge" } as never,
      };
    });

    const root = mountSecurityDom();
    const ctrl = initSecurityTab(root, { apiJson, formatDate: () => "Dec 25, 2026", showFeedback });
    await ctrl.hydrate({ email_verified: true });

    const form = root.querySelector<HTMLFormElement>('form[data-form="passkey-register"]')!;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      expect(root.querySelector("[data-passkey-status]")?.textContent).toContain("already registered");
    });
    expect(signalUnknown).not.toHaveBeenCalled();

    verifyStatus = 400;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      expect(signalUnknown).toHaveBeenCalledWith({
        rpId: "coloradostartups.org",
        credentialId: "Y3JlZC1jb25mbGljdA",
      });
    });
  });

  it("renders a compact-label QR SVG for long emails exceeding 213 bytes and clears recovery codes via hideSensitive", async () => {
    const longEmail = encodeURIComponent(
      "alexandra.montgomery+colorado-startups-long-alias@entrepreneurship.innovation.department.example.org",
    );
    const longUri = `otpauth://totp/Colorado%20Startups:${longEmail}?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Colorado%20Startups&algorithm=SHA1&digits=6&period=30`;
    expect(new TextEncoder().encode(longUri).length).toBeGreaterThan(213);

    const apiJson: SecurityApiJsonFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/passkey/list") {
        return { ok: true, status: 200, data: { passkeys: [], rp_id: "coloradostartups.org", user_id: "dGVzdA" } as never };
      }
      if (url === "/api/auth/totp/status") {
        return { ok: true, status: 200, data: { configured: true, enabled: false, pending: false } as never };
      }
      if (url === "/api/auth/recovery-codes/status") {
        return { ok: true, status: 200, data: { enabled: false, remaining: 0, total: 0 } as never };
      }
      if (url === "/api/auth/totp/enroll") {
        return { ok: true, status: 200, data: { ok: true, secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", otpauth_uri: longUri } as never };
      }
      if (url === "/api/auth/totp/confirm") {
        return { ok: true, status: 200, data: { ok: true, enabled: true, recovery_codes_remaining: 0 } as never };
      }
      if (url === "/api/auth/recovery-codes/generate") {
        return {
          ok: true,
          status: 201,
          data: { ok: true, codes: Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-${i}000`), remaining: 10 } as never,
        };
      }
      return { ok: true, status: 200, data: { ok: true } as never };
    });

    const root = mountSecurityDom();
    const ctrl = initSecurityTab(root, { apiJson, formatDate: () => "Dec 25, 2026", showFeedback });
    await ctrl.hydrate({ email_verified: true });

    root.querySelector<HTMLButtonElement>("[data-totp-start]")!.click();
    await vi.waitFor(() => {
      expect(root.querySelector("[data-totp-qr] svg path")).not.toBeNull();
    });

    root.querySelector<HTMLInputElement>("#totp-confirm-code")!.value = "123456";
    root.querySelector<HTMLFormElement>('form[data-form="totp-confirm"]')!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => {
      expect(root.querySelectorAll("[data-recovery-codes-list] li")).toHaveLength(10);
    });

    ctrl.hideSensitive();
    expect(root.querySelector<HTMLElement>("[data-recovery-codes-box]")?.hidden).toBe(true);
    expect(root.querySelectorAll("[data-recovery-codes-list] li")).toHaveLength(0);
  });
});
