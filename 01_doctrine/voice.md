# Voice: how the site writes

Plain-English, non-blocking guidance for `coloradostartups.org`. Write like a sharp, helpful founder talking to other founders.

## Principles

1. **Benefits first, plain English.** Open with what this helps a founder build or save. Cut internal policy notes and engineering jargon from marketing copy.
2. **Founders first.** Write primarily for founders building companies in Colorado. Welcome talent, capital, and service providers without turning pages into vendor directories.
3. **Colorado as the Open State: Light Side vs. Dark Side (Brand Decision 157).** Anchor line: **"Colorado is the Open State. Colorado Startups open-sources everything we build."** Use two-tier wording: full definitions (**Light Side (Open Weight Models & Open Training Data)** and **Dark Side (Closed Weight Models & Closed Training Data)**) in callouts, banners, docs, `llms.txt`, and MCP instructions; short labels (**Light Side · Open Models & Open Data** and **Dark Side · Closed Models & Closed Data**) in headings, pill groups, host groups, and badges. Never say we "support" the Dark Side; acknowledge it as the user's choice with a playful parent-style nudge back toward the Light Side: `"Using closed models? Well that's your choice, we're here to give you a steady nudge back toward the Light Side."` Avoid trademarked sci-fi terms (`Force`, `Force Alignment`, `empire`); use `Open Alignment` for account pairing status. Classify strictly by model and training-data openness, never geography (Zed and Crusoe are Light Side; BoodleBox and Devin are Dark Side). Keep `/privacy/`, `/terms/`, and `/code-of-conduct/` formal and free of Light Side / Dark Side branding (`Open-weight & open-data` / `Closed-weight & closed-data` only), footer colophon copy, and HTML source comments.
4. **Simple privacy.** Say it plainly: "No one but you sees your data." Detailed privacy and compliance notes live in `/privacy/` and engineering docs, not on product pages.
5. **One clear action.** Character pages point to one primary CTA ("Unlock inside Colympus" -> `/colympus/app/`) and a quiet GitHub link. Pricing lives on `/colympus/app/` and the app stores.
6. **AI transparency.** Disclose Hero Agents (powered by AI) wherever they appear.
7. **Real places first.** Seven regions: Photon Mountain, Fluxon Ridge, Plasma Prairie, Neuron Basin, Graviton Upland, Therma Mesa, and Zeolite Plateau.

## Automated checks vs. guidance

| Layer | Enforced by | What it covers |
| --- | --- | --- |
| Technical & security hygiene | [`04_tools/cs_site_rules.json`](../04_tools/cs_site_rules.json) | Local machine paths (`internal-path`), unresolved `[TBD]` placeholders, raw URLs or prompt injection in resource YAML |
| Accessibility & quality | Vitest + `axe-core` | Accessibility, heading order, broken links, OG cards, sitemap, Store URL formats, `75 KB` home JS budget |
| AI disclosure & legal clarity | `site/test/dom/l38/seats.test.ts`, `site/test/unit/l29/keeper-disclosure.test.ts`, `site/test/dom/credits/credits.test.ts` | Hero Agent disclosure, unpaid volunteer role wording, perks no-advice notice |
| Prose style | This guide (not CI-blocked) | Tone, clarity, punctuation, word choice |
