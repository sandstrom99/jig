# Working in jig

Read `docs/design.md` first. It is the design, and every decision in it is a
decision. A change that contradicts it changes the document in the same pull
request, or does not happen.

## What this is

Tools about coding agents, as one command with verbs, plus skills shared by
Claude Code, Codex and Antigravity. `jig` runs its `.mts` source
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
  --ff-only`. The verbs change at once, and Claude Code reads the skills
  from the install's folder, so a changed one reaches a session at its next start
  (`docs/design.md` §7). Standalone Codex and Antigravity skill links also follow the pull.
  When a machine manages skill copies, reapply its configuration and check
  `jig doctor`.
- **Arm the gate once per clone:** `git config core.hooksPath .githooks` and
  `npm install`. The pre-push hook refuses a push when dependencies are
  missing.

## Claude Code in this checkout

The registered marketplace loads the plugin from the install even in a
development checkout. Use the local plugin explicitly when testing edits
under `plugins/jig/`.

`.claude/settings.json` runs `fmt-postwrite.sh` on code files Claude writes.
On Stop, `stop-check.sh` checks formatting, lint and types for files changed
in the session. A failure returns the output to the session so work can
continue. `.agents/hooks.json` wires the same auto-format (`edit_file|write_file`)
and Stop check for Antigravity. Both hooks skip clones without `node_modules`.

## Verify a change

Run the full check before reporting that a change works.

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

## Changing a skill's description

A skill is reached by its description and nothing else, so a change to one is measured
before it merges. Each skill's phrases, the ones that should reach it and the near-misses
that should not, are cases under `plugins/jig/evals/fires/<skill>/`. `claude plugin eval`
runs each in a fresh session that loads the plugin directory it is given and nothing else
of the machine's, and `jig fires` counts the result per skill. The rate is a description's
reach on its own: a skill losing a phrase to a person's other skills or rules does not
show in it.

```bash
claude plugin eval plugins/jig --tag <skill> --model sonnet --ablation none --threshold 0 \
  --max-cost-usd 2 --no-publish --trust-plugin --output-dir ~/.local/state/jig/fires/<branch>
jig fires ~/.local/state/jig/fires/<branch> --baseline ~/.local/state/jig/fires/<main>
```

- **The baseline is the same command on `main`'s skills**, pointed at the install's
  plugin, `~/.local/share/jig/plugins/jig`, pulled first, with its own `--output-dir`
  and the same model. Nothing is written into the install. A result already kept
  serves again while the skills are as it measured them:
  `git -C ~/.local/share/jig log -1 --format=%h -- plugins/jig/skills` is the commit
  they last changed at.
- **The reason comes before the edit, read from what the session did instead.** Each
  run in the result names its `tracePath`, and the first assistant move in it is the
  answer; a run that ended inside the cap leaves no trace unless the runner had
  `--keep-temp`. A phrase that leans on a repository is tried in one before the miss
  is put down to the measure: a throwaway copy of the plugin outside the checkout, the
  case given a `context.scaffold_script` and more turns, run with `--scaffold`.
- **A drop is an interval wholly below zero** on *fired when it should*, or wholly
  above it on *fired when it should not*. One that holds zero is noise, and under the
  block `jig fires` names each difference it does not tell with the phrases it would
  take. The interval is Student's t over a skill's phrases. Six cannot leave zero until
  four of them move, and the four that should not fire are under the six anything is
  told from, so a change aimed at one or two phrases, and every misfire, is read per
  phrase: which are gone from *not as its case says*. Paste both blocks into the pull
  request. A description is never tuned until a phrase passes: a phrase that fails is a
  finding, and it stays.
- **Leave `--tag` out when the change moves a line between skills.** `retro`, `audit`,
  `impact-recap` and `start` each hold a near-miss that is a sibling's job.
- **A new phrase is a new directory**: copy a neighbour's `case.yaml`. Add one when a
  session shows a skill missing what it should take, or taking what it should not,
  rewritten so no private name survives.
- **After the merge, record it**, with the commit as the name:
  `jig fires <result> --rows --name <commit>` into a file, then
  `jig log fires import <file>`.

A skill's ten phrases, three runs each, cost about a dollar on Sonnet, and all fifty about
four (2026-12-07). `--no-publish` keeps the report on the machine, and `--trust-plugin`
answers the runner's first-run question for a session that cannot be asked. A run
whose first move is a tool call, a skill or any other, stops at the one-turn cap, which
the runner prints as `error: … Reached maximum number of turns (1)` and still grades:
that line is the expected one. It also keeps that run's temp directory, `claude-eval-*`
under the system's temp directory, so clear those after a long series. The runner
leaves them read-only, so `chmod -R u+w` comes before the `rm -rf`, and the ones a kept
result's `tracePath` names are its evidence. Why one turn, three runs and this runner is
`docs/design.md` §3, *Whether a skill fires*.

What a session does once a skill is reached is tried the same way, with more turns and the
tools the work needs (read on 2026-12-07, Claude Code 2.1.327). A tool the runner gates,
Write, Edit or Bash, is granted twice, in the case's `allowed_tools` and with
`--allow-tools` on the runner, or the run goes on without it and prints `not granted`. The
runner refuses to grant Bash on a machine whose Docker credential store holds a symbolic
link, which Docker Desktop's WSL integration leaves there; the refusal is its guard and is
not worked around. A session that needs a shell, as one that writes a log does, is then
run headless in a scaffolded directory, `claude -p --setting-sources project --plugin-dir
<the copy> --no-session-persistence`: it loads the copy's skills beside the harness's own
and none of the machine's rules, skills or plugins, which the run's init record lists,
and it leaves no transcript. `XDG_STATE_HOME` points at a throwaway, and Bash is allowed
for `jig` and `git` alone, where a command holding `$VAR` or `$(…)` is refused. How many
runs an arm gets is written down before the first run is read, beside the rule a run is
counted by.

The counts of two arms go to `jig compare`, which says how much the number moved, whether
that is a move or noise, and how many more runs would tell. Run one arm twice first: the
same version against itself is the noise a change has to clear. Four runs an arm is the
least it puts a word to, so two an arm cannot rank two wordings. On 2026-12-07 two runs of
one retro text made 8 and 5 of the eleven calls the trial counted and two runs of another 8
and 11: `too few`, +3.0 [-24.0,+30.0], and about ten runs an arm to tell a difference that
size. Two runs of `main`, 11 and 11, against all ten changed runs read `noise`, -4.4
[-14.6,+5.8]: two runs that agree are not a certainty. So a wording is not changed again on
the strength of two runs, and a difference kept as the best of several tries is measured
again on runs that did not pick it. Why it reads the way it does is `docs/design.md` §3,
*Whether a number moved*.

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
- Records live under `~/.local/state/jig/`. The logs this repository's own work writes
  there are `edits`, by the retro and audit skills, and `fires`, by the measure of a
  description.
- No tracker is named here. A machine that tracks jig's own work does so through
  its own rules.
