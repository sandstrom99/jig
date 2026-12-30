#!/usr/bin/env bash
# Antigravity Stop hook: prevent ending a turn while changed code files fail formatting,
# lint or typecheck. Respects continuationActive so a failing check never loops, and
# outputs strict protojson ({} on pass, {"decision":"continue","reason":"..."} on fail).
# Written to bash 3.2.
set -euo pipefail

ROOT=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
INPUT=$(cat)

finish() {
  printf '{}\n'
  exit 0
}

SKIP=""
if command -v node >/dev/null 2>&1; then
  SKIP=$(printf '%s' "$INPUT" | node -e '
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (s += d));
    process.stdin.on("end", () => {
      try {
        const d = JSON.parse(s);
        if (d && d.continuationActive === true) process.stdout.write("1");
        else if (d && typeof d.terminationReason === "string" && d.terminationReason && d.terminationReason !== "NO_TOOL_CALL")
          process.stdout.write("1");
      } catch {}
    });
  ' 2>/dev/null || true)
elif command -v jq >/dev/null 2>&1; then
  if printf '%s' "$INPUT" | jq -e '.continuationActive == true or ((.terminationReason // "") != "" and .terminationReason != "NO_TOOL_CALL")' >/dev/null 2>&1; then
    SKIP="1"
  fi
fi
[ -n "$SKIP" ] && finish

cd "$ROOT" || finish
[ -x node_modules/.bin/oxfmt ] || finish

CHANGED=$( { git diff --name-only; git diff --name-only --cached; git ls-files --others --exclude-standard; } 2>/dev/null \
  | sort -u \
  | grep -E '\.(ts|mts|tsx|js|mjs|cjs|json|jsonc)$' \
  | while IFS= read -r f; do [ -f "$f" ] && printf '%s\n' "$f"; done || true)
[ -z "$CHANGED" ] && finish

FILES=()
while IFS= read -r f; do FILES+=("$f"); done <<< "$CHANGED"

if OUT=$(node_modules/.bin/oxfmt --check "${FILES[@]}" 2>&1 \
  && node_modules/.bin/oxlint --no-error-on-unmatched-pattern "${FILES[@]}" 2>&1 \
  && node_modules/.bin/tsc -p tsconfig.json 2>&1); then
  finish
fi

CLEAN=$(printf '%s\n' "$OUT" | sed "s/$(printf '\033')\\[[0-9;]*m//g" | tail -40)
REASON=$(printf '%s\n\n%s\n\n  npm run fmt    # formatting fixes itself; lint and type errors do not\n  npm run verify # then the whole gate' \
  "The check fails on files this session changed. Fix before stopping:" \
  "$CLEAN")

if command -v node >/dev/null 2>&1; then
  printf '%s' "$REASON" | node -e '
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (s += d));
    process.stdin.on("end", () => {
      process.stdout.write(JSON.stringify({ decision: "continue", reason: s }) + "\n");
    });
  '
elif command -v jq >/dev/null 2>&1; then
  jq -cn --arg reason "$REASON" '{decision: "continue", reason: $reason}'
else
  finish
fi
exit 0
