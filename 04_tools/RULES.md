# 04_tools rules data

*House rules, then `cs_site_rules.json`, win over this file. The checkers and the exit contract: [`README.md`](README.md).*

## Files

| File | Holds |
| --- | --- |
| [`cs_site_rules.json`](cs_site_rules.json) | Scope, grades, and 4 hygiene rules with samples (`internal-path`, `placeholder`, `resource-description-url`, `resource-description-imperative`). Prose style guidance lives in [`01_doctrine/voice.md`](../01_doctrine/voice.md) (not CI-blocked) |

## Changing a rule

```mermaid
flowchart LR
  E["Edit cs_site_rules.json;<br/>each new rule gets hit and miss samples"] --> S["Run cs_site_lint.py --self-test"]
  S --> T["Run contract_test.py"]
```
