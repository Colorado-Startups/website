# Threat model

Covers the two Workers: `site/worker/` (coloradostartups.org) and `workers/communitas/` (the Slack app). Update it in the same PR as a change to either; the Quality page's `security.threat_model_current` checks that.

```mermaid
flowchart LR
  V((Visitor)) -->|HTTPS| W["site Worker<br/>static pages + /api/*"]
  W --> T[Turnstile]
  W --> D[(D1)]
  W --> K["Resend (/newsletter/ + /join/slack/)"]
  W --> R[Resourcus search · Workers AI]
  S((Slack)) -->|signed events| C["Guildalf (communitas) Worker"]
  C --> AI[Workers AI]
  C --> SL[Slack API]
```

| Entry point | Asset at risk | Threat | Control (file) |
| --- | --- | --- | --- |
| Forms: `apply`, `join`, `nominate`, `suggest-resource`, `subscribe` | D1 rows, inboxes | spam, bots, injection | Turnstile (`lib/turnstile.ts`), rate limit (`lib/ratelimit.ts`), schema checks (`lib/validate.ts`), Resend contacts/email (`lib/resend.ts`) |
| `ask` (Resourcus) | Workers AI and AI Search spend | cost run-up, prompt injection | rate limit, daily Workers AI Neuron cap (`RESOURCUS_DAILY_NEURON_CAP`: 8,000 prod + 1,000 staging = 9,000 < 10,000/day), monthly AI Search query cap (`RESOURCUS_MONTHLY_SEARCH_CAP`: 800 prod + 100 staging = 900 < 1,000/month), monthly model cap (`RESOURCUS_MONTHLY_MODEL_CAP`), monthly AI Search ingestion/storage cap in `scripts/canvas/sync-corpus.mjs` (< 5M tokens/month, < 10 GB) |
| `csp-report` | logs | log flooding | rate limit; body size check |
| Every page | visitors | XSS, framing, sniffing | CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy` (`lib/security-headers.ts`, `lib/csp.ts`) |
| Slack events (Guildalf, internal slug `communitas`) | bot token, channels | forged requests, abuse | signing-secret check (`app.ts`), ask limit, pause switch (`pause.ts`), safety filter (`safety.ts`) |
| Secrets | Resend, Slack, Turnstile keys | leak | Wrangler secrets only; gitleaks and push protection; fork PRs get no secrets |
| Team data | people's names and photos | leak into the public repo | private R2 read at build time; fixtures in `data/fixtures/team/`; leak scan (`04_tools/export_scan.py`) |
| CI | the `main` branch (production deploy) | a hostile PR deploys | required checks (`site-tests`, `e2e`, `DCO`), 1 fresh independent AI review at pinned head SHA, path allowlist (`04_tools/merge_policy.json`), and SHA-pinned actions |

| Out of scope | Why |
| --- | --- |
| Cloudflare and GitHub platforms | their own programs |
| Visitor devices | not ours |

Report a vulnerability privately: [SECURITY.md](SECURITY.md).
