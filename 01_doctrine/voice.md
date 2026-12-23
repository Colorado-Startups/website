# Voice: how the site writes

Plain, natural guidance for `coloradostartups.org`. This document is reference guidance, never a blocking lint gate or CI check.

## Principles

1. **Write like a real founder talking to another founder.** Direct, warm, and honest. Skip corporate buzzwords, filler, and robotic contrast lines.
2. **Use words people actually say.** Say **AI apps** (Claude, ChatGPT, Cursor, etc.), not "AI hosts" or "desktop AI hosts". Skip stiff jargon like "human-in-the-loop" when "nothing posts until you click Publish" says it better.
3. **Put the point first.** Lead with what something does for founders in Colorado, using concrete places, products, and prices.
4. **Stay transparent about AI.** Disclose AI agents where they appear (see [`.claude/rules/ai-disclosure.md`](../.claude/rules/ai-disclosure.md)). Which AI apps the site offers to connect lives solely in [`ai_recommend.yaml`](ai_recommend.yaml).

## What Is Automated vs. What Is Not

| Layer | Enforced By | Covers |
| --- | --- | --- |
| **Technical & security hygiene** | [`04_tools/cs_site_rules.json`](../04_tools/cs_site_rules.json) | Local machine paths (`internal-path`), unresolved `[TBD]` placeholders on built HTML (`placeholder`), and raw URLs or prompt-injection phrasing in community resource YAML (`resource-description-url`, `resource-description-imperative`). |
| **Legal, disclosure & allow-list** | `site/test/dom/l38/seats.test.ts`, `site/test/unit/ai/allow-list.test.ts` | AI agent disclosures, trademark/billing exclusions (no Stripe, no Flathub, no excluded AI products), and client allow-list consistency. |
| **Prose style** | This guide only (not CI-blocked) | Tone, word choice, sentence length, paragraph flow, and punctuation (including em dashes and word counts). No prose-policing test or linter blocks copy. |
