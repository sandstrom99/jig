# jig, for Claude Code

@AGENTS.md

## Claude-specific

- **`npm run verify` before you report anything as working.** It is about a second.
- `.claude/settings.json` runs two hooks: `fmt-postwrite.sh` formats every code file
  Claude writes, and on Stop, `stop-check.sh` runs the format check, the lint and
  the type check over the files this session changed. A failing check hands its
  output back and the turn continues; that is the gate in **Verify a change**,
  enforced. Both do nothing when `node_modules` is missing, so run `npm install`
  once per clone.
- The plugin under `plugins/jig/` is what other repositories' sessions load from the
  install. A session here runs the install's plugin, not this checkout's, since the
  registered marketplace wins.
