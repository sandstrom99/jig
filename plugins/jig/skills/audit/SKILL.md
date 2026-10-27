---
name: audit
description: Hold an existing tool, a skill, an agent, a script, a routine or a whole suite, to jig's rules and say which rung of the ladder it is on, which rules it breaks, and the three edits that would bring it in line, each with the rule it serves. Use the moment someone asks, in their own words, "can we take a look at this routine", "is there something easy we could improve here", "does this follow jig's rules", "is <tool> built right", "what would jig say about <tool>", "go through my tools", or before moving a tool into jig; nobody has to name the skill, and in passing it runs behind the scenes and brings back the three edits in plain words. Reads the tool's definition and its records; a retro measures what a tool did, an audit reads what it is.
disable-model-invocation: false
argument-hint: "<the tool, skill, agent or directory to audit>"
---

# Audit

## How this skill is reached

By what the person says, not by its name. "Can we take a look at this routine", "is
there something easy we could do to improve it", "is this tool built right" is the
moment, and the session takes it in one of two ways:

- **In passing**, when the audit is a step toward something else the person asked: run
  it behind the scenes and bring back the three edits in plain words, two or three
  sentences, with the full report offered in a clause. No table, no rung, unless asked.
- **As the task**, when the person asks for the audit itself or to go through several
  tools: one line saying the audit is running, then the report below in full.

`/jig:audit` exists for someone who wants to name it, and is not the way.

An audit answers one question about a tool that already exists: is it built the way the
ones that lasted were built? It reads the tool's definition, its code, its text and its
records, and holds each to a rule with its reason, so the answer is never taste. A retro
is the other half: it measures what the tool did from its records. Run the retro when
the question is cost, speed or reliability; run this when the question is shape.

Three edits, never more, each one rule. A fourth goes nowhere. The report is terminal
text and goes nowhere else unless the person asks.

## 1. Find the tool whole

A tool is rarely one file. Before judging, list what it is made of:

- **its text:** the `SKILL.md`, the agent file, the rule, the README section that
  teaches it;
- **its code:** the script or verb, its tests, the lib it leans on;
- **its wiring:** the hook, the routine, the make target, the plugin manifest;
- **its records:** the log it writes, the state directory, the transcripts of sessions
  that used it (`jig sessions --match <its marker>` finds them).

And its history: `git log --format='%h %ad %s' --date=short -- <each file>` says in which
order the parts came, which is the first thing the ladder asks.

## 2. The rules

Each rule is a sentence true of a well-built tool, where to look, and what goes wrong
when it is broken. Mark each `holds`, `breaks` or `n/a`, with one clause of evidence.

| # | Rule | Look at | Why |
|---|---|---|---|
| 1 | The procedure was done by hand before it was coded | the history: did the skill or the notes precede the code? | a tool for a procedure nobody ran is a guess |
| 2 | It is one rung above what existed when each part was added, never two | the history against the ladder's five rungs | a skipped rung is a model chosen by habit or a schedule for a budget nobody knows |
| 3 | The code knows no project, model, tracker or person by name | `grep` the code for repository names, model ids, ticket ids, people; what is one repository's is a flag or an *In this repository* section | the next repository costs a rewrite instead of a flag |
| 4 | It keeps a record of its own runs, under a header it owns | `jig log` lists it; or a state directory with run files; or nothing | a retro on it is memory, not measurement |
| 5 | Every number in its text cites the run and the date that produced it | the skill's sentences with figures in them | a figure with no run behind it is repeated for years |
| 6 | A model or an agent it uses was chosen by a measure | the eval, the proof, the comparison that picked it | the cost is paid every run and nobody knows what it buys |
| 7 | Its text names the command, never a path into a scripts directory, and a skill's directory holds Markdown only | `grep` the skill for `scripts/`, `python3`, `../` | a script in a skill has no test and no gate, and reaches its neighbour by a path that moves |
| 8 | Dependencies point down: the skill calls the code, the code knows no skill | the code for skill names, the skill for the code's internals | a change to either breaks the other out of sight |
| 9 | A helper two tools need lives once, in a lib | duplicated functions across its files, or across it and its neighbours | a fix lands in one copy |
| 10 | Tests sit beside the code and touch no real state or network | the test files; what they read and write | a test that passes locally and never runs in the gate, or one that writes to the person's state |
| 11 | A read takes `--json`; a write that reaches outside the tool's own state, a repository, a console, a deployment, previews first and changes only with `--apply` | the verbs' flags and headers | an agent parses prose, or runs the form that changes the world by accident |
| 12 | It draws through `jig draw`, never hand-aligned blocks of its own | `grep` for `█`, `padEnd`, `ljust` in the code; `--bars` in its flags | every tool hand-aligns differently and none fits a phone |
| 13 | It says what it is not: the rungs, kinds and cases left for later are written down | the design, the README, the skill's last section | a reader cannot tell a decision from an omission |
| 14 | Nothing private is in it: no private id, path, hostname or person in code, comments, fixtures or docs | `grep` for ticket ids, home paths, hostnames, names | the tidy-up before sharing is a rewrite |
| 15 | Each file and area is one thing a reader can name, at the size what it does needs | the lines per file and per area of its tree, counted over the tracked files (`jig loc --repo <dir>` for the areas, `jig loc --files <area>` for the files of one), read beside what each file holds. No figure is a threshold: the evidence is the count and what is in the file | a file that carries several things is edited for one and breaks for another, and the tool's shape cannot be read from its listing |

Not every rule applies to every tool. A tool that lives in a product's own tooling
follows that repository's standards for file shape and testing, and rules 1 to 8, 12, 13
and 15 still hold for it. A rule marked `n/a` says why in a word.

## 3. The rung

Say which rung of the ladder the tool stands on today, from what exists: a skill alone
(1), code with a test (2), a measure (3), a schedule (4), a record a retro can read (5).
Then say whether the rungs below it were climbed or skipped, from the history. A tool at
rung 4 that skipped 3 is the common finding, and the edit is almost always the measure.

## 4. Pick the three

Rank the breaks by what they cost: a missing record first, since every later question
depends on it; a skipped measure next; then the rule whose fix is smallest for what it
removes. Each edit is one line, says which rule it serves, and is something one pull
request does. Decline to list what is true and small, and say so in a word under the
table rather than as a fourth point.

## The report

```
<Name> audit: rung <n> of 5, <k> of <m> rules hold
<One paragraph: what the tool is made of, in what order its parts came, and the one
thing it does well.>

| # | Rule | | Evidence |
|---|---|---|---|
| 1 | by hand first | holds | the skill came three days before the first script |
| 4 | keeps a record | breaks | no log; the only record is the transcripts |
…

*Three edits*
1. <rule n> <what breaks, one clause> → <the edit, one line>
2. …
3. …

_Not listed: <the small true things, in a clause>._
```

Write in the language of the request. When the person picks an edit, it is made where the
tool lives, the way that repository says work lands, and the `start` skill's plan shape
fits a tool that is being brought up a rung.

## Going through many tools

Asked to go through a set, audit each on its own and then one line per tool: its name,
its rung, its count of rules held, its first edit. The set's own finding is the rule
most tools break, which is usually the record or the measure, and that is where one
shared edit, a log declared for all of them, pays for the whole round.
