// Client controller for /directory/ (opt-in Startupers Directory).
// Strictly gated on cs_logged_in=1 so anonymous visitors trigger 0 Worker calls.
// Zero raw emails are ever received or rendered. Zero zod imports.

import { hasLoggedInCookie } from "../ui/header/account-slot";

interface DirectoryBadge {
  directory_type: string;
  entity_kind: string;
  target_id: string | null;
  display_name: string;
  verified_at: string | null;
}

interface DirectoryMember {
  display_name: string;
  company: string | null;
  role: string | null;
  region: string | null;
  bio: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  joined_at: string;
  badges: DirectoryBadge[];
}

const BADGE_LABELS: Record<string, string> = {
  startuper: "Certified Startuper",
  startup: "Startup Steward",
  investor: "Investment Firm / Angel Steward",
  mentor: "Mentor Steward",
  sponsor: "Sponsor Steward",
  "economic-development": "Econ Dev / SBDC Steward",
};

function parseLabelMap(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // Fall back to raw slug display.
  }
  return {};
}

function formatRole(role: string | null, labels: Record<string, string>): string {
  if (!role) return "";
  return Object.hasOwn(labels, role) ? labels[role]! : role;
}

function asHtml(node: unknown): HTMLElement | null {
  return node instanceof HTMLElement ? node : null;
}

function asInput(node: unknown): HTMLInputElement | null {
  return node instanceof HTMLInputElement ? node : null;
}

function asSelect(node: unknown): HTMLSelectElement | null {
  return node instanceof HTMLSelectElement ? node : null;
}

function safeHref(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function formatRegion(region: string | null, labels: Record<string, string>): string {
  if (!region) return "";
  if (Object.hasOwn(labels, region)) return labels[region]!;
  if (region.startsWith("us:")) return region.slice(3);
  if (region.startsWith("intl:")) return region.slice(5);
  return region;
}

export function initStartupersDirectory(): void {
  const root = asHtml(document.querySelector("[data-directory-page]"));
  if (!root) return;
  const regionLabels = parseLabelMap(root.dataset.regionLabels);
  const roleLabels = parseLabelMap(root.dataset.roleLabels);

  const guestView = asHtml(root.querySelector("[data-dir-guest]"));
  const unverifiedView = asHtml(root.querySelector("[data-dir-unverified]"));
  const appView = asHtml(root.querySelector("[data-dir-app]"));
  const statusEl = asHtml(root.querySelector("[data-dir-status]"));
  const countEl = asHtml(root.querySelector("[data-dir-count]"));
  const gridEl = asHtml(root.querySelector("[data-dir-grid]"));
  const filtersEl = asHtml(root.querySelector("[data-dir-filters]"));
  const filterToggle = root.querySelector<HTMLButtonElement>("[data-dir-filter-toggle]");
  const clearBtn = root.querySelector<HTMLButtonElement>("[data-dir-clear]");
  const backRow = asHtml(root.querySelector("[data-dir-back]"));

  const qInput = asInput(root.querySelector("[data-dir-search]"));
  const regionSelect = asSelect(root.querySelector("[data-dir-region]"));
  const roleSelect = asSelect(root.querySelector("[data-dir-role]"));
  const badgeSelect = asSelect(root.querySelector("[data-dir-badge]"));

  if (!hasLoggedInCookie()) {
    return;
  }

  let allMembers: DirectoryMember[] = [];

  const renderCards = (members: DirectoryMember[]) => {
    if (!gridEl) return;
    if (countEl) {
      countEl.textContent = `${members.length} ${members.length === 1 ? "member" : "members"} shown`;
    }
    if (backRow) {
      backRow.hidden = members.length <= 4;
    }
    if (members.length === 0) {
      const p = document.createElement("p");
      p.className = "meta";
      p.textContent = "No opted-in members match those filters yet.";
      gridEl.replaceChildren(p);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const m of members) {
      const card = document.createElement("article");
      card.className = "panel dir-card";

      const title = document.createElement("h3");
      title.textContent = m.display_name;
      card.appendChild(title);

      const metaParts: string[] = [];
      if (m.role) metaParts.push(formatRole(m.role, roleLabels));
      if (m.company) metaParts.push(m.company);
      if (m.region) metaParts.push(formatRegion(m.region, regionLabels));
      if (metaParts.length > 0) {
        const meta = document.createElement("p");
        meta.className = "meta";
        meta.textContent = metaParts.join(" · ");
        card.appendChild(meta);
      }

      if (m.bio) {
        const bio = document.createElement("p");
        bio.textContent = m.bio;
        card.appendChild(bio);
      }

      if (m.badges.length > 0) {
        const badgeRow = document.createElement("div");
        badgeRow.className = "dir-badges";
        for (const b of m.badges) {
          const span = document.createElement("span");
          span.className = "hall-badge hall-badge--pine";
          span.textContent = BADGE_LABELS[b.directory_type] ?? b.directory_type;
          if (b.directory_type !== "startuper" && b.display_name) {
            span.title = b.display_name;
          }
          badgeRow.appendChild(span);
        }
        card.appendChild(badgeRow);
      }

      const webHref = safeHref(m.website_url);
      const liHref = safeHref(m.linkedin_url);
      if (webHref || liHref) {
        const links = document.createElement("p");
        links.className = "dir-links";
        if (webHref) {
          const a = document.createElement("a");
          a.href = webHref;
          a.rel = "noopener noreferrer";
          a.textContent = "Website";
          links.appendChild(a);
        }
        if (liHref) {
          const a = document.createElement("a");
          a.href = liHref;
          a.rel = "noopener noreferrer";
          a.textContent = "LinkedIn";
          links.appendChild(a);
        }
        card.appendChild(links);
      }

      frag.appendChild(card);
    }
    gridEl.replaceChildren(frag);
  };

  const normalizeRoleSlug = (role: string | null | undefined): string => {
    const lowered = (role ?? "").trim().toLowerCase();
    return lowered === "investor-interested" || lowered === "investor" ? "investor-active" : lowered;
  };

  const applyFilters = () => {
    const q = (qInput?.value ?? "").trim().toLowerCase();
    const region = regionSelect?.value ?? "all";
    const role = roleSelect?.value === "all" || !roleSelect?.value ? "all" : normalizeRoleSlug(roleSelect.value);
    const badge = badgeSelect?.value ?? "all";

    const activeDropdowns =
      (region !== "all" ? 1 : 0) + (role !== "all" ? 1 : 0) + (badge !== "all" ? 1 : 0);
    if (filterToggle) {
      filterToggle.textContent = activeDropdowns > 0 ? `Filters (${activeDropdowns})` : "Filters";
    }
    if (clearBtn) {
      clearBtn.hidden = !(q.length > 0 || activeDropdowns > 0);
    }

    const filtered = allMembers.filter((m) => {
      if (region !== "all" && m.region !== region) return false;
      if (role !== "all" && normalizeRoleSlug(m.role) !== role) return false;
      if (badge !== "all" && !m.badges.some((b) => b.directory_type === badge)) return false;
      if (q) {
        const hay = [
          m.display_name,
          m.company ?? "",
          m.role ?? "",
          formatRole(m.role, roleLabels),
          m.bio ?? "",
          ...m.badges.map((b) => `${b.directory_type} ${b.display_name}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    renderCards(filtered);
  };

  qInput?.addEventListener("input", applyFilters);
  regionSelect?.addEventListener("change", applyFilters);
  roleSelect?.addEventListener("change", applyFilters);
  badgeSelect?.addEventListener("change", applyFilters);

  filterToggle?.addEventListener("click", () => {
    const open = filterToggle.getAttribute("aria-expanded") !== "true";
    filterToggle.setAttribute("aria-expanded", String(open));
    if (filtersEl) {
      if (open) filtersEl.dataset.filtersOpen = "true";
      else delete filtersEl.dataset.filtersOpen;
    }
  });

  clearBtn?.addEventListener("click", () => {
    if (qInput) qInput.value = "";
    if (regionSelect) regionSelect.value = "all";
    if (roleSelect) roleSelect.value = "all";
    if (badgeSelect) badgeSelect.value = "all";
    applyFilters();
    (qInput ?? countEl)?.focus();
  });

  void fetch("/api/directory", { credentials: "same-origin", headers: { Accept: "application/json" } })
    .then(async (res) => {
      if (res.status === 401) {
        return;
      }
      if (res.status === 403) {
        if (guestView) guestView.hidden = true;
        if (unverifiedView) unverifiedView.hidden = false;
        return;
      }
      if (!res.ok) {
        if (statusEl) {
          statusEl.hidden = false;
          statusEl.textContent = "Directory is temporarily unavailable. Try again shortly.";
        }
        return;
      }
      const data = (await res.json()) as { members?: DirectoryMember[] };
      allMembers = Array.isArray(data.members) ? data.members : [];
      if (guestView) guestView.hidden = true;
      if (appView) appView.hidden = false;
      applyFilters();
    })
    .catch(() => {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = "Could not load the directory right now.";
      }
    });
}
