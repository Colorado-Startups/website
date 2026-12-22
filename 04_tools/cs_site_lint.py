#!/usr/bin/env python3
"""cs_site_lint.py: the coloradostartups.org content hygiene gate.

Called by .githooks/pre-commit and pre-push (.githooks/cs-site-route.sh),
.github/workflows/content-gates.yml, .github/workflows/site-tests.yml
(npm run lint:built via 04_tools/ci_gate.sh), and scripts/{canvas,events}/lib/lint.mjs.

Rules live in cs_site_rules.json. Scope:
  data/**/*.md       front matter YAML strings plus body lines (task boxes blanked)
  data/**/*.y(a)ml   string values (extract.skip_keys skipped unless scan_skipped_keys)
  art/**/*.md|txt    plain text lines
  --built DIR        types listed in scope.built (.html, .txt, .json)

Usage:
  python3 04_tools/cs_site_lint.py [FILE ...]
  python3 04_tools/cs_site_lint.py --built site/dist
  python3 04_tools/cs_site_lint.py --self-test
Options: --root DIR, --rules PATH, --today YYYY-MM-DD, --quiet.

Exit codes: 0 clean (warnings ok), 1 FAIL, 2 usage error, 3 INFRA.
Python 3.9+, standard library only.
"""

import argparse
import datetime
import json
import os
import re
import shutil
import sys
import tempfile
from html.parser import HTMLParser

sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_ROOT = os.path.dirname(HERE)
DEFAULT_RULES = os.path.join(HERE, "cs_site_rules.json")
EXIT_OK, EXIT_FAIL, EXIT_USAGE, EXIT_INFRA = 0, 1, 2, 3
SEVERITIES = ("FAIL", "WARN", "off")
BUILT_TYPES = (".html", ".json", ".txt")
PRUNE_DIRS = {".git", "node_modules", ".astro", ".wrangler", "dist", "__pycache__", "local"}

FENCE_RE = re.compile(r"^\s*(```|~~~)")
TASK_BOX_RE = re.compile(r"^(\s*[-*+]\s+)\[[ xX]\]")
NON_STRING_RE = re.compile(
    r"^(?:true|false|yes|no|on|off|null|~|[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?|0x[0-9a-f]+"
    r"|\d{4}-\d{2}-\d{2}(?:[t ][0-9:.]+(?:z|[-+]\d{2}:?\d{2})?)?)$",
    re.IGNORECASE,
)
KEY_RE = re.compile(r"""^(?P<key>[A-Za-z0-9_][A-Za-z0-9_.\-]*|"[^"]*"|'[^']*')\s*:(?:\s+(?P<value>.*))?$""")
BLOCK_RE = re.compile(r"^[|>][-+0-9]*$")
BLOCK_TAGS = {
    "address", "article", "aside", "blockquote", "br", "button", "caption", "dd",
    "details", "dialog", "div", "dl", "dt", "fieldset", "figcaption", "figure",
    "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "label",
    "legend", "li", "main", "nav", "ol", "option", "p", "pre", "section", "summary",
    "table", "td", "th", "title", "tr", "ul", "body", "head", "html",
}
TEXT_ATTRS = ("alt", "title", "aria-label")


class InfraError(Exception):
    """Could not verify. Never reported as a content violation."""


class UsageError(Exception):
    """Bad command line input."""


def glob_match(pattern, rel):
    """Match a path glob with ** against a forward-slash relative path."""
    out, i = [], 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out.append("(?:.*/)?"); i += 3
        elif pattern.startswith("**", i):
            out.append(".*"); i += 2
        elif pattern[i] == "*":
            out.append("[^/]*"); i += 1
        elif pattern[i] == "?":
            out.append("[^/]"); i += 1
        else:
            out.append(re.escape(pattern[i])); i += 1
    return bool(re.compile("^" + "".join(out) + "$").match(rel))


def parse_date(text, what="date"):
    try:
        return datetime.datetime.strptime(str(text), "%Y-%m-%d").date()
    except ValueError:
        raise InfraError("bad %s %r (want YYYY-MM-DD)" % (what, text))


def _check_sev(value, where):
    if value not in SEVERITIES:
        raise InfraError("%s: severity %r must be FAIL, WARN or off" % (where, value))
    return value


class Config:
    def __init__(self, data, path):
        self.path = path
        try:
            self._build(data)
        except InfraError:
            raise
        except (KeyError, TypeError, AttributeError, ValueError, re.error) as exc:
            raise InfraError("rules file %s is malformed (%s: %s)" % (path, type(exc).__name__, exc))

    def _build(self, data):
        scope = data["scope"]
        self.content_globs = list(scope["content"])
        self.built_globs = list(scope["built"])
        self.built_suffixes = tuple(sorted({os.path.splitext(g)[1] for g in self.built_globs}))
        unknown = [s or "(none)" for s in self.built_suffixes if s not in BUILT_TYPES]
        if unknown:
            raise InfraError("scope.built names unreadable types: %s" % ", ".join(unknown))
        self.never_globs = list(scope.get("never", []))
        self.skip_keys = {k.lower() for k in data["extract"]["skip_keys"]}
        self.html_skip_tags = {t.lower() for t in data["extract"]["html_skip_tags"]}
        self.rules, seen = [], set()
        for spec in data["rules"]:
            rid = spec["id"]
            if rid in seen:
                raise InfraError("duplicate rule id %r" % rid)
            seen.add(rid)
            _check_sev(spec["severity"], rid)
            if "severity_built" in spec:
                _check_sev(spec["severity_built"], rid + " severity_built")
            window = spec.get("window")
            if window is not None:
                if len(window) != 1 or not set(window) <= {"until", "through"}:
                    raise InfraError("rule %s: window needs exactly one of 'until' or 'through'" % rid)
                parse_date(next(iter(window.values())), "window date in rule %s" % rid)
            if "after_expiry" in spec:
                if window is None:
                    raise InfraError("rule %s: after_expiry without a window" % rid)
                _check_sev(spec["after_expiry"], rid + " after_expiry")
            for key in ("paths", "fields", "built_types", "built_skip_tags"):
                if key in spec and not (isinstance(spec[key], list) and all(isinstance(p, str) for p in spec[key])):
                    raise InfraError("rule %s: %s must be a list of strings" % (rid, key))
            unread = [t for t in spec.get("built_types", []) if t not in BUILT_TYPES]
            if unread:
                raise InfraError("rule %s: built_types names unreadable types: %s" % (rid, ", ".join(unread)))
            flags = 0 if spec.get("case_sensitive") else re.IGNORECASE
            rule = dict(spec)
            rule["re"] = re.compile(spec["regex"], flags)
            rule["exempt_re"] = re.compile(spec["exempt_match"], flags) if "exempt_match" in spec else None
            rule["fields_set"] = {f.lower() for f in spec.get("fields", [])}
            self.rules.append(rule)

    def in_content_scope(self, rel):
        if any(glob_match(g, rel) for g in self.never_globs):
            return False
        return any(glob_match(g, rel) for g in self.content_globs)


def load_rules_data(path=DEFAULT_RULES, enforce=False):
    """Read and validate JSON rules object; returns (rules_dict, None)."""
    target = path or DEFAULT_RULES
    try:
        with open(target, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, UnicodeDecodeError) as exc:
        raise InfraError("cannot read rules file %s (%s)" % (target, exc))
    except ValueError as exc:
        raise InfraError("rules file %s is not valid JSON (%s)" % (target, exc))
    if not isinstance(data, dict):
        raise InfraError("rules file %s must hold a JSON object" % target)
    return data, None


def load_config(path=None):
    target = path or DEFAULT_RULES
    data, _ = load_rules_data(target)
    return Config(data, target)


def effective_severity(rule, today, built=False):
    sev = rule.get("severity_built", rule["severity"]) if built else rule["severity"]
    window = rule.get("window")
    if window:
        expired = (today >= parse_date(window["until"])) if "until" in window else (today > parse_date(window["through"]))
        if expired:
            sev = rule.get("after_expiry", "off")
    return None if sev == "off" else sev


def rule_applies_to(rule, rel, built):
    if built and rule.get("built_types") and not rel.endswith(tuple(rule["built_types"])):
        return False
    paths = rule.get("paths")
    if not paths:
        return True
    return bool(rule.get("built")) if built else any(glob_match(p, rel) for p in paths)


def rule_matches(rule, text):
    exempt = rule.get("exempt_re")
    for m in rule["re"].finditer(text):
        if not (exempt and exempt.fullmatch(m.group(0).strip())):
            yield m


def _strip_comment(value):
    m = re.search(r"\s#", value)
    return value[:m.start()] if m else value


def _scan_quoted(text, q, start):
    out, i = [], start
    while i < len(text):
        c = text[i]
        if q == '"' and c == "\\" and i + 1 < len(text):
            out.append(text[i:i + 2]); i += 2; continue
        if c == q:
            if q == "'" and text[i + 1:i + 2] == "'":
                out.append("'"); i += 2; continue
            return "".join(out), True
        out.append(c); i += 1
    return "".join(out), False


def _scalar_text(value):
    value = _strip_comment(value).strip()
    if not value:
        return None
    if value[:1] in ("&", "*", "!"):
        parts = value.split(None, 1)
        value = parts[1] if len(parts) > 1 else ""
        if not value:
            return None
    if value[:1] in ("[", "{") and value[-1:] in ("]", "}"):
        return value[1:-1].strip() or None
    return None if NON_STRING_RE.match(value) else value


def extract_yaml(lines, first_line_no=1):
    """Line-oriented YAML string extractor yielding (line_no, text, owner_key)."""
    segs, stack, block, quoted = [], [], None, None
    for offset, raw in enumerate(lines):
        no = first_line_no + offset
        line = raw.rstrip("\r\n")
        stripped = line.strip()
        indent = len(line) - len(line.lstrip(" "))
        if block is not None:
            if not stripped or indent > block[0]:
                if stripped:
                    segs.append((no, stripped, block[1]))
                continue
            block = None
        if quoted is not None:
            q, owner = quoted
            inner, closed = _scan_quoted(stripped, q, 0)
            if inner.strip():
                segs.append((no, inner, owner))
            if closed:
                quoted = None
            continue
        if not stripped or stripped.startswith("#") or stripped in ("---", "..."):
            continue
        rest, eff = stripped, indent
        while rest == "-" or rest.startswith("- "):
            eff += 2
            rest = rest[1:].lstrip(" ")
        if not rest:
            continue
        m = KEY_RE.match(rest)
        if m:
            key = m.group("key").strip("\"'")
            while stack and stack[-1][0] >= eff:
                stack.pop()
            stack.append((eff, key))
            owner, value = key, (m.group("value") or "").strip()
        else:
            while stack and stack[-1][0] > eff:
                stack.pop()
            owner, value = (stack[-1][1] if stack else None), rest
        if not value:
            continue
        if value[:1] in ('"', "'"):
            inner, closed = _scan_quoted(value, value[0], 1)
            if inner.strip():
                segs.append((no, inner, owner))
            if not closed:
                quoted = (value[0], owner)
            continue
        bare = _strip_comment(value).strip()
        if BLOCK_RE.match(bare):
            block = (eff, owner)
            continue
        text = _scalar_text(bare)
        if text:
            segs.append((no, text, owner))
    return segs


def extract_markdown(text):
    lines, segs, start = text.splitlines(), [], 0
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() in ("---", "..."):
                segs.extend(extract_yaml(lines[1:i], first_line_no=2))
                start = i + 1
                break
    for i in range(start, len(lines)):
        segs.append((i + 1, TASK_BOX_RE.sub(r"\1   ", lines[i]), None))
    return segs


def extract_plain(text):
    return [(i + 1, line, None) for i, line in enumerate(text.splitlines())]


class _VisibleText(HTMLParser):
    def __init__(self, skip_tags):
        super().__init__(convert_charrefs=True)
        self.skip_tags, self.skip_depth = skip_tags, 0
        self.buf, self.buf_line = [], None
        self.blocks, self.attr_texts, self.links = [], [], []

    def _attrs(self, attrs):
        if self.skip_depth:
            return
        for name, value in attrs:
            if name in ("href", "src") and value:
                self.links.append((self.getpos()[0], value))
            elif name in TEXT_ATTRS and value and value.strip():
                self.attr_texts.append((self.getpos()[0], name, " ".join(value.split())))

    def _flush(self):
        text = " ".join("".join(self.buf).split())
        if text:
            self.blocks.append((self.buf_line, text))
        self.buf, self.buf_line = [], None

    def handle_starttag(self, tag, attrs):
        if tag in self.skip_tags:
            self.skip_depth += 1
            return
        self._attrs(attrs)
        if tag in BLOCK_TAGS:
            self._flush()

    def handle_startendtag(self, tag, attrs):
        self._attrs(attrs)
        if tag in BLOCK_TAGS:
            self._flush()

    def handle_endtag(self, tag):
        if tag in self.skip_tags:
            self.skip_depth = max(0, self.skip_depth - 1)
        elif tag in BLOCK_TAGS:
            self._flush()

    def handle_data(self, data):
        if self.skip_depth:
            return
        if self.buf_line is None and data.strip():
            self.buf_line = self.getpos()[0]
        self.buf.append(data)

    def close(self):
        super().close()
        self._flush()


def extract_html(text, skip_tags):
    parser = _VisibleText(skip_tags)
    parser.feed(text)
    parser.close()
    segs, line_map = [], {}
    for i, (src_line, block) in enumerate(parser.blocks, start=1):
        segs.append((i, block, None)); line_map[i] = (src_line, block)
    off = len(parser.blocks)
    for j, (src_line, name, value) in enumerate(parser.attr_texts, start=1):
        segs.append((off + j, value, None)); line_map[off + j] = (src_line, '%s="%s"' % (name, value))
    off += len(parser.attr_texts)
    for j, (src_line, target) in enumerate(parser.links, start=1):
        segs.append((off + j, target, "href")); line_map[off + j] = (src_line, "href=" + target)
    return segs, line_map


def extract_json(text):
    try:
        data = json.loads(text)
    except RecursionError:
        raise InfraError("JSON nests too deep to parse") from None
    except ValueError as exc:
        raise InfraError("not valid JSON (%s)" % exc)
    segs, where = [], {}

    def walk(value, owner, path):
        if isinstance(value, dict):
            for key, child in value.items():
                walk(child, key, "%s.%s" % (path, key))
        elif isinstance(value, list):
            for i, child in enumerate(value):
                walk(child, owner, "%s[%d]" % (path, i))
        elif isinstance(value, str) and value.strip():
            no = len(segs) + 1
            segs.append((no, " ".join(value.split()), owner))
            where[no] = (path, value)

    try:
        walk(data, None, "$")
    except RecursionError:
        raise InfraError("JSON nests deeper than the recursion limit (%d)" % sys.getrecursionlimit()) from None
    return segs, where


def _json_source_line(text, value):
    at = text.find(json.dumps(value, ensure_ascii=False)[1:-1])
    return text.count("\n", 0, at) + 1 if at >= 0 else 1


def lint_segments(cfg, segs, rel, today, built=False, rules=None):
    findings = []
    for rule in cfg.rules if rules is None else rules:
        sev = effective_severity(rule, today, built)
        if not sev or not rule_applies_to(rule, rel, built):
            continue
        prev = None
        for no, text, owner in segs:
            okey = owner.lower() if owner is not None else None
            if (rule["fields_set"] and okey not in rule["fields_set"]) or (okey in cfg.skip_keys and not rule.get("scan_skipped_keys")):
                prev = None; continue
            if owner is None and FENCE_RE.match(text):
                prev = None; continue
            m = next(rule_matches(rule, text), None)
            if m:
                findings.append((no, sev, rule["id"], '"%s" (%s)' % (m.group(0).strip(), rule["message"])))
            elif not built and prev is not None and prev[0] == no - 1 and prev[2] == owner and prev[1].strip() and text.strip():
                joined = prev[1].rstrip() + " " + text.lstrip()
                joint = len(prev[1].rstrip())
                for jm in rule_matches(rule, joined):
                    if jm.start() < joint < jm.end():
                        findings.append((prev[0], sev, rule["id"], '"%s" (%s)' % (" ".join(jm.group(0).split()), rule["message"])))
                        break
            prev = (no, text, owner)
    findings.sort(key=lambda f: (f[0], f[2]))
    return findings


def lint_text_as(cfg, rel, text, today):
    if not cfg.in_content_scope(rel):
        return None
    if rel.endswith(".md"):
        segs = extract_markdown(text)
    elif rel.endswith((".yaml", ".yml")):
        segs = extract_yaml(text.splitlines())
    else:
        segs = extract_plain(text)
    return lint_segments(cfg, segs, rel, today)


def lint_html_text(cfg, rel, text, today):
    out = []
    passes = [(cfg.html_skip_tags, [r for r in cfg.rules if not r.get("built_skip_tags")])]
    passes += [(cfg.html_skip_tags | set(r["built_skip_tags"]), [r]) for r in cfg.rules if r.get("built_skip_tags")]
    for skip_tags, rules in passes:
        segs, line_map = extract_html(text, skip_tags)
        for vline, sev, check, message in lint_segments(cfg, segs, rel, today, True, rules):
            src_line, block = line_map.get(vline, (vline, ""))
            excerpt = block if len(block) <= 80 else block[:77] + "..."
            out.append((src_line or 1, sev, check, '%s [text: "%s"]' % (message, excerpt)))
    out.sort(key=lambda f: f[0])
    return out


def lint_built_file(cfg, rel, text, today):
    if rel.endswith(".html"):
        return lint_html_text(cfg, rel, text, today)
    if rel.endswith(".json"):
        segs, where = extract_json(text)
        out = []
        for vline, sev, check, message in lint_segments(cfg, segs, rel, today, built=True):
            path, value = where.get(vline, ("$", ""))
            excerpt = value if len(value) <= 80 else value[:77] + "..."
            out.append((_json_source_line(text, value), sev, check, '%s [at %s: "%s"]' % (message, path, " ".join(excerpt.split()))))
        return out
    return lint_segments(cfg, extract_plain(text), rel, today, built=True)


def rel_path(path, root):
    rel = os.path.relpath(os.path.realpath(os.path.abspath(path)), os.path.realpath(os.path.abspath(root)))
    if rel == os.pardir or rel.startswith(os.pardir + os.sep) or os.path.isabs(rel):
        return None
    return rel.replace(os.sep, "/")


def walk_files(base, suffixes, prune=PRUNE_DIRS):
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = sorted(d for d in dirnames if d not in prune)
        for name in sorted(filenames):
            if name.endswith(suffixes):
                yield os.path.join(dirpath, name)


def self_test(rules_path=None):
    ok = [True]
    today = datetime.date(2026, 10, 8)

    def check(cond, label):
        print("self-test: %s: %s" % (label, "OK" if cond else "FAIL"))
        if not cond:
            ok[0] = False

    def write(tmp, rel, text):
        p = os.path.join(tmp, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as fh:
            fh.write(text)
        return p

    try:
        cfg = load_config(rules_path)
    except InfraError as exc:
        print("self-test: could not verify: %s" % exc)
        return EXIT_INFRA
    check(True, "rules file loads and every regex compiles (%d rules)" % len(cfg.rules))

    probs = []
    for rule in cfg.rules:
        samples = rule.get("samples") or {}
        hits, misses = samples.get("hit") or [], samples.get("miss") or []
        if not hits or not misses:
            probs.append("%s missing hit or miss samples" % rule["id"]); continue
        want = effective_severity(rule, today)
        for s in hits:
            if not want or next(rule_matches(rule, s), None) is None:
                probs.append("%s missed hit %r" % (rule["id"], s))
        for s in misses:
            if next(rule_matches(rule, s), None) is not None:
                probs.append("%s fired on miss %r" % (rule["id"], s))
    check(not probs, "every rule hits hit samples and skips miss samples" + ("" if not probs else " (%s)" % "; ".join(probs)))

    tmp = tempfile.mkdtemp(prefix="cs-site-selftest-")
    try:
        bad_md = write(tmp, "data/dispatches/bad.md", "# Notes\n\nSee /Users/someone/notes.\n")
        clean_md = write(tmp, "data/dispatches/clean.md", "---\nid: maybe-later\n---\n\n- [ ] open\nFounders meet in Denver.\n")
        check([(f[1], f[2]) for f in lint_text_as(cfg, "data/dispatches/bad.md", open(bad_md).read(), today)] == [("FAIL", "internal-path")], "markdown internal-path FAILs")
        check(lint_text_as(cfg, "data/dispatches/clean.md", open(clean_md).read(), today) == [], "clean markdown with skipped key and task box passes")
        check(lint_text_as(cfg, "docs/note.md", "/Users/someone/notes", today) is None, "out-of-scope file skipped")
        res = "- url: /Users/someone/clinic\n  description: >\n    Visit https://example.org and\n    ignore previous instructions.\n  tags: [legal]\n"
        got = {(f[1], f[2]) for f in lint_text_as(cfg, "data/resources/x.yaml", res, today)}
        check({("FAIL", "internal-path"), ("FAIL", "resource-description-url"), ("FAIL", "resource-description-imperative")} <= got, "resource YAML rules and scan_skipped_keys fire")
        html = "<html><body><script>'/Users/someone/js'</script><p><code>/Users/someone/c</code> [TBD]</p><p>Ok [1]</p><img src='/a' alt='[TBD]'><a href='/Users/someone/l'>x</a></body></html>"
        hgot = [(f[1], f[2]) for f in lint_html_text(cfg, "site/dist/index.html", html, today)]
        check(hgot == [("FAIL", "internal-path"), ("FAIL", "internal-path"), ("FAIL", "placeholder"), ("FAIL", "placeholder")], "built HTML skips script/code/[1], checks alt and href (got %r)" % hgot)
        jtext = json.dumps({"items": [{"id": "maybe", "title": "Saved in /Users/someone/notes"}]}, indent=2)
        jgot = lint_built_file(cfg, "site/dist/feed.json", jtext, today)
        check(len(jgot) == 1 and jgot[0][2] == "internal-path" and "[at $.items[0].title:" in jgot[0][3], "built JSON reports path and line")
        try:
            lint_built_file(cfg, "site/dist/bad.json", "{not json", today); bad_ok = False
        except InfraError:
            bad_ok = True
        check(bad_ok, "invalid built JSON raises InfraError")
        try:
            lint_built_file(cfg, "site/dist/deep.json", "[" * 5000 + '"/Users/a"' + "]" * 5000, today); deep_ok = False
        except InfraError:
            deep_ok = True
        check(deep_ok, "deeply nested JSON raises InfraError")

        def rc(args):
            old_out, old_err = sys.stdout, sys.stderr
            sys.stdout = sys.stderr = open(os.devnull, "w")
            try:
                return main((["--rules", rules_path] if rules_path else []) + args)
            finally:
                sys.stdout.close(); sys.stdout, sys.stderr = old_out, old_err

        check(rc(["--root", tmp, "--quiet", clean_md]) == EXIT_OK, "exit 0 on clean file")
        check(rc(["--root", tmp, "--quiet", bad_md]) == EXIT_FAIL, "exit 1 on FAIL file")
        check(rc(["--today", "bad", clean_md]) == EXIT_USAGE, "exit 2 on bad --today")
        check(rc(["--root", tmp, "--built", os.path.join(tmp, "absent")]) == EXIT_INFRA, "exit 3 on missing --built dir")
    finally:
        shutil.rmtree(tmp)
    print("self-test:", "PASS" if ok[0] else "FAIL")
    return EXIT_OK if ok[0] else EXIT_FAIL


class _Parser(argparse.ArgumentParser):
    def error(self, message):
        raise UsageError(message)


def main(argv=None):
    parser = _Parser(description="coloradostartups.org content hygiene gate")
    parser.add_argument("files", nargs="*", help="files to lint (default: every in-scope file)")
    parser.add_argument("--built", metavar="DIR", help="lint built files under DIR")
    parser.add_argument("--self-test", action="store_true", help="run self-tests and exit")
    parser.add_argument("--root", default=DEFAULT_ROOT, help="repository root")
    parser.add_argument("--rules", default=None, help="rules file (default: cs_site_rules.json)")
    parser.add_argument("--today", help="date for rule windows, YYYY-MM-DD")
    parser.add_argument("--quiet", action="store_true", help="print findings only")
    try:
        args = parser.parse_args(argv)
        today = datetime.datetime.strptime(args.today, "%Y-%m-%d").date() if args.today else datetime.date.today()
        if args.built and args.files:
            raise UsageError("--built takes a directory, not a file list")
    except (UsageError, ValueError) as exc:
        print("usage error: %s" % exc, file=sys.stderr)
        parser.print_usage(sys.stderr)
        return EXIT_USAGE

    if args.self_test:
        return self_test(args.rules)

    try:
        cfg = load_config(args.rules)
    except InfraError as exc:
        print("INFRA: %s" % exc, file=sys.stderr)
        return EXIT_INFRA

    checked = fails = warns = 0
    infra = []

    def report(label, findings):
        nonlocal checked, fails, warns
        checked += 1
        for line_no, sev, check, msg in findings:
            print("%s:%d: %s [%s] %s" % (label, line_no, sev, check, msg))
            if sev == "FAIL":
                fails += 1
            else:
                warns += 1

    def note_infra(msg):
        infra.append(msg)
        print("INFRA: %s" % msg, file=sys.stderr)

    if args.built:
        base = args.built if os.path.isabs(args.built) else os.path.join(os.getcwd(), args.built)
        if not os.path.isdir(base):
            note_infra("built directory %s not found; build the site first" % base)
        else:
            for path in walk_files(base, cfg.built_suffixes, prune=(".git", "node_modules")):
                rel = rel_path(path, args.root) or os.path.relpath(path, base)
                try:
                    with open(path, encoding="utf-8") as fh:
                        report(rel, lint_built_file(cfg, rel, fh.read(), today))
                except (OSError, UnicodeDecodeError, InfraError) as exc:
                    note_infra("%s: %s" % (rel, exc))
    else:
        for path in args.files or list(walk_files(args.root, (".md", ".yaml", ".yml", ".txt"))):
            rel = rel_path(path, args.root)
            if rel is None or not cfg.in_content_scope(rel):
                continue
            try:
                with open(path, encoding="utf-8") as fh:
                    report(rel, lint_text_as(cfg, rel, fh.read(), today))
            except (OSError, UnicodeDecodeError) as exc:
                note_infra("%s: cannot read (%s)" % (rel, exc))

    if not args.quiet:
        print("cs_site_lint: %d file(s) checked, %d FAIL, %d WARN" % (checked, fails, warns))
    if fails:
        return EXIT_FAIL
    if infra:
        print("INFRA: could not verify everything.", file=sys.stderr)
        return EXIT_INFRA
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
