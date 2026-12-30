# jig

**Tools about coding agents: run them, record what they did, measure it, improve them.**

A jig holds the work and guides the tool, so the same cut comes out right every time. A
skill or an agent definition does that for a model. This is the toolroom where those get
made and kept sharp: one command on PATH, and five skills shared by Claude Code, Codex and
Antigravity. No server, no daemon, no web page.

Say you changed a skill, and its runs feel faster now. Six runs before and six after, in
minutes:

```console
$ jig compare --before 41 38 44 40 39 43 --after 36 40 35 42 38 37
before   n 6   mean 40.8
after    n 6   mean 38.0
noise    -2.8 [-6.5,+0.8]; about 14 a side would tell a difference this size, 8 more each
```

Not yet. Six runs a side cannot tell a difference that small, and jig says how many more
would. That is the idea all the way through: leave a record, measure it, and call a
change an improvement when the number says so.

> [!WARNING]
> jig is early. Its shape still changes, there are no releases or migrations yet, and a
> breaking change to a verb or a record lands on `main` with a note in its pull request.

## Get started

You need Node 24 or later and git, and Claude Code, Codex or Antigravity for the skills.

```bash
git clone https://github.com/sandstrom99/jig ~/.local/share/jig
~/.local/share/jig/bin/jig doctor --fix
```

That is the whole install. Nothing is built: Node runs the source, so the clone is the
install. `jig doctor` prints one row per thing a working install needs, and beside each
failing row the command that fixes it. `--fix` runs those commands: it links `jig` into
`~/.local/bin` and registers the plugin when Claude Code is on PATH.
When Codex is on PATH, doctor checks the five user skills against the install.
On a standalone install, `--fix` links missing skills under `~/.agents/skills`.
When `agy` is on PATH or `~/.gemini/config` (or `$AGY_CONFIG_DIR`) exists, doctor checks
the same five user skills under `~/.gemini/config/skills` (or `$AGY_CONFIG_DIR/skills`)
and links missing ones on a standalone install.
It leaves existing entries alone. If another installer manages the skill links,
refresh them through that installer. Without `--fix`, doctor changes nothing.

One thing stays yours. If the `path` row still fails, it prints the line that puts
`~/.local/bin` on PATH, for your shell's startup file.

### Look at your own sessions

Before you build anything, see what is already there:

```bash
jig sessions
```

It reads all three harnesses' local session files. To look at just one, use
`jig sessions --harness claude`, `jig sessions --harness codex` or
`jig sessions --harness antigravity`.
`--project` matches the Claude project slug, the Codex working directory or the
Antigravity workspace path.
The summary covers

- sessions and active minutes
- tool errors, by their text
- the agents spawned, and their tokens when reported
- the cost Claude Code recorded
- the skills and slash commands that ran, each with the sessions it ran in

Pick a name from that last line to see its sessions row by row: `jig sessions --skill
NAME`, or `--agent NAME`, or `--match TEXT` for something you typed.

Codex stores rollouts under `$CODEX_HOME/sessions` (normally
`~/.codex/sessions`). Both JSONL and Zstandard-compressed files work.
`jig sessions --harness codex --paths` lists the root rollouts you can
hand to `jig cost --rates rates.json`. Supply `input`, `read` (cached input)
and `output` per million tokens for each model. Separate child rollouts
are excluded from the parent total. Include their paths explicitly to
price them. Use `--match` for text a person typed, including a literal
`$skill`. `--skill` finds recorded skill loads.

Antigravity stores transcripts under `~/.gemini/antigravity/brain`,
`~/.gemini/antigravity-cli/brain`,
`~/.t3/userdata/providers/antigravity/*/antigravity-acp/brain`, or
`$AGY_DATA_DIR`. `jig sessions --harness antigravity --paths` lists the
top-level transcripts you can hand to `jig cost --rates rates.json` with
`input`, `read` (cached input) and `output` per million tokens. Child
subagent conversations are excluded from top-level sessions; include their
paths explicitly to price them. `--skill` finds Antigravity skill reads.

### Say what you want

The install gives a session five skills. Nobody has to name one: each is reached by what
you say.

| Say something like | Skill | What it does |
|---|---|---|
| "Every Monday I go through last week's failed CI runs by hand and copy the flaky tests into a doc. Could this be automated?" | `start` | says where the tool belongs, which rung of the ladder it is and what it keeps from its first run |
| "How is my review agent doing? Is it earning its keep?" | `retro` | measures where a skill, an agent or a tool is slow, expensive or unreliable, and names the three edits that would help most |
| "I wrote the reviewer agent in a hurry last month. Is it built right?" | `audit` | holds a tool to jig's rules and comes back with the three edits that would bring it in line |
| "Give me some fun stats about the review agent that I can share with the team on Friday." | `impact-recap` | writes a short, shareable recap of what an agent or a routine has done and cost |
| "Show these as text bars: staging 35, ops 29, production 21." | `draw` | says what `jig draw` renders and what it takes, so the bars are drawn and not lined up by hand |

Every phrase in that table is one the skills are measured against, kept under
[plugins/jig/evals/fires](plugins/jig/evals/fires).

None of the skills tells you what to build on. Where a tool lives, what it is written in
and how it draws are yours: `start` reads your own rules and asks for what they do not say.

### Keep it current

```bash
git -C ~/.local/share/jig pull --ff-only
```

The verbs change at once and the skills at a session's next start, since Claude Code
reads the plugin from the clone. `jig doctor` says when the clone has fallen behind its
origin, and `jig doctor --fix` pulls it.

## What it is

The first line of this page is a loop. A tool runs, leaves a record, gets measured, and
is improved on what the measure says. The verbs and the skills each sit somewhere on it:

```text
  run ───────► record ───────► measure ───────► improve
  a skill      jig log         jig sessions     retro, audit
  an agent                     jig eval         jig compare
   ▲                           jig fires           │
   └───────────────────────────────────────────────┘
```

What this repository holds for it:

- **Record.** A run leaves one row in its log, with columns the log owns, so no agent
  ever types a tab-separated line from memory.
- **Measure.** The sessions a tool ran in, read from the harness's own transcripts:
  minutes by phase, errors, redos, tokens by agent kind, cost.
- **Improve.** An edit a retro or an audit proposes goes on record with the number it
  should move, taken or left, and the next look says whether the number moved. An agent
  file is measured against gold from real merged changes before a change to it lands,
  and a skill's description against saved phrases that should reach it and near-misses
  that should not. Whatever the measure, one comparator says how much a number moved,
  whether that is a move or noise, and how many more runs it would take to tell.
- **Ship.** Every machine gets every tool from one clone, and every session on it gets
  the skills from one plugin.

How a tool grows here, from a skill alone to a verb to a measure to a schedule, is the
ladder in [docs/design.md](docs/design.md) §3. Every decision about the shape is in that
file, with its reason.

## Verbs

| Verb | What |
|---|---|
| `jig doctor [--fix] [--json]` | is this install healthy: Node, the install clone and whether it is behind its origin, the bin link, PATH, the state directory, the Claude plugin, and Codex and Antigravity user skills; `--fix` runs the command each failing row prints, which is the setup of a new machine and the update of an old one |
| `jig log [<name>] [append COL=VALUE…] [schema [--columns a,b]] [import <file>] [--by COL] [--where EXPR] [--ratio A/B] [--split D] [--show COL] [--bars] [--json]` | the run logs: every log with its rows and period; one log tallied; a row appended under its header; its columns declared or extended; an existing TSV imported |
| `jig sessions [--harness NAME] [--match TEXT] [--agent NAME] [--skill NAME] [--mark NAME=REGEX] [--grep NAME=REGEX] [--count NAME=REGEX] [--since D] [--until D] [--idle MIN] [--paths] [--bars] [--json]` | the sessions whose user turns match, that spawned an agent kind or that called a skill: active minutes by phase, prompts, tool errors, redos, tokens by agent kind, the cost the harness recorded, and how often the tool calls a pattern matches were made. With no pick it is the first look: every session as one summary, then the skills called and the slash commands typed, each with its sessions |
| `jig cost --rates FILE <transcript>… [--dir DIR --match TEXT] [--json]` | what sessions cost at list price, from the token counts in their transcripts and a rates file |
| `jig sections <file> [--level N] [--json]` | words per section of a skill or an agent file, as bars input, to set what the text spends against what runs exercise |
| `jig draw bars [--width N] [--per UNITS] \| tree [--diff]` | the agent's text UI: text bars from panels on stdin, the scale on stderr; a call, file or component tree from indented lines, comments aligned, `--diff` for a `diff` block |
| `jig eval where \| review cases \| run \| score \| clean --repo DIR [--judge CLI:MODEL] [--baseline V] [--name N] [--task FILE] [--allow TOOL] [--calls NAME=REGEX] [--premise] [--drift N] [--with-agent FILE] [--only IDS] [--fresh] [--jobs N]` | measure an agent file at one of two jobs, variant against variant, on a repository's merged pull requests: `where` a change would be made, scored against the files and lines the merge changed, and `review`, scored by whether a planted fault is caught. Any agent file that does one of the jobs: the task a session is handed and the tools it may call are flags, and `--help` says which shape of report fills which column |
| `jig loc [--repo DIR] [--map FILE] [--area NAME] [--path PREFIX] [--files AREA] [--json]` | lines of code in a tracked tree by area and by language, as the panels `jig draw bars` draws; generated code left out, vendored code counted apart, tests counted in each area; `--files` for one area's files, the size signal of the ladder |
| `jig fires <result> [--baseline RESULT] [--name N] [--rows] [--json]` | how often each skill fired when it should and when it should not, counted from the result `claude plugin eval` wrote about a plugin's fire cases; `--baseline` for the paired difference per skill with its interval, `--rows` for the rows of a run log |
| `jig compare --before N… --after N… [--paired] [--json]` | whether a number moved between two sets, from any measure of yours or jig's: how much, with its 95% interval; `moved`, `noise` or `too few`; and how many more runs would tell. Two files, or `-` for stdin, in place of the flags; `--paired` when each number has a partner in the other set |

Every read verb takes `--json`: the answer as JSON and nothing else on stdout. `draw`
renders what it is handed and is not a read verb. The agent eval is `jig eval`; whether
a skill is reached by what people say is `claude plugin eval` on the plugin's fire cases,
read with `jig fires`.

## Measure an agent of your own

`jig eval` says which of two versions of an agent file does a job better, on a
repository's own merged pull requests. It knows two jobs: `where`, saying where in the
code a change would be made, and `review`, catching a fault planted in a change. The agent
file selects the runner. Use a Claude Code Markdown agent, an Antigravity Markdown agent,
or a Codex TOML role.
Sign in to `gh` and the matching CLI. Each case runs a headless session, so
start with a few.

For Codex, use a standalone role with one double-quoted string per field.
The reader accepts `name`, `description`, `developer_instructions`, and optionally
`model` and `model_reasoning_effort`. For example, after creating cases, run
`jig eval where run --repo . ~/.codex/agents/explorer.toml --name codex-explorer`.
For Antigravity, use a Markdown agent whose frontmatter declares Antigravity fields
(`subagent`, `mainAgent`, `commandExecutionPolicy`) or native tool names (`read_file`,
`run_command`, `edit_file`, `write_file`). `jig eval` stages it under
`.agents/agents/<variant>.md` for each `agy` sandbox run and removes it before scoring.
Choose distinct variant names when comparing two roles with the same filename.
See `jig eval --help` for the sandbox and scoring differences.

```bash
jig eval where cases --repo <repository> --count 8
jig eval where run --repo <repository> <agent.md> <changed-agent.md>
jig eval where score --repo <repository> --baseline <agent>
```

`cases` turns merged pull requests into questions, each with the files and lines its
merge changed as the answer. `run` asks every agent file every question, in a checkout
from before the change. `score` prints a row per file, and with `--baseline` the
difference from that one with its interval: one that spans zero is noise.

For `review` the cases are faults you plant, two small files each, written as
`jig eval --help` describes:

```bash
jig eval review run --repo . ~/.claude/agents/reviewer.md ~/.codex/agents/reviewer.toml --name claude --name codex
jig eval review score --repo . --judge claude:sonnet --baseline claude
jig eval review score --repo . --baseline claude
```

Choose one judge for the comparison with `--judge claude:MODEL`,
`--judge codex:MODEL` or `--judge agy:MODEL`. The middle command sends uncached findings and the planted
fault description to that judge, which can cost money. A model alias like
`sonnet` can change over time. Use a fixed model version when you need to
reproduce a comparison.

The last command reads saved verdicts offline. It prints a table only when every
verdict it needs came from the same judge and still matches the report, planted
fault and question. Rerun with `--judge` to replace missing or stale verdicts,
including old files containing only a match number. The reviewer sessions stay
on disk. The judge's name goes to stderr alongside the table.

A report does not have to look like anyone else's. A path the checkout holds is a
pointer wherever it stands, and a review that lists nothing the score can split is read
whole by the judge. What the score could not read, and what a session was refused, it
says on stderr beside the table, so a zero has its reason next to it. The task a session
is handed is `--task`, an extra Claude tool is `--allow`, and the help prints the
defaults of both.

## Tell a move from noise

`jig compare` takes two sets of numbers from any measure: a product's checks before a
change and after it, the runs of two arms of a trial, a count per session on each side
of a date. It does not need to know what was measured.

```bash
jig compare --before 41 38 44 40 39 43 --after 31 35 29 33 30 34
```

```text
before   n 6   mean 40.8
after    n 6   mean 32.0
moved    -8.8 [-12.3,-5.4]
```

Three answers: how much it moved, whether that is a move or noise, and, when it cannot
tell yet, how many more runs would. Two runs a side read `too few` whatever they show,
and a set of passes and fails, typed as 1 and 0, is read as the share it is.

Run the same version again first. Two sets from one version, compared, show what the
measure does on its own, which is the noise a real change has to clear. And a difference
picked as the best of several tries reads larger than it is, so the one you keep is
measured again on runs that did not pick it.

The verbs that set two sides against each other answer through it: `jig log <name>
--split <date>` ends with what moved across the date, and `jig eval … score --baseline`
and `jig fires --baseline` say how many more cases it would take under a difference
they cannot tell.

## Read further

- [docs/design.md](docs/design.md): what it is and is not, the ladder, the verbs, the
  records, how it ships, how a verb is written, what was ruled out.
- [AGENTS.md](AGENTS.md): how to work in this repository.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to report a problem.

## License

MIT, see [LICENSE](LICENSE).
