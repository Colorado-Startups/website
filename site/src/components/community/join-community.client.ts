// Client controller for the Homepage Hero "Join Colorado Startups Community"
// quest form (Board #13 Card C2). Zero zod or three imports so up-front JS
// stays well under the 75 KB gz budget.
//
// Submit event ordering with Turnstile (components/forms/turnstile.ts):
// 1. Capture-phase submit listener on <form> validates fields first so invalid
//    submits never stall waiting for a Turnstile token.
// 2. FormTurnstile's bubble-phase listener on <form> holds valid submits until
//    cf-turnstile-response arrives, then re-dispatches submit.
// 3. Bubble-phase submit listener on document intercepts the verified submit,
//    sends JSON via fetch("/api/community/join"), and toggles the success panel
//    with the 1-click magic sign-in / password setup button.

import { track } from "../../lib/track";
import { resetFormTurnstile } from "../forms/turnstile";

const ERROR_MESSAGES: Record<string, string> = {
  invalid: "Please check the highlighted fields and try again.",
  verification: "We could not confirm this form came from a person. Complete the check and try again.",
  "rate-limit": "Too many attempts right now. Wait a minute and try again.",
  ratelimit: "Too many attempts right now. Wait a minute and try again.",
  unavailable: "Community sign-up is paused for a moment. Try again soon or email info@coloradostartups.org.",
  forbidden: "This request could not be verified from the current page. Reload and try again.",
  network: "Could not reach the server. Check your connection and try again.",
};

const JOIN_BANNER_MESSAGES: Record<string, string> = {
  ok: "Welcome to Colorado Startups! Check your inbox if you requested a Slack invite or sign-in link.",
  invalid: "Some answers needed a fix. Open Gameia's quest to try again.",
  verification: "We could not confirm the form came from a person. Open Gameia's quest and try again.",
  ratelimit: "Too many tries right now. Wait a minute and try again.",
  unavailable: "Community sign-up is paused for a moment. Try again later or email info@coloradostartups.org.",
};

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

function isValidLinkedIn(raw: string): boolean {
  const cleaned = raw.replace(/[\r\n]+/g, " ").trim();
  if (!cleaned || cleaned.length > 300) return false;
  const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    const hostOk = host === "linkedin.com" || host.endsWith(".linkedin.com");
    return hostOk && parsed.pathname.length > 1;
  } catch {
    return false;
  }
}

function isValidWebsite(raw: string): boolean {
  const cleaned = raw.replace(/[\r\n]+/g, " ").trim();
  if (!cleaned || cleaned.length > 300) return false;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (parsed.username || parsed.password) return false;
    return HOSTNAME_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

function getFieldErrorEl(
  form: HTMLFormElement,
  field: HTMLInputElement | HTMLSelectElement,
): HTMLElement | null {
  const id = field.dataset.error;
  if (!id) return null;
  return form.ownerDocument.getElementById(id);
}

function setFieldError(
  form: HTMLFormElement,
  field: HTMLInputElement | HTMLSelectElement,
  message: string | null,
): void {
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

function fieldMessage(
  form: HTMLFormElement,
  field: HTMLInputElement | HTMLSelectElement,
): string | null {
  if (field.disabled) return null;
  const val = field.name === "password" ? field.value : field.value.trim();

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

  if (field.name === "linkedin_url" && !isValidLinkedIn(val)) {
    const slackBox = form.querySelector<HTMLInputElement>("[data-join-slack]");
    return slackBox?.checked
      ? "Enter a valid linkedin.com profile link to join the Slack."
      : "Enter a valid linkedin.com profile link or leave this blank.";
  }

  if (field.name === "website_url" && !isValidWebsite(val)) {
    return "Enter a valid website like https://example.com or leave this blank.";
  }

  if (field.name === "password" && val.length > 0 && val.length < 10) {
    return "Use at least 10 characters, or leave blank for a 1-click email link.";
  }

  return null;
}

export function initCommunityJoinForm(root: ParentNode = document): () => void {
  const cleanups: Array<() => void> = [];

  // Show status banner when returning from a no-JS 303 redirect on /.
  const params = new URLSearchParams(window.location.search);
  const joinOk = params.get("join");
  const joinErr = params.get("join_error");
  const banner = root.querySelector<HTMLElement>("[data-hero-join-status]");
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

  // Wire hero gold button to trigger Gameia's quest dialog.
  for (const cta of root.querySelectorAll<HTMLAnchorElement>("[data-hero-quest-open]")) {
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
      const npcTrigger = document.querySelector<HTMLElement>('[data-npc-instance="home-hero"] [data-npc-open]');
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

  for (const form of root.querySelectorAll<HTMLFormElement>("[data-community-join-form]")) {
    if (form.dataset.joinInit === "true") continue;
    form.dataset.joinInit = "true";

    const container = form.closest<HTMLElement>("[data-community-join]");
    const summary = form.querySelector<HTMLElement>("[data-join-error-summary]");
    const submitBtn = form.querySelector<HTMLButtonElement>("[data-join-submit]");
    const successPanel = container?.querySelector<HTMLElement>("[data-join-success]") ?? null;
    const magicBtn = container?.querySelector<HTMLButtonElement>("[data-send-magic-link]") ?? null;
    const magicStatus = container?.querySelector<HTMLElement>("[data-magic-status]") ?? null;
    const placeSelect = form.querySelector<HTMLSelectElement>("[data-place-type]");
    const coWrap = form.querySelector<HTMLElement>("[data-place-wrap='colorado']");
    const usWrap = form.querySelector<HTMLElement>("[data-place-wrap='us_state']");
    const intlWrap = form.querySelector<HTMLElement>("[data-place-wrap='international']");
    const coField = form.querySelector<HTMLSelectElement>("[data-place-co]");
    const usField = form.querySelector<HTMLSelectElement>("[data-place-us]");
    const intlField = form.querySelector<HTMLInputElement>("[data-place-intl]");
    const slackBox = form.querySelector<HTMLInputElement>("[data-join-slack]");
    const linkedinField = form.querySelector<HTMLInputElement>("[data-linkedin-field]");
    const linkedinReqMark = form.querySelector<HTMLElement>("[data-linkedin-required-mark]");
    const pwToggle = form.querySelector<HTMLButtonElement>("[data-toggle-password]");
    const pwField = form.querySelector<HTMLInputElement>("[data-password-field]");

    const touched = new WeakSet<Element>();
    let submittedEmail = "";
    let submitting = false;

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
      const groups: Array<[HTMLElement | null, HTMLInputElement | HTMLSelectElement | null, boolean]> = [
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

    const controls = [
      ...form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        "input:not([type='hidden']):not([name='website_hp']), select",
      ),
    ];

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

    const onTogglePassword = () => {
      if (!pwField || !pwToggle) return;
      const show = pwField.type === "password";
      pwField.type = show ? "text" : "password";
      pwToggle.setAttribute("aria-pressed", String(show));
      pwToggle.textContent = show ? "Hide" : "Show";
      pwToggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    };

    const validateAll = (): HTMLInputElement | HTMLSelectElement | null => {
      let firstInvalid: HTMLInputElement | HTMLSelectElement | null = null;
      for (const control of controls) {
        touched.add(control);
        const msg = fieldMessage(form, control);
        setFieldError(form, control, msg);
        if (msg && !firstInvalid) firstInvalid = control;
      }
      return firstInvalid;
    };

    const onControlBlur = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
      if (!touched.has(target)) return;
      setFieldError(form, target, fieldMessage(form, target));
    };

    const onControlInput = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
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
        submitBtn.dataset.label = submitBtn.textContent ?? "Join Colorado Startups Community";
        submitBtn.textContent = "Joining...";
      }

      const fd = new FormData(form);
      const raw = (name: string) => {
        const v = fd.get(name);
        return typeof v === "string" ? v.trim() : "";
      };

      const turnstileToken = raw("cf-turnstile-response");
      const passwordRaw = fd.get("password");
      const password = typeof passwordRaw === "string" && passwordRaw.length > 0 ? passwordRaw : undefined;
      const email = raw("email");

      const payload: Record<string, unknown> = {
        email,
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
        password,
        source_channel: raw("source_channel") || "hero_quest",
        newsletter_opt_in: fd.has("newsletter_opt_in"),
        join_slack: Boolean(slackBox?.checked),
        consent_code_of_conduct: fd.has("consent_code_of_conduct"),
        consent_terms: fd.has("consent_terms"),
        consent_privacy: fd.has("consent_privacy"),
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
          submittedEmail = email;
          form.hidden = true;
          if (successPanel) {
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
          submitBtn.textContent = submitBtn.dataset.label ?? "Join Colorado Startups Community";
        }
      }
    };

    const onSendMagicLink = async () => {
      if (!submittedEmail || !magicBtn || !magicStatus) return;
      magicBtn.disabled = true;
      magicStatus.textContent = "Sending sign-in link...";
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ email: submittedEmail, mode: "magic" }),
        });
        if (res.ok || res.status === 202) {
          magicStatus.textContent =
            "If an account exists for that email, a 1-click sign-in and password setup link is on the way.";
          magicBtn.textContent = "Link sent";
        } else {
          magicStatus.textContent = "Could not send a link right now. Please try again in a minute.";
          magicBtn.disabled = false;
        }
      } catch {
        magicStatus.textContent = "Network error while sending link. Please try again.";
        magicBtn.disabled = false;
      }
    };

    placeSelect?.addEventListener("change", onPlaceChange);
    slackBox?.addEventListener("change", onSlackChange);
    pwToggle?.addEventListener("click", onTogglePassword);
    form.addEventListener("focusout", onControlBlur);
    form.addEventListener("input", onControlInput);
    form.addEventListener("change", onControlInput);
    form.addEventListener("submit", onSubmitValidate, true);
    document.addEventListener("submit", onSubmitSend);
    magicBtn?.addEventListener("click", onSendMagicLink);

    cleanups.push(() => {
      placeSelect?.removeEventListener("change", onPlaceChange);
      slackBox?.removeEventListener("change", onSlackChange);
      pwToggle?.removeEventListener("click", onTogglePassword);
      form.removeEventListener("focusout", onControlBlur);
      form.removeEventListener("input", onControlInput);
      form.removeEventListener("change", onControlInput);
      form.removeEventListener("submit", onSubmitValidate, true);
      document.removeEventListener("submit", onSubmitSend);
      magicBtn?.removeEventListener("click", onSendMagicLink);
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
