# 04_tools rules data

*House rules, then `cs_site_rules.json`, win over this file. The checkers and the exit contract: [`README.md`](README.md).*

## Files

| File | Holds |
| --- | --- |
| [`cs_site_rules.json`](cs_site_rules.json) | Scope, grades, and 4 hygiene rules with samples (`internal-path`, `placeholder`, `resource-description-url`, `resource-description-imperative`). `voice_lint` checks are `off` |
| `cs_site_rules.private.json` (retired) | Previously held private copy rules in the archive repo; retired in Wave 2 |
| `.private-overlay-required` (retired) | Previously marked the archive repo overlay floor; retired in Wave 2 |

## Changing a rule

```mermaid
flowchart LR
  E["Edit cs_site_rules.json or the private file;<br/>a new rule gets hit and miss samples"] --> S{"Shared rule?<br/>shared_from.ids"}
  S -- yes --> L["Change LinkedIn's file too,<br/>or C2 fails"] --> P
  S -- no --> P{"Private rule<br/>added or removed?"}
  P -- yes --> O["Update .private-overlay-required,<br/>or C11 fails"] --> T
  P -- no --> T["Run contract_test.py"]
```

Known limit (#667): deleting the overlay and its marker together looks like a public clone. Only review catches it: both are `maintainer_only`, and CODEOWNERS covers `04_tools/`. A check would be one more file to delete with them.
