---
name: audit
description: Hold an existing tool, a skill, an agent, a script, a routine or a whole suite, to jig's rules and say which rung of the ladder it is on, which rules it breaks, and the three edits that would bring it in line, each with the rule it serves. Use the moment someone asks, in their own words, "can we take a look at this routine", "is there something easy we could improve here", "does this follow jig's rules", "is <tool> built right", "what would jig say about <tool>", "go through my tools", or before a tool moves to a shared home or goes public; nobody has to name the skill, and in passing it runs behind the scenes and brings back the three edits in plain words. Reads the tool's definition and its records; a retro measures what a tool did, an audit reads what it is.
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
  tools: one line saying the audit is running, then the report below.

`/jig:audit` exists for someone who wants to name it, and is not the way.

An audit answers one question about a tool that already exists: is it built the way the
ones that lasted were built? It reads the tool's definition, its code, its text and its
records, and holds each to a rule with its reason, so the answer is never taste. A retro
is the other half: it measures what the tool did from its records. Run the retro when
the question is cost, speed or reliability; run this when the question is shape.

Three edits, never more, each one rule. A fourth goes nowhere. The report is terminal
text and goes nowhere else unless the person asks.

Sections 1 to 4 are the method: how the session reads the tool and decides. They
produce working notes, the rule table and the rung, and those notes are not the report.
The person reads the result, in the shape **The report** gives, and asks for the notes
when they want them.

## 1. Find the tool whole

A tool is rarely one file. Before judging, list what it is made of:

- **its text:** the `SKILL.md`, the agent file, the rule, the README section that
  teaches it;
- **its code:** the script or command, its tests, the lib it leans on;
- **its wiring:** the hook, the routine, the make target, the plugin manifest;
- **its records:** the log it writes, the state directory, the transcripts of sessions
  that used it (`jig sessions --match <its marker>` finds them).

And its history: `git log --format='%h %ad %s' --date=short -- <each file>` says in which
order the parts came, which is the first thing the ladder asks.

And what earlier looks proposed for it, which no file of the tool holds:

```bash
jig log edits --where subject=<name> --show id --show status \
  --show edit --show measure --show was --show now --show landed --show note
```

Rows with one `id` are one edit: `proposed`, then `taken` with where it landed or `left`
with why, then `held` or `not-held` once a later look checked it. No `edits` log, or no
row, makes this the first look. An edit that was `taken` is not proposed again: unless a
row already says, whether what its `measure` promised is true now is one more row,
`status=held` or `status=not-held` with `now='<what is true today>'`, and a clause of the
report. One that
was `left` is proposed again only when it is still among the three, and its line says it
was left before.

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
| 7 | Its text names the command, never a path into a scripts directory, and a skill's directory holds Markdown only | `grep` the skill for `scripts/`, `../` and an interpreter run on a file, such as `python3 x.py`, `bash x.sh` or `node x.js` | a script in a skill has no test and no gate, and reaches its neighbour by a path that moves |
| 8 | Dependencies point down: the skill calls the code, the code knows no skill | the code for skill names, the skill for the code's internals | a change to either breaks the other out of sight |
| 9 | A helper two tools need lives once, in a lib | duplicated functions across its files, or across it and its neighbours | a fix lands in one copy |
| 10 | The code has tests, the gate runs them, and they touch no real state or network | the test files, wherever that repository keeps them, `*.test.*`, `*_test.*` or a `tests/` directory; the command its gate runs, in a hook or a CI workflow, and whether that reaches them; what they read and write | a test that passes locally and never runs in the gate, or one that writes to the person's state |
| 11 | A read has a form a program can parse, `--json` or its like; a write that reaches outside the tool's own state, a repository, a console, a deployment, previews first and changes only when told to, `--apply` or its like | each command's `--help`: the flag that prints an answer a program can parse, and what a write does when it is run with no flag at all | an agent parses prose, or runs the form that changes the world by accident |
| 12 | It says what it is not: the rungs, kinds and cases left for later are written down | the design, the README, the skill's last section | a reader cannot tell a decision from an omission |
| 13 | Nothing private is in it: no private id, path, hostname or person in code, comments, fixtures or docs | `grep` for ticket ids, home paths, hostnames, names | the tidy-up before sharing is a rewrite |
| 14 | Each file and area is one thing a reader can name, at the size what it does needs | the lines per file and per area of its tree, counted over the tracked files (`jig loc --repo <dir>` for the areas, `jig loc --files <area>` for the files of one), read beside what each file holds. No figure is a threshold: the evidence is the count and what is in the file | a file that carries several things is edited for one and breaks for another, and the tool's shape cannot be read from its listing |

Not every rule applies to every tool. A tool that lives in a product's own tooling
follows that repository's standards for file shape and testing, and rules 1 to 8, 12 and
14 still hold for it. A rule marked `n/a` says why in a word.

No rule is about taste. How a tool draws, which language it is written in, where its
tests sit, how its flags are spelled and how its report is laid out are its owner's to
choose, and an audit that marked one down for them would be telling a person how to
work. A rule is here because its reason holds on a stack this file has never seen.

## 3. The rung

Say which rung of the ladder the tool stands on today, from what exists: a skill alone
(1), code with a test (2), a measure (3), a schedule (4), a record a retro can read (5).
Then say whether the rungs below it were climbed or skipped, from the history. A tool at
rung 4 that skipped 3 is the common finding, and the edit is almost always the measure.

## 4. Pick the three

Rank the breaks by what they cost: a missing record first, since every later question
depends on it; a skipped measure next; then the rule whose fix is smallest for what it
removes. Each edit is something one pull request does. Decline to list what is true and
small, and say so in a clause rather than as a fourth point.

Each edit is written for the person, in three parts and plain words: what is wrong, why
it costs something, the one change. The reason is the rule's *Why* column said about
this tool, never the rule's number: "it keeps no record of its runs, so any later
question about it is memory rather than measurement", not "breaks rule 4". The person
has not read this file, and a number asks them to before they can judge the edit.

The three are recorded before the report goes out, one row each in the `edits` log, so an
edit nobody answers is still on record and the next look at the tool can say what became
of it:

```bash
jig log edits append date=<today> subject=<name> source=audit id=<two or three words> \
  status=proposed edit='<the Edit line>' \
  measure='<what will be true of the tool once the edit is made>' was='<what is true today>'
```

`subject` is the name the tool's definition gives itself, the same at every look. `id` is
a short name for the edit, `log-of-its-own`, that no other edit of the subject has. When
`append` answers `no log edits`, declare it and append again:

```bash
jig log edits schema --columns date,subject,source,id,status,edit,measure,was,now,landed,note
```

## The report

```
<Name>: three things worth doing

1. **<What is wrong, in plain words.>** <Why it costs something, one sentence.>
   Edit: <the one change, one line>.
2. …
3. …

_<What is true and small, in a clause.> The rule-by-rule table is here if you want it._
```

That is the whole report. No rule number, no rung, no count of rules held, no paragraph
on what the tool is made of or in what order its parts came: those are the method's
vocabulary and the session's working notes, and they go to the person only when asked.
Where the tool stands may be one plain clause inside an edit, "a skill with a script and
no test", when it carries the reason. The one thing the tool does well may be one
sentence above the list, when it changes which edit to take first.

Write in the language of the request. When the person picks an edit, it is made where the
tool lives, the way that repository says work lands, and the `start` skill's plan shape
fits a tool that is being brought up a rung. The record follows the answer with one more
row for each edit they spoke to: `status=taken landed=<the pull request or commit>` once
it has one, or `status=left note='<why, in their words>'`. An edit they did not answer
stays `proposed`.

## After the report

Feedback on the audit itself, that the report was too long, named things the person
had no context for, missed what mattered, is feedback on this skill, and it goes to the
skill. Not into a memory on the machine the session runs on: a memory steers one
machine, while the skill steers every session that loads the plugin. For someone who
maintains jig that is an edit here, in this file, by pull request, the same turn. For
anyone else it is an issue on jig's repository, saying which skill, what was asked and
what the session did, opened on the person's word. Design §2, *Feedback*, says why, and
the same holds for a tool the audit found wanting: the edit lands where the tool lives.

## Going through many tools

Asked to go through a set, audit each on its own and then one line per tool: its name
and its first edit, in the same plain words. The set's own finding is what most of them
have in common, usually that none keeps a record of its runs or none was measured
before it chose a model, and that is where one shared edit, a log declared for all of
them, pays for the whole round.
