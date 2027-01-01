# Colorado Startups website (`coloradostartups.org`)

The [Colorado Startups](https://coloradostartups.org) website, for founders building companies in Colorado. Its art paints real Colorado places across Boulder, Golden, Denver, Aurora, Centennial, Colorado Springs, Fort Collins and Durango as a fantasy world. Anyone can improve it: see [`CONTRIBUTING.md`](CONTRIBUTING.md).

Brand: [Colorado Startups brand guide](https://colorado-startups.github.io/brand/)

[![Map of Colorado with seven Colorado Startups regions under 100 square miles: Photon Mountain, Fluxon Ridge, Plasma Prairie, Neuron Basin, Graviton Upland, Therma Mesa and Zeolite Plateau](https://coloradostartups.org/maps/colorado.svg?v=7-regions)](https://coloradostartups.org/regions/)

Each region's line follows named roads and stays strictly under 100 sq mi (0.75x to 1.05x Silicon Valley's 95 sq mi loop): [`data/geo/`](data/geo/README.md).

| Scores & Planning | [Website Wiki](https://github.com/Colorado-Startups/website/wiki) · [Project board #13](https://github.com/orgs/Colorado-Startups/projects/13) · [Quality, Speed and Consumption](https://colorado-startups.github.io/website/) · [Process maps](https://colorado-startups.github.io/website/process.html) · [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/Colorado-Startups/website) |
| --- | --- |

| Section | What | Content |
| --- | --- | --- |
| [Community](https://coloradostartups.org/community/) | The Slack, the LinkedIn Group, the newsletter | `site/src/pages/community/` |
| [Startup Resources](https://coloradostartups.org/ecosystem-canvas/) | The Ecosystem Canvas: the community's resource map | `data/resources/` |
| [Leaderboards](https://coloradostartups.org/leaderboards/) | Unified hub comparing all 5 dual-pillar boards (`Startups`, `Investors`, `Sponsors`, `Mentors`, `Contributors`), live World Impact Karma sorting (`N >= 5`), and opt-in `data/contributor-leaderboard/regions.yaml` for 7-metric Region Games | `site/src/pages/leaderboards/` |
| [Leaderboard](https://coloradostartups.org/leaderboard/) | Colorado companies we recognize | `data/leaderboard/` |
| [Investors](https://coloradostartups.org/investors/) | Colorado investors and backers | `data/investors/` |
| [Startup Perks](https://coloradostartups.org/perks/) | Verified dev-tool, design, and finance perks | `data/perks/` |
| [Startup Credits](https://coloradostartups.org/startup-credits/) | Cloud, GPU, and AI inference credit programs and calculator | `data/credits/`, `data/perks/` |
| [Event Calendar](https://coloradostartups.org/event-calendar/) | Interactive Month and Agenda calendar with Google Calendar, Apple / iCal, and Outlook switching and subscribe links | `site/src/pages/event-calendar.astro` |
| [Regions](https://coloradostartups.org/regions/) | Photon Mountain, Fluxon Ridge, Plasma Prairie, Neuron Basin, Graviton Upland, Therma Mesa and Zeolite Plateau | `data/regions/` |
| [Colympus](https://coloradostartups.org/colympus/) | Colympus app to join the Colorado Startups Founders Guild and build with other founders in the state, plus paid AI teammate unlocks | `site/src/pages/colympus.astro` |
| [Team](https://coloradostartups.org/team/) | Paul Foley, alumni, and the 10 Hero Agents | `data/team/` |
| [Hero Agents](https://coloradostartups.org/agents/) | All 10 interactive 3D Hero Agents, their live site roles, Colympus, and open-data MCP servers | `site/src/pages/agents.astro` |
| [Connect AI / MCP](https://coloradostartups.org/connect/) | `/mcp` umbrella plus 4 Hero Agent topic servers (`/mcp/leaderbeard`, `/mcp/knowstor`, `/mcp/perkules`, `/mcp/calendriel`) | `site/worker/mcp/` |

## Connect via MCP

The read-only MCP server is live over HTTPS Streamable HTTP at `https://coloradostartups.org/mcp` (`11` tools, `3` prompts, `2` MCP Apps UI cards, CC0 1.0 open data). Connecting an AI app requires a free Colorado Startups account via OAuth 2.1 or a 1-time pairing code from `/account/#ai-apps`. Public web pages, `/data/*.json`, `/llms.txt`, and `/llms-full.txt` remain open without sign-in. Four Hero Agent topic servers are also available:

- `https://coloradostartups.org/mcp/leaderbeard` (Leaderbeard, a Hero Agent: 7 leaderboards)
- `https://coloradostartups.org/mcp/knowstor` (Knowstor, a Hero Agent: Startup Resources and founder paths)
- `https://coloradostartups.org/mcp/perkules` (Perkules, a Hero Agent: startup perks and credits)
- `https://coloradostartups.org/mcp/calendriel` (Calendriel, a Hero Agent: Colorado startup events)

For Cline, OpenClaw, OpenHands, AnythingLLM, and other MCP clients that read `mcpServers`:

```json
{
  "mcpServers": {
    "colorado-startups": {
      "url": "https://coloradostartups.org/mcp"
    }
  }
}
```

One-line CLI install examples for open-source clients:

```bash
hermes mcp add coloradostartups --url https://coloradostartups.org/mcp
opencode mcp add coloradostartups --url https://coloradostartups.org/mcp
openclaw mcp add coloradostartups --transport streamable-http --url https://coloradostartups.org/mcp
openhands mcp add coloradostartups --transport http https://coloradostartups.org/mcp
```

Setup instructions for all 23 AI clients (13 open-source and open-weight first) live at [coloradostartups.org/connect/](https://coloradostartups.org/connect/).

```mermaid
%%{init: {"theme":"base","themeVariables":{"primaryColor":"#EBF5FE","primaryTextColor":"#001970","primaryBorderColor":"#001970","lineColor":"#001970","textColor":"#001970"}}}%%
flowchart LR
  V["Visitor or AI"] --> P["Astro static site<br/>Workers static assets"]
  V --> W["Worker<br/>/api/* and /mcp/*"]
  W --> D["D1"]
  W --> K["Hero Agent MCPs<br/>Leaderbeard · Knowstor<br/>Perkules · Calendriel"]
```

| Node | Code |
| --- | --- |
| Astro static site | [`site/src/`](site/src/) |
| Worker | [`site/worker/`](site/worker/) |
| D1 | [`site/migrations/`](site/migrations/) |
| Resourcus | [`site/worker/resourcus/`](site/worker/resourcus/) |

## Run it

```bash
npm install
git config core.hooksPath .githooks
npm run dev
```

| Command | Does |
| --- | --- |
| `npm run dev` | The site locally, on fake Team data (`data/fixtures/team/`) |
| `CS_PEOPLE_FIXTURES=1 npm run build` | Full build on fake data; without it a build refuses, so no deploy ships fake people |
| `npm run check:push` | Type check, unit and Worker tests, as CI runs them |
| `npm run lint:selftest` | The content gate's own tests |

| File | Covers |
| --- | --- |
| [`SECURITY.md`](SECURITY.md) | Reporting a vulnerability privately |
| [`GOVERNANCE.md`](GOVERNANCE.md), [`MAINTAINERS.md`](MAINTAINERS.md) | Who decides and who merges |
| [`ROADMAP.md`](ROADMAP.md) | Where ideas go and where to help |

## Sponsors

Sponsor Colorado Startups on [GitHub Sponsors](https://github.com/sponsors/Colorado-Startups). Summit Sponsors, Peak Partners and $100 one-time sponsors get their name and link here. Every sponsor is on [coloradostartups.org/sponsors/](https://coloradostartups.org/sponsors/).

<!-- sponsors: one "- [Name](https://url)" line each, from data/sponsors/sponsors.yaml -->

## License

Use anything here for anything, except the Exceptions below.

| What | License |
| --- | --- |
| Everything else we own here: code, docs, the name, the logo, the art, the keepers, `01_doctrine/` | [CC0 1.0](LICENSE), in the public domain |
| Startup Resources data (`data/resources/` and the JSON files under `/data/`) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), in the public domain. Credit to Colorado Startups ([coloradostartups.org/data/](https://coloradostartups.org/data/)) is welcome, not required |
| Code, as you choose | `CC0-1.0 OR 0BSD`. [0BSD](LICENSES/0BSD.txt), the second choice, is OSI-approved and asks for no notice |

CC0 waives no trademark or patent rights (its section 4(a)). We will not enforce ours against you.

### Exceptions

Not ours to give away; each keeps its own license.

| Thing | Where | License |
| --- | --- | --- |
| npm packages | `package.json`, `package-lock.json`; `npm install` downloads them | Each package's own |
| Aileron, the display font | The build downloads it from Fontsource (`site/astro.config.mjs`); the OG cards and badges read `@fontsource/aileron`; the repo holds none | CC0 1.0 |
| Atkinson Hyperlegible, the body font | The build downloads it from Fontsource (`site/astro.config.mjs`); the repo holds none | SIL Open Font License 1.1 |
| MapLibre GL JS, the map engine | npm `maplibre-gl` 6.16.0, loaded only when a map nears the screen | BSD-3-Clause |
| Map tiles | OpenFreeMap, and Mapterhorn for shaded relief, fetched in the browser when a visitor opens the live map and credited on it; the repo stores none | © OpenMapTiles, data © OpenStreetMap contributors (ODbL); © Mapterhorn |
| Colorado places, outline, roads, zones and relief | `data/geo/` and `site/src/assets/maps/`, built from US Census TIGERweb and USGS 3DEP by `scripts/geo/`; each zone follows named roads | Federal data is not copyrighted (17 U.S.C. §105); our derived files are CC0 1.0 |
| `04_tools/voice_lint.py` | Vendored from `SoulCraft-Org/bastion` | Apache 2.0 ([`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt)) |
| The Code of Conduct's Covenant text | [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) | CC BY-SA 4.0, from the Contributor Covenant |
| gitleaks, the secret scanner | CI downloads the release binary | MIT |
| Other companies' names and marks | `data/` | Theirs |
| AI-made art and clips, and Open Graph cards built from them | `art/`, `site/src/assets/art/`, `site/public/art/brand/`, `site/public/art/quests/`, `site/public/art/characters/`, `site/public/og/` | CC0 for our part; the model makers' terms still apply ([`art/LICENSES.md`](art/LICENSES.md)) |

Three duties follow ([`duties.md`](art/licenses/duties.md) cites each clause): never train a model or LoRA on the art, keep its watermarks and provenance metadata, and label it AI-made. The site's pictures come from Colorado-Startups/brand releases (`brand.lock.json`).
