# Contributing

Thank you for helping. Every contributor follows the same path.

```mermaid
flowchart LR
  I["Idea in Discussions"] --> A["Issue: idea: accepted"]
  A --> F["Fork and branch"]
  F --> PR["Pull request"]
  PR --> C["Checks and AI review"]
  C --> M["Merge to main"]
  M --> L["coloradostartups.org"]
```

## 1. Start with an idea

| You have | Do |
| --- | --- |
| An idea | Open a [Discussion in Ideas](https://github.com/Colorado-Startups/website/discussions/categories/ideas). A maintainer turns an accepted one into an issue |
| A bug | Open an issue with the bug form |
| A security problem | [`SECURITY.md`](SECURITY.md); never a public issue |
| Time to help now | Pick a [`good first issue`](https://github.com/Colorado-Startups/website/labels/good%20first%20issue) |

## 2. Run the site

```bash
git clone https://github.com/<you>/website
cd website
npm install
git config core.hooksPath .githooks
npm run dev
```

The Team page shows fake people from `data/fixtures/team/`. The real Team data lives in private storage that only deploy builds read; never add personal data here.

## 3. Make the change

| Rule | Why |
| --- | --- |
| One change per pull request, with a test for code | Small PRs review fast |
| `npm run check:push` passes before you push | CI runs the same |
| The hooks pass; never `--no-verify` | They run the hygiene gate and the secret scan |
| Sign off each commit: `git commit -s` | The DCO check requires it |
| Your contribution goes out on the repo's terms: CC0 1.0, and code also 0BSD ([`README.md`](README.md#license)) | Inbound equals outbound, so everyone can use all of it |
| Add third-party work only with its license, and list it under the README's Exceptions | It is not ours to give away |
| Plain, clear copy ([`01_doctrine/voice.md`](01_doctrine/voice.md)) | Style guidance (not CI-blocked) |
| Say "contributor", never "volunteer", "paid" or "hiring", about a seat | The positions rule |
| Every AI keeper is named as an AI agent wherever it appears | Disclosure is required |
| No contact data, no names without consent | Privacy |

## 4. Review and merge

| Your PR changes | What happens |
| --- | --- |
| Only content on the [AI-mergeable list](04_tools/merge_policy.json): events, regions, resources, positions, dispatches, credits, fixtures | An AI agent squash-merges it at the checked head SHA once required checks and an independent AI review pass |
| Anything else: code, styles, tests, dependencies, build and CI files, gates, Workers, team or legal data, art, these docs | The orchestrator rebuilds it with you as `Co-authored-by`. It links the new PR from yours |

Check your PR yourself: `python3 04_tools/merge_policy.py --base origin/main`. AI agents review and merge, but never approve a PR. Every merge to main deploys directly to coloradostartups.org via Cloudflare Workers Builds.

## 5. Forks and CI

CI runs on a fork's PR after a maintainer approves the first run. A fork PR gets no secrets.

## 6. Scores

| Page | Shows |
| --- | --- |
| [Quality, Speed and Consumption](https://colorado-startups.github.io/website/) | every tab's metrics against its goal |
| [Process](https://colorado-startups.github.io/website/process.html) | each process map, step by step, scored by those metrics |

A PR that adds or moves a doc maps it in `quality/targets/docs.json`, or the `pages` check fails.
