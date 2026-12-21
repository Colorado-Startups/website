# Voice: how the site writes

Plain-English style guidance for `coloradostartups.org`. This file is reference guidance, not a blocking lint gate.

## Guiding Principles

1. **Kind, clear, and direct.** Put the answer or main point in the first line.
2. **Short, readable prose.** Use plain verbs, contractions, and concrete Colorado details (founders, companies, cities).
3. **Founders first.** Write primarily for founders building companies in Colorado. Welcome talent, capital, and service providers without turning pages into vendor directories.
4. **Real places first.** Colorado Startups spans seven regions: Photon Mountain, Space Peak, Fusion Canyon, Genome Basin, Aero Plateau, Therma Caldera, and Helios Mesa. Keep forms, buttons, errors, and policies literal.
5. **AI transparency.** Keepers (AI agents) are disclosed as AI agents where they appear. Which AI clients the site offers to connect or open is defined solely in [`ai_recommend.yaml`](ai_recommend.yaml).

## Automated Checks vs. Guidance

| Layer | Enforced By | What It Covers |
| --- | --- | --- |
| **Technical & security hygiene** | [`04_tools/cs_site_rules.json`](../04_tools/cs_site_rules.json) | Local machine paths (`internal-path`), unresolved `[TBD]` placeholders on built HTML (`placeholder`), and raw URLs or prompt-injection phrasing in community resource YAML (`resource-description-url`, `resource-description-imperative`). |
| **DOM & contract tests** | `site/test/dom/l38/seats.test.ts`, `site/test/unit/ai/allow-list.test.ts` | AI keeper disclosure on seat pages, unpaid volunteer wording, and MCP client allow-list consistency. |
| **Prose style** | This guide (not CI-blocked) | Clarity, sentence flow, tone, and punctuation. `voice_lint.py` prose-policing checks are turned off. |
