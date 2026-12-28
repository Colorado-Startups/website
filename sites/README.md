# The site contract

Colorado Startups runs eight sites: coloradostartups.org and one for each of the seven regions. Every site carries the same eleven surfaces, required navigation parity links, and synced open-data feeds. This folder defines that contract, and `scripts/sites/check.mjs` grades each site against it.

```mermaid
flowchart LR
  C["contract.json<br/>11 surfaces, nav links, 8 feeds"] --> K["scripts/sites/check.mjs"]
  S["&lt;id&gt;/site.json & wrangler.jsonc<br/>domain, stand-ins, baseline"] --> K
  L["Eight live sites<br/>GET only"] --> K
  K --> G["Grid: 11 by 8 (88 cells)"]
  K --> D["Drift: config, nav parity, feeds"]
  G --> X{"Below baseline,<br/>short, or drifted?"}
  D --> X
  X -->|"yes"| R["Exit 1"]
  X -->|"no"| O["Exit 0"]
```

## The eleven surfaces

| # | Nav label | Path on every site | Kind |
| --- | --- | --- | --- |
| 1 | Startups | `/startups/` | tab |
| 2 | Investment Firms | `/investors/` | tab |
| 3 | Angel Investors | `/angel-investors/` | tab |
| 4 | Sponsors | `/sponsors/` | tab |
| 5 | Mentors | `/mentors/` | tab |
| 6 | Resources | `/resources/` | tab |
| 7 | Events | `/events/` | tab |
| 8 | Map | `/map/` | map |
| 9 | Community | `/community/` | community |
| 10 | Search | `/search/` | search |
| 11 | Connect your AI | `/ai/` and `/connect/` | connect |

`contract.json` is the source. This table restates it, and the file wins.

## Required navigation parity links

In addition to the eleven surfaces, `contract.json` defines `requiredNavLinks` that every site's main nav carries so statewide leaderboards stay linked from all seven regional `.co` sites:

| ID | Label | Main site href | Regional site href |
| --- | --- | --- | --- |
| `economic-development` | Economic Dev & SBDC | `/economic-development/` | `https://coloradostartups.org/economic-development/` |
| `contributors` | Contributors | `/contributors/` | `https://coloradostartups.org/contributors/` |
| `leaderboards` | All Leaderboards | `/leaderboards/` | `https://coloradostartups.org/leaderboards/` |

## Open-data feed drift

`contract.json` lists eight `dataFeeds` (`companies`, `investors`, `angel-investors`, `sponsor-leaderboard`, `mentor-leaderboard`, `resources`, `events`, `regions`). With `--drift`, the checker verifies that:

- Offline config stays aligned across `sites/`, `packages/shared/src/regions.ts`, `data/regions/*.yaml`, `sites/*/wrangler.jsonc`, `sites/*/pack/anchors.json`, `scripts/sources/pull.mjs`, `region/src/nav.ts`, and `site/src/components/ui/nav.ts`.
- All 7 regional `.co` Workers serve exact record counts and sorted-ID SHA-256 hashes matching `https://coloradostartups.org/data/<feed>.json`.

## How a cell is graded

A path answers when it returns 2xx, or redirects within the site to a page that does. A redirect to the home page is a soft 404 and does not count. Neither does a redirect loop.

| Kind | ● present | ◐ partial | ○ missing |
| --- | --- | --- | --- |
| tab | The path answers and the main nav carries the label | The path answers off the nav, or only the stand-in page answers | Nothing answers |
| map | The path answers with a live map | The path answers with a drawing, or only the stand-in answers | Nothing answers |
| community | The path answers, and the home page links Slack and the LinkedIn group | Any one of those three | None of them |
| search | The path answers, or the home page has a site search | The stand-in page has a filter | Neither |
| connect | A connect page answers and `/mcp` answers an AI client | One of the two | Neither |

A ✓ is stricter. Every contract path answers, the main nav carries the contract label on a contract path, and the grade is present. The goal of the shared shell is 88 of 88 cells with a ✓.

| The check reads | As |
| --- | --- |
| The main nav | The first `<nav>` whose `aria-label` starts with "Main" |
| A live map | `data-live-map` or `data-map` on an element, or the map library's name in the page |
| A filter | An `<input>` or a button with `aria-pressed` |
| A site search | `type="search"` or `role="search"` on the home page |
| `/mcp` | A GET with an AI client's `accept` header. 200 or 405 counts. A browser gets a redirect to the connect page instead |

## One file per site

| Field in `<id>/site.json` | Meaning |
| --- | --- |
| `domain` | The bare host. For a region it must equal `REGION_META` in `packages/shared/src/regions.ts`; a test fails on drift |
| `region` | The region id, or `null` for the statewide site |
| `standIns` | A page that does part of a surface's job today, under another path |
| `baseline.grades` | The grade of each surface on `baseline.date`. The check fails when a live cell falls below it |

## Run it

| Command | Does | Needs |
| --- | --- | --- |
| `npm run test:sites` | Runs `node --test scripts/sites/test/` (unit tests + offline config drift) | Node only |
| `npm run sites:check` | Reads the eight live sites and draws the 11-by-8 grid | The network |
| `npm run sites:drift` | Runs `check.mjs --live --target --drift` (88/88 + config + nav parity + 8 feeds) | The network |
| `node scripts/sites/check.mjs --from sites/baseline/observations.json` | Redraws the recorded grid, with no network | Node only |
| `node scripts/sites/check.mjs --live --site neuron-basin` | Grades one site. Repeat `--site` for more | The network |
| `node scripts/sites/check.mjs --live --site neuron-basin --origin http://localhost:8787` | Grades that site's build where it is served, before it goes live. The origin has no path or query | A served build |
| `node scripts/sites/check.mjs --live --site neuron-basin --target` | Fails unless every cell is present at the contract path and label, and lists each short cell | The network |
| `node scripts/sites/check.mjs --live --site neuron-basin --drift` | Also fetches `main` as live reference and checks config, nav parity, and feed drift | The network |

| Exit | Means |
| --- | --- |
| 0 | Every site was read, no cell is below its baseline, and (with `--drift`) zero config/nav/feed drift was found |
| 1 | A cell fell below its baseline, a file in this folder is unsound, drift was detected with `--drift`, or with `--target`, a cell is short or a site could not be read |
| 2 | Usage error, a `--site` that names no site, or the `--from` file is not an observation file |
| 3 | Could not check: a site did not answer, refused (401, 403, 407, 429), timed out, returned 5xx or served a bot challenge. The other sites are still graded, and its column shows `?`. With `--target` this is exit 1 |

The codes follow [`04_tools/README.md`](../04_tools/README.md#exit-contract). A bug in the check itself throws, so CI goes red and never reads it as exit 3. The `site-contract` workflow runs offline tests on every matching PR/push, live baseline checks on PR/push, and the strict `--live --target --drift` check on a daily schedule (`cron: "41 12 * * *"`) and on `workflow_dispatch`.

## When a cell rises

The check prints a `ROSE` line and still passes. Once the change that lifted it is live, raise that cell in `<id>/site.json`, so it cannot slip back unseen. Record the eight sites again in the same pull request: `node scripts/sites/check.mjs --live --record sites/baseline/observations.json`. The unit tests fail while the recording and the baselines disagree.
