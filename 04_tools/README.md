# 04_tools: content and git gates

*House rules, then `cs_site_rules.json`, win over this file. Which gate fires: [`site-gates.md`](../.claude/rules/site-gates.md) (C5, C8). Options: each script's header.*

## Checkers

| Checker | Run | Exits | Guards |
| --- | --- | --- | --- |
| [`cs_site_lint.py`](cs_site_lint.py) | `python3 04_tools/cs_site_lint.py [FILE...]`, `--built site/dist`, `--self-test` | contract | Single-file hygiene gate (4 technical/security checks); the one definition every call site runs |
| [`contract_test.py`](contract_test.py) | `python3 04_tools/contract_test.py` | contract | Cross-file safety contracts: C1, C3, C4, C6, C8, C9a, C9c, C10, and C12 |
| [`hook_selftest.sh`](hook_selftest.sh) | `bash 04_tools/hook_selftest.sh` | contract | `pre-commit` blocks bad staged files; `pre-push` is a fast branch guard refusing `refs/heads/main` and non-`HEAD` commits (no `npm` or test suites) |
| [`ci_gate.sh`](ci_gate.sh) | `bash 04_tools/ci_gate.sh npm run lint:built` | 3 becomes a warning | Runs one checker in CI; routes, never decides |
| [`ci_runner.sh`](ci_runner.sh) | `CI_RUNNER` in `site-tests.yml`, `e2e.yml` | contract; 1 for arm, larger or self-hosted | The `runs-on` label |
| [`secret_scan.sh`](secret_scan.sh) | `secret-scan.yml` | 0, 1, 2; 4 broken scanner, never 3 | Pinned gitleaks over a run's commits; never in `ci_gate.sh` |
| [`merge_policy.py`](merge_policy.py), [`.json`](merge_policy.json), [`fixtures`](merge_policy_fixtures/), [`selftest`](merge_policy_selftest.py) | `--pr N --sha <head>` | 0 mergeable; 1 not; 2; 3 | Outside PRs (vendored from `SoulCraft-Org/git-crafter`). Every path `ai_mergeable`, none `maintainer_only` |
| [`export_scan.py`](export_scan.py), [`export_scan_allow.json`](export_scan_allow.json) | `pages.yml` (`quality/dist --public-checks-only`) | 0, 1, 3 | Emails, phones, names, keys, and private links in built public pages |
| [`package_age.py`](package_age.py) | `dependency-age.yml` | contract | New lockfile versions: from npm, 14 days old (7 for a fix; decisions 12, 89) |
| [`gitleaks_allow.py`](gitleaks_allow.py), [`.json`](gitleaks_allow.json) | `secret-scan.yml`: the tree and `--range BASE..HEAD`; `--self-test` | contract | gitleaks' allow marker only on listed lines, in the tree and on lines a run's commits add (#774); a PR is judged by the base commit's list |
| [`site_changed.sh`](site_changed.sh) | `site-tests.yml`, `e2e.yml`, `--self-test` | 0 decided | Decides whether a change touches each CI suite's inputs |
| [`main_moved.sh`](main_moved.sh) | `SHA [REMOTE]`, `--self-test` | 0 decided; 2 usage error | Checks whether a newer push to `main` superseded the current build |

## Exit contract

```mermaid
flowchart LR
  X{"Exit code"} -->|"0: nothing blocks, warnings allowed"| P["Hooks pass; CI passes"]
  X -->|"1: a FAIL"| B["Hooks block, and the content guard shows Claude; CI red"]
  X -->|"2: usage error"| U["Hooks pass, with a note; CI red: the workflow calls it wrong"]
  X -->|"3: could not check"| N["Hooks pass, with a note; ci_gate.sh warns and passes"]
```

Could not verify is not verified, so 2 and 3 never block a commit.

Rules data, how to change a rule, and its known limit: [`RULES.md`](RULES.md).
