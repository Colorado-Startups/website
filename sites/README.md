# The site contract

Colorado Startups runs eight sites: coloradostartups.org and one for each of the seven regions. Every site carries the same ten surfaces. This folder says what they are, and a check grades each site against them.

```mermaid
flowchart LR
  C["contract.json<br/>ten surfaces"] --> K["scripts/sites/check.mjs"]
  S["&lt;id&gt;/site.json<br/>domain, stand-ins, baseline"] --> K
  L["Eight live sites<br/>GET only"] --> K
  K --> G["A grid: 10 by 8"]
  K --> X{"A cell below<br/>its baseline?"}
  X -->|"yes"| R["Exit 1"]
  X -->|"no"| O["Exit 0"]
```

## The ten surfaces

| # | Nav label | Path on every site | Kind |
| --- | --- | --- | --- |
| 1 | Startups | `/startups/` | tab |
| 2 | Investors | `/investors/` | tab |
| 3 | Sponsors | `/sponsors/` | tab |
| 4 | Mentors | `/mentors/` | tab |
| 5 | Resources | `/resources/` | tab |
| 6 | Events | `/events/` | tab |
| 7 | Map | `/map/` | map |
| 8 | Community | `/community/` | community |
| 9 | Search | `/search/` | search |
| 10 | Connect your AI | `/ai/` and `/connect/` | connect |

`contract.json` is the source. This table restates it, and the file wins.

## How a cell is graded

A path answers when it returns 2xx, or redirects within the site to a page that does. A redirect to the home page is a soft 404 and does not count. Neither does a redirect loop.

| Kind | ● present | ◐ partial | ○ missing |
| --- | --- | --- | --- |
| tab | The path answers and the main nav carries the label | The path answers off the nav, or only the stand-in page answers | Nothing answers |
| map | The path answers with a live map | The path answers with a drawing, or only the stand-in answers | Nothing answers |
| community | The path answers, and the home page links Slack and the LinkedIn group | Any one of those three | None of them |
| search | The path answers, or the home page has a site search | The stand-in page has a filter | Neither |
| connect | A connect page answers and `/mcp` answers an AI client | One of the two | Neither |

A ✓ is stricter. Every contract path answers, the main nav carries the contract label on a contract path, and the grade is present. The goal of the shared shell is 80 of 80 cells with a ✓.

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
| `node --test scripts/sites/test/` | Runs the unit tests on recorded observations | Node only |
| `node scripts/sites/check.mjs --live` | Reads the seven live sites and draws the grid | The network |
| `node scripts/sites/check.mjs --from sites/baseline/observations.json` | Redraws the recorded grid, with no network | Node only |
| `node scripts/sites/check.mjs --live --site genome-basin` | Grades one site. Repeat `--site` for more | The network |
| `node scripts/sites/check.mjs --live --site genome-basin --origin http://localhost:8787` | Grades that site's build where it is served, before it goes live. The origin has no path or query | A served build |
| `node scripts/sites/check.mjs --live --site genome-basin --target` | Fails unless every cell is present at the contract path and label, and lists each short cell | The network |

| Exit | Means |
| --- | --- |
| 0 | Every site was read and no cell is below its baseline |
| 1 | A cell fell below its baseline, a file in this folder is unsound, or, with `--target`, a cell is short or a site could not be read |
| 2 | Usage error, a `--site` that names no site, or the `--from` file is not an observation file |
| 3 | Could not check: a site did not answer, refused (401, 403, 407, 429), timed out, returned 5xx or served a bot challenge. The other sites are still graded, and its column shows `?`. With `--target` this is exit 1 |

The codes follow [`04_tools/README.md`](../04_tools/README.md#exit-contract). A bug in the check itself throws, so CI goes red and never reads it as exit 3. The `site-contract` workflow runs both commands on a pull request that touches this folder, and on dispatch.

## When a cell rises

The check prints a `ROSE` line and still passes. Once the change that lifted it is live, raise that cell in `<id>/site.json`, so it cannot slip back unseen. Record the seven sites again in the same pull request: `node scripts/sites/check.mjs --live --record sites/baseline/observations.json`. The unit tests fail while the recording and the baselines disagree.
