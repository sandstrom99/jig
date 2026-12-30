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

_Held since last time: <each edit the record says landed> → <held or not, with the difference and its interval; or not told yet, and how many more runs would tell>._
_What the record can't show: <the column or marker to add, one line>._
```

Three points, never more; a fourth goes nowhere. Each point is a number, a
place in the subject's text or flow, and one edit. The edit is a trim as often
as an addition: a section the data never exercises is a cost every run pays.
The edit names what will be better for the person, in plain words and under
fifteen: "the brief flags issues ready to close", not "add a landed mark to
the brief command and a Start rule". Which file, flag or line carries it is the pull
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
grep -n 'jig ' <the definition>
```

Read whole the part the second finds. It names the subject's log and what
each column is for, and may hold the calls its owner reads the record with.
Run those first, as written.

**Its own run log, if it keeps one.** `jig log` lists every log with its rows
and period, and `jig log <name>` tallies one. A tool may keep a directory per
run with step timings and verdicts under `$XDG_STATE_HOME/<tool>/`.

**The sessions that used it.** Find them by content with `jig sessions`.
It looks in all three local stores (Claude Code, Codex and Antigravity). Use
`--harness claude`, `--harness codex` or `--harness antigravity` to separate
them. For Codex, look for a loaded skill with `--skill retro` or a typed
invocation with `--match '$retro'`. A skill that left no load record or
explicit invocation cannot be inferred. For Antigravity, `--skill <name>` finds
skills loaded by reading `SKILL.md`, `--agent <kind>` finds `invoke_subagent`
and delegated tasks, and `--match` matches the user's request text (with harness
wrappers stripped). For Claude Code, a skill typed as a slash command leaves
`<command-name>/<skill></command-name>` in a user turn, which `--match` finds.
One the session reached from what the person said leaves only a `Skill` tool
call, which `--skill <name>` finds by the skill's whole name, a plugin's with
its plugin first (`jig:retro`), and the two flags together find either. An agent
spawn leaves an `Agent` tool call with its `subagent_type`, which `--agent
<kind>` finds. The verb reads only user turns for `--match`, so a session that
merely grepped for the marker does not count. Below, `<pick>` stands for the
flags that found them.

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

A tool's own run records answer these better than transcripts. A directory
per run takes a few lines of throwaway Python; a run log is tallied by
`jig log <name>`:

```bash
jig log <name> --ratio <column>/<column> --by <column> --where '<column>>=1'
```

A `--ratio` for each pair of columns the definition reads against each
other. Quote a `--where` with `<` or `>` in it, or the shell reads a redirect.

**Reliability.** How do runs end, and where do they stall: errors, repeats,
redos, partials. The run log's outcome column answers the first; `jig sessions`
counts tool errors, `SendMessage` redos and its top error texts.

```bash
jig log <name> --where outcome=partial --show task
```

**Speed.** Active minutes per run and where they go, by phase. Active means
the gaps between turns of at most `--idle` minutes (15 by default), so a night
away from the keyboard does not count.

```bash
jig sessions <pick>
jig sessions <pick> \
  --mark <phase>='^Agent .*"subagent_type":"<kind>"' --mark pr='^Bash .*gh pr create'
```

The first call's summary lists the agent kinds the sessions spawned. A
`--mark NAME=REGEX` is tested against each tool call written as
`<tool name> <compact JSON of its input>`, and its first match in a session
starts a phase: one mark for each agent kind and each command that starts a
step, `'^Bash .*<command>'`. Give the marks in the order the phases are
expected; the aggregate then gives each phase's share of all active minutes,
which is usually where the first point comes from.

**Cost.** Tokens by agent kind and dollars per run. Codex rollouts and
Antigravity transcripts need rates for `input`, `read` (cached reads) and
`output`. Separately recorded child runs are outside the total unless their
paths were included. Say when a count is missing. `jig sessions` reports
subagent tokens from the completion notices, split by `subagent_type`, and
the dollar figure Claude Code recorded; the run log may carry its own token
column. Section 6 says how to price what is left.

**Focus.** Which parts of the subject's text the data exercises. Count the
words per section with `jig sections`, then count how often each part shows up
in the sessions:

```bash
jig sessions <pick> --grep <part>='<a heading or a phrase only that part writes>'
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
jig sessions <pick> --since <date> \
  --count <verb>='^Bash .*<command> <verb>' --bars
```

A verb or a flag no session ran is a trim too, once its age says it is
unwanted rather than new. How many lines it holds is the audit's reading,
not this one's.

## 3. Check the last change

Take the date of the last change to the definition and measure the same
things on both sides of it:

```bash
jig log <name> --split <date>
```

Under its two tables the split says what moved: a line for each outcome's
share, each numeric column and each `--ratio`, with the difference since
less before, its 95% interval and one of three words. `moved` is an interval
that leaves zero. `noise` is one that holds it, and the line says how many
more rows would tell a difference that size, or that it is too small to tell
against the rows before, however many follow: then waiting settles nothing,
and the report says so. `too few` is two sides too small to tell anything,
whatever they read. Quote the line. A number is never called moved on two
figures read side by side. Each line is read on its own at 1 in 20, so of
twenty lines about one reads `moved` on a log where nothing changed: a
`moved` on a number nobody named before the split was read is a place to
look again, not a finding.

Split first at an earlier date where nothing changed. What reads `moved`
there is the log's own drift, and a move of that size at the real date is
not the change's.

For the sessions, run `jig sessions --since <date>`, and `--since` with
`--until` for the same number of days before it, with the same marks. Each
side prints a row per session; hand the number of each session, never the
two averages, to the comparator:

```bash
jig compare --before <the number of each session before> \
  --after <the number of each session since>
```

It answers the same three things, and `jig compare --help` says how each is
read. A number that did not move is a finding too.

An edit the record says landed, and that has no verdict yet, has a split of
its own: the day it landed, read from where its `landed` points, and its own
number, counted the way its `measure` says on each side and read off the
split's line for it, or from `jig compare` when it is counted per session.
That number was named before the split was read, so its line stands however
many others the block holds.
An audit's edit has a fact where a retro's has a number: say whether it is
true now. An edit still `proposed`, or `taken` with no `landed`, is looked
for in the definition's history before it is called unmade. Each verdict is
a row, and the *Held since last time* line is written from those rows:

```bash
jig log edits append date=<today> subject=<name> source=retro id=<the edit's id> \
  status=held was='<the number before it landed>' \
  now='<the number since, then the difference and its interval as printed>'
```

`held` when the comparator reads `moved` the way the edit said the number
would go, `not-held` when it reads `moved` the other way, or `noise` with an
interval so close round zero that no move inside it would have been worth
the edit. Any other `noise`, and every `too few`, is no row: the line gives
the difference, its interval and how many more runs would tell, and the next
look measures it again.

## 4. Pick the three

Rank by the largest share of minutes, tokens or partials that one edit can
move, and carry the number that shows it. One point per cause, not per
symptom: three findings that all come from an agent rewriting its brief are one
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
jig sessions <pick> <step 2's marks> --bars | jig draw bars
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
  $(jig sessions <pick> --paths)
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
