---
paths:
  - ".githooks/**"
  - ".claude/hooks/**"
  - ".claude/settings.json"
  - ".github/**"
  - "04_tools/**"
  - "scripts/worktree_deps.py"
---

# Site gates, CI, and settings

Canonical reference consolidating the former `site-ci.md` and `site-settings.md` files. `.claude/settings.json` is the wiring authority; `04_tools/contract_test.py` enforces safety contracts (C1, C3, C4, C6, C8, C9a, C9c, C10, C12).

Local `pre-commit` runs fast checks only: the 4 hygiene checks in `04_tools/cs_site_lint.py`, the secret scan, and `contract_test.py`. `pre-push` is a fast branch guard only. Test suites and builds run in CI.

| Gate | When | Blocking |
| --- | --- | --- |
| `.claude/hooks/cs-site-session-start.sh` | **Fires** at session start | No. Sets `core.hooksPath=.githooks` unless a repo/worktree value exists; seeds worktree `node_modules` (`scripts/worktree_deps.py`). |
| `.githooks/pre-commit` | **Fires** on every commit | Yes. Runs hygiene lint (4 checks), secret scan, and `contract_test.py`. |
| `.githooks/pre-push` | **Fires** on every push | Yes. Fast branch guard only: refuses pushes to `main` or non-`HEAD` commits. |
| `.githooks/cs-site-route.sh` | **Fires** inside pre-commit | Yes, through pre-commit. |
| `python3 -I scripts/worktree_deps.py --self-test` | **Waits** (macOS + APFS only) | No. |

**Exit contract:** `0` clean, `1` blocking finding, `2` usage error, `3` could not verify. Hooks pass `2` and `3` with a note; CI warns on `3` (`04_tools/ci_gate.sh`) and keeps `2` red.

## Required CI & Deploy (Ruleset `27158066`)

| Check / Flow | Status | Notes |
| --- | --- | --- |
| `site-tests`, `e2e`, `DCO` | **Required** | Ruleset `27158066` (`main: required checks, squash only`) requires these checks, resolved review threads, and `--squash` merges. |
| `content-gates`, `secret-scan`, `pages`, `CodeQL` | Advisory | Run on PRs / pushes to `main` (path-filtered for `content-gates`) and report findings; `site-contract`, `mcp-registry`, `visual-check`, `cloud-test`, `ai-visibility`, and `dependency-age` run on relevant paths or dispatch. |
| Production deploy | Direct on merge | Cloudflare Workers Builds deploys `coloradostartups-site` automatically on merge to `main`. |

## Settings Rationale (`.claude/settings.json`)

- No blanket `Bash(git commit:*)`; allowed forms omit `--no-verify` so hooks stay intact.
- `git push origin main`, force-push, `git reset --hard`, and `gh pr review` are denied (no agent approves a PR).
- `wrangler d1` allows only `--local`; deploys, secrets, and remote D1 require orchestrator authority.
- Read denies keep `.env`, `.dev.vars`, `secrets/`, keys, `~/.ssh`, and `~/.aws` out of agent file tools.
