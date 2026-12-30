# Voice: how the site writes

Plain-English, non-blocking guidance for `coloradostartups.org`. Write like a sharp, helpful founder talking to other founders.

## Principles

1. **Benefits first, plain English.** Open with what this helps a founder build or save. Cut internal policy notes and engineering jargon from marketing copy.
2. **Founders first.** Write primarily for founders building companies in Colorado. Welcome talent, capital, and service providers without turning pages into vendor directories.
3. **Colorado as the Open State: Light Side vs. Dark Side.** Lead AI tool copy with the **Light Side** (**Open Weight Models & Open Training Data**: Cloudflare Workers AI open-weight, Denver's Crusoe, Boulder's Zed, Hermes, OpenCode, Goose, local Ollama/LM Studio, and other open-source apps), paired with the character's built-in docs. Still support the **Dark Side** (**Closed Weight Models & Closed Training Data**: commercial closed-weight providers and apps including Colorado Springs's BoodleBox, Devin, Claude, ChatGPT, Gemini, Grok Build, Copilot, Antigravity, and Kiro). Classify strictly by model and data openness, never geography. Playful franchise tropes are welcome on non-legal surfaces; keep `/privacy/`, `/terms/`, and `/code-of-conduct/` formal and free of Light Side / Dark Side branding, footer colophon copy, and HTML source comments.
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
