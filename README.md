# jig

**Tools about coding agents: run them, record what they did, measure it, improve them.**

One command, `jig`, with verbs, and a Claude Code plugin shipped from this repository
with the skills those verbs serve. Nothing is built: Node 24 runs the source,
so a clone is the install.

## Get started

You need Node 24 or later and git, and Claude Code for the skills.

```bash
git clone https://github.com/sandstrom99/jig ~/.local/share/jig
~/.local/share/jig/bin/jig doctor --fix
```

The clone is the install. `jig doctor` prints one row per thing a working install needs,
each failing row with the command that fixes it, and `--fix` runs those commands: it links
`jig` into `~/.local/bin` and gives Claude Code the plugin. Without `--fix` it changes
nothing and prints the same commands, to run by hand. One thing is left to you: if the
`path` row still fails, it prints the line that puts `~/.local/bin` on PATH, for your
shell's startup file.

Then take a first look at your own sessions, before building anything:

```bash
jig sessions
```

It reads the transcripts Claude Code already keeps and prints one summary of all of them:
sessions and active minutes, tool errors by their text, the agents spawned and their
tokens, the cost Claude Code recorded, and the skills and slash commands that ran, each
with the sessions it ran in. Pick one of those names to see its sessions row by row:
`jig sessions --skill NAME`, or `--agent NAME`, or `--match TEXT` for something you typed.

The plugin gives a session five skills, each reached by what you say rather than by its
name: `retro` measures where a skill, an agent or a tool is slow, expensive or unreliable;
`impact-recap` writes a short, shareable recap of what an agent or a routine has done and
cost; `draw` says what `jig draw` renders and what it takes; `start` answers "we should build a tool for this" with where
it belongs, which rung of the ladder it is and what it keeps from its first run; and
`audit` answers "is there something jig would improve in this tool" with three edits.

None of them tells you what to build on. Where a tool lives, what it is written in and
how it draws are yours: `start` reads your own rules and asks for what they do not say.

Update with `git -C ~/.local/share/jig pull --ff-only`. The verbs change at once and the
skills at a session's next start, since Claude Code reads the plugin from the clone.
`jig doctor` says when the clone has fallen behind its origin, and `jig doctor --fix`
pulls it.

> [!WARNING]
> jig is early. Its shape still changes, there are no releases or migrations yet, and a
> breaking change to a verb or a record lands on `main` with a note in its pull request.

## What it is

A jig holds the work and guides the tool so the same cut comes out right every time. A
skill or an agent definition does that for a model, and this repository holds the tools
that make and keep them:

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
| `jig doctor [--fix] [--json]` | is this install healthy: Node, the install clone and whether it is behind its origin, the bin link, PATH, the state directory, the plugin and whether Claude Code reads it from the install; `--fix` runs the command each failing row prints, which is the setup of a new machine and the update of an old one |
| `jig log [<name>] [append COL=VALUE…] [schema [--columns a,b]] [import <file>] [--by COL] [--where EXPR] [--ratio A/B] [--split D] [--show COL] [--bars] [--json]` | the run logs: every log with its rows and period; one log tallied; a row appended under its header; its columns declared or extended; an existing TSV imported |
| `jig sessions [--match TEXT] [--agent NAME] [--skill NAME] [--mark NAME=REGEX] [--grep NAME=REGEX] [--count NAME=REGEX] [--since D] [--until D] [--idle MIN] [--paths] [--bars] [--json]` | the Claude Code sessions whose user turns match, that spawned an agent kind or that called a skill: active minutes by phase, prompts, tool errors, redos, tokens by agent kind, the cost the harness recorded, and how often the tool calls a pattern matches were made. With no pick it is the first look: every session as one summary, then the skills called and the slash commands typed, each with its sessions |
| `jig cost --rates FILE <transcript>… [--dir DIR --match TEXT] [--json]` | what sessions cost at list price, from the token counts in their transcripts and a rates file |
| `jig sections <file> [--level N] [--json]` | words per section of a skill or an agent file, as bars input, to set what the text spends against what runs exercise |
| `jig draw bars [--width N] [--per UNITS] \| tree [--diff]` | the agent's text UI: text bars from panels on stdin, the scale on stderr; a call, file or component tree from indented lines, comments aligned, `--diff` for a `diff` block |
| `jig eval where \| review cases \| run \| score \| clean --repo DIR [--baseline V] [--name N] [--task FILE] [--allow TOOL] [--calls NAME=REGEX] [--premise] [--drift N] [--with-agent FILE] [--only IDS] [--fresh] [--jobs N]` | measure an agent file at one of two jobs, variant against variant, on a repository's merged pull requests: `where` a change would be made, scored against the files and lines the merge changed, and `review`, scored by whether a planted fault is caught. Any agent file that does one of the jobs: the task a session is handed and the tools it may call are flags, and `--help` says which shape of report fills which column |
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
file is any Claude Code subagent that does one of them, yours as it is. You need `gh`
signed in for the repository and `claude` on PATH, and every case is one headless session
on the agent's own model, so start with a few.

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
jig eval review run --repo <repository> <agent.md>
jig eval review score --repo <repository>
```

A report does not have to look like anyone else's. A path the checkout holds is a
pointer wherever it stands, and a review that lists nothing the score can split is read
whole by the judge. What the score could not read, and what a session was refused, it
says on stderr beside the table, so a zero has its reason next to it. The task a session
is handed is `--task`, a tool it may also call is `--allow`, and the help prints the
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
