#!/usr/bin/env bash
# Claude PostToolUse hook (matcher: Write|Edit): format the written file with oxfmt, so a
# diff never carries formatting noise. Reads the tool input JSON from stdin for the path.
# Benign when node_modules is missing or the file is not one oxfmt formats.
set -euo pipefail

INPUT=$(cat)
FILE_PATH=$(printf '%s' "$INPUT" | jq -r '.tool_input.file_path // empty')
[ -n "$FILE_PATH" ] && [ -f "$FILE_PATH" ] || exit 0

case "$FILE_PATH" in
  *.ts | *.mts | *.tsx | *.js | *.mjs | *.cjs | *.json | *.jsonc) ;;
  *) exit 0 ;;
esac
case "$FILE_PATH" in
  */node_modules/*) exit 0 ;;
esac

# This repository's formatter and config are for this repository's files only, so the
# root is the project's, never the one the written file happens to sit in.
ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
case "$FILE_PATH" in
  "$ROOT"/*) ;;
  *) exit 0 ;;
esac
cd "$ROOT" || exit 0
[ -x node_modules/.bin/oxfmt ] || exit 0
"$ROOT/node_modules/.bin/oxfmt" "$FILE_PATH" >/dev/null 2>&1 || true
