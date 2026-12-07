---
name: retro
description: Look back over the record of a skill, an agent or a tool that runs agents (an orchestrator, a reviewer agent, a verification suite) and say, in a short report with one text-bar visual and three numbered points, where it is slow, expensive or unreliable, what the last change to it did, and which three edits would help most, with the number behind each. Measures from the thing's own log and the Claude Code transcripts of the sessions that used it, never from memory. Use on "retro on <skill>", "how is my <skill> doing", "where do agents get stuck", "is <skill> earning its keep", "what should I trim from <skill>", "cost, speed and reliability of <tool>", or when someone asks what works and what does not in an agent setup.
argument-hint: "<the skill, agent or tool to look at, and since when>"
---

# Retro

A retro is for the person who owns the thing. They know what it does; they
want to know where it spends their time and money, where it stalls, and which
three edits would move that most. Every number in it is measured from a record
in this session. The shape is fixed so two retros on the same thing compare.

```
<Name> retro: <period>, <n> runs
<One paragraph: what it does, how many runs and how they ended, what they cost,
one thing that works, and what changed in it last.>

<one code block of text bars: the split that carries the top finding>

*Where to zone in*
1. *<number>* <what the record shows, one clause> → <the edit: what gets better, in plain words>
2. *<number>* …
3. *<number>* …

_Held since last time: <each edit the record says landed> → <held or not: the number then, the number now>._
_What the record can't show: <the column or marker to add, one line>._
```

Three points, never more; a fourth goes nowhere. Each point is a number, a
place in the subject's text or flow, and one edit. The edit is a trim as often
as an addition: a section the data never exercises is a cost every run pays.
The edit names what will be better for the person, in plain words and under
fifteen: "the brief flags issues ready to close", not "add a landed mark to
lin brief and a Start rule". Which file, flag or line carries it is the pull
request's to say, under §7, once the person has picked.
Mark estimates with `~`. The report is terminal text and goes nowhere else
unless the person asks. Write in the language of the request.

The verbs are `jig`'s, on PATH wherever the plugin is, and `jig doctor` says
what is missing. When `jig` is absent, say so, draw the bars by hand and skip
the dollars.

## 1. Name the subject and find its record

The subject is a skill (a `SKILL.md`), an agent (an `agents/*.md`) or a tool.
Find four things before measuring anything.

**Its definition.** The file, and the dates it changed. Those dates are the
split points for step 3:

```bash
git log --format='%h %ad %s' --date=short -- <the definition>
```

**Its own run log, if it keeps one.** Orchestrate records each run with
`jig log orchestrate append`; `jig log` lists every log with its rows and
period, and `jig log <name>` tallies one. A tool may keep a directory per run
with step timings and verdicts under `$XDG_STATE_HOME/<tool>/`.

**The sessions that used it.** Claude Code keeps transcripts at
`~/.claude/projects/<working dir, / and . replaced by ->/<id>.jsonl`. Find them
by content with `jig sessions`, never by date or name. A skill typed as a slash
command leaves `<command-name>/<skill></command-name>` in a user turn, which
`--match` finds. One the session reached from what the person said leaves only a
`Skill` tool call, which `--skill <name>` finds by the skill's whole name, a
plugin's with its plugin first (`jig:retro`), and the two flags together find
either. An agent spawn leaves an `Agent` tool call with its `subagent_type`.
The verb reads only user turns for `--match`, so a session that merely grepped
for the marker does not count.

**What the last look proposed.** A retro or an audit leaves each edit it
proposes as rows of the `edits` log: the edit, the number it was to move, and
what became of it.

```bash
jig log edits --where subject=<name> --show id --show status \
  --show edit --show measure --show was --show now --show landed --show note
```

Rows with one `id` are one edit: `proposed`, then `taken` with where it landed
or `left` with why, then `held` or `not-held` once a later look measured it.
Those are the claims step 3 checks, with the sentences in the definition that
cite run data. No `edits` log, or no row for this subject, makes this the
first look: the claims are then what the pull request or commit that last
changed the definition says it was for, and each one step 3 checks goes on
record as its verdict row, with `edit` and `landed` filled as well, since no
earlier row holds them.

Numbers come from records, never from what a run's own summary claims.

## 2. Measure: four questions

**Reliability.** How do runs end, and where do they stall: errors, repeats,
redos, partials. The run log's outcome column answers the first; `jig sessions`
counts tool errors, `SendMessage` redos and its top error texts.

```bash
jig log orchestrate --where outcome=partial --show task
```

**Speed.** Active minutes per run and where they go, by phase. Active means
the gaps between turns of at most `--idle` minutes (15 by default), so a night
away from the keyboard does not count.

```bash
jig sessions --match '<command-name>/orchestrate</command-name>' \
  --mark code='^Agent .*"subagent_type":"coder"' --mark pr='^Bash .*gh pr create'
```

A `--mark NAME=REGEX` is tested against each tool call written as
`<tool name> <compact JSON of its input>`, and its first match in a session
starts a phase. Give the marks in the order the phases are expected; the
aggregate then gives each phase's share of all active minutes, which is
usually where the first point comes from.

**Cost.** Tokens by agent kind and dollars per run. `jig sessions` reports
subagent tokens from the completion notices, split by `subagent_type`, and
the dollar figure Claude Code recorded; the run log may carry its own token
column. Section 6 says how to price what is left.

**Focus.** Which parts of the subject's text the data exercises. Count the
words per section with `jig sections`, then count how often each part shows up
in the sessions:

```bash
jig sessions --match '<command-name>/orchestrate</command-name>' --grep notdone='## Not done'
```

A `--grep NAME=REGEX` counts hits in the text of user and assistant turns,
never in tool results. The aggregate gives the sessions with at least one hit
and the total, so a section of 1500 words that 3 of 100 sessions touch shows
up as a trim.

For a tool with code, count the calls instead of the words. A `--count
NAME=REGEX` is tested against each tool call the way a `--mark` is and
tallies every match, so how often a verb or a flag was run since the
definition last changed is read from the transcripts with nothing written:

```bash
jig sessions --match '<command-name>/orchestrate</command-name>' --since <date> \
  --count log='^Bash .*jig log ' --count cost='^Bash .*jig cost' --bars
```

A verb or a flag no session ran is a trim too, once its age says it is
unwanted rather than new. How many lines it holds is the audit's reading,
not this one's.

A tool's own run records answer these better than transcripts when it has
them. Tally them with `jig log` when they are a table, and with a few lines
of throwaway Python when they are a directory per run.

## 3. Check the last change

Take the date of the last change to the definition and measure the same
things on both sides of it:

```bash
jig log orchestrate --split 2026-10-24
```

For the sessions, run `jig sessions --since <date>`, and `--since` with
`--until` for the same number of days before it, with the same marks. A
window of a handful of runs proves little; say how many runs each side holds.
A number that did not move is a finding too.

An edit the record says landed, and that has no verdict yet, has a split of
its own: the day it landed, read from where its `landed` points, and its own
number, counted the way its `measure` says on each side. An audit's edit has
a fact where a retro's has a number: say whether it is true now. An edit
still `proposed`, or `taken` with no `landed`, is looked for in the
definition's history before it is called unmade. Each verdict is a row, and
the *Held since last time* line is written from those rows:

```bash
jig log edits append date=<today> subject=<name> source=retro id=<the edit's id> \
  status=held was='<the number before it landed>' now='<the number since>'
```

`held` when the number moved the way the edit said it would, `not-held` when
it did not. Too few runs since to say is no row: the line says so, and the
next look measures it.

## 4. Pick the three

Rank by the largest share of minutes, tokens or partials that one edit can
move, and carry the number that shows it. One point per cause, not per
symptom: three findings that all come from a coder rewriting its brief are one
point. A point that cannot say in one plain line what gets better is not
ready; measure more or drop it.

Do nothing with the rest. They stay in this session, where the person can ask.

The three are recorded before the report goes out, one row each, so an edit
nobody answers is still on record:

```bash
jig log edits append date=<today> subject=<name> source=retro id=<two or three words> \
  status=proposed edit='<the edit, as the report words it>' \
  measure='<what is counted and how, so the next look counts the same thing>' \
  was='<the number today>'
```

`subject` is the name the definition gives itself, the same at every look.
`id` is a short name for the edit, `flag-ready-issues`, that no other edit of
the subject has. When `append` answers `no log edits`, declare it and append
again:

```bash
jig log edits schema --columns date,subject,source,id,status,edit,measure,was,now,landed,note
```

An edit the record shows was `left` is proposed again only when its number has
moved since, and the point says so.

## 5. The visual

One code block, one or two panels, the split that carries the top finding.
Render it with `jig draw bars`, fed by the `--bars` output of either verb or by
`jig sections`:

```bash
jig sessions --match '<command-name>/orchestrate</command-name>' \
  --mark code='^Agent .*"subagent_type":"coder"' --mark pr='^Bash .*gh pr create' \
  --bars | jig draw bars
```

Keep the longest bar about 24 blocks, the default. `--bars` prints every
panel it has; drop the ones that do not carry a point before rendering. Tell
the person the scale `jig draw bars` prints to stderr, not the report.

## 6. Cost

Prefer the figure Claude Code records itself. Newer transcripts carry a
`cost-state` record, written by the Claude Code process that ran the session,
and `jig sessions` reports its total as `cost$`. A resumed session's record
covers only the last process, so `jig sessions` leaves those unpriced; the
aggregate says how many sessions it priced, how many were resumed and how
many it did not price.

Price the rest with `jig cost`, over the paths
`jig sessions` prints, writing `rates.json` fresh the way impact-recap's
section 6 says:

```bash
jig cost --rates rates.json \
  $(jig sessions --match '<command-name>/orchestrate</command-name>' --paths)
```

That prices every matched session, including the ones Claude Code priced;
compare the two figures on those to see how far they agree, then use the
verb's figure only for the rest. It is list price, not the bill. Say what is
left out: the sessions that acted on a run's findings, this session, and
anything still running.

## 7. After the report

The report proposes; the person picks. When the reply asks which edit to
make, each choice is the point's own line, unchanged, never a restatement in
code terms. An edit they pick is made where the subject lives, the way that
repository's rules say work lands. Its pull
request body carries a table of finding → edit with the number behind each,
for whoever reviews it. What the next retro checks is the record, which
follows the answer with one more row for each edit they spoke to:
`status=taken landed=<the pull request or commit>` once it has one, or
`status=left note='<why, in their words>'`. An edit they did not answer stays
`proposed`.

A finding that needed a transcript pass and could have been one log column
becomes a proposed column, in the last line of the report.

Feedback on the retro itself, its length, its shape, what it measured and
what it missed, is feedback on this skill, and it goes to the skill. Never
into a memory on the machine the session runs on: a memory steers one
machine, while the skill steers every session that loads the plugin. For
someone who maintains jig that is an edit here, in this file, by pull
request, the same turn. For anyone else it is an issue on jig's repository,
saying which skill, what was asked and what the session did, opened on the
person's word. Design §2, *Feedback*, says why.

## The orchestrate recipe

The calls for the common case, in the order the report uses them:

```bash
jig log orchestrate \
  --ratio confirmed/findings --ratio accepted/quality --ratio reverted/fixed
jig log orchestrate --by chunks --where 'coders>=1'
jig log orchestrate --where outcome=partial --show task
jig sessions --match '<command-name>/orchestrate</command-name>' \
  --mark explore='^Agent .*"subagent_type":"explorer"' \
  --mark code='^Agent .*"subagent_type":"coder"' \
  --mark review='^Agent .*"subagent_type":"reviewer"' \
  --mark pr='^Bash .*gh pr create' \
  --grep sweep='sweep' --grep notdone='## Not done'
jig sections ~/.claude/skills/orchestrate/SKILL.md \
  | jig draw bars
```

Quote every `--where` with `<` or `>` in it, or the shell reads a redirect.
