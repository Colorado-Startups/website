---
paths:
  - "data/team/**"
  - "data/communitas/**"
  - "site/src/components/art/keepers.ts"
  - "site/src/components/team/**"
  - "site/src/components/resourcus/**"
  - "site/src/components/communitas/**"
  - "site/src/components/hall/**"
  - "site/src/components/agents/**"
  - "site/src/components/ui/SiteFooter.astro"
  - "site/src/pages/community/**"
  - "site/src/pages/team/**"
  - "site/src/pages/index.astro"
  - "site/src/pages/dispatches/**"
  - "site/src/pages/agents.astro"
  - "site/src/lib/agents/**"
  - "data/brand/**"
  - "site/src/pages/llms.txt.ts"
  - "art/og/**"
  - "scripts/og/**"
  - "workers/communitas/**"
---

# AI disclosure surfaces

Canonical copy, moved out of `CLAUDE.md` on 2026-11-03 so it loads only when Claude opens a surface.

Every keeper (the dwarves and the gnome) is labeled cleanly as a **Hero Agent** wherever it appears, in words or in a picture. Hero Agent UI labels say `<Name> is a Hero Agent.` (or `<Name> · Hero Agent` in compact headers/badges). Keep legal accuracy on `data/legal/privacy.md` and `data/legal/terms.md`, `"Not a lawyer or law firm."` on Legallas, and `"Site art is AI-generated."` in the footer colophon (do not name individual keepers in the footer; each Hero Agent is disclosed wherever it appears). Checked in PR review and automated DOM tests (`site/test/dom/l38/seats.test.ts`). The Hero Agent surfaces:

| Surface | Where |
| --- | --- |
| `disclosure` field (the schema requires it), rendered in `ResourcusPanel` and in `WelcomeDesk` | `data/team/dwarves.yaml` |
| Keeper portraits: alt text from `portraitAlt()`, which says "Hero Agent" | `site/src/components/art/keepers.ts` |
| The `/ask/` line on Resourcus, the Team page (`site/src/pages/team/index.astro`), `/community/`, `/agents/` | Those pages and their components |
| `/agents/`: each of the 10 unified Hero Agents displays its disclosure from `data/brand/brand.json` (pulled by `scripts/brand/pull.mjs`), and active on-site keepers (`Guildalf`, `Resourcus`) also display their exact `dwarves.yaml` disclosures via `[data-site-disclosure]`; every picture's alt says "Hero Agent" | `site/src/lib/agents/agents.ts`, `site/src/lib/agents/agents-view.ts`, `data/brand/brand.json` |
| The model-readable site summary | `site/src/pages/llms.txt.ts` |
| Open Graph cards whose art is a keeper portrait; the card text must say "Hero Agent" | `art/og/cards.txt`, built by `scripts/og/build.mjs` |
| The colophon AI-art notice on every page (`"Site art is AI-generated."`) | `site/src/components/ui/SiteFooter.astro` |
| The Guildalf Slack app profile and its welcome DM (`cs-communitas` Worker) | `workers/communitas/`, `data/communitas/` |
