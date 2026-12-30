#!/usr/bin/env bash
# Antigravity PostToolUse hook (matcher: edit_file|write_file): format the written file
# with oxfmt so diffs never carry formatting noise. Reads camelCase hook JSON on stdin
# and always emits {} on stdout (strict protojson). Written to bash 3.2.
set -euo pipefail

ROOT=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
INPUT=$(cat)

FILE_PATH=""
if command -v node >/dev/null 2>&1; then
  FILE_PATH=$(printf '%s' "$INPUT" | node -e '
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (s += d));
    process.stdin.on("end", () => {
      try {
        const d = JSON.parse(s);
        const a = d && d.toolCall && d.toolCall.args ? d.toolCall.args : {};
        const p = a.Path || a.path || a.file_path || "";
        if (typeof p === "string") process.stdout.write(p);
      } catch {}
    });
  ' 2>/dev/null || true)
elif command -v jq >/dev/null 2>&1; then
  FILE_PATH=$(printf '%s' "$INPUT" | jq -r '.toolCall.args.Path // .toolCall.args.path // .toolCall.args.file_path // empty' 2>/dev/null || true)
fi

finish() {
  printf '{}\n'
  exit 0
}

[ -n "$FILE_PATH" ] && [ -f "$FILE_PATH" ] || finish

case "$FILE_PATH" in
  *.ts | *.mts | *.tsx | *.js | *.mjs | *.cjs | *.json | *.jsonc) ;;
  *) finish ;;
esac
case "$FILE_PATH" in
  */node_modules/*) finish ;;
esac
case "$FILE_PATH" in
  "$ROOT"/*) ;;
  *) finish ;;
esac

cd "$ROOT" || finish
[ -x node_modules/.bin/oxfmt ] || finish
"$ROOT/node_modules/.bin/oxfmt" "$FILE_PATH" >/dev/null 2>&1 || true
finish
