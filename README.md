# jig

**Tools about coding agents: run them, record what they did, measure it, improve them.**

One command, `jig`, with verbs, and a Claude Code plugin shipped from this repository
with the skills and agents those verbs serve. Nothing is built: Node 24 runs the source,
so a clone is the install.

## Get started

You need Node 24 or later and git.

```bash
git clone https://github.com/sandstrom99/jig ~/.local/share/jig
ln -s ~/.local/share/jig/bin/jig ~/.local/bin/jig
jig doctor
```

`jig doctor` says what else the machine needs and prints the command for each. To give
Claude Code the plugin, once per machine:

```bash
claude plugin marketplace add ~/.local/share/jig
claude plugin install jig@jig
```

Update with `git -C ~/.local/share/jig pull --ff-only`. There is nothing to run after it.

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
- **Improve.** An agent file is measured against gold from real merged changes before a
  change to it lands.
- **Ship.** Every machine gets every tool from one clone, and every session on it gets
  the skills from one plugin.

How a tool grows here, from a skill alone to a verb to a measure to a schedule, is the
ladder in [docs/design.md](docs/design.md) §3. Every decision about the shape is in that
file, with its reason.

## Verbs

| Verb | What |
|---|---|
| `jig doctor [--json]` | is this install healthy: Node, the install clone, the bin link, PATH, the state directory, the plugin |
| `jig log [<name>] [append COL=VALUE…] [schema [--columns a,b]] [import <file>] [--by COL] [--where EXPR] [--ratio A/B] [--split D] [--show COL] [--bars] [--json]` | the run logs: every log with its rows and period; one log tallied; a row appended under its header; its columns declared or extended; an existing TSV imported |
| `jig sections <file> [--level N] [--json]` | words per section of a skill or an agent file, as bars input, to set what the text spends against what runs exercise |
| `jig draw bars [--width N] [--per UNITS]` | the agent's text UI, first kind: text bars from panels on stdin, the scale on stderr |

Every read verb takes `--json`: the answer as JSON and nothing else on stdout. The verbs
for the run log, the sessions, the cost, the sections and the bars are round one and
arrive next; the agent eval is round two.

## Read further

- [docs/design.md](docs/design.md): what it is and is not, the ladder, the verbs, the
  records, how it ships, how a verb is written, what was ruled out.
- [AGENTS.md](AGENTS.md): how to work in this repository.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to report a problem.

## License

MIT, see [LICENSE](LICENSE).
