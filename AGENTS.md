# Working in jig

Read `docs/design.md` first. It is the design, and every decision in it is a
decision. A change that contradicts it changes the document in the same pull
request, or does not happen.

## What this is

Tools about coding agents, as one command with verbs, plus the Claude Code plugin
that ships the skills and agents those verbs serve. `jig` runs its `.mts` source
under Node 24 with no build step and no runtime dependency, so a clone is the
install. Tools about agents, measured on any repository: not a product's own
tooling, not machine configuration, not a tracker.

## Where work happens

Never in the install. `jig` on PATH and the plugin every repository's sessions
load both run from a clone kept at `main`, `~/.local/share/jig`, so a branch
checked out there changes every session on the machine at once. Work happens in a
development clone anywhere else, and in worktrees beside it.

- **`jig` on PATH runs the install.** Where a line below runs `jig` by hand, it
  means this checkout's: `export PATH="$PWD/bin:$PATH"` first.
- **After a merge**, bring the install up to it: `git -C ~/.local/share/jig pull
  --ff-only`. The verbs need nothing more. The skills are a copy Claude Code keeps at the
  plugin's version, so a change to one reaches sessions after the reinstall in
  `docs/design.md` §7, or after `agent-kit apply`.
- **Arm the gate once per clone:** `git config core.hooksPath .githooks` and
  `npm install`. The pre-push hook and the Claude Stop hook do nothing without them,
  silently.

## Verify a change

One command, about a second, before you say anything works:

```bash
npm run verify        # format check, lint, type check, then every test
```

Green is exactly this: the format check and the lint name no file, the type check
prints nothing, and the test summary shows `ℹ fail 0`. Each `N` in the test
summary is whatever the tree holds that day.

`npm run fmt` repairs formatting. Lint and type errors are yours to fix. The gate
is fast enough that scoping it buys nothing.

Three things enforce it, and none is optional: the Claude Stop hook in
`.claude/settings.json` refuses to end a turn with a changed file failing the
check; `.githooks/pre-push` runs the whole gate before a push; CI runs it on every
pull request.

## Adding a verb

A verb is one file, `src/verbs/<name>.mts`, with `<name>.test.mts` beside it, and
these five things, which `src/contract.test.mts` holds to one another:

1. The header: `// jig <name> — <summary>`, a blank `//`, the synopsis lines with
   every flag, then why it exists. That block is its `--help`.
2. The exports: `name`, `summary`, `spec` (the flags, as handed to `parseArgs`) and
   `run(argv)`.
3. Its line in `src/verbs/index.mts`.
4. Its row in `docs/design.md` §4 and in the README's verb table.
5. Its test, which never touches real state: `XDG_STATE_HOME` pointed at a
   temporary directory, a fake binary on PATH, or the CLI spawned with
   `process.execPath`.

A flag a skill names before the verb takes it fails the contract test. That is the
scaffold; there is no generator.

How a verb is written, rule by rule with the file that shows each, is
`docs/design.md` §10. The short form: parse with the lib, throw to fail, answer on
stdout and talk on stderr, `--json` on every read verb, no `process.exit()`, no
shell strings, no dependency.

## The ladder

A tool here starts as a skill, becomes a verb when a throwaway script would be
written a second time, gets a measure before it chooses a model or an agent, a
schedule once its budget is known, and a log column when a retro asks a question
the records cannot answer. `docs/design.md` §3 has the stages and the three rules.
A script never lives in a skill: `plugins/jig/skills/<name>/` holds Markdown.

## Commits and pull requests

Conventional Commits in subjects and titles. Scopes are the area touched: `cli`
for `bin/`, `main.mts` and `src/lib/`, a verb's name for its file and test, `plugin`
for `plugins/jig/`, `skills` for a skill's text, `docs` for `docs/` and the root
Markdown, `repo` for the gate and the workflows. Squash-merge, one commit per
logical unit on `main`.

## In this repository

What is this repository's own, and not the method's:

- The install is `~/.local/share/jig`, the bin link `~/.local/bin/jig`.
- Records live under `~/.local/state/jig/`. The first log is `orchestrate`.
- No tracker is named here. A machine that tracks jig's own work does so through
  its own rules.
