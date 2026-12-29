// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderLinkedProvidersUi, type LinkedProviderItem } from "../../../src/components/account/oauth-linked";

function mountSettingsOAuthDom(): HTMLElement {
  document.body.innerHTML = `<div id="root">
    <div data-oauth-settings-card>
      <div data-oauth-linked-list></div>
      <a
        class="acct-oauth-link-btn acct-oauth-primary-btn"
        href="/api/auth/oauth/huggingface/start?intent=link"
        data-oauth-provider="huggingface"
        data-oauth-connected="false"
        aria-label="Link Hugging Face"
      >
        <span class="hall-badge acct-oauth-state-badge" data-oauth-state-badge>Link</span>
      </a>
      <a
        class="acct-oauth-link-btn acct-oauth-primary-btn"
        href="/api/auth/oauth/github/start?intent=link"
        data-oauth-provider="github"
        data-oauth-connected="false"
        aria-label="Link GitHub"
      >
        <span class="hall-badge acct-oauth-state-badge" data-oauth-state-badge>Link</span>
      </a>
      <a
        class="acct-oauth-link-btn acct-oauth-primary-btn"
        href="/api/auth/oauth/gitlab/start?intent=link"
        data-oauth-provider="gitlab"
        data-oauth-connected="false"
        aria-label="Link GitLab"
      >
        <span class="hall-badge acct-oauth-state-badge" data-oauth-state-badge>Link</span>
      </a>
      <a
        class="acct-oauth-link-btn acct-oauth-pill"
        href="/api/auth/oauth/google/start?intent=link"
        data-oauth-provider="google"
        data-oauth-connected="false"
        aria-label="Link Google"
      >
        <span class="hall-badge hall-badge--pine acct-oauth-pill-badge" data-oauth-state-badge hidden>Connected</span>
      </a>
      <a
        class="acct-oauth-link-btn acct-oauth-pill"
        href="/api/auth/oauth/slack/start?intent=link"
        data-oauth-provider="slack"
        data-oauth-connected="false"
        aria-label="Link Slack"
      >
        <span class="hall-badge hall-badge--pine acct-oauth-pill-badge" data-oauth-state-badge hidden>Connected</span>
      </a>
      <a
        class="acct-oauth-link-btn acct-oauth-pill"
        href="/api/auth/oauth/apple/start?intent=link"
        data-oauth-provider="apple"
        data-oauth-connected="false"
        aria-label="Link Apple"
      >
        <span class="hall-badge hall-badge--pine acct-oauth-pill-badge" data-oauth-state-badge hidden>Connected</span>
      </a>
    </div>
  </div>`;
  return document.getElementById("root")!;
}

const sampleProviders: LinkedProviderItem[] = [
  {
    id: "id-gh",
    provider: "github",
    username: "sample-member",
    email: "member@example.org",
    email_verified: true,
    ai_client_id: "zed",
    created_at: "2026-12-26T00:00:00Z",
    last_used_at: null,
  },
  {
    id: "id-hf",
    provider: "huggingface",
    username: "sample-member",
    email: "member@example.org",
    email_verified: true,
    ai_client_id: null,
    created_at: "2026-12-27T00:00:00Z",
    last_used_at: null,
  },
  {
    id: "id-google",
    provider: "google",
    username: null,
    email: "member@example.org",
    email_verified: true,
    ai_client_id: null,
    created_at: "2026-12-28T00:00:00Z",
    last_used_at: null,
  },
  {
    id: "id-slack",
    provider: "slack",
    username: null,
    email: "member@example.org",
    email_verified: true,
    ai_client_id: null,
    created_at: "2026-12-28T00:00:00Z",
    last_used_at: null,
  },
];

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("renderLinkedProvidersUi", () => {
  it("renders empty state and resets all link buttons to disconnected", () => {
    const root = mountSettingsOAuthDom();
    const onDisconnect = vi.fn();

    renderLinkedProvidersUi(root, [], {
      formatDate: (iso) => String(iso ?? ""),
      onDisconnect,
    });

    expect(root.querySelector("[data-oauth-linked-list]")?.textContent).toBe(
      "No connected sign-in providers yet.",
    );
    for (const anchor of root.querySelectorAll<HTMLAnchorElement>("a[data-oauth-provider]")) {
      expect(anchor.dataset.oauthConnected).toBe("false");
    }
    expect(root.querySelector('[data-oauth-provider="github"] [data-oauth-state-badge]')?.textContent).toBe("Link");
    expect(
      root.querySelector<HTMLElement>('[data-oauth-provider="google"] [data-oauth-state-badge]')?.hidden,
    ).toBe(true);
  });

  it("renders official logo images, badges, clean metadata, and disconnect callbacks", () => {
    const root = mountSettingsOAuthDom();
    const onDisconnect = vi.fn();

    renderLinkedProvidersUi(root, sampleProviders, {
      formatDate: (iso) => (iso ?? "").slice(0, 10),
      onDisconnect,
    });

    const items = [...root.querySelectorAll<HTMLLIElement>(".acct-oauth-linked-item")];
    expect(items).toHaveLength(4);

    const imgSrcs = items.map((li) => li.querySelector("img")?.getAttribute("src"));
    expect(imgSrcs).toEqual([
      "/art/providers/github.svg",
      "/art/providers/huggingface.svg",
      "/art/providers/google.svg",
      "/art/providers/slack.svg",
    ]);
    for (const li of items) {
      expect(li.querySelector("img")?.getAttribute("alt")).toBe("");
    }

    expect(items[0]?.textContent).toContain("Connected");
    expect(items[0]?.textContent).not.toContain("MCP:");
    expect(items[0]?.textContent).not.toContain("zed");
    const ghMeta = items[0]?.querySelector(".meta")?.textContent ?? "";
    expect(ghMeta).toBe("@sample-member · member@example.org · Added 2026-12-26");
    expect(ghMeta.startsWith(" · ")).toBe(false);

    const disconnectBtn = items[0]?.querySelector<HTMLButtonElement>("button");
    expect(disconnectBtn?.textContent).toBe("Disconnect");
    disconnectBtn?.click();
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(onDisconnect).toHaveBeenCalledWith(sampleProviders[0], disconnectBtn);
  });

  it("marks already-connected primary cards and standard pills cleanly", () => {
    const root = mountSettingsOAuthDom();

    renderLinkedProvidersUi(root, sampleProviders, {
      formatDate: (iso) => (iso ?? "").slice(0, 10),
      onDisconnect: vi.fn(),
    });

    const ghCard = root.querySelector<HTMLAnchorElement>('[data-oauth-provider="github"]')!;
    expect(ghCard.dataset.oauthConnected).toBe("true");
    expect(ghCard.getAttribute("aria-label")).toBe("Link another GitHub account (already connected)");
    expect(ghCard.querySelector("[data-oauth-state-badge]")?.textContent).toBe("Connected");
    expect(ghCard.querySelector("[data-oauth-state-badge]")?.className).toContain("hall-badge--pine");

    const glCard = root.querySelector<HTMLAnchorElement>('[data-oauth-provider="gitlab"]')!;
    expect(glCard.dataset.oauthConnected).toBe("false");
    expect(glCard.getAttribute("aria-label")).toBe("Link GitLab");
    expect(glCard.querySelector("[data-oauth-state-badge]")?.textContent).toBe("Link");

    const slackPill = root.querySelector<HTMLAnchorElement>('[data-oauth-provider="slack"]')!;
    expect(slackPill.dataset.oauthConnected).toBe("true");
    expect(slackPill.getAttribute("aria-label")).toBe("Link another Slack account (already connected)");
    expect(slackPill.querySelector<HTMLElement>("[data-oauth-state-badge]")?.hidden).toBe(false);

    const applePill = root.querySelector<HTMLAnchorElement>('[data-oauth-provider="apple"]')!;
    expect(applePill.dataset.oauthConnected).toBe("false");
    expect(applePill.getAttribute("aria-label")).toBe("Link Apple");
    expect(applePill.querySelector<HTMLElement>("[data-oauth-state-badge]")?.hidden).toBe(true);
  });

  it("omits logo img safely for an unrecognized provider string", () => {
    const root = mountSettingsOAuthDom();
    const evil: LinkedProviderItem = {
      id: "id-unknown",
      provider: "<img src=x onerror=alert(1)>",
      username: null,
      email: null,
      email_verified: false,
      ai_client_id: null,
      created_at: "2026-12-28T00:00:00Z",
      last_used_at: null,
    };

    renderLinkedProvidersUi(root, [evil], {
      formatDate: () => "Dec 28, 2026",
      onDisconnect: vi.fn(),
    });

    const item = root.querySelector(".acct-oauth-linked-item")!;
    expect(item.querySelector("img")).toBeNull();
    expect(item.querySelector("strong")?.textContent).toBe("<img src=x onerror=alert(1)>");
  });
});
