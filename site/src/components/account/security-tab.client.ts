// Client controller for /account/#security (Passkeys, TOTP authenticator app,
// and single-use recovery codes). Hydrated strictly inside the authenticated
// account portal shell so anonymous visitors trigger 0 /api/auth/* requests.

import { renderQrSvgElement } from "../../lib/auth/qr-svg";
import {
  getPasskeyCapabilities,
  isWebAuthnSupported,
  lookupPasskeyProvider,
  parseCreationOptions,
  serializeRegistrationCredential,
  signalAllAcceptedCredentialsSafe,
  signalCurrentUserDetailsSafe,
  signalUnknownCredentialSafe,
} from "../../lib/auth/webauthn-client";

export interface SafePasskeyEntry {
  credential_id: string;
  cose_alg: number;
  post_quantum: boolean;
  nickname: string | null;
  aaguid: string | null;
  transports: string[];
  backup_eligible: boolean;
  backup_state: boolean;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

interface PasskeyListPayload {
  passkeys?: SafePasskeyEntry[];
  rp_id?: string | null;
  user_id?: string | null;
}

interface TotpStatusPayload {
  configured?: boolean;
  enabled?: boolean;
  pending?: boolean;
  verified_at?: string | null;
  algorithm?: string | null;
  digits?: number | null;
  period?: number | null;
  recovery_codes_remaining?: number;
}

interface RecoveryStatusPayload {
  enabled?: boolean;
  remaining?: number;
  total?: number;
}

export type SecurityApiJsonFn = <T>(
  url: string,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number; data: T & { error?: string } }>;

export interface SecurityTabDeps {
  apiJson: SecurityApiJsonFn;
  formatDate: (iso: string | null | undefined) => string;
  showFeedback: (el: HTMLElement | null, message: string | null, kind?: "ok" | "error") => void;
}

export interface SecurityTabController {
  hydrate(member: { email_verified: boolean }): Promise<void>;
  syncUserDetails(name: string, displayName: string): Promise<void>;
  hideSensitive(): void;
}

const SECURITY_ERRORS: Record<string, string> = {
  invalid: "Please check your entry and try again.",
  invalid_code: "That code did not match. Check your authenticator app or recovery code and try again.",
  invalid_challenge: "Your passkey setup request expired. Please try again.",
  email_unverified: "Verify your email address on Account Settings before continuing.",
  already_enrolled: "An authenticator app is already enabled on this account.",
  already_confirmed: "Your authenticator app is already verified and active.",
  already_generated: "Recovery codes already exist. Use Regenerate to replace them.",
  totp_required: "Enable an authenticator app before generating recovery codes.",
  not_enrolled: "No authenticator app setup was found.",
  enrollment_changed: "A newer setup code was started. Scan the latest QR code and try again.",
  verification_required: "Enter a 6-digit authenticator code or recovery code to continue.",
  last_login_method:
    "Add a password, verify your email, or connect another sign-in method before removing your last passkey.",
  conflict: "This passkey is already registered to an account.",
  not_found: "That passkey could not be found.",
  "rate-limit": "Too many attempts right now. Wait a minute and try again.",
  unavailable: "This security feature is temporarily unavailable.",
  forbidden: "This request could not be verified. Reload the page and try again.",
  unauthorized: "Your session expired. Sign in again to continue.",
  network: "Could not reach the server. Check your connection and try again.",
};

function asHtml(node: unknown): HTMLElement | null {
  return node instanceof HTMLElement ? node : null;
}

function asButton(node: unknown): HTMLButtonElement | null {
  return node instanceof HTMLButtonElement ? node : null;
}

function asInput(node: unknown): HTMLInputElement | null {
  return node instanceof HTMLInputElement ? node : null;
}

function asDialog(node: unknown): HTMLDialogElement | null {
  return node instanceof HTMLDialogElement ? node : null;
}

function errMsg(code: string | undefined): string {
  return SECURITY_ERRORS[code ?? "unavailable"] ?? SECURITY_ERRORS.unavailable!;
}

function passkeyDisplayName(pk: SafePasskeyEntry): string {
  if (pk.nickname) return pk.nickname;
  return lookupPasskeyProvider(pk.aaguid) ?? "Saved passkey";
}

export function initSecurityTab(root: HTMLElement, deps: SecurityTabDeps): SecurityTabController {
  const { apiJson, formatDate, showFeedback } = deps;

  const passkeyBadge = asHtml(root.querySelector("[data-security-passkey-badge]"));
  const totpBadge = asHtml(root.querySelector("[data-security-totp-badge]"));
  const recoveryBadge = asHtml(root.querySelector("[data-security-recovery-badge]"));
  const verifyNote = asHtml(root.querySelector("[data-security-verify-note]"));

  const passkeyStatus = asHtml(root.querySelector("[data-passkey-status]"));
  const passkeyUnsupported = asHtml(root.querySelector("[data-passkey-unsupported]"));
  const passkeyRegisterFormEl = root.querySelector("[data-form='passkey-register']");
  const passkeyRegisterForm = passkeyRegisterFormEl instanceof HTMLFormElement ? passkeyRegisterFormEl : null;
  const passkeyNicknameInput = asInput(document.getElementById("passkey-nickname"));
  const passkeyAddBtn = asButton(root.querySelector("[data-passkey-add]"));
  const passkeysListWrap = asHtml(root.querySelector("[data-passkeys-list]"));

  const deletePasskeyDialog = asDialog(document.getElementById("delete-passkey-dialog"));
  const deletePasskeyName = asHtml(root.querySelector("[data-delete-passkey-name]"));
  const deletePasskeyStatus = asHtml(root.querySelector("[data-delete-passkey-status]"));
  const deletePasskeyConfirm = asButton(root.querySelector("[data-delete-passkey-confirm]"));

  const totpStatus = asHtml(root.querySelector("[data-totp-status]"));
  const totpUnconfigured = asHtml(root.querySelector("[data-totp-unconfigured]"));
  const totpIdle = asHtml(root.querySelector("[data-totp-idle]"));
  const totpStartBtn = asButton(root.querySelector("[data-totp-start]"));
  const totpPendingResume = asHtml(root.querySelector("[data-totp-pending-resume]"));
  const totpRestartBtn = asButton(root.querySelector("[data-totp-restart]"));
  const totpCancelPendingBtn = asButton(root.querySelector("[data-totp-cancel-pending]"));
  const totpEnrollBox = asHtml(root.querySelector("[data-totp-enroll-box]"));
  const totpQrBox = asHtml(root.querySelector("[data-totp-qr]"));
  const totpSecretEl = asHtml(root.querySelector("[data-totp-secret]"));
  const totpCopySecretBtn = asButton(root.querySelector("[data-totp-copy-secret]"));
  const totpConfirmFormEl = root.querySelector("[data-form='totp-confirm']");
  const totpConfirmForm = totpConfirmFormEl instanceof HTMLFormElement ? totpConfirmFormEl : null;
  const totpConfirmCode = asInput(document.getElementById("totp-confirm-code"));
  const totpCancelBtn = asButton(root.querySelector("[data-totp-cancel]"));
  const totpEnabledBox = asHtml(root.querySelector("[data-totp-enabled-box]"));
  const totpMetaEl = asHtml(root.querySelector("[data-totp-meta]"));
  const totpDisableOpenBtn = asButton(root.querySelector("[data-totp-disable-open]"));

  const disableTotpDialog = asDialog(document.getElementById("disable-totp-dialog"));
  const disableTotpFormEl = root.querySelector("[data-form='totp-disable']");
  const disableTotpForm = disableTotpFormEl instanceof HTMLFormElement ? disableTotpFormEl : null;
  const disableTotpWrap = asHtml(root.querySelector("[data-disable-totp-wrap]"));
  const disableRecoveryWrap = asHtml(root.querySelector("[data-disable-recovery-wrap]"));
  const disableTotpInput = asInput(document.getElementById("disable-totp-code"));
  const disableRecoveryInput = asInput(document.getElementById("disable-recovery-code"));
  const disableTotpStatus = asHtml(root.querySelector("[data-disable-totp-status]"));
  const disableTotpCancel = asButton(root.querySelector("[data-disable-totp-cancel]"));
  const disableTotpSubmit = asButton(root.querySelector("[data-disable-totp-submit]"));

  const recoveryStatus = asHtml(root.querySelector("[data-recovery-status]"));
  const recoveryRequiresTotp = asHtml(root.querySelector("[data-recovery-requires-totp]"));
  const recoveryControls = asHtml(root.querySelector("[data-recovery-controls]"));
  const recoveryCountEl = asHtml(root.querySelector("[data-recovery-count]"));
  const recoveryGenerateBtn = asButton(root.querySelector("[data-recovery-generate]"));
  const recoveryRegenOpenBtn = asButton(root.querySelector("[data-recovery-regen-open]"));
  const recoveryCodesBox = asHtml(root.querySelector("[data-recovery-codes-box]"));
  const recoveryCodesList = asHtml(root.querySelector("[data-recovery-codes-list]"));
  const recoveryCopyBtn = asButton(root.querySelector("[data-recovery-copy]"));
  const recoveryDownloadBtn = asButton(root.querySelector("[data-recovery-download]"));
  const recoveryDismissBtn = asButton(root.querySelector("[data-recovery-dismiss]"));

  const regenDialog = asDialog(document.getElementById("regen-recovery-dialog"));
  const regenFormEl = root.querySelector("[data-form='recovery-regen']");
  const regenForm = regenFormEl instanceof HTMLFormElement ? regenFormEl : null;
  const regenCodeInput = asInput(document.getElementById("regen-totp-code"));
  const regenStatus = asHtml(root.querySelector("[data-regen-recovery-status]"));
  const regenCancel = asButton(root.querySelector("[data-regen-recovery-cancel]"));
  const regenSubmit = asButton(root.querySelector("[data-regen-recovery-submit]"));

  let emailVerified = false;
  let serverRpId: string | null = null;
  let serverUserId: string | null = null;
  let passkeys: SafePasskeyEntry[] = [];
  let passkeyToDelete: SafePasskeyEntry | null = null;
  let activeEnrollmentSecret = "";
  let visibleRecoveryCodes: string[] = [];
  let webAuthnReady = isWebAuthnSupported();

  const clearEnrollmentBox = () => {
    activeEnrollmentSecret = "";
    if (totpQrBox) totpQrBox.replaceChildren();
    if (totpSecretEl) totpSecretEl.textContent = "";
    if (totpConfirmForm) totpConfirmForm.reset();
    if (totpEnrollBox) totpEnrollBox.hidden = true;
  };

  const clearRecoveryCodesDisplay = () => {
    visibleRecoveryCodes = [];
    if (recoveryCodesList) recoveryCodesList.replaceChildren();
    if (recoveryCodesBox) recoveryCodesBox.hidden = true;
  };

  const showRecoveryCodes = (codes: string[]) => {
    visibleRecoveryCodes = [...codes];
    if (!recoveryCodesList || !recoveryCodesBox) return;
    const frag = document.createDocumentFragment();
    for (const code of codes) {
      const li = document.createElement("li");
      const codeEl = document.createElement("code");
      codeEl.textContent = code;
      li.appendChild(codeEl);
      frag.appendChild(li);
    }
    recoveryCodesList.replaceChildren(frag);
    recoveryCodesBox.hidden = false;
  };

  const syncPasskeyCapability = async () => {
    const caps = await getPasskeyCapabilities();
    webAuthnReady = caps.supported;
    if (passkeyUnsupported) passkeyUnsupported.hidden = caps.supported;
    if (passkeyRegisterForm) passkeyRegisterForm.hidden = !caps.supported;
    if (passkeyAddBtn) passkeyAddBtn.disabled = !caps.supported || !emailVerified;
  };

  const applySummaryBadges = (totp: TotpStatusPayload, rec: RecoveryStatusPayload) => {
    if (passkeyBadge) {
      const n = passkeys.length;
      passkeyBadge.textContent = n === 0 ? "No passkeys" : n === 1 ? "1 passkey" : `${n} passkeys`;
      passkeyBadge.className = n > 0 ? "hall-badge hall-badge--pine" : "hall-badge";
    }
    if (totpBadge) {
      if (totp.enabled) {
        totpBadge.textContent = "Authenticator enabled";
        totpBadge.className = "hall-badge hall-badge--pine";
      } else if (totp.pending) {
        totpBadge.textContent = "Authenticator pending";
        totpBadge.className = "hall-badge hall-badge--gold";
      } else {
        totpBadge.textContent = "Authenticator off";
        totpBadge.className = "hall-badge";
      }
    }
    if (recoveryBadge) {
      const remaining = rec.remaining ?? totp.recovery_codes_remaining ?? 0;
      const total = rec.total ?? 0;
      if (!totp.enabled) {
        recoveryBadge.textContent = "Recovery codes off";
        recoveryBadge.className = "hall-badge";
      } else if (remaining > 0) {
        recoveryBadge.textContent = `${remaining} recovery code${remaining === 1 ? "" : "s"} left`;
        recoveryBadge.className = "hall-badge hall-badge--pine";
      } else if (total > 0) {
        recoveryBadge.textContent = "0 recovery codes left";
        recoveryBadge.className = "hall-badge hall-badge--gold";
      } else {
        recoveryBadge.textContent = "Recovery codes not generated";
        recoveryBadge.className = "hall-badge hall-badge--gold";
      }
    }
  };

  const renderPasskeys = () => {
    if (!passkeysListWrap) return;
    if (passkeys.length === 0) {
      const p = document.createElement("p");
      p.className = "meta";
      p.textContent = "No passkeys saved yet.";
      passkeysListWrap.replaceChildren(p);
      return;
    }

    const ul = document.createElement("ul");
    ul.className = "acct-list";
    ul.setAttribute("role", "list");

    for (const pk of passkeys) {
      const li = document.createElement("li");
      li.className = "acct-passkey-row";

      const info = document.createElement("div");
      info.className = "acct-session-info";

      const titleRow = document.createElement("div");
      titleRow.className = "acct-badges";
      const title = document.createElement("strong");
      title.textContent = passkeyDisplayName(pk);
      titleRow.appendChild(title);

      if (pk.post_quantum) {
        const pqBadge = document.createElement("span");
        pqBadge.className = "hall-badge hall-badge--pine";
        pqBadge.textContent = "Post-quantum";
        titleRow.appendChild(pqBadge);
      }

      if (pk.backup_state) {
        const syncBadge = document.createElement("span");
        syncBadge.className = "hall-badge hall-badge--sky";
        syncBadge.textContent = "Synced";
        titleRow.appendChild(syncBadge);
      }

      const provider = lookupPasskeyProvider(pk.aaguid);
      const details: string[] = [];
      if (provider && pk.nickname && provider !== pk.nickname) details.push(provider);
      details.push(`Added ${formatDate(pk.created_at)}`);
      if (pk.last_used_at) details.push(`Last used ${formatDate(pk.last_used_at)}`);
      const meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = details.join(" · ");

      info.appendChild(titleRow);
      info.appendChild(meta);

      const actions = document.createElement("div");
      actions.className = "btn-row";

      const renameForm = document.createElement("form");
      renameForm.className = "acct-passkey-rename";
      renameForm.hidden = true;
      const renameInput = document.createElement("input");
      renameInput.type = "text";
      renameInput.maxLength = 64;
      renameInput.value = pk.nickname ?? "";
      renameInput.placeholder = "New label";
      renameInput.setAttribute("aria-label", `New label for ${passkeyDisplayName(pk)}`);
      const saveRenameBtn = document.createElement("button");
      saveRenameBtn.type = "submit";
      saveRenameBtn.className = "btn btn--gold";
      saveRenameBtn.textContent = "Save";
      const cancelRenameBtn = document.createElement("button");
      cancelRenameBtn.type = "button";
      cancelRenameBtn.className = "btn btn--stone";
      cancelRenameBtn.textContent = "Cancel";
      renameForm.appendChild(renameInput);
      renameForm.appendChild(saveRenameBtn);
      renameForm.appendChild(cancelRenameBtn);

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "btn btn--stone";
      renameBtn.textContent = "Rename";
      renameBtn.addEventListener("click", () => {
        renameForm.hidden = !renameForm.hidden;
        if (!renameForm.hidden) {
          renameInput.value = pk.nickname ?? "";
          renameInput.focus();
        }
      });

      cancelRenameBtn.addEventListener("click", () => {
        renameForm.hidden = true;
        renameBtn.focus();
      });

      renameForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        saveRenameBtn.disabled = true;
        const nextNickname = renameInput.value.trim();
        const res = await apiJson<{ ok: boolean; nickname: string | null }>(
          "/api/auth/passkey/rename",
          {
            method: "PATCH",
            body: JSON.stringify({ credential_id: pk.credential_id, nickname: nextNickname }),
          },
        );
        saveRenameBtn.disabled = false;
        if (!res.ok) {
          showFeedback(passkeyStatus, errMsg(res.data.error), "error");
          return;
        }
        showFeedback(passkeyStatus, "Passkey label updated.", "ok");
        await refreshPasskeys(false);
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn btn--stone acct-danger-btn";
      deleteBtn.textContent = "Remove";
      deleteBtn.addEventListener("click", () => {
        passkeyToDelete = pk;
        if (deletePasskeyName) deletePasskeyName.textContent = passkeyDisplayName(pk);
        showFeedback(deletePasskeyStatus, null);
        if (deletePasskeyDialog && typeof deletePasskeyDialog.showModal === "function") {
          deletePasskeyDialog.showModal();
        }
      });

      actions.appendChild(renameBtn);
      actions.appendChild(deleteBtn);

      li.appendChild(info);
      li.appendChild(actions);
      li.appendChild(renameForm);
      ul.appendChild(li);
    }

    passkeysListWrap.replaceChildren(ul);
  };

  const applyTotpAndRecoveryUi = (totp: TotpStatusPayload, rec: RecoveryStatusPayload) => {
    const configured = totp.configured !== false;
    const enabled = Boolean(totp.enabled);
    const pending = Boolean(totp.pending);

    if (totpUnconfigured) totpUnconfigured.hidden = configured;
    if (totpStartBtn) totpStartBtn.disabled = !configured || !emailVerified;
    if (totpRestartBtn) totpRestartBtn.disabled = !configured || !emailVerified;

    const enrollingNow = totpEnrollBox ? !totpEnrollBox.hidden && activeEnrollmentSecret.length > 0 : false;
    if (totpIdle) totpIdle.hidden = !configured || enabled || pending || enrollingNow;
    if (totpPendingResume) totpPendingResume.hidden = !configured || enabled || !pending || enrollingNow;
    if (totpEnabledBox) totpEnabledBox.hidden = !enabled;
    if (enabled && enrollingNow) clearEnrollmentBox();

    if (enabled && totpMetaEl) {
      const alg = totp.algorithm ?? "SHA-1";
      const digits = totp.digits ?? 6;
      const period = totp.period ?? 30;
      totpMetaEl.textContent = `Enabled ${formatDate(totp.verified_at)} · ${alg} · ${digits} digits · ${period}s · ML-KEM-768 encrypted`;
    }

    const total = rec.total ?? 0;
    const remaining = rec.remaining ?? totp.recovery_codes_remaining ?? 0;
    if (recoveryRequiresTotp) recoveryRequiresTotp.hidden = enabled;
    if (recoveryControls) recoveryControls.hidden = !enabled;
    if (recoveryCountEl) {
      recoveryCountEl.textContent =
        total === 0
          ? "No recovery codes generated yet."
          : `${remaining} of ${total} single-use recovery code${total === 1 ? "" : "s"} remaining.`;
    }
    if (recoveryGenerateBtn) {
      recoveryGenerateBtn.hidden = !enabled || total > 0;
      recoveryGenerateBtn.disabled = !emailVerified;
    }
    if (recoveryRegenOpenBtn) {
      recoveryRegenOpenBtn.hidden = !enabled || total === 0;
      recoveryRegenOpenBtn.disabled = !emailVerified;
    }

    applySummaryBadges(totp, rec);
  };

  let latestTotp: TotpStatusPayload = {};
  let latestRecovery: RecoveryStatusPayload = {};

  const refreshPasskeys = async (syncSignal: boolean) => {
    const res = await apiJson<PasskeyListPayload>("/api/auth/passkey/list");
    if (!res.ok) {
      if (passkeysListWrap) {
        const p = document.createElement("p");
        p.className = "meta";
        p.textContent = "Could not load passkeys right now.";
        passkeysListWrap.replaceChildren(p);
      }
      return;
    }
    passkeys = Array.isArray(res.data.passkeys) ? res.data.passkeys : [];
    serverRpId = typeof res.data.rp_id === "string" ? res.data.rp_id : null;
    serverUserId = typeof res.data.user_id === "string" ? res.data.user_id : null;
    renderPasskeys();
    applySummaryBadges(latestTotp, latestRecovery);
    if (syncSignal) {
      await signalAllAcceptedCredentialsSafe(
        serverRpId,
        serverUserId,
        passkeys.map((pk) => pk.credential_id),
      );
    }
  };

  const refreshTotpAndRecovery = async () => {
    const [totpRes, recRes] = await Promise.all([
      apiJson<TotpStatusPayload>("/api/auth/totp/status"),
      apiJson<RecoveryStatusPayload>("/api/auth/recovery-codes/status"),
    ]);
    latestTotp = totpRes.ok ? totpRes.data : {};
    latestRecovery = recRes.ok ? recRes.data : {};
    applyTotpAndRecoveryUi(latestTotp, latestRecovery);
  };

  const hydrate = async (member: { email_verified: boolean }) => {
    emailVerified = member.email_verified;
    if (verifyNote) verifyNote.hidden = emailVerified;
    await syncPasskeyCapability();
    const [pkRes, totpRes, recRes] = await Promise.all([
      apiJson<PasskeyListPayload>("/api/auth/passkey/list"),
      apiJson<TotpStatusPayload>("/api/auth/totp/status"),
      apiJson<RecoveryStatusPayload>("/api/auth/recovery-codes/status"),
    ]);
    if (pkRes.ok) {
      passkeys = Array.isArray(pkRes.data.passkeys) ? pkRes.data.passkeys : [];
      serverRpId = typeof pkRes.data.rp_id === "string" ? pkRes.data.rp_id : null;
      serverUserId = typeof pkRes.data.user_id === "string" ? pkRes.data.user_id : null;
      renderPasskeys();
      void signalAllAcceptedCredentialsSafe(
        serverRpId,
        serverUserId,
        passkeys.map((pk) => pk.credential_id),
      );
    } else if (passkeysListWrap) {
      const p = document.createElement("p");
      p.className = "meta";
      p.textContent = "Could not load passkeys right now.";
      passkeysListWrap.replaceChildren(p);
    }
    latestTotp = totpRes.ok ? totpRes.data : {};
    latestRecovery = recRes.ok ? recRes.data : {};
    applyTotpAndRecoveryUi(latestTotp, latestRecovery);
  };

  // Wire Passkey registration.
  passkeyRegisterForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!webAuthnReady) return;
    showFeedback(passkeyStatus, null);
    if (passkeyAddBtn) {
      passkeyAddBtn.disabled = true;
      passkeyAddBtn.textContent = "Waiting for device...";
    }

    try {
      const optRes = await apiJson<{ options?: Record<string, unknown> }>(
        "/api/auth/passkey/register/options",
        { method: "POST", body: JSON.stringify({}) },
      );
      if (!optRes.ok || !optRes.data.options) {
        showFeedback(passkeyStatus, errMsg(optRes.data.error), "error");
        return;
      }

      const rawOptions = optRes.data.options;
      const challenge = typeof rawOptions.challenge === "string" ? rawOptions.challenge : "";
      const rpObj = rawOptions.rp as { id?: string } | undefined;
      const optRpId = typeof rpObj?.id === "string" ? rpObj.id : serverRpId;
      const publicKey = parseCreationOptions(rawOptions);

      let cred: Credential | null = null;
      try {
        cred = await navigator.credentials.create({ publicKey });
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name === "InvalidStateError") {
          showFeedback(passkeyStatus, "A passkey from this device is already saved on your account.", "error");
        } else if (name === "SecurityError") {
          showFeedback(passkeyStatus, "Passkey registration requires a matching HTTPS origin.", "error");
        } else if (name === "NotAllowedError" || name === "AbortError") {
          showFeedback(passkeyStatus, "Passkey setup was canceled.", "ok");
        } else {
          showFeedback(passkeyStatus, "Could not create a passkey on this device.", "error");
        }
        return;
      }

      if (!(cred instanceof PublicKeyCredential) && (!cred || typeof (cred as PublicKeyCredential).response === "undefined")) {
        showFeedback(passkeyStatus, "No passkey response was returned.", "error");
        return;
      }

      const encoded = serializeRegistrationCredential(cred as PublicKeyCredential);
      const nickname = passkeyNicknameInput?.value.trim() || undefined;
      const verifyRes = await apiJson<{ ok: boolean; post_quantum?: boolean }>(
        "/api/auth/passkey/register/verify",
        {
          method: "POST",
          body: JSON.stringify({
            challenge,
            response: encoded,
            ...(nickname ? { nickname } : {}),
          }),
        },
      );

      if (!verifyRes.ok) {
        // Only signal unknown on definitive registration verification rejection (400).
        // Never signal on 409 conflict (already registered), 401/403, 429, or 5xx.
        if (verifyRes.status === 400) {
          await signalUnknownCredentialSafe(optRpId, encoded.id);
        }
        showFeedback(passkeyStatus, errMsg(verifyRes.data.error), "error");
        return;
      }

      if (passkeyNicknameInput) passkeyNicknameInput.value = "";
      showFeedback(
        passkeyStatus,
        verifyRes.data.post_quantum ? "Post-quantum passkey added." : "Passkey added.",
        "ok",
      );
      await refreshPasskeys(true);
    } finally {
      if (passkeyAddBtn) {
        passkeyAddBtn.disabled = !webAuthnReady || !emailVerified;
        passkeyAddBtn.textContent = "Add a passkey";
      }
    }
  });

  // Wire Passkey delete confirmation modal.
  deletePasskeyConfirm?.addEventListener("click", async () => {
    if (!passkeyToDelete) return;
    deletePasskeyConfirm.disabled = true;
    showFeedback(deletePasskeyStatus, null);
    const res = await apiJson<{ ok: boolean }>("/api/auth/passkey/delete", {
      method: "POST",
      body: JSON.stringify({ credential_id: passkeyToDelete.credential_id }),
    });
    deletePasskeyConfirm.disabled = false;
    if (!res.ok) {
      showFeedback(deletePasskeyStatus, errMsg(res.data.error), "error");
      return;
    }
    passkeyToDelete = null;
    deletePasskeyDialog?.close();
    showFeedback(passkeyStatus, "Passkey removed.", "ok");
    await refreshPasskeys(true);
  });

  // Wire TOTP enroll / restart / cancel pending.
  const startTotpEnroll = async (btn: HTMLButtonElement | null) => {
    showFeedback(totpStatus, null);
    clearRecoveryCodesDisplay();
    if (btn) btn.disabled = true;
    const res = await apiJson<{ secret?: string; otpauth_uri?: string }>("/api/auth/totp/enroll", {
      method: "POST",
      body: JSON.stringify({}),
    });
    if (btn) btn.disabled = !emailVerified;
    if (!res.ok || !res.data.secret || !res.data.otpauth_uri) {
      showFeedback(totpStatus, errMsg(res.data.error), "error");
      return;
    }
    activeEnrollmentSecret = res.data.secret;
    if (totpSecretEl) totpSecretEl.textContent = res.data.secret;
    if (totpQrBox) {
      const renderQrWithFallback = (uri: string): SVGSVGElement => {
        try {
          return renderQrSvgElement(uri, "Scan to add Colorado Startups to your authenticator app");
        } catch {
          // Very long email addresses can push the otpauth URI past QR V10 (213 bytes).
          // Shorten only the display label while preserving secret and TOTP parameters.
          const qIdx = uri.indexOf("?");
          if (qIdx > 0 && uri.startsWith("otpauth://totp/")) {
            const issuerParam = new URLSearchParams(uri.slice(qIdx + 1)).get("issuer") ?? "Account";
            const compactUri = `otpauth://totp/${encodeURIComponent(issuerParam)}:member${uri.slice(qIdx)}`;
            return renderQrSvgElement(compactUri, "Scan to add Colorado Startups to your authenticator app");
          }
          throw new Error("QR payload exceeds capacity");
        }
      };
      try {
        totpQrBox.replaceChildren(renderQrWithFallback(res.data.otpauth_uri));
      } catch {
        const note = document.createElement("p");
        note.className = "meta";
        note.textContent = "QR code is unavailable for this account name. Enter the setup key manually instead.";
        totpQrBox.replaceChildren(note);
      }
    }
    if (totpIdle) totpIdle.hidden = true;
    if (totpPendingResume) totpPendingResume.hidden = true;
    if (totpEnrollBox) totpEnrollBox.hidden = false;
    totpConfirmCode?.focus();
  };

  totpStartBtn?.addEventListener("click", () => {
    void startTotpEnroll(totpStartBtn);
  });
  totpRestartBtn?.addEventListener("click", () => {
    void startTotpEnroll(totpRestartBtn);
  });

  totpCopySecretBtn?.addEventListener("click", async () => {
    if (!activeEnrollmentSecret) return;
    try {
      await navigator.clipboard.writeText(activeEnrollmentSecret);
      showFeedback(totpStatus, "Setup key copied to clipboard.", "ok");
    } catch {
      showFeedback(totpStatus, "Copy failed. Select the key and copy manually.", "error");
    }
  });

  const cancelPendingTotp = async () => {
    showFeedback(totpStatus, null);
    const res = await apiJson<{ ok: boolean }>("/api/auth/totp/disable", {
      method: "POST",
      body: JSON.stringify({}),
    });
    if (!res.ok && res.data.error !== "not_enrolled") {
      showFeedback(totpStatus, errMsg(res.data.error), "error");
      return;
    }
    clearEnrollmentBox();
    showFeedback(totpStatus, "Pending authenticator setup canceled.", "ok");
    await refreshTotpAndRecovery();
  };

  totpCancelBtn?.addEventListener("click", () => {
    void cancelPendingTotp();
  });
  totpCancelPendingBtn?.addEventListener("click", () => {
    void cancelPendingTotp();
  });

  // Wire TOTP confirm -> auto-generate initial 10 recovery codes.
  totpConfirmForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const code = totpConfirmCode?.value.trim() ?? "";
    if (!code) return;
    showFeedback(totpStatus, null);
    const submitBtn = asButton(totpConfirmForm.querySelector('button[type="submit"]'));
    if (submitBtn) submitBtn.disabled = true;
    const res = await apiJson<{ ok: boolean; recovery_codes_remaining?: number }>(
      "/api/auth/totp/confirm",
      {
        method: "POST",
        body: JSON.stringify({ code }),
      },
    );
    if (submitBtn) submitBtn.disabled = false;
    if (!res.ok) {
      showFeedback(totpStatus, errMsg(res.data.error), "error");
      totpConfirmCode?.focus();
      return;
    }
    clearEnrollmentBox();
    showFeedback(totpStatus, "Authenticator app enabled.", "ok");

    if ((res.data.recovery_codes_remaining ?? 0) === 0) {
      const genRes = await apiJson<{ ok: boolean; codes?: string[] }>(
        "/api/auth/recovery-codes/generate",
        { method: "POST", body: JSON.stringify({}) },
      );
      if (genRes.ok && Array.isArray(genRes.data.codes) && genRes.data.codes.length > 0) {
        showRecoveryCodes(genRes.data.codes);
        showFeedback(recoveryStatus, "Generated 10 single-use recovery codes. Save them somewhere safe.", "ok");
      } else {
        showFeedback(
          recoveryStatus,
          "Authenticator enabled, but recovery codes could not be generated automatically. Click Generate recovery codes below.",
          "error",
        );
      }
    }
    await refreshTotpAndRecovery();
  });

  // Wire TOTP disable modal.
  const syncDisableMethod = () => {
    const selected = root.querySelector('input[name="disable_method"]:checked');
    const useRecovery = selected instanceof HTMLInputElement && selected.value === "recovery";
    if (disableTotpWrap) disableTotpWrap.hidden = useRecovery;
    if (disableRecoveryWrap) disableRecoveryWrap.hidden = !useRecovery;
    if (disableTotpInput) {
      disableTotpInput.disabled = useRecovery;
      disableTotpInput.required = !useRecovery;
    }
    if (disableRecoveryInput) {
      disableRecoveryInput.disabled = !useRecovery;
      disableRecoveryInput.required = useRecovery;
    }
  };

  for (const radio of root.querySelectorAll('input[name="disable_method"]')) {
    radio.addEventListener("change", syncDisableMethod);
  }

  totpDisableOpenBtn?.addEventListener("click", () => {
    disableTotpForm?.reset();
    syncDisableMethod();
    showFeedback(disableTotpStatus, null);
    if (disableTotpDialog && typeof disableTotpDialog.showModal === "function") {
      disableTotpDialog.showModal();
    }
  });
  disableTotpCancel?.addEventListener("click", () => {
    disableTotpDialog?.close();
  });
  disableTotpDialog?.addEventListener("close", () => {
    disableTotpForm?.reset();
    syncDisableMethod();
    showFeedback(disableTotpStatus, null);
  });

  disableTotpForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    showFeedback(disableTotpStatus, null);
    const selected = root.querySelector('input[name="disable_method"]:checked');
    const useRecovery = selected instanceof HTMLInputElement && selected.value === "recovery";
    const payload = useRecovery
      ? { recovery_code: disableRecoveryInput?.value.trim() ?? "" }
      : { code: disableTotpInput?.value.trim() ?? "" };

    if (disableTotpSubmit) disableTotpSubmit.disabled = true;
    const res = await apiJson<{ ok: boolean }>("/api/auth/totp/disable", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (disableTotpSubmit) disableTotpSubmit.disabled = false;
    if (!res.ok) {
      showFeedback(disableTotpStatus, errMsg(res.data.error), "error");
      return;
    }
    clearRecoveryCodesDisplay();
    disableTotpDialog?.close();
    showFeedback(totpStatus, "Authenticator app and recovery codes disabled.", "ok");
    await refreshTotpAndRecovery();
  });

  // Wire Recovery codes generate, regenerate modal, copy, download, dismiss.
  recoveryGenerateBtn?.addEventListener("click", async () => {
    showFeedback(recoveryStatus, null);
    recoveryGenerateBtn.disabled = true;
    const res = await apiJson<{ ok: boolean; codes?: string[] }>(
      "/api/auth/recovery-codes/generate",
      { method: "POST", body: JSON.stringify({}) },
    );
    recoveryGenerateBtn.disabled = !emailVerified;
    if (!res.ok || !Array.isArray(res.data.codes)) {
      showFeedback(recoveryStatus, errMsg(res.data.error), "error");
      return;
    }
    showRecoveryCodes(res.data.codes);
    showFeedback(recoveryStatus, "Generated 10 single-use recovery codes. Save them now.", "ok");
    await refreshTotpAndRecovery();
  });

  recoveryRegenOpenBtn?.addEventListener("click", () => {
    regenForm?.reset();
    showFeedback(regenStatus, null);
    if (regenDialog && typeof regenDialog.showModal === "function") {
      regenDialog.showModal();
    }
  });
  regenCancel?.addEventListener("click", () => {
    regenDialog?.close();
  });
  regenDialog?.addEventListener("close", () => {
    regenForm?.reset();
    showFeedback(regenStatus, null);
  });

  regenForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    showFeedback(regenStatus, null);
    const code = regenCodeInput?.value.trim() ?? "";
    if (!code) return;
    if (regenSubmit) regenSubmit.disabled = true;
    const res = await apiJson<{ ok: boolean; codes?: string[] }>(
      "/api/auth/recovery-codes/regenerate",
      { method: "POST", body: JSON.stringify({ code }) },
    );
    if (regenSubmit) regenSubmit.disabled = false;
    if (!res.ok || !Array.isArray(res.data.codes)) {
      showFeedback(regenStatus, errMsg(res.data.error), "error");
      return;
    }
    regenDialog?.close();
    showRecoveryCodes(res.data.codes);
    showFeedback(recoveryStatus, "Recovery codes replaced. Previous codes no longer work.", "ok");
    await refreshTotpAndRecovery();
  });

  recoveryCopyBtn?.addEventListener("click", async () => {
    if (visibleRecoveryCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(visibleRecoveryCodes.join("\n"));
      showFeedback(recoveryStatus, "All recovery codes copied to clipboard.", "ok");
    } catch {
      showFeedback(recoveryStatus, "Copy failed. Select the codes and copy manually.", "error");
    }
  });

  recoveryDownloadBtn?.addEventListener("click", () => {
    if (visibleRecoveryCodes.length === 0) return;
    const content = [
      "Colorado Startups Recovery Codes",
      "Each code can be used once to sign in if you lose access to your authenticator app.",
      "",
      ...visibleRecoveryCodes,
      "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "colorado-startups-recovery-codes.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  recoveryDismissBtn?.addEventListener("click", () => {
    clearRecoveryCodesDisplay();
    showFeedback(recoveryStatus, "Recovery codes hidden. Regenerate anytime with your authenticator app.", "ok");
  });

  return {
    hydrate,
    syncUserDetails: async (name: string, displayName: string) => {
      await signalCurrentUserDetailsSafe(serverRpId, serverUserId, name, displayName);
    },
    hideSensitive: () => {
      clearRecoveryCodesDisplay();
    },
  };
}
