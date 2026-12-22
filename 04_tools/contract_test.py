#!/usr/bin/env python3
"""contract_test.py: assert the gates, the settings and the prose still agree.

Required by ~/.claude/rules/writing-and-gates.md:

  "Rules belong in data, not in a regex. ... Have a test assert that every
   human-facing surface still agrees with it."
  "Exempt lists are a smell. ... If you need one, it needs its own contract
   test."
  "A comment claiming a call site that the settings file does not wire is a
   defect in its own right. Check the settings file, not the header comment."

cs_site_lint.py --self-test tests each rule. This file tests what goes wrong
between files:

  C1  Every rule has a hit and a miss sample, and the lint self-test passes.
  C3  Every rule path glob lands inside scope.content.
  C4  .claude/settings.json denies every gate bypass an agent could reach for.
  C5  Every hook wired in .claude/settings.json and every file in .githooks/
      is named in the gate table (GATE_TABLE, a path-scoped rule since
      2026-11-03) with the right fires/waits wording. FAIL when that file is
      absent, since deleting the table must not pass the contract that
      protects it. C5 has its own seeded samples.
  C6  Every severity in the rules file is FAIL, WARN or off.
  C8  Every wired hook exists, is executable and says in its header where it
      is wired; every hook on disk is wired; the git hooks are executable.
  C9  No workflow reimplements a check inline, each says it is advisory or required, and
      every lint call (not --self-test) starts with bash 04_tools/ci_gate.sh.
      The C9c matcher has its own seeded samples.
  C10 Every not-lintable rule names who enforces it.
  C12 The merge policy's samples pass; every tracked file under .github,
      .githooks, .claude and 04_tools, plus pinned manifests, build files and
      .claude/settings.json, is maintainer-only by an explicit rule; every glob
      in .claude/rules/ai-disclosure.md is maintainer-only, verbatim or under a
      broader folder glob (#552, #626). C12 has seeded bad inputs (C12_BAD),
      each of which must be flagged. A gate folder with no tracked files is
      INFRA.

The rules come from cs_site_lint.load_rules_data().

Usage:  python3 04_tools/contract_test.py
Exit:   0 every contract holds, 1 a contract is broken, 3 could not check.
"""

import json
import os
import re
import subprocess
import sys

# No __pycache__ in the repo: these tools run from hooks on every commit.
sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RULES = os.path.join(HERE, "cs_site_rules.json")

EXIT_OK, EXIT_FAIL, EXIT_INFRA = 0, 1, 3

# C4. Bypasses an agent must not run. A person who needs one runs it in their
# own terminal and says why (house rule: a gate an agent can skip is not a gate).
REQUIRED_DENY = [
    "Bash(git commit --no-verify:*)",
    "Bash(git commit -n:*)",
    "Bash(git push --no-verify:*)",
    "Bash(git push --force:*)",
    "Bash(git push -f:*)",
    "Bash(git push origin main:*)",
    "Bash(git reset --hard:*)",
    # No agent approves a pull request (open-source plan, #552).
    "Bash(gh pr review:*)",
]

# C12. Paths that must stay maintainer-only by an explicit maintainer_only
# rule. Every tracked file under the folders below is checked too, so a new
# hook, workflow or setting is covered, and so are the AI disclosure surfaces
# (a person checks them).
MAINTAINER_ONLY_PINNED = [
    "package.json", "site/package.json", "package-lock.json", "site/wrangler.jsonc",
    "site/astro.config.mjs", "site/worker/index.ts", "workers/communitas/src/index.ts",
    "packages/shared/src/team.ts", "site/migrations/0001_init.sql", "scripts/people/overlay.mjs",
    "data/team/people.yaml", "site/src/content.config.ts", ".claude/settings.json",
]
MAINTAINER_ONLY_DIRS = [".github", ".githooks", ".claude", "04_tools"]
AI_DISCLOSURE_RULE = ".claude/rules/ai-disclosure.md"

# C12 seeded bad inputs: each is the real policy with one change that must be
# caught. House rule: every gate ships a self-test with a known-bad and a
# known-clean sample. (label, how, glob, probe path)
C12_BAD = [
    ("data/team/** dropped from maintainer_only", "drop_maintainer", "data/team/**", "data/team/people.yaml"),
    (".github/** moved to ai_mergeable only", "move_to_ai", ".github/**", ".github/workflows/site-tests.yml"),
]

# C5. Where the gate table lives: a rule that loads only when a gate file is
# open, so the table costs no tokens on other turns.
GATE_TABLE = ".claude/rules/site-gates.md"
# C5. What the gate table must say for each wiring type.
EVENT_WORDS = {
    "SessionStart": ["session start"],
    "SessionEnd": ["session end"],
    "Stop": ["stop"],
    "UserPromptSubmit": ["prompt"],
}
EVENT_BLOCKS = {"PreToolUse": "yes", "PostToolUse": "no", "SessionStart": "no",
                "SessionEnd": "no", "Stop": "no", "UserPromptSubmit": "no"}
GITHOOK_WORDS = {"pre-commit": (["commit"], "yes"), "pre-push": (["push"], "yes"),
                 "commit-msg": (["commit"], "yes")}

# C5. Seeded samples for the gate table check: one wired hook and one git
# hook, a table that names both correctly, and the ways a table goes wrong.
C5_SETTINGS = {"hooks": {"PostToolUse": [{"matcher": "Write|Edit", "hooks": [
    {"command": "bash .claude/hooks/sample-guard.sh"}]}]}}
C5_GITHOOKS = ["pre-commit"]
C5_CLEAN = """| Gate | When | Blocking |
| --- | --- | --- |
| `.claude/hooks/sample-guard.sh` | **Fires** on every Write and Edit | No, advisory |
| `.githooks/pre-commit` | **Fires** on every commit | Yes |
"""
C5_BAD = [
    ("absent gate table", None),
    ("no gate table", "# Project\n\nNo table here.\n"),
    ("a wired hook left out", C5_CLEAN.replace("| `.claude/hooks/sample-guard.sh` | **Fires** on every Write and Edit | No, advisory |\n", "")),
    ("a wired hook that waits", C5_CLEAN.replace("**Fires** on every Write", "**Waits** for every Write")),
    ("a git hook marked not blocking", C5_CLEAN.replace("on every commit | Yes", "on every commit | No")),
]

# C9c. A workflow line that runs the content lint must start with ci_gate.sh,
# the one definition of how CI reads its exit code (3 warns and passes).
CI_GATE = "04_tools/ci_gate.sh"
CI_GATE_PREFIX = "bash %s " % CI_GATE
LINT_CALL_RE = re.compile(r"npm\b.*\brun\b.*\blint:(?:built|content)\b|cs_site_lint\.py")
YAML_RUN_PREFIX_RE = re.compile(r"^(?:-\s+)?(?:run:\s*)?")
# Seeded samples for the C9c matcher. House rule: every gate ships a
# self-test with a known-bad and a known-clean sample.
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

results = []


def record(name, status, detail=""):
    """Print one contract's result and keep it for the summary."""
    results.append((name, status, detail))
    label = {"OK": "OK  ", "FAIL": "FAIL", "SKIP": "SKIP", "INFRA": "INFRA"}[status]
    line = "  %s %s" % (label, name)
    if detail and status != "OK":
        line += ": " + detail
    print(line)


def check(name, ok, detail=""):
    """Record OK when ok is true, else FAIL; returns ok."""
    record(name, "OK" if ok else "FAIL", detail)
    return ok


def path(rel):
    """The absolute path of a repo-relative path."""
    return os.path.join(REPO, rel)


def read(rel):
    """A repo file's text, by repo-relative path."""
    with open(path(rel), encoding="utf-8") as fh:
        return fh.read()


def load_json(p):
    """A JSON file's parsed value."""
    with open(p, encoding="utf-8") as fh:
        return json.load(fh)


def import_lint():
    """The content lint module, imported from beside this file."""
    sys.path.insert(0, HERE)
    import cs_site_lint  # noqa: E402
    return cs_site_lint


# --------------------------------------------------------------------------


def c1_selftest():
    """C1: cs_site_lint.py --self-test passes."""
    # The lint's self-test also fails a rule with no hit or no miss sample.
    try:
        proc = subprocess.run([sys.executable, os.path.join(HERE, "cs_site_lint.py"), "--self-test"],
                              capture_output=True, text=True, timeout=120)
    except (OSError, subprocess.SubprocessError) as exc:
        record("C1 cs_site_lint.py --self-test passes", "INFRA", "could not run (%s)" % exc)
        return
    if proc.returncode == 0:
        record("C1 cs_site_lint.py --self-test passes", "OK")
    elif proc.returncode == EXIT_INFRA:
        record("C1 cs_site_lint.py --self-test passes", "INFRA",
               "self-test could not verify: %s" % proc.stdout.strip().splitlines()[-1:])
    else:
        bad = [l.strip() for l in proc.stdout.splitlines()
               if l.rstrip().endswith(": FAIL") or l.startswith("  ")]
        record("C1 cs_site_lint.py --self-test passes", "FAIL", "; ".join(bad[:8]))


def c3_paths(rules, lint):
    """C3: every rule path glob lands inside scope.content."""
    scope = rules["scope"]["content"]
    never = rules["scope"].get("never", [])
    exts = sorted(set(os.path.splitext(g)[1] for g in scope if os.path.splitext(g)[1]))
    outside = []
    for rule in rules["rules"]:
        for glob in rule.get("paths", []):
            base = glob.replace("**/", "s/").replace("**", "s/sample").replace("*", "sample")
            cands = [base]
            if not os.path.splitext(base.rsplit("/", 1)[-1])[1]:
                cands += [base + e for e in exts] + [base + "/sample" + e for e in exts]
            hit = any(lint.glob_match(glob, c)
                      and any(lint.glob_match(s, c) for s in scope)
                      and not any(lint.glob_match(n, c) for n in never)
                      for c in cands)
            if not hit:
                outside.append("%s: %s" % (rule["id"], glob))
    check("C3b every rule path glob lands inside scope.content", not outside,
          "never reached by the lint: %s" % outside)


def c4_settings():
    """C4: .claude/settings.json denies every agent bypass; returns the settings, or None."""
    rel = ".claude/settings.json"
    if not os.path.isfile(path(rel)):
        check("C4 settings deny every agent bypass", False, "%s is absent" % rel)
        return None
    try:
        settings = load_json(path(rel))
    except ValueError as exc:
        check("C4 settings deny every agent bypass", False, "%s is not valid JSON (%s)" % (rel, exc))
        return None
    deny = set((settings.get("permissions") or {}).get("deny", []))
    missing = [d for d in REQUIRED_DENY if d not in deny]
    check("C4 settings deny every agent bypass", not missing, "missing from deny: %s" % missing)
    return settings


def wired_hooks(settings):
    """[(hook_file_name, event, matcher)] from the settings file itself."""
    out = []
    for event, groups in (settings.get("hooks") or {}).items():
        for group in groups or []:
            matcher = group.get("matcher", "")
            for hook in group.get("hooks", []):
                for name in re.findall(r"\.claude/hooks/([A-Za-z0-9._-]+)", hook.get("command", "")):
                    out.append((name, event, matcher))
    return out


def gate_table(text):
    """Rows of the first markdown table headed Gate | When | Blocking."""
    rows = []
    in_table = False
    for line in text.splitlines():
        s = line.strip()
        if not s.startswith("|"):
            if in_table:
                break
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if not in_table:
            if [c.lower() for c in cells] == ["gate", "when", "blocking"]:
                in_table = True
            continue
        if all(set(c) <= set("-: ") for c in cells):
            continue
        rows.append(cells + [""] * (3 - len(cells)))
    return rows


def c5_problems(text, settings, githooks):
    """What is wrong with a gate table, as a list of strings.

    text is GATE_TABLE's file, or None when it is absent. settings is the
    parsed .claude/settings.json (or None) and githooks the file names in
    .githooks/. The real files and the C5 samples both go through this
    function.
    """
    if text is None:
        return ["%s is absent, so nothing names the wired gates" % GATE_TABLE]
    rows = gate_table(text)
    if not rows:
        return ["no table headed 'Gate | When | Blocking' in %s" % GATE_TABLE]
    expectations = []  # (name, words, blocking or None)
    for name, event, matcher in (wired_hooks(settings) if settings else []):
        words = [m for m in matcher.split("|") if m] if event in ("PreToolUse", "PostToolUse") \
            else EVENT_WORDS.get(event, [])
        expectations.append((name, words, EVENT_BLOCKS.get(event)))
    for name in githooks:
        words, blocking = GITHOOK_WORDS.get(name, ([], None))
        expectations.append((name, words, blocking))

    problems = []
    for name, words, blocking in expectations:
        matching = [r for r in rows if name in r[0]]
        if not matching:
            problems.append("%s is not named in the Gate column" % name)
            continue
        gate, when, blocks = matching[0][:3]
        low = when.lower()
        if not re.search(r"\bfires?\b", low) or re.search(r"\bwaits?\b", low):
            problems.append("%s: When says %r; a wired gate fires" % (name, when))
        for w in words:
            if w.lower() not in low:
                problems.append("%s: When should mention %r (got %r)" % (name, w, when))
        if blocking and not blocks.lower().lstrip("* ").startswith(blocking):
            problems.append("%s: Blocking should start with %r (got %r)" % (name, blocking.title(), blocks))
    return problems


def c5_selftest():
    """C5 self-test: the gate table check flags every known-bad sample and passes the clean one."""
    wrong = ["missed known-bad %r" % label for label, text in C5_BAD
             if not c5_problems(text, C5_SETTINGS, C5_GITHOOKS)]
    clean = c5_problems(C5_CLEAN, C5_SETTINGS, C5_GITHOOKS)
    if clean:
        wrong.append("flagged known-clean: %s" % "; ".join(clean))
    check("C5 self-test: the table check flags every known-bad sample and passes the known-clean one",
          not wrong, "; ".join(wrong))


def c5_gate_table(settings):
    """C5: the gate table in site-gates.md names every wired gate."""
    c5_selftest()
    text = read(GATE_TABLE) if os.path.isfile(path(GATE_TABLE)) else None
    githooks = path(".githooks")
    names = sorted(os.listdir(githooks)) if os.path.isdir(githooks) else []
    problems = c5_problems(text, settings, names)
    check("C5 gate table names every wired gate", not problems, "; ".join(problems))


def c6_severities(rules):
    """C6a: every severity in the rules file is FAIL, WARN or off."""
    bad = []
    for r in rules["rules"]:
        for field in ("severity", "severity_built", "after_expiry"):
            if field in r and r[field] not in ("FAIL", "WARN", "off"):
                bad.append("%s.%s=%r" % (r["id"], field, r[field]))
    check("C6a every severity is FAIL, WARN or off", not bad, ", ".join(bad))


def c8_wiring(settings):
    """C8: every wired hook exists, is executable, and its header matches the settings."""
    if settings is None:
        check("C8 hook wiring", False, ".claude/settings.json unreadable")
        return
    wired = wired_hooks(settings)
    problems = []
    for name, event, _matcher in wired:
        rel = ".claude/hooks/" + name
        if not os.path.isfile(path(rel)):
            problems.append("%s is wired but absent" % rel)
            continue
        if not os.access(path(rel), os.X_OK):
            problems.append("%s is not executable" % rel)
        claims = re.findall(r"Wired in \.claude/settings\.json under ([A-Za-z]+)", read(rel))
        if not claims:
            problems.append("%s header does not say where it is wired" % rel)
        elif any(c != event for c in claims):
            problems.append("%s header claims %s; settings wire it under %s" % (rel, claims, event))
    hooks_dir = path(".claude/hooks")
    on_disk = set(n for n in os.listdir(hooks_dir) if n.endswith(".sh")) if os.path.isdir(hooks_dir) else set()
    unwired = sorted(on_disk - set(n for n, _, _ in wired))
    if unwired:
        problems.append("on disk but never fires: %s" % unwired)
    for name in ("pre-commit", "pre-push"):
        rel = ".githooks/" + name
        if not os.path.isfile(path(rel)):
            problems.append("%s is absent" % rel)
        elif not os.access(path(rel), os.X_OK):
            problems.append("%s is not executable, so git skips it" % rel)
    check("C8 hooks exist, are executable, and headers match settings", not problems, "; ".join(problems))


def bare_lint_call(line):
    """True when a workflow line runs the content lint without ci_gate.sh first.

    The real workflows and the C9C samples both go through this function.
    Comment lines are skipped. A --self-test call stays bare on purpose
    (04_tools/README.md, Exit contract). A leading YAML list dash or 'run:'
    key is dropped before the prefix test.
    """
    s = line.strip()
    if s.startswith("#") or "--self-test" in s or not LINT_CALL_RE.search(s):
        return False
    return not YAML_RUN_PREFIX_RE.sub("", s, count=1).startswith(CI_GATE_PREFIX)


def c9c_selftest():
    """C9c self-test: the bare lint call matcher flags every known-bad sample and no clean one."""
    wrong = ["missed known-bad %r" % s for s in C9C_BAD if not bare_lint_call(s)]
    wrong += ["flagged known-clean %r" % s for s in C9C_CLEAN if bare_lint_call(s)]
    check("C9c self-test: the matcher flags every known-bad sample and passes every known-clean one",
          not wrong, "; ".join(wrong))


def c9_workflows():
    """C9: workflows call 04_tools instead of inline checks, and say whether they block."""
    wf_dir = path(".github/workflows")
    if not os.path.isdir(wf_dir):
        check("C9 workflows call 04_tools and say they are advisory", False, ".github/workflows is absent")
        return
    inline, unlabeled, bare = [], [], []
    for name in sorted(os.listdir(wf_dir)):
        if not name.endswith((".yml", ".yaml")):
            continue
        body = read(".github/workflows/" + name)
        if re.search("grep[^\\n]*(\u2014|\u2013|em.dash|ironforge|coloradoai|crunchbase)", body, re.I):
            inline.append(name)
        header = "\n".join(l for l in body.splitlines()[:30] if l.lstrip().startswith("#"))
        # A ruleset can require a check (main: required checks, 2026-11-03),
        # so a header says either ADVISORY or REQUIRED: which one it is.
        if "ADVISORY" not in header and "REQUIRED" not in header:
            unlabeled.append(name)
        bare += ["%s:%d" % (name, no) for no, line in enumerate(body.splitlines(), 1)
                 if bare_lint_call(line)]
    check("C9a no workflow reimplements a check inline", not inline, "inline check logic in %s" % inline)
    check("C9b every workflow header says ADVISORY or REQUIRED", not unlabeled, "missing in %s" % unlabeled)
    c9c_selftest()
    if not os.path.isfile(path(CI_GATE)):
        bare.append("%s is absent" % CI_GATE)
    check("C9c every workflow lint call starts with '%s'" % CI_GATE_PREFIX.strip(), not bare,
          "lint call without the wrapper (exit 3 would turn the run red) at %s" % bare)


def import_tool(name):
    """A tool module from beside this file, by name."""
    sys.path.insert(0, HERE)
    return __import__(name)


def tracked(*paths):
    """Tracked files, from the index, so untracked folders (worktrees) never count."""
    out = subprocess.run(["git", "-C", REPO, "ls-files", "-z", "--"] + list(paths), capture_output=True, timeout=60)
    if out.returncode != 0:
        raise OSError(out.stderr.decode()[:200])
    return [p for p in out.stdout.decode().split("\0") if p]


def disclosure_globs(text):
    """The path globs in a rule file's front matter: double-quoted, single-quoted or bare."""
    front = text.split("---")[1]
    items = re.findall(r"""^\s*-\s*(?:"([^"]+)"|'([^']+)'|([^\s"'#][^#]*?))\s*$""", front, re.M)
    return [a or b or c for a, b, c in items]


def covered(glob, maintainer):
    """A disclosure glob is maintainer-only verbatim, or under a broader folder glob."""
    return glob in maintainer or any(m.endswith("/**") and glob.startswith(m[:-2]) for m in maintainer)


def c12_problems(mp, policy, gates, globs):
    """(sample verdicts that are wrong, gate paths not maintainer-only, open disclosure surfaces)."""
    wrong = []
    for key, want in (("ai_mergeable", mp.EXIT_MERGEABLE), ("maintainer_only", mp.EXIT_WAITS),
                      ("default_deny", mp.EXIT_WAITS), ("refused", mp.EXIT_WAITS)):
        for paths in policy.get("samples", {}).get(key, []):
            if mp.verdict(policy, paths)[0] != want:
                wrong.append("%r should be %s" % (paths, key))
    loose = sorted(g for g in gates if not (mp.why_blocked(policy, g) or "").startswith("maintainer-only"))
    # A sample path inside each glob, made the way C3b makes them, and the glob itself.
    open_surfaces = [g for g in globs
                     if not covered(g, policy["maintainer_only"])
                     or not (mp.why_blocked(policy, g.replace("**/", "s/").replace("**", "s/sample")
                                            .replace("*", "sample")) or "").startswith("maintainer-only")]
    return wrong, loose, open_surfaces


def seeded(obj, how, glob):
    """A copy of the policy with one known-bad change."""
    o = json.loads(json.dumps(obj))
    if how in ("drop_maintainer", "move_to_ai"):
        o["maintainer_only"] = [g for g in o["maintainer_only"] if g != glob]
    if how == "move_to_ai":
        o["ai_mergeable"] = o["ai_mergeable"] + [glob]
    return o


def c12_merge_policy():
    """C12: the merge policy agrees with the gate files and AI disclosure surfaces."""
    try:
        mp = import_tool("merge_policy")
        policy = mp.load_policy()
        globs = disclosure_globs(read(AI_DISCLOSURE_RULE))
        gates = list(MAINTAINER_ONLY_PINNED)
        for d in MAINTAINER_ONLY_DIRS:
            found = tracked(d)
            if not found:
                raise OSError("no tracked files under %s, a gate folder" % d)
            gates += found
    except Exception as exc:  # the tool's InfraError, git missing, a missing gate folder or rule file
        record("C12 merge policy", "INFRA", "could not load (%s)" % exc)
        return

    wrong, loose, open_surfaces = c12_problems(mp, policy, gates, globs)
    check("C12a the merge policy's samples give their verdicts", not wrong, "; ".join(wrong))
    check("C12b every gate file is maintainer-only by an explicit rule (%d paths)" % len(gates), not loose,
          "not pinned maintainer-only: %s" % loose[:8])
    check("C12c every AI disclosure surface is maintainer-only, verbatim or under a broader glob (%d globs)"
          % len(globs), globs and not open_surfaces, "open: %s" % open_surfaces)

    missed = []
    for label, how, glob, probe in C12_BAD:
        bad = seeded(policy, how, glob)
        if not any(c12_problems(mp, bad, gates + [probe], globs)[1:]):
            missed.append(label)
    check("C12 self-test: every known-bad policy is flagged (%d)" % len(C12_BAD),
          not missed, "missed: %s" % missed)


def c10_registry(rules):
    """C10b: every not-lintable rule names its enforcer."""
    bare = [n.get("id", "?") for n in rules.get("not_lintable", []) if not n.get("enforced_by")]
    check("C10b every not-lintable rule names who enforces it", not bare, "no enforced_by: %s" % bare)


def load_errors():
    """What loading can raise: the lint's InfraError once the lint imported."""
    lint = sys.modules.get("cs_site_lint")
    return (OSError, ValueError, ImportError, AttributeError) + ((lint.InfraError,) if lint else ())


def main():
    """Run every contract; returns the exit code."""
    print("Colorado Startups website contract test")
    try:
        lint = import_lint()
        rules, _overlay_path = lint.load_rules_data(RULES, enforce=False)
    except load_errors() as exc:
        print("INFRA: could not load the rules or the lint (%s)" % exc, file=sys.stderr)
        print("INFRA: could not verify, which is not the same as verified and red.", file=sys.stderr)
        return EXIT_INFRA
    try:
        c1_selftest()
        c3_paths(rules, lint)
        settings = c4_settings()
        c5_gate_table(settings)
        c6_severities(rules)
        c8_wiring(settings)
        c9_workflows()
        c12_merge_policy()
        c10_registry(rules)
    except (KeyError, TypeError, AttributeError) as exc:
        print("INFRA: rules file shape is not what the contract test expects (%s: %s)"
              % (type(exc).__name__, exc), file=sys.stderr)
        return EXIT_INFRA

    failed = [n for n, s, _ in results if s == "FAIL"]
    infra = [n for n, s, _ in results if s == "INFRA"]
    skipped = [n for n, s, _ in results if s == "SKIP"]
    print()
    if failed:
        print("contract test: FAIL (%d of %d)" % (len(failed), len(results)))
        for n in failed:
            print("  broken: %s" % n)
        return EXIT_FAIL
    if infra:
        print("contract test: could not verify %s" % infra)
        return EXIT_INFRA
    print("contract test: PASS (%d contracts, %d skipped)" % (len(results), len(skipped)))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
