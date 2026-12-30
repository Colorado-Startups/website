// Interactive Level 0 to Level 5 Guildalf character ladder binder shared by main and region /community/ pages.

export function bindGuildLadder(doc: Document = document): void {
  for (const root of doc.querySelectorAll<HTMLElement>("[data-guild-ladder]")) {
    let track: "revenue" | "capital" = "revenue";
    const btns = [...root.querySelectorAll<HTMLButtonElement>("[data-tier-btn]")];
    const detail = root.querySelector<HTMLElement>("[data-tier-detail]");

    const renderDetail = (btn: HTMLButtonElement) => {
      if (!detail) return;
      const band = track === "revenue" ? btn.dataset.rev : btn.dataset.cap;
      detail.textContent = "";
      const strong = doc.createElement("strong");
      const label = btn.dataset.label ?? (btn.dataset.code ?? "").replace(/^L([0-5])$/i, "Level $1");
      strong.textContent = `${label} ${btn.dataset.name} (${band})`;
      const text = doc.createTextNode(`: ${btn.dataset.adventure} quest (${btn.dataset.quest}, +${btn.dataset.sparks} Sparks). `);
      const link = doc.createElement("a");
      link.href = btn.dataset.url ?? "https://guild.coloradostartups.org";
      link.rel = "noopener";
      link.textContent = "Enter stage hall on Guildalf";
      detail.appendChild(strong);
      detail.appendChild(text);
      detail.appendChild(link);
    };

    root.querySelectorAll<HTMLButtonElement>("[data-ladder-track]").forEach((tBtn) => {
      tBtn.addEventListener("click", () => {
        track = tBtn.dataset.ladderTrack === "capital" ? "capital" : "revenue";
        root.querySelectorAll<HTMLButtonElement>("[data-ladder-track]").forEach((b) => {
          b.setAttribute("aria-pressed", String(b === tBtn));
        });
        btns.forEach((b) => {
          const el = b.querySelector<HTMLElement>("[data-tier-band]");
          if (el) el.textContent = (track === "revenue" ? b.dataset.rev : b.dataset.cap) ?? "";
        });
        const active = btns.find((b) => b.getAttribute("aria-pressed") === "true") ?? btns[0];
        if (active) renderDetail(active);
      });
    });

    btns.forEach((b) => {
      b.addEventListener("click", () => {
        btns.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        renderDetail(b);
      });
    });
  }
}
