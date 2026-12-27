// Client controller for the Homepage Hero "Join Colorado Startups"
// quest form (Board #13 Card C2). Zero zod or three imports so up-front JS
// stays well under the 75 KB gz budget.
//
// Submit event ordering with Turnstile (components/forms/turnstile.ts):
// 1. Capture-phase submit listener on <form> validates fields first so invalid
//    submits never stall waiting for a Turnstile token.
// 2. FormTurnstile's bubble-phase listener on <form> holds valid submits until
//    cf-turnstile-response arrives, then re-dispatches submit.
// 3. Bubble-phase submit listener on document intercepts the verified submit,
//    sends JSON via fetch("/api/community/join"), and toggles the success panel.
//
// NOTE: Element queries avoid DOM element generic type parameters and use
// instanceof narrowing so `astro check` stays clean alongside
// @cloudflare/workers-types global Element declarations.

import { bindGuestQuestsToEmail, readGuestQuests } from "../../lib/community/guest-quests";
import {
  COMMUNITY_URL_MAX,
  normalizeLinkedInUrl,
  normalizeWebsiteUrl,
} from "../../lib/community/url-normalize";
import { track } from "../../lib/track";
import { resetFormTurnstile } from "../forms/turnstile";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";

const ERROR_MESSAGES: Record<string, string> = {
  invalid: "Please check the highlighted fields and try again.",
  verification: "We could not confirm this form came from a person. Complete the check and try again.",
  auth_required: "Sign in with a verified Colorado Startups Community account to finish this quest.",
  verification_required: "Verify your email address in Account Settings before completing this quest.",
  "rate-limit": "Too many attempts right now. Wait a minute and try again.",
  ratelimit: "Too many attempts right now. Wait a minute and try again.",
  unavailable: "Community sign-up is paused for a moment. Try again soon or email info@coloradostartups.org.",
  forbidden: "This request could not be verified from the current page. Reload and try again.",
  network: "Could not reach the server. Check your connection and try again.",
};

const JOIN_BANNER_MESSAGES: Record<string, string> = {
  ok: "Profile saved! If you checked Join the Slack, your invite link is on the way to your verified email.",
  invalid: "Some answers needed a fix. Open Gameia's quest to try again.",
  verification: "We could not confirm the form came from a person. Open Gameia's quest and try again.",
  ratelimit: "Too many tries right now. Wait a minute and try again.",
  unavailable: "Community sign-up is paused for a moment. Try again later or email info@coloradostartups.org.",
};

const US_STATE_CODES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN",
  "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV",
  "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN",
  "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
]);

const CO_REGION_IDS = new Set([
  "photon-mountain",
  "space-peak",
  "fusion-canyon",
  "genome-basin",
  "aero-plateau",
  "therma-caldera",
  "helios-mesa",
  "elsewhere-co",
]);

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type FormControl = HTMLInputElement | HTMLSelectElement;

function asControl(node: unknown): FormControl | null {
  return node instanceof HTMLInputElement || node instanceof HTMLSelectElement ? node : null;
}

function asInput(node: unknown): HTMLInputElement | null {
  return node instanceof HTMLInputElement ? node : null;
}

function asSelect(node: unknown): HTMLSelectElement | null {
  return node instanceof HTMLSelectElement ? node : null;
}

function asHtmlEl(node: unknown): HTMLElement | null {
  return node instanceof HTMLElement ? node : null;
}

function getFieldErrorEl(form: HTMLFormElement, field: FormControl): HTMLElement | null {
  const id = field.dataset.error;
  if (!id) return null;
  return form.ownerDocument.getElementById(id);
}

function setFieldError(form: HTMLFormElement, field: FormControl, message: string | null): void {
  const errEl = getFieldErrorEl(form, field);
  const errId = errEl?.id ?? "";
  const existing = (field.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((token) => token && token !== errId);

  if (message) {
    field.setAttribute("aria-invalid", "true");
    if (errEl) {
      errEl.textContent = message;
      errEl.hidden = false;
      existing.push(errId);
    }
  } else {
    field.removeAttribute("aria-invalid");
    if (errEl) {
      errEl.textContent = "";
      errEl.hidden = true;
    }
  }

  if (existing.length > 0) field.setAttribute("aria-describedby", existing.join(" "));
  else field.removeAttribute("aria-describedby");
}

function fieldMessage(form: HTMLFormElement, field: FormControl): string | null {
  if (field.disabled) return null;
  const val = field.value.trim();

  if (field instanceof HTMLInputElement && field.type === "checkbox") {
    if (field.required && !field.checked) {
      return "Please check this box to continue.";
    }
    return null;
  }

  if (field.required && !val) {
    switch (field.name) {
      case "first_name":
        return "Enter your first name.";
      case "last_name":
        return "Enter your last name.";
      case "email":
        return "Enter your email address.";
      case "place_type":
        return "Choose where you are based.";
      case "colorado_region":
        return "Choose your Colorado region.";
      case "us_state":
        return "Choose your US state.";
      case "country":
        return "Enter your country or city.";
      case "role":
        return "Choose what best describes you.";
      case "linkedin_url":
        return "Enter your LinkedIn profile link to join the Slack.";
      default:
        return "This field is required.";
    }
  }

  if (!val) return null;

  if (field.name === "email" && !SIMPLE_EMAIL_RE.test(val)) {
    return "Enter an email address like you@example.com.";
  }

  if (field.name === "linkedin_url" && !normalizeLinkedInUrl(val)) {
    const slackBox = asInput(form.querySelector("[data-join-slack]"));
    if (val.length > COMMUNITY_URL_MAX - 8) {
      return `LinkedIn link must be ${COMMUNITY_URL_MAX} characters or fewer (including https://).`;
    }
    return slackBox?.checked
      ? "Enter a valid linkedin.com profile link to join the Slack."
      : "Enter a valid linkedin.com profile link or leave this blank.";
  }

  if (field.name === "website_url" && !normalizeWebsiteUrl(val)) {
    if (val.length > COMMUNITY_URL_MAX - 8) {
      return `Website URL must be ${COMMUNITY_URL_MAX} characters or fewer (including https://).`;
    }
    return "Enter a valid website like https://example.com or leave this blank.";
  }

  return null;
}

export function initCommunityJoinForm(root: ParentNode = document): () => void {
  const cleanups: Array<() => void> = [];

  // Show status banner when returning from a no-JS 303 redirect on /.
  const params = new URLSearchParams(window.location.search);
  const joinOk = params.get("join");
  const joinErr = params.get("join_error");
  const banner = asHtmlEl(root.querySelector("[data-hero-join-status]"));
  if (banner) {
    if (joinOk === "ok") {
      banner.textContent = JOIN_BANNER_MESSAGES.ok;
      banner.dataset.state = "ok";
      banner.hidden = false;
    } else if (joinErr && JOIN_BANNER_MESSAGES[joinErr]) {
      banner.textContent = JOIN_BANNER_MESSAGES[joinErr];
      banner.dataset.state = "error";
      banner.hidden = false;
    }
  }

  // Wire hero gold button to trigger Gameia's quest dialog and return focus to it.
  for (const ctaNode of root.querySelectorAll("[data-hero-quest-open]")) {
    if (!(ctaNode instanceof HTMLAnchorElement)) continue;
    const cta = ctaNode;
    const onCtaClick = (event: MouseEvent) => {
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
      const npcTrigger = asHtmlEl(document.querySelector('[data-npc-instance="home-hero"] [data-npc-open]'));
      if (!npcTrigger) return;
      event.preventDefault();
      if (!cta.id) cta.id = "hero-quest-open";
      const dialog = document.getElementById(cta.getAttribute("aria-controls") ?? "");
      if (dialog) dialog.dataset.npcReturnFocus = cta.id;
      npcTrigger.click();
    };
    cta.addEventListener("click", onCtaClick);
    cleanups.push(() => cta.removeEventListener("click", onCtaClick));
  }

  let joinHashRaf = 0;
  const openFromJoinHash = () => {
    if (window.location.hash !== "#join") return;
    const npc = asHtmlEl(document.querySelector('[data-npc-instance="home-hero"]'));
    const npcTrigger = asHtmlEl(npc?.querySelector("[data-npc-open]"));
    const dialogNode = document.getElementById("npc-quest-dialog-home-hero");
    const dialog =
      dialogNode instanceof HTMLElement && dialogNode.tagName === "DIALOG"
        ? (dialogNode as HTMLDialogElement)
        : null;
    if (!npc || !npcTrigger) return;

    const clearHash = () => {
      try {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch {
        // Ignore history restrictions.
      }
    };

    const openDirect = () => {
      if (dialog) {
        if (dialog.dataset.npcFallbackBound !== "true") {
          dialog.dataset.npcFallbackBound = "true";
          const closeFallback = () => {
            if (typeof dialog.close === "function" && dialog.open) {
              dialog.close();
            } else {
              dialog.removeAttribute("open");
            }
            dialog.hidden = true;
            const id = dialog.dataset.npcReturnFocus;
            delete dialog.dataset.npcReturnFocus;
            if (id) asHtmlEl(document.getElementById(id))?.focus();
          };
          dialog.addEventListener("click", (clickEvent) => {
            if (npc.dataset.npcInit === "true") return;
            const target = clickEvent.target instanceof Element ? clickEvent.target : null;
            if (clickEvent.target === dialog || target?.closest("[data-npc-close]")) {
              closeFallback();
            }
          });
          dialog.addEventListener("cancel", (cancelEvent) => {
            if (npc.dataset.npcInit === "true") return;
            cancelEvent.preventDefault();
            closeFallback();
          });
        }
        dialog.hidden = false;
        if (typeof dialog.showModal === "function") {
          if (!dialog.open) dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
      clearHash();
    };

    if (joinHashRaf) {
      window.cancelAnimationFrame(joinHashRaf);
      joinHashRaf = 0;
    }

    let attempts = 0;
    const tryOpen = () => {
      joinHashRaf = 0;
      if (npc.dataset.npcInit === "true") {
        if (!dialog?.open) npcTrigger.click();
        clearHash();
        return;
      }
      attempts += 1;
      if (attempts >= 10) {
        openDirect();
        return;
      }
      if (typeof window.requestAnimationFrame === "function") {
        joinHashRaf = window.requestAnimationFrame(tryOpen);
      } else {
        openDirect();
      }
    };

    tryOpen();
  };

  openFromJoinHash();
  window.addEventListener("hashchange", openFromJoinHash);
  cleanups.push(() => {
    window.removeEventListener("hashchange", openFromJoinHash);
    if (joinHashRaf) {
      window.cancelAnimationFrame(joinHashRaf);
      joinHashRaf = 0;
    }
  });

  for (const formNode of root.querySelectorAll("[data-community-join-form]")) {
    if (!(formNode instanceof HTMLFormElement)) continue;
    const form = formNode;
    if (form.dataset.joinInit === "true") continue;
    form.dataset.joinInit = "true";

    const container = form.closest("[data-community-join]");
    const guestGate = asHtmlEl(container?.querySelector("[data-join-guest-gate]"));
    const unverifiedGate = asHtmlEl(container?.querySelector("[data-join-unverified-gate]"));
    const verifiedBanner = asHtmlEl(form.querySelector("[data-join-verified-banner]"));
    const summary = asHtmlEl(form.querySelector("[data-join-error-summary]"));
    const submitBtnNode = form.querySelector("[data-join-submit]");
    const submitBtn = submitBtnNode instanceof HTMLButtonElement ? submitBtnNode : null;
    const successPanel = asHtmlEl(container?.querySelector("[data-join-success]"));
    const placeSelect = asSelect(form.querySelector("[data-place-type]"));
    const coWrap = asHtmlEl(form.querySelector("[data-place-wrap='colorado']"));
    const usWrap = asHtmlEl(form.querySelector("[data-place-wrap='us_state']"));
    const intlWrap = asHtmlEl(form.querySelector("[data-place-wrap='international']"));
    const coField = asSelect(form.querySelector("[data-place-co]"));
    const usField = asSelect(form.querySelector("[data-place-us]"));
    const intlField = asInput(form.querySelector("[data-place-intl]"));
    const slackBox = asInput(form.querySelector("[data-join-slack]"));
    const linkedinField = asInput(form.querySelector("[data-linkedin-field]"));
    const linkedinReqMark = asHtmlEl(form.querySelector("[data-linkedin-required-mark]"));

    const touched = new WeakSet<object>();
    let submitting = false;
    let verifiedMemberEmail = "";

    const showSummary = (text: string | null) => {
      if (!summary) return;
      if (text) {
        summary.textContent = text;
        summary.hidden = false;
      } else {
        summary.textContent = "";
        summary.hidden = true;
      }
    };

    const syncPlaceFields = () => {
      const value = placeSelect?.value ?? "";
      const groups: Array<[HTMLElement | null, FormControl | null, boolean]> = [
        [coWrap, coField, value === "colorado"],
        [usWrap, usField, value === "us_state"],
        [intlWrap, intlField, value === "international"],
      ];
      for (const [wrap, field, active] of groups) {
        if (wrap) wrap.hidden = !active;
        if (field) {
          field.disabled = !active;
          field.required = active;
          if (!active) setFieldError(form, field, null);
        }
      }
    };

    const syncSlackRequirement = () => {
      const needLinkedIn = Boolean(slackBox?.checked);
      if (linkedinField) {
        linkedinField.required = needLinkedIn;
        if (!needLinkedIn && linkedinField.value.trim() === "") {
          setFieldError(form, linkedinField, null);
        }
      }
      if (linkedinReqMark) {
        linkedinReqMark.hidden = !needLinkedIn;
      }
    };

    syncPlaceFields();
    syncSlackRequirement();

    // Hydrate auth gate strictly when cs_logged_in=1 is set (0 Worker calls for guests).
    if (guestGate && unverifiedGate && hasLoggedInCookie()) {
      void (async () => {
        try {
          const meRes = await fetch("/api/auth/me", {
            credentials: "same-origin",
            headers: { Accept: "application/json" },
          });
          if (meRes.status === 401) {
            clearLoggedInCookie();
            return;
          }
          if (!meRes.ok) return;
          const meData = (await meRes.json()) as {
            member?: {
              email?: string;
              email_verified?: boolean;
              display_name?: string | null;
              company?: string | null;
              website_url?: string | null;
              linkedin_url?: string | null;
              role?: string | null;
              region?: string | null;
            };
          };
          const member = meData?.member;
          if (!member || member.email_verified !== true) {
            guestGate.hidden = true;
            unverifiedGate.hidden = false;
            form.hidden = true;
            return;
          }

          guestGate.hidden = true;
          unverifiedGate.hidden = true;
          form.hidden = false;

          verifiedMemberEmail = typeof member.email === "string" ? member.email.trim() : "";
          const emailInput = asInput(form.elements.namedItem("email"));
          if (emailInput && verifiedMemberEmail) {
            emailInput.value = verifiedMemberEmail;
            emailInput.readOnly = true;
          }
          if (verifiedBanner && verifiedMemberEmail) {
            verifiedBanner.textContent = `Signed in as ${verifiedMemberEmail} (verified community account).`;
          }

          if (typeof member.display_name === "string" && member.display_name.trim()) {
            const parts = member.display_name.trim().split(/\s+/);
            const firstInput = asInput(form.elements.namedItem("first_name"));
            const lastInput = asInput(form.elements.namedItem("last_name"));
            if (firstInput && !firstInput.value) firstInput.value = parts[0] ?? "";
            if (lastInput && !lastInput.value && parts.length > 1) lastInput.value = parts.slice(1).join(" ");
          }
          const companyInput = asInput(form.elements.namedItem("company"));
          if (companyInput && !companyInput.value && member.company) companyInput.value = member.company;
          const webInput = asInput(form.elements.namedItem("website_url"));
          if (webInput && !webInput.value && member.website_url) webInput.value = member.website_url;
          if (linkedinField && !linkedinField.value && member.linkedin_url) {
            linkedinField.value = member.linkedin_url;
          }
          const roleSelect = asSelect(form.elements.namedItem("role"));
          if (
            roleSelect &&
            !roleSelect.value &&
            member.role &&
            [...roleSelect.options].some((opt) => opt.value === member.role)
          ) {
            roleSelect.value = member.role;
          }
          if (placeSelect && !placeSelect.value && member.region) {
            if (CO_REGION_IDS.has(member.region)) {
              placeSelect.value = "colorado";
              syncPlaceFields();
              if (coField) coField.value = member.region;
            } else if (member.region.startsWith("us:")) {
              const code = member.region.slice(3).toUpperCase();
              if (US_STATE_CODES.has(code)) {
                placeSelect.value = "us_state";
                syncPlaceFields();
                if (usField) usField.value = code;
              }
            } else if (member.region.startsWith("intl:")) {
              const country = member.region.slice(5).trim();
              if (country) {
                placeSelect.value = "international";
                syncPlaceFields();
                if (intlField) intlField.value = country;
              }
            }
          }

          try {
            const prefsRes = await fetch("/api/account/preferences", {
              credentials: "same-origin",
              headers: { Accept: "application/json" },
            });
            if (prefsRes.ok) {
              const prefsData = (await prefsRes.json()) as { preferences?: { newsletter_opt_in?: boolean } };
              const nlBox = asInput(form.elements.namedItem("newsletter_opt_in"));
              if (nlBox && prefsData?.preferences?.newsletter_opt_in === true) {
                nlBox.checked = true;
              }
            }
          } catch {
            // Keep checkbox usable if preferences read fails.
          }
        } catch {
          // Leave guest gate visible on transient network failure.
        }
      })();
    }

    const controls: FormControl[] = [];
    for (const node of form.querySelectorAll(
      "input:not([type='hidden']):not([name='website_hp']), select",
    )) {
      const ctrl = asControl(node);
      if (ctrl) controls.push(ctrl);
    }

    const onPlaceChange = () => {
      syncPlaceFields();
      if (placeSelect && touched.has(placeSelect)) {
        setFieldError(form, placeSelect, fieldMessage(form, placeSelect));
      }
    };

    const onSlackChange = () => {
      syncSlackRequirement();
      if (linkedinField && (touched.has(linkedinField) || slackBox?.checked)) {
        setFieldError(form, linkedinField, fieldMessage(form, linkedinField));
      }
    };

    const validateAll = (): FormControl | null => {
      let firstInvalid: FormControl | null = null;
      for (const control of controls) {
        touched.add(control);
        const msg = fieldMessage(form, control);
        setFieldError(form, control, msg);
        if (msg && !firstInvalid) firstInvalid = control;
      }
      return firstInvalid;
    };

    const onControlBlur = (event: Event) => {
      const target = asControl(event.target);
      if (!target || !touched.has(target)) return;
      setFieldError(form, target, fieldMessage(form, target));
    };

    const onControlInput = (event: Event) => {
      const target = asControl(event.target);
      if (!target) return;
      touched.add(target);
      if (target.getAttribute("aria-invalid") === "true") {
        setFieldError(form, target, fieldMessage(form, target));
      }
    };

    // Capture phase runs BEFORE FormTurnstile so invalid forms never stall on CAPTCHA.
    const onSubmitValidate = (event: SubmitEvent) => {
      if (submitting) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      showSummary(null);
      const firstInvalid = validateAll();
      if (firstInvalid) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showSummary("Please fix the highlighted fields before joining.");
        firstInvalid.focus();
      }
    };

    // Bubble phase on document runs strictly AFTER FormTurnstile's bubble listener on form.
    const onSubmitSend = async (event: SubmitEvent) => {
      if (event.target !== form || event.defaultPrevented) return;
      event.preventDefault();

      submitting = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute("aria-busy", "true");
        submitBtn.dataset.label = submitBtn.textContent ?? "Accept Quest & Join";
        submitBtn.textContent = "Joining...";
      }

      const fd = new FormData(form);
      const raw = (name: string) => {
        const v = fd.get(name);
        return typeof v === "string" ? v.trim() : "";
      };

      const turnstileToken = raw("cf-turnstile-response");
      const guestQuests = readGuestQuests();
      const payload: Record<string, unknown> = {
        email: verifiedMemberEmail || raw("email") || undefined,
        first_name: raw("first_name"),
        last_name: raw("last_name") || undefined,
        company: raw("company") || undefined,
        website_url: raw("website_url") || undefined,
        linkedin_url: raw("linkedin_url") || undefined,
        place_type: raw("place_type") || undefined,
        colorado_region: raw("colorado_region") || undefined,
        us_state: raw("us_state") || undefined,
        country: raw("country") || undefined,
        role: raw("role") || undefined,
        source_channel: raw("source_channel") || "hero_quest",
        newsletter_opt_in: fd.has("newsletter_opt_in"),
        join_slack: Boolean(slackBox?.checked),
        consent_code_of_conduct: fd.has("consent_code_of_conduct"),
        consent_terms: fd.has("consent_terms"),
        consent_privacy: fd.has("consent_privacy"),
        completed_quests: guestQuests.length > 0 ? guestQuests : undefined,
        website_hp: raw("website_hp") || undefined,
        turnstileToken: turnstileToken || undefined,
      };

      try {
        const res = await fetch(form.getAttribute("action") ?? "/api/community/join", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          let questNote: string | null = null;
          if (guestQuests.length > 0) {
            const bindEmail = verifiedMemberEmail || raw("email");
            const boundOk = bindEmail ? await bindGuestQuestsToEmail(bindEmail, guestQuests) : true;
            if (!boundOk) {
              questNote =
                "Browser storage could not save your earlier quest completions for returning-account sign-in. You can mark them anytime in /account/#quests.";
            }
          }
          form.hidden = true;
          if (successPanel) {
            let noteEl = asHtmlEl(successPanel.querySelector("[data-join-quest-note]"));
            if (questNote) {
              if (!noteEl) {
                noteEl = form.ownerDocument.createElement("p");
                noteEl.className = "meta";
                noteEl.dataset.joinQuestNote = "";
                noteEl.setAttribute("role", "status");
                successPanel.appendChild(noteEl);
              }
              noteEl.textContent = questNote;
            } else if (noteEl) {
              noteEl.remove();
            }
            successPanel.hidden = false;
            successPanel.focus();
          }
          track("join_submit", { where: "home", ok: true });
          return;
        }

        let errCode = "unavailable";
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) errCode = data.error;
        } catch {
          // keep default code
        }
        showSummary(ERROR_MESSAGES[errCode] ?? ERROR_MESSAGES.unavailable);
        summary?.focus();
        resetFormTurnstile(form);
        track("join_submit", { where: "home", ok: false });
      } catch {
        showSummary(ERROR_MESSAGES.network);
        summary?.focus();
        resetFormTurnstile(form);
        track("join_submit", { where: "home", ok: false });
      } finally {
        submitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.removeAttribute("aria-busy");
          submitBtn.textContent = submitBtn.dataset.label ?? "Accept Quest & Join";
        }
      }
    };

    placeSelect?.addEventListener("change", onPlaceChange);
    slackBox?.addEventListener("change", onSlackChange);
    form.addEventListener("focusout", onControlBlur);
    form.addEventListener("input", onControlInput);
    form.addEventListener("change", onControlInput);
    form.addEventListener("submit", onSubmitValidate, true);
    document.addEventListener("submit", onSubmitSend);

    cleanups.push(() => {
      placeSelect?.removeEventListener("change", onPlaceChange);
      slackBox?.removeEventListener("change", onSlackChange);
      form.removeEventListener("focusout", onControlBlur);
      form.removeEventListener("input", onControlInput);
      form.removeEventListener("change", onControlInput);
      form.removeEventListener("submit", onSubmitValidate, true);
      document.removeEventListener("submit", onSubmitSend);
      delete form.dataset.joinInit;
    });
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}

export function autoInitCommunityJoinForm(): void {
  if (typeof document === "undefined") return;
  initCommunityJoinForm(document);
}
