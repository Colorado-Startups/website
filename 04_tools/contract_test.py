#!/usr/bin/env python3
"""contract_test.py: verify cross-file safety contracts for site gates.

Checks:
  C1  cs_site_lint.py --self-test passes.
  C3  Every rule path glob lands inside scope.content.
  C4  .claude/settings.json denies every entry in REQUIRED_DENY.
  C6  Every severity in cs_site_rules.json is FAIL, WARN, or off.
  C8  Wired hooks exist and are executable; no unwired .sh in .claude/hooks/;
      .githooks/pre-commit and pre-push exist and are executable.
  C9a No workflow reimplements a content check inline.
  C9c Every non---self-test lint call in a workflow uses bash 04_tools/ci_gate.sh.
  C10 Every not_lintable rule names enforced_by.
  C12 merge_policy.py samples, MAINTAINER_ONLY_PINNED, MAINTAINER_ONLY_DIRS,
      AI disclosure surfaces, and C12_BAD self-test all hold.

Usage:  python3 04_tools/contract_test.py
Exit:   0 pass, 1 fail, 3 could not verify (INFRA).
"""

import json
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RULES = os.path.join(HERE, "cs_site_rules.json")
EXIT_OK, EXIT_FAIL, EXIT_INFRA = 0, 1, 3

REQUIRED_DENY = [
    "Bash(git commit --no-verify:*)",
    "Bash(git commit -n:*)",
    "Bash(git push --no-verify:*)",
    "Bash(git push --force:*)",
    "Bash(git push -f:*)",
    "Bash(git push origin main:*)",
    "Bash(git reset --hard:*)",
    "Bash(gh pr review:*)",
]

MAINTAINER_ONLY_PINNED = [
    "package.json", "site/package.json", "package-lock.json", "site/wrangler.jsonc",
    "site/astro.config.mjs", "site/worker/index.ts", "workers/communitas/src/index.ts",
    "packages/shared/src/team.ts", "site/migrations/0001_init.sql", "scripts/people/overlay.mjs",
    "data/team/people.yaml", "site/src/content.config.ts", ".claude/settings.json",
]
MAINTAINER_ONLY_DIRS = [".github", ".githooks", ".claude", "04_tools"]
AI_DISCLOSURE_RULE = ".claude/rules/ai-disclosure.md"
C12_BAD = [
    ("data/team/** dropped from maintainer_only", "drop_maintainer", "data/team/**", "data/team/people.yaml"),
    (".github/** moved to ai_mergeable only", "move_to_ai", ".github/**", ".github/workflows/site-tests.yml"),
]

CI_GATE = "04_tools/ci_gate.sh"
CI_GATE_PREFIX = "bash %s " % CI_GATE
LINT_CALL_RE = re.compile(r"npm\b.*\brun\b.*\blint:(?:built|content)\b|cs_site_lint\.py")
YAML_RUN_PREFIX_RE = re.compile(r"^(?:-\s+)?(?:run:\s*)?")
INLINE_CHECK_RE = re.compile("grep[^\\n]*(\u2014|\u2013|em.dash|ironforge|coloradoai|crunchbase)", re.I)
C9C_BAD = [
    "npm run -s lint:built",
    "npm --silent run lint:built",
    "echo 04_tools/ci_gate.sh; npm run lint:built",
    "python3 04_tools/cs_site_lint.py",
    "run: npm run lint:built",
]
C9C_CLEAN = [
    "bash 04_tools/ci_gate.sh npm run lint:built",
    "run: bash 04_tools/ci_gate.sh npm run lint:built",
    "python3 04_tools/cs_site_lint.py --self-test",
]

sys.path.insert(0, HERE)
import cs_site_lint  # noqa: E402

results = []


def record(name, status, detail=""):
    results.append((name, status, detail))
    line = "  %-5s %s" % (status, name)
    if detail and status != "OK":
        line += ": " + detail
    print(line)


def check(name, ok, detail=""):
    record(name, "OK" if ok else "FAIL", detail)
    return ok


def path(rel):
    return os.path.join(REPO, rel)


def read(rel):
    with open(path(rel), encoding="utf-8") as fh:
        return fh.read()


def c1_selftest():
    try:
        proc = subprocess.run([sys.executable, os.path.join(HERE, "cs_site_lint.py"), "--self-test"],
                              capture_output=True, text=True, timeout=120)
    except (OSError, subprocess.SubprocessError) as exc:
        record("C1 cs_site_lint.py --self-test passes", "INFRA", str(exc))
        return
    if proc.returncode == 0:
        record("C1 cs_site_lint.py --self-test passes", "OK")
    elif proc.returncode == EXIT_INFRA:
        record("C1 cs_site_lint.py --self-test passes", "INFRA", str(proc.stdout.strip().splitlines()[-1:]))
    else:
        bad = [l.strip() for l in proc.stdout.splitlines() if l.rstrip().endswith(": FAIL") or l.startswith("  ")]
        record("C1 cs_site_lint.py --self-test passes", "FAIL", "; ".join(bad[:8]))


def c3_paths(rules):
    scope = rules["scope"]["content"]
    never = rules["scope"].get("never", [])
    exts = sorted({os.path.splitext(g)[1] for g in scope if os.path.splitext(g)[1]})
    outside = []
    for rule in rules["rules"]:
        for glob in rule.get("paths", []):
            base = glob.replace("**/", "s/").replace("**", "s/sample").replace("*", "sample")
            cands = [base]
            if not os.path.splitext(base.rsplit("/", 1)[-1])[1]:
                cands += [base + e for e in exts] + [base + "/sample" + e for e in exts]
            hit = any(cs_site_lint.glob_match(glob, c)
                      and any(cs_site_lint.glob_match(s, c) for s in scope)
                      and not any(cs_site_lint.glob_match(n, c) for n in never)
                      for c in cands)
            if not hit:
                outside.append("%s: %s" % (rule["id"], glob))
    check("C3 every rule path glob lands inside scope.content", not outside, str(outside))


def c4_settings():
    rel = ".claude/settings.json"
    if not os.path.isfile(path(rel)):
        check("C4 settings deny every agent bypass", False, "%s is absent" % rel)
        return None
    try:
        settings = json.loads(read(rel))
    except (OSError, ValueError) as exc:
        check("C4 settings deny every agent bypass", False, "%s unreadable (%s)" % (rel, exc))
        return None
    deny = set((settings.get("permissions") or {}).get("deny", []))
    missing = [d for d in REQUIRED_DENY if d not in deny]
    check("C4 settings deny every agent bypass", not missing, "missing: %s" % missing)
    return settings


def c6_severities(rules):
    bad = ["%s.%s=%r" % (r["id"], f, r[f]) for r in rules["rules"]
           for f in ("severity", "severity_built", "after_expiry")
           if f in r and r[f] not in ("FAIL", "WARN", "off")]
    check("C6 every severity is FAIL, WARN, or off", not bad, ", ".join(bad))


def c8_wiring(settings):
    if settings is None:
        check("C8 hook wiring", False, ".claude/settings.json unreadable")
        return
    wired = [name for groups in (settings.get("hooks") or {}).values()
             for g in (groups or []) for h in g.get("hooks", [])
             for name in re.findall(r"\.claude/hooks/([A-Za-z0-9._-]+)", h.get("command", ""))]
    problems = []
    for name in wired:
        rel = ".claude/hooks/" + name
        if not os.path.isfile(path(rel)):
            problems.append("%s is wired but absent" % rel)
        elif not os.access(path(rel), os.X_OK):
            problems.append("%s is not executable" % rel)
    hooks_dir = path(".claude/hooks")
    on_disk = {n for n in os.listdir(hooks_dir) if n.endswith(".sh")} if os.path.isdir(hooks_dir) else set()
    unwired = sorted(on_disk - set(wired))
    if unwired:
        problems.append("on disk but never wired: %s" % unwired)
    for name in ("pre-commit", "pre-push"):
        rel = ".githooks/" + name
        if not os.path.isfile(path(rel)) or not os.access(path(rel), os.X_OK):
            problems.append("%s is missing or not executable" % rel)
    check("C8 hooks exist, are executable, and all are wired", not problems, "; ".join(problems))


def bare_lint_call(line):
    s = line.strip()
    if s.startswith("#") or "--self-test" in s or not LINT_CALL_RE.search(s):
        return False
    return not YAML_RUN_PREFIX_RE.sub("", s, count=1).startswith(CI_GATE_PREFIX)


def c9_workflows():
    wf_dir = path(".github/workflows")
    if not os.path.isdir(wf_dir):
        check("C9 workflows use 04_tools", False, ".github/workflows is absent")
        return
    inline, bare = [], []
    for name in sorted(os.listdir(wf_dir)):
        if not name.endswith((".yml", ".yaml")):
            continue
        body = read(".github/workflows/" + name)
        if INLINE_CHECK_RE.search(body):
            inline.append(name)
        bare += ["%s:%d" % (name, no) for no, line in enumerate(body.splitlines(), 1) if bare_lint_call(line)]
    check("C9a no workflow reimplements a check inline", not inline, str(inline))
    wrong = ["bad %r" % s for s in C9C_BAD if not bare_lint_call(s)] + \
            ["clean %r" % s for s in C9C_CLEAN if bare_lint_call(s)]
    check("C9c self-test matcher", not wrong, "; ".join(wrong))
    if not os.path.isfile(path(CI_GATE)):
        bare.append("%s is absent" % CI_GATE)
    check("C9c every workflow lint call uses '%s'" % CI_GATE_PREFIX.strip(), not bare, str(bare))


def c10_registry(rules):
    bare = [n.get("id", "?") for n in rules.get("not_lintable", []) if not n.get("enforced_by")]
    check("C10 every not_lintable rule names enforced_by", not bare, str(bare))


def tracked(directory):
    out = subprocess.run(["git", "-C", REPO, "ls-files", "-z", "--", directory], capture_output=True, timeout=60)
    if out.returncode != 0:
        raise OSError(out.stderr.decode()[:200])
    return [p for p in out.stdout.decode().split("\0") if p]


def disclosure_globs(text):
    front = text.split("---")[1]
    return [a or b or c for a, b, c in re.findall(r"""^\s*-\s*(?:"([^"]+)"|'([^']+)'|([^\s"'#][^#]*?))\s*$""", front, re.M)]


def covered(glob, maintainer):
    return glob in maintainer or any(m.endswith("/**") and glob.startswith(m[:-2]) for m in maintainer)


def c12_problems(mp, policy, gates, globs):
    wrong = ["%r should be %s" % (p, k)
             for k, want in (("ai_mergeable", mp.EXIT_MERGEABLE), ("maintainer_only", mp.EXIT_WAITS),
                             ("default_deny", mp.EXIT_WAITS), ("refused", mp.EXIT_WAITS))
             for p in policy.get("samples", {}).get(k, []) if mp.verdict(policy, p)[0] != want]
    loose = sorted(g for g in gates if not (mp.why_blocked(policy, g) or "").startswith("maintainer-only"))
    open_s = [g for g in globs
              if not covered(g, policy["maintainer_only"])
              or not (mp.why_blocked(policy, g.replace("**/", "s/").replace("**", "s/sample").replace("*", "sample")) or "").startswith("maintainer-only")]
    return wrong, loose, open_s


def c12_merge_policy():
    try:
        import merge_policy as mp  # noqa: E402
        policy = mp.load_policy()
        globs = disclosure_globs(read(AI_DISCLOSURE_RULE))
        gates = list(MAINTAINER_ONLY_PINNED)
        for d in MAINTAINER_ONLY_DIRS:
            found = tracked(d)
            if not found:
                raise OSError("no tracked files under %s" % d)
            gates += found
    except Exception as exc:
        record("C12 merge policy", "INFRA", "could not load (%s)" % exc)
        return
    wrong, loose, open_s = c12_problems(mp, policy, gates, globs)
    check("C12a merge policy samples match expected verdicts", not wrong, "; ".join(wrong))
    check("C12b every gate file is maintainer-only (%d paths)" % len(gates), not loose, str(loose[:8]))
    check("C12c every AI disclosure surface is maintainer-only (%d globs)" % len(globs), globs and not open_s, str(open_s))
    missed = []
    for label, how, glob, probe in C12_BAD:
        bad = json.loads(json.dumps(policy))
        bad["maintainer_only"] = [g for g in bad["maintainer_only"] if g != glob]
        if how == "move_to_ai":
            bad["ai_mergeable"] = bad["ai_mergeable"] + [glob]
        if not any(c12_problems(mp, bad, gates + [probe], globs)[1:]):
            missed.append(label)
    check("C12 self-test catches known-bad policies (%d)" % len(C12_BAD), not missed, str(missed))


def main():
    print("Colorado Startups website contract test")
    try:
        rules, _overlay = cs_site_lint.load_rules_data(RULES, enforce=False)
    except (cs_site_lint.InfraError, OSError, ValueError) as exc:
        print("INFRA: could not load rules (%s)" % exc, file=sys.stderr)
        return EXIT_INFRA
    try:
        c1_selftest()
        c3_paths(rules)
        settings = c4_settings()
        c6_severities(rules)
        c8_wiring(settings)
        c9_workflows()
        c12_merge_policy()
        c10_registry(rules)
    except (KeyError, TypeError, AttributeError) as exc:
        print("INFRA: unexpected rules shape (%s: %s)" % (type(exc).__name__, exc), file=sys.stderr)
        return EXIT_INFRA
    failed = [n for n, s, _ in results if s == "FAIL"]
    infra = [n for n, s, _ in results if s == "INFRA"]
    print()
    if failed:
        print("contract test: FAIL (%d of %d)" % (len(failed), len(results)))
        return EXIT_FAIL
    if infra:
        print("contract test: could not verify %s" % infra)
        return EXIT_INFRA
    print("contract test: PASS (%d contracts)" % len(results))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
