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

Every keeper (the dwarves and the gnome) is labeled cleanly as a **Hero Agent** wherever it appears, in words or in a picture (owner directives, 2026-12-24 and 2026-12-26: every Hero Agent UI subtitle or disclosure says only **`<Name> is a Hero Agent.`** or `<Name> · Hero Agent` in compact headers/badges. NEVER append `"People moderate the Colorado Startups community."`, `"People moderate; Guildalf never does."`, `"People review every application and moderate..."`, `"powered by AI. People run the community."`, or any `"People moderate..."` boilerplate to Hero Agent subtitles/disclosures. Keep legal accuracy on `data/legal/privacy.md` and `data/legal/terms.md`, `"Not a lawyer or law firm."` on Legallas, Code of Conduct / volunteer seat policy prose describing human community moderation, and `"The art is AI-generated."` in the footer). Checked in PR review and automated DOM tests (`site/test/dom/l38/seats.test.ts`). The Hero Agent surfaces:

| Surface | Where |
| --- | --- |
| `disclosure` field (the schema requires it), rendered in `ResourcusPanel` and in `WelcomeDesk` | `data/team/dwarves.yaml` |
| Keeper portraits: alt text from `portraitAlt()`, which says "Hero Agent" | `site/src/components/art/keepers.ts` |
| The `/ask/` line on Resourcus, the Team page (`site/src/pages/team/index.astro`), `/community/`, `/dispatches/`, `/agents/` | Those pages and their components |
| `/agents/`: each keeper's disclosure from `dwarves.yaml`, and each open-source Hero Agent's from the brand's `characters` (only those with `agents_page: true`), word for word beside it; every picture's alt says "Hero Agent" | `site/src/lib/agents/agents.ts`, `data/brand/brand.json` (pulled by `scripts/brand/pull.mjs`) |
| The model-readable site summary | `site/src/pages/llms.txt.ts` |
| Open Graph cards whose art is a keeper portrait; the card text must say "Hero Agent" | `art/og/cards.txt`, built by `scripts/og/build.mjs` |
| The `.ai-note` paragraph on every page | `site/src/components/ui/SiteFooter.astro` |
| The Guildalf Slack app profile and its welcome DM (`cs-communitas` Worker) | `workers/communitas/`, `data/communitas/` |
