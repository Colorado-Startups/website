#!/usr/bin/env bash
# cs-site-session-start.sh: SessionStart hook (.claude/settings.json).
# Sets repo-local core.hooksPath=.githooks unless a repo/worktree config sets it,
# verifies hooks are executable, and delegates worktree node_modules seeding to
# scripts/worktree_deps.py. Ruleset 27158066 enforces required CI on main.
# Prints only actionable lines; always exits 0.

set -uo pipefail

HOOK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." 2>/dev/null && pwd)"
SESSION_DIR=""
if [ -n "$HOOK_ROOT" ] && [ -f "$HOOK_ROOT/scripts/worktree_deps.py" ] && command -v python3 >/dev/null 2>&1; then
  SESSION_DIR="$(python3 -I "$HOOK_ROOT/scripts/worktree_deps.py" --session-dir 2>/dev/null)"
fi
moved=""
for dir in "$SESSION_DIR" "${CLAUDE_PROJECT_DIR:-}" "$(pwd)"; do
  if [ -n "$dir" ] && cd "$dir" 2>/dev/null; then
    moved=1
    break
  fi
done
[ -n "$moved" ] || exit 0

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "cs-site: not a git checkout; git hooks not configured"
  exit 0
fi
if [ ! -d .githooks ]; then
  echo "cs-site: .githooks/ is missing; git hooks not configured"
  exit 0
fi

# These are the hooks git runs from core.hooksPath. Another .githooks path
# counts only when both match this checkout's copy and are executable.
HOOK_FILES="pre-commit pre-push"

# differing_hooks DIR: print each hook file in DIR that is missing, differs
# from this checkout's .githooks copy byte for byte, or is not executable.
# Prints nothing when all pass.
differing_hooks() {
  local dir="$1" f out=""
  for f in $HOOK_FILES; do
    if [ ! -f "$dir/$f" ] || [ ! -f ".githooks/$f" ] || ! cmp -s "$dir/$f" ".githooks/$f"; then
      out="${out:+$out, }$f"
    elif [ ! -x "$dir/$f" ]; then
      out="${out:+$out, }$f (not executable, so git skips it)"
    fi
  done
  printf '%s' "$out"
}

# unrunnable_hooks: print each hook file in this checkout's .githooks that
# git would skip, missing or not executable. Prints nothing when all run.
unrunnable_hooks() {
  local f out=""
  for f in $HOOK_FILES; do
    if [ ! -f ".githooks/$f" ]; then
      out="${out:+$out, }$f (missing)"
    elif [ ! -x ".githooks/$f" ]; then
      out="${out:+$out, }$f (not executable)"
    fi
  done
  printf '%s' "$out"
}

current="$(git config --get core.hooksPath 2>/dev/null || true)"
# Which config the effective value comes from: local, worktree, global,
# system or command. Empty when unset. Also empty when git predates
# --show-scope (2.26); a set value then counts as a repo value and is never
# overridden.
scope="$(git config --show-scope --get core.hooksPath 2>/dev/null | cut -f1)"
if [ -z "$current" ] || [ "$scope" = "global" ] || [ "$scope" = "system" ]; then
  from=""
  [ -n "$current" ] && from=" in the repo config, over the $scope value '$current'"
  if git config --local core.hooksPath .githooks 2>/dev/null; then
    echo "cs-site: set core.hooksPath=.githooks$from; pre-commit and pre-push now fire"
  else
    echo "cs-site: could not set core.hooksPath; run: git config core.hooksPath .githooks"
  fi
elif [ "$current" = ".githooks" ]; then
  : # The hooks fire; nothing to say.
else
  case "$current" in
    /*/.githooks|/*/.githooks/)
      differ="$(differing_hooks "${current%/}")"
      if [ -n "$differ" ]; then
        echo "cs-site: WARN core.hooksPath is '$current'; git runs the hooks at that path, and these hook files there are not runnable copies of this checkout's .githooks: $differ. Left unchanged. To see which config sets it: git config --show-origin --get core.hooksPath"
      fi
      ;;
    *)
      echo "cs-site: core.hooksPath is '$current', not .githooks; left unchanged. The repo gates will not fire until: git config core.hooksPath .githooks"
      ;;
  esac
fi

# With core.hooksPath at .githooks, git runs this checkout's own files, and
# skips one that is not executable without a word: the gates are off and
# nobody hears. So say it, naming the fix.
if [ "$(git config --get core.hooksPath 2>/dev/null || true)" = ".githooks" ]; then
  bad="$(unrunnable_hooks)"
  [ -n "$bad" ] && echo "cs-site: WARN core.hooksPath is .githooks, but git skips these files there: $bad. Fix: chmod +x .githooks/pre-commit .githooks/pre-push"
fi

if [ -f scripts/worktree_deps.py ] && command -v python3 >/dev/null 2>&1; then
  # The lockfile-drift line names up to three packages per list and the
  # reason not to run npm ci; the session needs only the counts and the fix.
  # Only the two lines that checked node_modules against the lockfile and
  # found it matching go. "node_modules present; left alone" (unchecked) and
  # "main checkout; nothing to seed" (a hint to install) still print.
  python3 -I scripts/worktree_deps.py \
    | sed -E '/^cs-site deps: (main checkout; node_modules matches|node_modules present and matches)/d; s/ \([^)]*\)//g; s/\. It was left alone\. Run (.*), not npm ci, which .*$/; left alone. Fix: \1, never npm ci./'
  rc=${PIPESTATUS[0]}
  # Exit 0 and 3 have printed their own line. Anything else is a crash the
  # script could not report, so say it here.
  if [ "$rc" -ne 0 ] && [ "$rc" -ne 3 ]; then
    echo "cs-site deps: INFRA scripts/worktree_deps.py exited $rc; run npm ci"
  fi
fi
exit 0
