# jig — design

Tools about coding agents: run them, record what they did, measure it, improve them,
and ship the skills that drive them to every machine. One command, `jig`,
with verbs. One set of skills for Claude Code, Codex and Antigravity. Nothing built, and
nothing installed beyond a clone.

Every decision below is a decision, not a sketch, and its reason sits beside it. §3 is
the ladder a tool climbs here, §4 the verbs, §10 how a verb is written, §11 what was
ruled out. How each was reached is in git.

A jig holds the work and guides the tool so the same cut comes out right every time. A
skill or an agent definition does that for a model. The tools here make and keep the
jigs.

---

## 1. What it is, and what it is not

| Is | Is not |
|---|---|
| Tools that run, record, measure and improve coding agents and the skills that drive them, on any repository | A product's own tooling. That stays in the product, beside the code it knows |
| The skills those tools serve, shipped as one plugin | Machine configuration. Rules, settings and schedules stay where the person keeps a machine's configuration |
| The record, the measure, the retro and the drawing that any way of running agents can use | A way of working. How a person runs agents on a task, the skill that leads and the agents it hands the work to, is their own method and lives in their own configuration; jig records, measures and draws for it and takes nothing of it |
| The records every run leaves, and the verbs that read them | A tracker. The worklist is whatever the person tracks work in, and jig knows no tracker |
| One command on PATH | An MCP server, a daemon, a web page |

### The loop it exists to serve

0. **Start.** The moment someone says "we should build a tool for this", the `start`
   skill says where it belongs, which rung it is, and what it keeps from its first run;
   the `audit` skill holds a tool that already exists to the same rules.
1. **Run.** A skill or an agent does work in a session: a change handed to agents, a nightly routine.
2. **Record.** The run leaves a row in its log with `jig log <name> append`, and the
   session leaves its transcript where the harness keeps it.
3. **Retro.** `jig log`, `jig sessions`, `jig cost` and `jig sections` read those
   records, and the retro skill says which three edits would help most, with the number
   behind each. Each edit is a row of the `edits` log before the person answers, with
   the number it should move.
4. **Improve.** The edit is made, and a row says where it landed, or that it was left.
   A change to an agent is measured with `jig eval` before it lands, and a change to a
   skill's description with the skill's fire cases. The next retro measures each landed
   edit's number on both sides of its landing, and the comparator says how much it
   moved, whether that is a move or noise, and how many more runs it would take to tell
   (§3, *Whether a number moved*).
5. **Ship.** A machine pulls the install, and every session on it has the new tool.

Nothing in the loop is a person typing a number from memory. Every figure a retro shows
is read from a record a verb wrote or the harness kept. And nothing in it is a person
naming a skill: the skills are reached by what the person says, in their own words.

---

## 2. Settled decisions

| Branch | Decision |
|---|---|
| Name | `jig`, the command and the repository. Short, free on every machine, and a workshop word that says what the thing does. `toolroom` was the runner-up: exact, but `tr` is taken and the command would be the whole word |
| Scope | Tools about agents, measured on any repository. A tool that knows one product stays in that product. A fact about one machine stays in that machine's configuration. A tool that fits neither is probably one of these. What is here is jig's own: a tool of someone else's that has to work across repositories lives in a toolbox of their own, and reaches jig, if it would serve any stack, as an issue |
| Language | TypeScript in `.mts`, run by Node 24 directly. No build step, and no second language: the Python these verbs replace was Python because the repository it sat in had no shared lib, and once one exists a 60-line `.mts` costs what a 60-line `.py` did |
| Dependencies | None at run time. A clone with Node on the machine is a working install. The dev dependencies are the gate and nothing else, pinned exactly |
| Surface | One command, `jig <verb>`, in the shape of the CLI §12 names. A verb is one file under `src/verbs/`, its leading comment is its `--help`, every read verb takes `--json`, the answer goes to stdout and everything else to stderr, exit 0, 1 for a failure, 2 for wrong arguments |
| Package | One package, not a workspace. A workspace earns its place when one package imports what another generates, a CLI its backend's API; nothing here has a second package |
| Shipping | A clone at `~/.local/share/jig`, kept at `main` and never worked in, is the install. `bin/jig` is linked into `~/.local/bin`. The plugin ships from `plugins/jig/` and the repository root is its marketplace. A machine gets every tool with the clone and `jig doctor --fix`, which runs the link and the two plugin commands; they can also be typed by hand, or run by whatever sets that machine up (§7) |
| Harness | The verbs share a tally. `src/lib/transcripts.mts` reads Claude Code and dispatches Codex rollouts to `src/lib/codex.mts` and Antigravity transcripts to `src/lib/antigravity.mts`. `src/lib/codex-eval.mts` maps standalone Codex roles and exec events, and `src/lib/antigravity-eval.mts` maps Antigravity Markdown roles and `agy` stream-json events, to the same evaluation jobs. |
| Records | Under `$XDG_STATE_HOME/jig`, or `~/.local/state/jig`. A run log is a TSV whose header the verb owns: a skill names the columns it fills, the verb writes the row, and a column the log does not know is an error, not a ragged row. Never inside a checkout (§5) |
| Visuals | One verb, `jig draw <kind>`, is the agent's text UI: bars and trees, then whatever a report turns out to need, a table, a list. A kind is a few dozen lines in that one file, never a verb or a file of its own, available to any tool that benefits and required by none. The `draw` skill says what the verb takes and gives, and stops there. jig ships the ability and the one idea under it, print the data plainly and let something else draw it, since the same lines then feed an agent, a pipe and a picture. Which picture fits a point, how many, and where one goes in a pull request or a reply are a person's taste and live in that person's own rules: `start` asks what a tool shows and has no view on how, and `audit` holds no tool to a way of drawing |
| Guide | jig is also how a tool starts. The `start` skill turns "we should build a tool for this" into a one-screen plan along the ladder, and the `audit` skill holds an existing tool to the same rules and names three edits. Both are reached by what the person says, never by a slash form: every skill the plugin ships that an agent should take unasked is open to model invocation and carries the person's own phrasings in its description. Whether it fires on them is measured, the ladder's third rung, before a description changes and before one is tuned: each skill has saved phrases that should reach it and near-misses that should not, `claude plugin eval` runs them against the checkout's plugin, and `jig fires` counts the result per skill (§3, *Whether a skill fires*). Once reached, `start` reads what the request and the repository already say before it asks anything, says back what it found and asks only for what neither holds: a question the session could have answered itself is work handed back to the person who ordered the tool |
| Foundations | Where a tool lives and what it is built on are its owner's. `start` names the homes by role, a product's repository, a machine's configuration, the person's own toolbox, and takes which repository fills each from the rules the person's sessions load. What the code is written in and which machines it runs on come from the home's own standards, then from those rules, and `start` asks only for what neither says; the answer goes in the plan. The Language row above binds this repository's source and nobody's tool. jig keeps no file of the answers, since the person's rules are already the place every session of theirs reads (§11) |
| Reports | What a skill hands the person is the result in plain words: the few things worth doing, each with the reason it costs something and the one change. The method's own vocabulary, rule numbers, rungs, a row-by-row table, stays in the session's working notes and goes to the person only when asked. The person decides from the report; they are never asked to read the skill to decode it |
| Feedback | Feedback on how a jig skill reported, asked or worked is an edit to that skill here, by pull request, the same turn, never a note in one machine's memory: the person works from several machines and a memory steers one, while the plugin steers every session on every machine. From someone who does not maintain jig it is an issue here, saying which skill, what was asked and what the session did, opened on their word. The same holds for a tool a retro or an audit found wanting: the edit lands where the tool lives, the way that repository says work lands. A skill told the same thing twice was not edited the first time |
| Proposed edits | An edit a retro or an audit proposes is a prediction, that a number will move, and it is recorded as one, in the `edits` log (§5), before the person answers: the edit in the report's words, the number, and how the number is counted. What became of it is a later row, taken with where it landed or left with the person's reason, and the next look at the same tool counts each landed edit's number on both sides of its landing and writes what the comparator said of them: `held` or `not-held` with the difference and its interval, or no verdict yet and how many more runs one would take (§3, *Whether a number moved*). Before this the loop closed in a pull request body and in the next session's search for it: an edit nobody took left no trace, so the next look could propose it again, and nothing counted how much of the method's own advice held. Where that has been counted it is low (§12), which is the reason to count. The record is a run log the skills write with `jig log edits append`, so no verb, no file and no setting comes with it, and a person meets it as one line of the next report |
| Orchestration | Not jig's. How a person runs agents on a task, which skill leads and which agents it hands the work to, is their way of working and lives in their own configuration. jig gives it the record (`jig log <name>`), the measure (`jig eval`), the retro and the drawing, and a change to the method is made there, never here. What jig may specialise in at that level is what serves any method: a run log, a measure of an agent file, a reading of the sessions |
| Examples | What a skill or a `--help` shows either runs as written on any account or is plainly the reader's own. A literal name is one every account has: a command, an agent kind or a tool call of the harness's own, a skill of this plugin, the `edits` log, the columns `start` gives a first log. Everything else stands in angle brackets, and none names a tool of the author's. The calls that fit one tool, which columns it reads against each other and which agent kinds are its phases, live with that tool, in the part of its definition that names its record. The retro looks for them there, `grep -n 'jig '` on the definition, and runs them first. Until 2026-12-07 the retro skill ended in such a list for one tool of the author's, text every other person's retro loaded and could not use. What the move was counted to cost that one tool is in §12 |
| Dependency direction | Down only. A skill calls `jig …`. Code knows no skill, no model, no project and no tracker. What is one person's or one repository's, a path, a tracker, a budget, reaches a verb as a flag and sits in the skill under *In this repository* |
| Measurement | A measure exists before an agent or a model is chosen, and its points are written before the run. Numbers in a skill's text cite the run that produced them, with its date |
| Comparison | Two sets of numbers from any measure, jig's or a person's own, are compared in one place: the comparator in `src/lib/stats.mts`, reached as `jig compare` and through every verb that sets two sides against each other, `jig log --split`, `jig eval … score --baseline` and `jig fires --baseline`. It gives three answers, how much the number moved with its 95% interval, `moved`, `noise` or `too few`, and how many more runs would tell, and it gives a difference and never a grade: what a thing scores says little, and what a change did to the score can be checked. Nothing here calls a number moved on two figures read side by side. One rule goes with it, and is said wherever a person is about to compare: the same version is run again first, since what two sets from one version differ by is the noise a change has to clear (§3, *Whether a number moved*) |
| Public shape | Public-shaped from the first commit: MIT, a README that starts with getting started, no private id, path, hostname or person in code, comments, fixtures or docs. No other project of the author's by name either: a neighbour is named by what it is, a product, a machine's configuration, a tracker, so the text reads the same for someone who has none of them, and the one place a source is cited by name is §12, where a reader can open it. Private on GitHub until the first retro round has run on the install; going public is then a flip, not a tidy-up |
| Tracker | None named here. A machine that tracks jig's own work does so through its own rules |
| Versions | `0.1.0` everywhere, no releases, no tags, no migrations yet. `git pull --ff-only` in the install is the update, of the verbs and of the skills, and a breaking change says so in its pull request. The plugin's version plays no part in it: Claude Code reads the plugin from the install's folder, so nothing is bumped and nothing is reinstalled for a changed skill to reach a session (§7) |

---

## 3. The ladder: how a tool grows here

Taken from what worked, dated. In the product this method was first used on, a bundle of
knowledge for its agents went: format and code on day one; the skill and the measure on
day two, because the first slice had been proved with a throwaway script and "a second
slice would have cost the same again"; the agent on day five, on the model the measure
picked; the headless run and its schedule on day fifteen; the self-measuring logs after
that. Every stage was taken when the one before had been done by hand and was about to
be done again. §12 has the dates and what they were read from.

The table is the ladder as this repository climbs it, in its own paths, since jig is its
maintainers' toolbox as well as the toolroom. The method anyone takes is the same five
stages with none of those paths in them: the `start` skill walks them for a tool that
lives in a person's own repository, written in whatever they build on (§2,
*Foundations*). §4 lists this repository's own verbs, which any such tool may call.

| Stage | What exists | The step up is taken when |
|---|---|---|
| 1 | A skill alone, `plugins/jig/skills/<name>/SKILL.md`, written after the procedure has been done by hand once | a throwaway script would be written a second time |
| 2 | A verb, `src/verbs/<name>.mts`, with its test beside it, named in the skill | the skill is about to choose a model or spawn an agent |
| 3 | A measure: an `eval` case set for that agent, or the fire cases of a skill people reach by what they say, points written before the first run | the tool has run by hand often enough that its budget and its failure modes are known |
| 4 | A routine: the machine's scheduler runs `jig …` with a budget and a timeout; the verb knows neither the schedule nor the machine | a retro asks a question the records cannot answer |
| 5 | A column in the tool's log, or a log of its own, for that question | the next retro |

Three rules hold the ladder together:

- **A stage is never skipped.** A verb for a procedure nobody has done by hand is a
  guess; an agent nobody has measured is a cost nobody knows.
- **A script never lives in a skill.** It is a verb, with a test, or it is not code. A
  skill's directory holds Markdown.
- **Code reads what the skill wrote and the skill reads what code printed.** Neither
  reaches into the other: a skill names `jig <verb> --flag`, a verb prints a line or
  JSON, and the contract test holds the two to each other (§9).

### Down the ladder

A tool grows outward while its shape is being found. Once it has a record, what the
record never exercised is trimmed and what carried the value is hardened, and the edit
that follows is as often a trim or a faster read as a new rung. Three signals say which is
which, each read from something the tool already leaves, and none carries a threshold: a
figure is evidence an audit reads beside what the code is for and where it lives, and the
judgment is the audit's.

| Signal | Read from | Asks |
|---|---|---|
| use | the transcripts and the run log: `jig sessions`, `jig log` | which verbs, flags and sections the sessions ran since the definition last changed, and which none did |
| size | the tracked tree, per area and per file: `jig loc`, `jig loc --files <area>` | where the code lies, and whether an area is a flat index of one thing per file or one file carrying several |
| age | git, the dates the definition changed | whether unused means unwanted or means new |

A tool is re-read when its record has grown, not on a calendar.

### When a job is an agent

Rung 3 is also where a job becomes an agent, and two questions come before the measure
picks a model. Does the job need a context of its own? The reasons that have held are
breadth on a cheap model, so the lead reads pointers instead of files; independence from
the author's account, so a reviewer never sees the brief; and edits in isolation, one tree
and one brief. And can its output contract be written down, the sections its report
always has, the way an explorer returns pointers and a reviewer returns what it fixed,
found and could not see? A job whose contract cannot be written is not understood yet
and stays at rung 1 until it can. The verb comes before the agent for the same reason a
cheap model can be chosen at all: it does well calling a read verb with `--json` and badly
grepping the world.

The measure is used twice. At rung 3 it picks the model. Later, once the job is hardened
and its cases are stable, the same cases ask whether a cheaper model holds:
`jig eval … score --baseline` prints the paired difference with its interval, and the go
is an interval that spans zero on accuracy beside one that does not on cost.

### The two jobs the eval knows

A Claude Markdown agent selects the Claude runner described below. An Antigravity
Markdown agent (detected by Antigravity frontmatter keys such as `subagent`,
`mainAgent` or `commandExecutionPolicy`, or native tool names such as `read_file`
or `run_command`) selects `agy` in stream-json sandbox mode: the role is staged
into `.agents/agents/<variant>.md` with `mainAgent: true`, passed with `--agent`,
`--sandbox`, `--mode` (`default` for `where`, `accept-edits` for `review`) and
`--settings`, and removed before scoring (restoring any pre-existing `.agents/`
files). A TOML role
selects `codex exec`. Accept the standalone string fields documented in the
README and reject unknown settings to keep comparisons reproducible. The
prompt goes into developer instructions and the case goes on stdin. Each
case uses an ephemeral session without user config, hooks or subagents.
Search uses the read-only sandbox. Review uses workspace write inside the
prepared checkout. Keep the raw event stream. The scorer reads completed commands, file edits,
subagents and the final answer. Missing cost, peak and turn data show as dashes.
Claude tool permissions and additional roles have no equivalent in the Codex or
Antigravity runners. Skill firing experiments still use Claude's plugin runner.

Session reports read all three local stores by default (Claude Code projects, Codex
sessions, and Antigravity brain directories under `~/.gemini/antigravity/brain`,
`~/.gemini/antigravity-cli/brain`, T3 Code's provider data, or `AGY_DATA_DIR`).
Codex and Antigravity tools, subagents and skill reads map to the same Agent, Bash,
SendMessage and Skill probes used for phase marks and counts. For Codex usage,
prefer response ids over repeated cumulative snapshots; cached input is a subset of
input and reasoning is part of output. For Antigravity usage, `input_tokens`
already excludes `cache_read_tokens`. Child subagent sessions are excluded via
sibling `conversation_summaries.db` metadata (or absent user input when no DB row
exists). Only price the files supplied.

`jig eval` measures an agent file at a job, and it knows two: `where`, saying where in the
code a change would be made, and `review`, catching a fault planted in a change. Both are
helpers most setups that run agents have, and both have an answer a repository already
holds or a person can plant in it. The original design from 2026-12-07 opened the verb to other agents (§12).

- **A job is named by what the agent is asked, never by an agent.** Until that day the
  command line said `explorer` and `reviewer`, the names of two agent files of the
  author's, and read only reports shaped like theirs. The old names are not kept as
  aliases: a second spelling of every call is a second thing to keep true.
- **What is a person's own is a flag, and its default is printed in the help.** The task
  a session is handed (`--task`), a tool it may also call (`--allow`), which calls are
  worth a column (`--calls`), which titles make a case (`--types`, `--skip-scopes`) and
  which files are no answer (`--exclude`). No settings file holds them (§11): a flag is
  said where the call is, and a variant's task and tools are kept beside its runs, so a
  second `run` under the same name with another task is refused.
- **One judge reads every variant.** A reviewer chosen by file extension or
  frontmatter must never choose its own judge. `review score --judge claude:MODEL`
  runs Claude without tools. `--judge codex:MODEL` runs read-only Codex with the
  shell disabled. `--judge agy:MODEL` runs `agy` in strict tool-denied stream-json
  mode with `--json-schema`. All three receive the same question for the same evidence. Each
  `.judge.json` stores the CLI and model, a SHA-256 digest and the answer.
  The digest covers that judge, the full report, the planted fault and the
  exact question, so changing the rubric invalidates the verdict. The answer
  must be an integer from zero through the entry count (zero or one for a
  whole report). A malformed answer stops scoring.
  Without `--judge`, scoring stays offline and requires matching verdicts
  for one judge across the comparison. A missing, old or inconsistent cache
  stops the table and prints a command to refresh it. An empty list under
  the expected headings scores zero without a judge.
- **The shape of a report is written down, and a report in another shape is still
  measured where it can be.** A path that names a file of the checkout is a pointer
  wherever it stands. A review that lists no numbered entry is handed to the judge whole,
  so `found` is measured for it and the columns that need an entry are not. The headings
  the finer columns read are documented and are not flags: a flag per heading would be a
  parser for every report anyone writes, which is the open kind below.
- **A zero is never silent.** What `score` could not read, a report that names no file,
  a pointer with no line, a report read whole, a checkout that is gone, a call a session
  was refused, it says on stderr with the count, the reason and what to change. The table
  on stdout stays the answer. For runs made before that day it is the same bytes, but for
  the one count of calls the scripts knew by a product's file names, which is a `--calls`
  column now.
- **An agent file is read as Claude Code reads one, as far as a headless session can be
  handed it**: the prompt, and of the frontmatter the description, tools, model, effort
  and turn limit. A file with no `tools` line gets every tool the job allows, and `run`
  names any other key as left out, since a hook or a skill the agent counts on would
  otherwise be missing without a word.
- **No third job, and no open kind** where a person brings their own questions and
  answers. Nobody has asked to measure one, and a rung is not built ahead of its use.
  What it would take is known: a case is a task and an answer, and a score a function
  of a report and that answer, which is where the two jobs already differ.
- **What it does not show.** The numbers rank variants on one repository's cases and are
  not a grade: `where` questions were written after the fix and often name identifiers,
  a plant is one author's idea of a fault, and a handful of cases with one run each
  shows that something moved and cannot rank two versions.

### Whether a skill fires

A skill the plugin ships is reached through its description, so its third rung is a
measure of that: phrases that should reach it and phrases that should not, run before
the description changes. Each decision below rests on the runs of 2026-12-07 (§12).

- **The runner is Claude Code's own, `claude plugin eval`.** It starts a fresh session
  for each phrase with the plugin directory it was handed and nothing else of the
  machine's, no rules, no other plugin and none of the person's own skills, so a result
  is the description's and repeats on another machine. Since it takes a directory, a
  checkout's changed description is measured before it merges, where a session would
  load the install's copy. jig adds no runner of its own (§11).
- **A case is one phrase and one check on the Skill tool call**, never on what the
  session wrote: `plugins/jig/evals/fires/<skill>/<case>/case.yaml`, whose grader asks
  for the call or, with `max: 0`, for its absence. The runner takes cases only from
  below the plugin directory, so they ship with the plugin, a few hundred bytes a
  phrase, and a session loads none of them. A phrase that should fire is
  rewritten from a session that called the skill, with no private name left in it, or
  reworded from a phrasing the description claims. One that should not is a near-miss,
  the skill's word with another job or the job of a sibling skill, since a phrase about
  something else entirely tests nothing.
- **One turn.** A session reaches for a skill on its first move or not at all: all 65
  skill calls in the 110 pilot runs that were allowed three turns came first, on three
  models. It held again on Sonnet with a repository scaffolded: 20 runs allowed six
  moves never called, and 6 that called did so first. So a case stops after one turn,
  at about six tenths of the cost of three.
- **Three runs a phrase, and the phrase is the unit.** On Sonnet 49 of 50 phrases gave
  the same answer in all three runs and on Haiku 47, so another run of a phrase adds
  little and another phrase adds a lot. A skill has six phrases that should fire and
  four that should not, which makes one phrase 17 points of its rate, so a rate alone
  is coarse and the reading is the comparison. `jig fires --baseline` pairs two
  results by phrase and prints the mean difference with its 95% interval, as
  `jig eval … score --baseline` does, and a drop is an interval wholly below zero. The
  same skills measured twice on Haiku gave 54 and then 55 of 90, with no skill's
  interval off zero. One description with its sentence of phrasings cut, half its
  words, fell from 18 of 18 to 10 of 18 on Sonnet: two phrases lost whole and one two
  runs of three. It was printed -0.44 [-0.83,-0.11] and called a drop, on an interval
  that claimed more than six phrases carry. Read as pairs are now it is -0.44
  [-0.97,+0.08], noise, and about 13 phrases would tell a difference that size
  (*Whether a number moved*). An interval over six phrases leaves zero only once four
  of them move, so a change aimed at one or two is read per phrase: two of `start`'s
  went from 0 of 3 to 3 of 3 and the interval reads +0.33 [-0.21,+0.88].
- **The model is a flag of the runner, recorded in the row, and two results are
  compared on one model.** On the same phrases reach rose with the model: 54 of 90 on
  Haiku, 83 of 90 on Sonnet, 30 of 30 on Fable at one run a phrase, and no near-miss
  fired on any of them. A description is proved on the smallest model a person's own
  sessions run on, since a drop shows there and not above: the cut that took 8 of 18
  from Sonnet and 10 of 18 from Haiku left Fable at 6 of 6. This repository proves on
  Sonnet, about three cents a run and four dollars for all fifty phrases; Haiku is a
  first look for a quarter of a dollar.
- **The count is a verb of its own, `jig fires`.** It is not a kind of `jig eval`, which
  takes a repository and gold from merged changes; this reads a result another tool
  wrote. And its table is not left to `jig log`. A trial is read before it is a record,
  and a log only grows, so reading one there would keep every abandoned edit in what a
  retro reads. A log gives one ratio over the rows it matched and none per group. And
  the phrases that went the other way are per phrase, where the rows are per skill.
- **What it cannot see.** The runner loads jig's plugin beside the harness's own skills
  and nothing of the person's, so a rate is how well a description is reached for on
  its own. It does not show a jig skill losing a phrase to a person's other skills, or
  to a rule of theirs that says how such a request is handled. A run also starts in an
  empty directory with nothing said before it, and stops at the first move: the session
  one of `start`'s phrases was rewritten from read the repository once and called the
  skill on its second move, which a run here counts as a miss. And whether a skill,
  once reached, does good work is another measure.
- **A miss is read from what the session did instead**, the first move in the run's
  trace, before it is put down to the measure or to the description. Two of `start`'s
  phrases, both rewritten from real sessions, never fired on Sonnet, and the empty
  directory was the first reading. It was wrong: in a small scaffolded repository with
  six moves Sonnet still never called the skill, 20 runs of 20, and in the 8 whose
  traces were kept it had written the tool itself by its fourth move. Both phrases are
  orders, where the four that fired are a question or a proposal, and the description
  claimed talk about a tool and nowhere said that it comes before the work. With that
  said, both fired in every run, there and in the empty directory. Haiku stayed where
  it was, 6 of 18 and then 7.

A phrase that fails stays. A description is changed for a reason and then measured; it
is never tuned until every phrase passes, which would fit it to fifty sentences.

### Whether a number moved

Every measure here ends in two sets of numbers: one from before a change and one from
after it, or one from each of two versions. Until 2026-12-07 two verbs compared them
with an interval and everything else was two figures read side by side: a log split by
date, the arms of a trial counted by hand, the verdict of a recorded edit. One
comparator reads them all now, `src/lib/stats.mts`, and `jig compare` hands it any two
sets, a product's own checks as readily as a column of a log. Each decision below rests
on the simulations and the trial of that day (§12).

- **Three answers, always the same three.** How much it moved: the second set's mean
  less the first's, with a 95% interval. Whether that is a move: `moved` when the
  interval leaves zero, `noise` when it holds it. And how many more runs it would take:
  the sizes at which a difference of the size seen, on the spread seen, would read
  `moved` 4 times in 5. The third turns "it cannot be told" into the next thing to run,
  and it is what two figures read by eye never gave.
- **`too few` is a verdict of its own.** Two sets that can be dealt between their sides
  in fewer than 40 ways cannot put the one deal seen below 1 in 20 both ways, whatever
  they read, and neither can fewer than six pairs, whose signs fall 64 ways. So 2
  against 2, 3 against 3 and 2 against 7 are told so, and four a side is the least that
  tells anything. The floor asks nothing of the shape of the numbers, which an interval
  does. One number a side shows no spread at all, so there no size is named from it:
  the line says so, and gives that least.
- **Two loose sets are read with Student's t on Welch's standard error, at the smaller
  side's count less one degrees of freedom.** The first reading took the degrees of
  freedom from Satterthwaite's estimate, the usual Welch test, and failed the mark set
  for it: on simulated bell-shaped sets with no difference it read `moved` 8.8% of the
  time at 2 against 8 and 12.6% at 2 against 30. A small side that happens to agree
  with itself lends the whole its false certainty, and many rows before a change with
  few since is the shape of every log split soon after one. The smaller side's count is
  the careful choice of the textbooks: simulated, it never read a false `moved` more
  than 1 time in 20, at any of seventeen pairs of sizes and three ratios of spread. Its price
  is a wider interval at small even sizes, which held a planted difference 98% of the
  time at four a side for the 95% it claims. Erring toward `noise` costs runs; erring
  toward `moved` keeps an edit that did nothing.
- **Two sets of nothing but 0 and 1 are shares, and are read as shares**: Newcombe's
  interval for a difference, from Wilson's score interval of each side with the
  continuity correction. Read as means, four rows that all say yes show no spread, and
  at 30 rows against 4 a false `moved` came 25% of the time. A product's checks pass or
  fail and a log's outcome is a share, so this is the common case and not the odd one.
  With the correction a false `moved` came 4.2% of the time at most; without it, up to
  8.4%.
- **Pairs are read with Student's t on their differences, at pairs less one degrees of
  freedom.** `jig eval … score --baseline` and `jig fires --baseline` pair by case and
  by phrase. They used to print a percentile bootstrap of the differences, which is
  narrower than it claims when pairs are few: on simulated bell-shaped pairs with no
  difference it read `moved` 14% of the time at 6 pairs and 10% at 10, the sizes it is
  used at. A tool that calls noise a change one time in seven is what the comparator is
  there to end, so pairs got an interval that holds its 95%. Held to marks written
  before its first result, the t reading held a planted difference 94.7% to 95.7% of
  the time on bell-shaped pairs from 6 to 50 and read a false `moved` 4.5% to 5.5%; on
  shares of three runs, the shape of a fire case, a false `moved` 0.8% at 6 pairs and
  4.7% at 50. No interval holds a difference its pairs do not show: when a change
  breaks 3 phrases in 10, six phrases hold no broken one 12 times in 100, and the
  interval held the true mean 88% of the time at 6 pairs and 95% at 50. Its worst is
  differences that take two values only, every pair +1 or -1, which no share and no
  yes-or-no gives: 12% at seven pairs.
- **What that changed on record, and what it did not.** The differences and every table
  the two verbs print are what they were; the ends of each interval moved, and the
  header lost the word bootstrap. On the kept fire results no interval that left zero
  holds it now. The one recorded drop of a description, printed -0.44 [-0.83,-0.11],
  reads -0.44 [-0.97,+0.08]: noise. Six phrases leave zero once four of them move
  alike, where it was three, so six phrases a skill will often answer `noise` with the
  phrases it would take, and a skill worth telling a change on may want more phrases. A
  row already in a log on a machine is a record and stays as it was written.
- **What the two verbs gained is the third answer, and the floor.** Under a difference
  its interval does not tell, each says the cases or the phrases at which one that size
  would be told, six at the least, and `too few` under six. One case or one phrase
  shows no spread: its difference is printed with no interval, and no size is named
  from it. In `jig fires` an end of an interval past what a share can move is cut at 1.
- **The size it names is for the difference seen.** From a set large enough to be the
  truth, 80% to 89% of simulated draws at the size named read `moved`. But a difference
  seen in a handful of runs that read `noise` is mostly noise itself, and larger than
  the true one: pilots of four a side, on a true difference a fifth of the spread,
  named a median of 59 a side where 395 were needed. So the size is the least worth
  running next and not a budget, and the help says so. For pairs it is the first number
  of pairs at which the same rule holds on the spread of their differences.
- **Run the same version again first.** What two sets from one version differ by is
  what the measure does on its own, and no interval from a handful of runs knows that
  as well as the measure run twice. A `moved` between them means the measure drifts,
  and no comparison on it holds yet. For a log the same check is a split at a date
  where nothing changed. The rule is said where a person about to compare stands:
  `jig compare --help`, `jig log --help` beside `--split`, the retro skill before a
  verdict, and `AGENTS.md` before a trial.
- **`jig log <name> --split D` ends with what moved**: each outcome's share, each
  numeric column's mean and each `--ratio`, since the day less before it. Only the side
  since can still take rows, so the rows still needed are counted for that side, and a
  side before that no number since could make up for is called that. A ratio of sums
  is read through each row's pull on it. The two tables above the block are what they
  were, byte for byte, and `--bars` and `--show` print no block. Each line is read on
  its own at 1 in 20, so of twenty lines about one reads `moved` on a log where nothing
  changed. A number named before the split was read stands, as a recorded edit's is;
  one found by looking down the block is measured again.
- **A verdict in the `edits` log is the comparator's.** `held` or `not-held` when it
  reads `moved`, by the direction, with the difference and its interval in `now` as
  printed, so a later reader can run the same split and check it. `noise` or `too few`
  is no verdict yet, and the report says how many more runs one would take. No column
  was added for it: a log already declared on a machine keeps its header (§5).
- **What it cannot see.** That the two sets differ in nothing but the change: a log
  split by date sets two stretches of time against each other, with whatever else
  changed between them. That a difference was not picked as the best of several tries,
  which reads larger than it is, so the one kept is measured again on runs that did not
  pick it. Numbers with a long tail, as costs and tokens have, at lopsided sizes:
  simulated at 50 against 10, a false `moved` 7% of the time. And whether a model that
  judges two answers side by side is steadier than one that grades each alone, which
  the comparator neither needs nor settles.
- **What it said of the trial that asked for it.** The trial of 2026-12-07 counted, of
  eleven calls, two runs an arm (§12), and was read by eye as: the change moved
  something, and two runs an arm cannot rank two wordings. Every pair of two-run arms
  reads `too few`, which is the second half said by arithmetic. The first half it does
  not grant: `main`'s 11 and 11 against all ten changed runs read `noise`, -4.4
  [-14.6,+5.8], with about one more run of `main` wanted to tell a difference that
  size. Counted out, 4 of the 66 ways to deal those twelve runs two and ten are as far
  apart as the one seen, 1 in 16. The reading first tried called it `moved`, -4.4
  [-6.2,-2.6], on the certainty of two runs that agreed. What it does tell is one the
  eye did not claim: with the two waves of each arm put together, four runs with the
  calls in the tool's own text against four with the calls nowhere read `moved`, -3.2
  [-6.4,-0.1], at the edge, where 6 of the 70 deals are as far apart.

---

## 4. The verbs

One row per verb. This table is the contract the skills teach and the `--help` headers
restate, and `src/contract.test.mts` holds all three to each verb's `spec`: every flag a
header, this table or a skill names is one the verb takes, and every flag a verb takes is
in its header. A row here names the flags that say what the verb is for, not every one;
the header is complete, and `--json` the line under the table states once.

| Verb | What | Reads | Writes |
|---|---|---|---|
| `jig doctor [--fix]` | is this install healthy: Node, the install clone and whether it is behind its origin's `main`, the bin link, PATH, the state directory, the plugin and whether the installed agents see the current skills; `--fix` runs the command each failing row names, top row first, which is the setup of a new machine and the update of an old one (§7) | the machine, and origin through `git ls-remote` | nothing; with `--fix`, the bin link, the pull and the plugin's registration |
| `jig log <name> append k=v …` | one run's row, under the log's own header | the log's header | one row |
| `jig log <name> [--by] [--where] [--ratio] [--split] [--show]` | tally a run log: counts, means, medians, a ratio of two columns, and a split by date that ends with what moved across it, through the comparator (§3, *Whether a number moved*) | the log | nothing |
| `jig log <name> schema [--columns]` | the log's columns; with `--columns`, declare or extend them, append-only | the log | the header |
| `jig log <name> import <file>` | bring an existing TSV in, padding rows written under an older, shorter header | a file | the log |
| `jig log` | every log, with its row count and period | the state directory | nothing |
| `jig sessions [--harness] [--match] [--agent] [--skill] [--mark] [--grep] [--count] [--since] [--until] [--idle]` | Claude Code, Codex and Antigravity sessions whose user turns match, that spawned an agent kind or that called a skill, with active minutes by phase, tool errors, redos, tokens by subagent kind, the cost the harness recorded and, with `--count`, how often the tool calls a pattern matches were made, the use signal of §3; `--paths` for the files, `--bars` for the panels `jig draw bars` draws. With no pick it is the first look, for someone whose tools have no marker yet: every session as one summary with no row per session, then the skills called and the slash commands typed, each with the sessions it appears in, which are the names to pick by next | the harness's transcripts | nothing |
| `jig cost <transcript…> [--rates]` | what sessions cost at list price, from their token counts | transcripts, a rates file | nothing |
| `jig sections <file>` | words per section of a skill or an agent file, to set what the text spends against what runs exercise | a Markdown file | nothing |
| `jig draw bars [--width N] [--per UNITS]` | text bars from panels on stdin, the first kind of the agent's text UI; the scale goes to stderr | stdin | nothing |
| `jig draw tree [--diff]` | a call, file or component tree from indented lines on stdin, two spaces a level and the comments in one column; `--diff` keeps a diff marker in the first column | stdin | nothing |
| `jig eval where \| review cases \| run \| score \| clean [--judge CLI:MODEL]` | measure an agent file at one of two jobs, variant against variant, on a repository's merged changes: `where` a change would be made, against the files and lines the merge changed, and `review`, by whether a planted fault is caught (§3, *The two jobs the eval knows*) | a repository, `gh`, `claude -p`, `codex exec` or `agy` | the eval's state directory |
| `jig loc [--repo DIR] [--map FILE] [--area NAME] [--path PREFIX] [--files AREA]` | lines of code in a tracked tree, by area and by language, as the panels `jig draw bars` draws: generated code left out, vendored code counted apart, tests counted in each area, `--files` for the lines per file of one area; the size signal of §3, for the audit's reading of a tool's shape. Areas come from a map on the machine, `~/.config/jig/loc/<repo>.json`, never from the repository | a repository, `cloc` | nothing |
| `jig fires <result> [--baseline RESULT] [--rows]` | how often each skill fired when it should and when it should not, counted per skill from a plugin's fire cases (§3); `--baseline` for the paired difference against another result with its interval, `--rows` for the rows of the `fires` log | a result of `claude plugin eval` | nothing |
| `jig compare --before N… --after N… [--paired]` | whether a number moved between two sets from any measure: how much, with its 95% interval, `moved`, `noise` or `too few`, and how many more runs would tell (§3, *Whether a number moved*). Two files, or `-` for stdin, in place of the flags; `--paired` when each number has a partner in the other set | two sets of numbers | nothing |

Every read verb takes `--json`: the answer as JSON and nothing else on stdout. `draw`
renders what it is handed and is not a read verb, so it has none. `eval` and `loc` are
round two and the rest is round one; `doctor` with the lib was the first commit. `fires`
came with the first measure of the plugin's own skills, and `compare` when a trial's
arms had been counted and set side by side by hand.

### What is not a verb

- **A kind of drawing as a verb.** Bars, a table, a tree are kinds of `jig draw`, in one
  file; the skills compose a report around what it draws, and none is made to use it.
- **Appending to a log by hand.** A skill that tells an agent to write a TSV line is the
  failure `jig log append` exists to end: the first log brought in here had reached four
  header generations with no marker that way.
- **Anything about one repository.** A verb takes the repository as `--repo` or works in
  the current directory, and nothing in `src/` names one.
- **A first look as a verb.** Someone new has no tool of their own, so no marker to pick
  sessions by, and `jig sessions` with no pick is the look. A `jig look` would be the same
  tally under a second name. A skill reached by what the person said leaves a `Skill`
  call and no text in a user turn, so `--skill` picks by it, beside `--agent`.
- **Setting a machine up, or updating it.** `doctor` already names the command for each
  thing a machine lacks, so running them is a flag on it, `--fix`. A `jig setup` would
  hold the same list a second time, and the two would drift.
- **A ledger of proposed edits as a verb.** What a retro or an audit proposed, and what
  became of it, is rows of a run log, `edits`, and `jig log` already appends, filters and
  tallies those. A `jig edits` would be `jig log` under a second name, with a schema of
  its own to keep true.
- **A comparison of its own in each verb.** A verb that sets two sides against each
  other hands them to the comparator in the lib and prints its answer. `jig compare` is
  the same function for numbers no verb of jig's produced, which is why it takes
  nothing but the numbers.

---

## 5. Records

Everything a verb writes about the world lives under `$XDG_STATE_HOME/jig`, or
`~/.local/state/jig` when that is unset, read at call time so a test can point it at a
temporary directory. Nothing lands in a checkout.

```
~/.local/state/jig/
├── log/<name>.tsv        one run log per tool, header first, tab-separated, UTF-8
├── fires/<name>/         one result of `claude plugin eval` on a plugin's fire cases, put there by the runner's own `--output-dir`
└── eval/<repo>/          cases, checkouts, runs and plants of one repository's evals (moved here once from the state directory of the scripts `eval` ports, with the old root rewritten to the new in the recorded runs, since drift and some pointers were recorded as absolute paths)
```

A **run log** is a TSV because a person reads it in a terminal and a spreadsheet opens
it, and because the one that exists is a TSV. Its first line is the header and the header
is the schema: `append` refuses a column it does not know, `schema --columns` adds columns
at the end and never renames or removes one, and every row has exactly as many fields as
the header, blank where nothing was given. A tab or a newline inside a value becomes a
space. The verb owns the header, so a skill cannot write a ragged row and a retro never
has to guess which generation a row is from.

A log's columns are its tool's own. They are declared where the tool is defined, and
this document lists them for the two logs jig's own work writes and for no other.
`import` is for a log older than the verb. The first one brought in was a file a skill
had appended by instruction, with rows under four header generations of 8, 13, 17 and
18 columns, and `import` pads each row to the current header, since every generation
added its columns at the end.

The `fires` log holds one row per skill for each measured result, printed by
`jig fires <result> --rows` and brought in with `import`, so no count in it is typed. Its
columns, in order: `date`, `name`, `plugin`, `version`, `model`, `claude`, `skill`,
`phrases`, `should`, `fired`, `should_not`, `misfired`, `ungraded`, `cost`. `fired` is
out of `should` and `misfired` out of `should_not`, both counted in runs; `name` is what
the result was called, usually the commit measured, and `claude` the harness version,
since a new one can list skills differently. The result documents under `fires/` are the
evidence behind a row and can be read again at any time; the row is the record.

The `edits` log holds what a retro or an audit proposed and what became of it, one row
per event and never a row rewritten, since a log only grows. Its columns, in order:
`date`, `subject`, `source`, `id`, `status`, `edit`, `measure`, `was`, `now`, `landed`,
`note`. `subject` is the tool, by the name its definition gives itself; `source` the
skill that wrote the row; `id` a short name of the edit in two or three words, the same
on every row about it. `status` runs `proposed`, then `taken` or `left`, then `held` or
`not-held`. A `proposed` row carries the edit, how its number is counted (`measure`)
and what the number was (`was`); a `taken` row where it landed; a `left` row the
person's reason, in `note`; a verdict the number before the landing in `was` and, in
`now`, the number since with the difference and its interval as the comparator printed
them, so a later reader can run the same split and check the word against it. An
audit's edit has a fact where a retro's
has a number, what will be true of the tool and what is true today. An edit nobody
answered stays `proposed`, which is a trace too. A first look at a tool finds no row,
so what it checks is the claim of the change that last touched the definition, and
that verdict row carries `edit` and `landed` itself.

`status` is a name the tally reads as the outcome, so `jig log edits` is the count from
proposed to held with nothing built for it: `--by subject` gives it per tool, `--by
source` per skill and `--by id` the life of each edit. The log is declared by whichever
skill writes to it first, and the contract test holds the two declarations to each
other (§9). It is one machine's, like every record here: an edit proposed on one
machine is not on record on the next, and a look there starts from the pull request, as
every look did before.

A verb records nothing about itself in round one. The first retro on jig's own verbs is
what says which column that would need. Of the skills, `retro` and `audit` leave their
rows in `edits`, which is their run record as well, since a look is the rows of one
date, subject and source. `start`, `draw` and `impact-recap` propose no edit and keep
no record yet.

---

## 6. Repository layout

```
bin/jig                      the command: a bash 3.2 shim that resolves its symlink, refuses a node too old and execs node on src/main.mts
src/
  main.mts                   verb dispatch; --help and --version answered once, before any verb runs
  lib/                       the shell every verb runs in; imports only node: and other lib files
    cli.mts                  isMain, main, say, warn, answer, UsageError, usageFromHeader
    args.mts                 the one parseArgs, and onlyFlags
    paths.mts                ROOT, stateDir, configDir, installDir, binLink
    proc.mts                 child processes, argument arrays only
    repo.mts                 what a verb asks git about the repository it was pointed at: git, commonDir, repoName
    format.mts               numbers printed as Python prints them, so a port diffs clean against the script it replaces
    text.mts                 text split, stripped and read as Python does it: splitLines, words, strip, int, float
    transcripts.mts          Claude records and session discovery
    codex.mts                Codex rollout discovery, messages and usage
    codex-eval.mts           standalone roles and Codex exec events
    antigravity.mts          Antigravity transcript discovery, messages and usage
    antigravity-eval.mts     Antigravity Markdown roles and agy stream-json events
    stats.mts                the comparator: two sets of numbers in, the difference, its interval, a verdict and the runs still needed out; `compare`, `log`, `eval` and `fires` print from it
  verbs/
    index.mts                VERBS, the registry main.mts dispatches on, and header(name)
    <name>.mts               one verb; <name>.test.mts beside it
  contract.test.mts          the verb contract of §4, held
  smoke.test.mts             the real jig under the real node: --help, and every verb's --help
plugins/jig/                 the Claude Code plugin: .claude-plugin/plugin.json and skills/; no agents and no hooks, on purpose
  evals/fires/<skill>/       the fire cases of each skill, one directory per phrase, for `claude plugin eval`
.claude-plugin/marketplace.json   the repository root is the marketplace the plugin installs from
docs/design.md               this file
AGENTS.md                    how to work here, including the Claude Code hooks
```

A skill lives in `plugins/jig/skills/<name>/`,
because that is where the plugin finds them and the plugin is how a machine gets them.
There is no per-machine selection here: a machine takes the whole plugin or none of it,
and its own configuration is where it says which.

---

## 7. Shipping

The plugin's five skill directories are also Codex and Antigravity user skills.
With Codex on PATH, doctor compares each SKILL.md under `~/.agents/skills` to the
install and offers to link missing directories. With `agy` on PATH or
`~/.gemini/config` (or `$AGY_CONFIG_DIR`) present, doctor does the same under
`~/.gemini/config/skills` (or `$AGY_CONFIG_DIR/skills`). Existing files, broken
links and skills managed by another installer stay with their owner. A standalone
link follows a pull directly. A managed copy refreshes on its installer's next apply.

| Question | Answer |
|---|---|
| Install | `git clone https://github.com/sandstrom99/jig ~/.local/share/jig`, then `~/.local/share/jig/bin/jig doctor --fix`: it makes `~/.local/bin` when the account has none, links `bin/jig` into it and gives Claude Code the plugin, saying each command before it runs. Node 24 on PATH is the one requirement. Putting `~/.local/bin` on PATH is the shell's config and stays the person's: the `path` row prints the line and `--fix` never runs it |
| Update | `git -C ~/.local/share/jig pull --ff-only`, or `jig doctor --fix`, which runs that pull when the install is behind. Nothing to install after it: the verbs change at once, and the skills at a session's next start or its `/reload-plugins` |
| The plugin | `claude plugin marketplace add ~/.local/share/jig`, once per machine, then `claude plugin install jig@jig` for every repository, or `"enabledPlugins": {"jig@jig": true}` in one repository's `.claude/settings.json`. Claude Code reads a plugin whose marketplace is a folder from that folder. It also copies it into its cache, `~/.claude/plugins/cache/jig/jig/<version>/`, and no session loads the copy: `claude plugin list --json` names the folder as `readFromFolder`, `claude plugin update jig@jig` answers that the plugin "is read from its folder" with nothing to update, and a skill changed in the folder is the one that loads while one changed in the copy is not. So a pull in the install is the whole update, and neither a version bump nor a reinstall follows it (§12 has what this was read from). A marketplace added from a git URL is a real copy that a pull does not reach, which is why the install is the one to add; adding the install again points a marketplace added from anywhere else back at it |
| When it has fallen behind | `jig doctor` says so. Its `origin` row asks origin for its `main` with `git ls-remote`, which reads and writes nothing, and names the pull when the install is behind; it waits five seconds, and skips the row when origin cannot be asked. Its `plugin` row warns when the plugin is read from anywhere but the install, where the skills and the `jig` they call would come apart. Nothing runs `doctor` on a schedule: it speaks when a person or a session runs it |
| From a machine's own setup | Whatever sets a machine up, a dotfiles repository, a bootstrap script, a configuration tool, can run the clone and `jig doctor --fix`, or the link and the two plugin commands itself. It needs the path and the plugin's name, and nothing else about jig. `--fix` runs nothing but commands a `doctor` row prints, so every step is still one that can be typed by hand |
| Where work happens | Never in the install. A development clone anywhere else, and worktrees beside it. `bin/jig` in a development clone runs that clone's `src/`, so `export PATH="$PWD/bin:$PATH"` puts the checkout's `jig` first for the length of a shell |
| After a merge | Pull the install, and nothing more. Every session on the machine, and every scheduled run, uses `jig` from there; a session already open keeps the skills it loaded until it restarts or runs `/reload-plugins` |
| Other machines | The same clone and `jig doctor --fix` on each. A machine that only runs scheduled jobs runs them against its own install |

---

## 8. Toolchain

| | |
|---|---|
| Runtime | Node 24 or later. It strips the types itself, so `.mts` runs as written and a clone is the install. `bin/jig` execs whatever `node` is on PATH, after asking its version: an older one cannot load a `.mts` file and would die in a stack trace before `doctor` could name it, so the shim says in one line which Node jig needs and which it found |
| Types | TypeScript 7, the native compiler, pinned exactly in `package.json`, used for the check and nothing else. `erasableSyntaxOnly`: no enums, namespaces or parameter properties, since Node strips types without understanding them. `strict` on from the first file |
| Modules | `"type": "module"` and `.mts` everywhere, every relative import with its extension, resolved as `nodenext` so the check fails on an import Node would fail on |
| Format and lint | oxfmt and oxlint, defaults, pinned exactly. Markdown is left as written |
| Tests | `node --test` over `src/**/*.test.mts`, with `node:assert/strict`. No test runner, no mocking library, no dependency |
| Gate | `npm run verify`: format check, lint, type check, every test, about a second. Enforced three ways: a Claude Stop hook over the files a session changed, the pre-push hook, and CI on every pull request |
| Dev dependencies | `typescript`, `@types/node`, `oxfmt`, `oxlint`. Nothing else, and nothing a verb imports |

Not vite-plus, which the CLI of §12 runs on: it pins TypeScript to 5.9 through its peer
range, its task cache breaks esbuild on WSL2, and it brings pnpm. The gate here is four
packages and five npm scripts. If a web page ever arrives, revisit.

---

## 9. The gate, and the contract

`npm run verify` is green when the format check and the lint name no file, the type check
prints nothing, and the test summary shows `ℹ fail 0`. Each `N` in the test summary is
whatever the tree holds that day.

The contract test is what lets skills and code live in one repository without drifting
apart. It reads every verb's header, the table in §4, the README's verb table and every
Markdown file under `plugins/jig/`, and holds them to each verb's `spec`:

- a flag in a header's synopsis is one the spec declares, and every declared flag is in
  the synopsis;
- a `jig <word>` opening a code span or a fenced line in a skill or the README is a
  verb, and a `--flag` after it is one that verb takes;
- a log the plugin declares, with `jig log <name> schema --columns`, is declared with
  the same columns everywhere, and a `COL=` handed to that log's `append` is one of
  them;
- every verb is a row in §4 and in the README. §4 may also hold a row for a verb that
  does not exist yet, since it is the plan as well as the contract; a row for a verb
  that does exist names only flags it takes.

So a flag written into a skill before the verb has it fails a test and names the gap,
and a renamed verb fails every document that still teaches the old name. The docs are
prose, and nothing else would notice.

The smoke test spawns the real `node` on `src/main.mts` for `--help` and for every verb's
`--help`, which loads every module on the way and fails on the first import a type check
let through.

---

## 10. How a verb is written

The rules the code under `src/` follows. Each has a file that shows it.

- **A file opens with its header:** `// jig <verb> — <summary>`, a blank `//`, the
  synopsis lines, then why it exists and what it refuses. `usageFromHeader` prints that
  block as `--help`, so the header is the verb's only reference.
- **A verb exports `name`, `summary`, `spec` and `run(argv)`,** and is listed in
  `src/verbs/index.mts`. Its name is its file. Importing it runs nothing.
- **Arguments are parsed by `parseArgs` from `src/lib/args.mts`,** with the verb's
  `spec`. A positional a verb does not take is refused with `onlyFlags`.
- **A failure is a thrown error, and `main` turns it into the exit code:** 0 for
  success, 1 for a failure, 2 for a `UsageError`. Never `process.exit()`, which cuts
  output still on its way to a pipe at 64 KB.
- **The answer goes to stdout through `answer`, everything else to stderr through
  `say` and `warn`.** With `--json` stdout is the JSON and nothing else, since an agent
  parses it. An empty answer prints nothing and exits 0. A port whose JSON has to match
  the script it replaces, Python's one-space indent or a dict order `JSON.stringify`
  would change, prints that JSON itself and says why in a comment.
- **A helper moves to `src/lib/` when a second verb needs it,** and the lib file's
  header says what it replaced. `src/lib/` imports only `node:` modules and other lib
  files.
- **A child process starts through `src/lib/proc.mts` with an argument array,** never a
  shell string, and without git's location variables, `GIT_DIR` and its kin, which git
  exports to its hooks: a verb acts on the directory it names, never on the repository a
  parent happened to set, and a test that runs git does so in a repository it made.
- **Logic is exported, and what touches the world is a parameter:** `env = process.env`,
  a root directory, a runner passed in. That is what lets the test beside the file call
  the logic without a machine to match.
- **A test is `<name>.test.mts` beside its source,** on `node:test` and
  `node:assert/strict`. It never touches real state or the network: a temporary
  directory from `mkdtempSync`, `XDG_STATE_HOME` pointed at it, a fake binary on PATH,
  or the CLI spawned with `process.execPath`.
- **`type`, not `interface`. `import type` for a module that supplies only types.** JSON
  read from disk is typed at the read.
- **A comment says why, never what.** No ticket id, no person, no URL that can move.
- **A message that names a fix names the command,** `jig doctor`, `git pull --ff-only`,
  and never a package manager: how a machine installs things is that machine's rule.
- **Shell is `bin/jig` and the hooks, written to bash 3.2, and nothing else.**

---

## 11. Explicitly not the path

- **A generator, `jig new <verb>`.** The contract test plus one existing verb is the
  scaffold, and it cannot go stale. The product of §12 has a generator for skills,
  written in March 2026, and by that October it matched nothing about how skills were
  built there. The `start` skill is
  the guide, not a generator: it ends with a plan, and the first change is made the way
  the repository it lands in says. A verb that lays down a verb's files comes, if ever,
  when that plan has been carried out by hand often enough to know what it writes.
- **An MCP server.** The reasons the CLI of §12 has none hold here: the CLI is needed
  anyway for hooks and routines, the shell is the surface agents use, and a second
  surface with the same verbs is a second thing to keep true.
- **Python or shell for a verb.** The 2,812 lines of Python this repository replaces
  had no tests and no gate, and reached each other by relative path. That is about the
  source here. A tool built with jig is written in what its owner builds on (§2,
  Foundations).
- **vite-plus.** §8.
- **Publishing to npm.** A clone is the install, and `git pull --ff-only` the update.
- **A daemon or a cron of its own.** The machine's scheduler schedules; jig runs.
- **Knowing a tracker.** The same product's verification tools once filed GitHub issues
  themselves, and the decision that reversed it holds here: where findings go is the
  caller's.
- **Per-machine selection of skills.** The plugin is one unit. A machine that wants
  none of it does not install it.
- **A style guide.** Which picture fits which point, how a report is laid out, how a
  pull request reads: a person's own, kept in their own rules. A toolroom that ships
  taste is telling the people who use it how to work. A rule is jig's when its reason
  holds on a stack jig has never seen, and a skill that needs a person's taste asks.
- **A settings file for what a person builds on.** Where their tools live, which
  language, which machines: said in their own rules, which their sessions already load,
  or asked by `start`. A file of jig's own for the answers would be a second place to
  say them, and the two would drift.
- **A home for other people's tools.** jig runs nobody's tools and holds only its own
  verbs and skills. A person's tool lives in their product, their machine's
  configuration or a toolbox of their own, and jig gives it the record, the measure and
  the method.
- **An eval for any job.** `jig eval` knows two jobs and no open kind where a person
  brings their own questions and answers (§3, *The two jobs the eval knows*). Not taken
  on 2026-12-07: nobody had asked to measure a third job, and a measure built before its
  first use is a guess about what a case and a score are.
- **A loop that proposes and keeps on its own.** The comparator says whether a number
  moved; a person keeps the edit or does not. A loop that tries a change, compares and
  keeps the winner is one more thing choosing among many tries, and the best of many
  reads better than it is. It also needs a measure nobody is tempted to fit, which no
  measure here has been shown to be.
- **One interval for everything.** Loose sets, shares and pairs are read three ways
  (§3, *Whether a number moved*), each for the shape it has. A single method for all
  three would be simpler to state, and would take four yeses of four for a certainty
  or throw away what measuring a case twice is for.
- **An exact reading of pairs by their signs.** Counting the ways the signs of the
  differences could have fallen never reads a false `moved` more than 1 time in 20 on
  any shape that is even about zero, the two-valued one included. At six pairs its
  range is the smallest and the largest of the six differences, so it tells nothing
  until all six move one way; past twenty pairs it cannot be counted out and needs a
  second method; and nobody can check it against a table. Student's t passes the marks
  on the shapes jig's measures give, and the shape it fails on is said in the help.
- **A runner of jig's own for skills.** `claude plugin eval` already starts the isolated
  session, grades on the tool call and prices the run, and it is the harness's own, so
  it follows the harness when the way skills are listed changes. jig reads its result
  and adds the one thing it lacks, a rate per skill. A second runner would be a second
  thing to keep true.
- **A monorepo, a web page, a backend.** None has a reason yet. Each is a decision for
  the day one does.

---

## 12. Provenance

jig was taken from three other repositories of its author's. One is public and is cited
by name. Two are private, so each is named by what it is: a name a reader cannot open
cites nothing, and what stands in for it is what was read, the dates it covers and the
day it was read. Where a source is private, the line is the author's account. None of
the three is needed to use jig.

- The verbs of round one are ports of the Python scripts of the `retro` and
  `impact-recap` skills in the author's machine-configuration repository, which is
  private: `runlog.py`, `sessions.py`, `sections.py`, `bars.py`, `session-cost.py`. Round
  two ports `eval/explorer.py` and `eval/reviewer.py` from the same place: `jig eval`
  reads the state they wrote and prints what they printed, and its tests hold it to
  their tables byte for byte. Their two names were its command line until 2026-12-07.
- The CLI shape, the install as a clone, the plugin from the repository, the contract
  test and the gate enforced three ways are those of
  [cairn](https://github.com/sandstrom99/cairn), the author's worklist for coding
  agents, as it stood when jig began on 2026-10-27.
- The lib, the conventions of §10 and the run-time rule of no dependencies are those of
  the tooling directory of a product the author works on, which is private.
- The ladder of §3 is what a bundle of knowledge for that product's agents did between
  2026-10-05 and 2026-10-24, read back from the product's git history on 2026-10-27.
- The fire cases of §3 take their shape from Claude Code's plugin evals, as its
  documentation stood on 2026-12-07, and from the trigger queries of its `skill-creator`
  skill: phrases that should and should not reach a skill, the near-miss as the
  negative worth having, three runs a phrase, the model the session runs on. The
  numbers under *Whether a skill fires* are this repository's own runs of that day at
  commit `8664d54`, kept as results and as rows of the `fires` log on the machine that
  ran them. The numbers about `start`'s two orders are runs of the same day: the
  scaffolded ones were trials and are not kept, and the result after its description
  changed is.
- That Claude Code reads the plugin from the install's folder (§7) was read on
  2026-12-07 from Claude Code 2.1.327, in an account made for the purpose: a skill was
  changed in the folder and then in the cached copy, and `claude plugin details` followed
  the folder alone. The eight loads of a jig skill in the transcripts of the machine jig
  was written on, from 2026-10-27 on Claude Code 2.1.308 to 2026-12-07 on 2.1.335, each
  name the install's folder as the skill's base directory. Until that day §7 said a
  session loads the cached copy and had a reinstall follow every pull; no session was
  started on a changed skill to watch it load, and no harness older than 2.1.308 was read.
- That a proposed edit is recorded as a prediction and checked at the next look (§2,
  *Proposed edits*) takes its shape from *Agentic Harness Engineering* (arXiv
  2604.25850, read on 2026-12-07 in its fifth version). There an agent edits a coding
  agent's harness, each edit carries an entry naming its evidence, its cause, the fix
  and the tasks it expects to fix or to put at risk, and the next round sets those
  against what the tasks did. Its predicted fixes came true at a precision of 33.7%, a
  mean over nine rounds on one benchmark and one model, against 6.5% by chance, and its
  predicted regressions at 11.8% against 5.6%. jig takes the entry and the check and
  leaves the loop: there a verdict reverts an edit, here a person picks and nothing is
  undone for them. The need was read the same day on the machine jig was written on:
  the three sessions there that had called `retro` or `audit` left what they proposed
  in a reply and, where an edit was made, in its pull request, and a run log of the
  author's own that keeps one proposed edit a run in a column had no column for what
  became of any.
- That the examples name nobody's tool (§2, *Examples*) was tried on 2026-12-07, headless
  on Sonnet, one request a run, in scaffolded directories with a throwaway state directory
  and home; how a run is counted was written down before any was read. On two invented
  tools, a nightly routine with a log and a skill with sessions and no log, three runs
  each, no call named a log, an agent kind, a path or a column the scaffold lacked,
  before the change (0 of 6) or after it (0 of 6). The old examples misled no session, so
  the change is for the reader. The author's own tool, on a copy of its run log and on
  invented sessions in its shape, was counted by the eleven calls the old list held. Both
  runs made all eleven before. After, with nothing in the tool's own text, five and
  three; with the list in the tool's own text, eight and five, and eight and nine under
  the wording before the last; with the list left in the retro skill below the new
  examples, eight and eleven. The calls lost most often were two of its three ratios,
  and the reports of every arm spoke of the same measures, since a bare tally prints the
  sums a ratio divides. Two earlier wordings, which had the retro work the calls out from
  the definition's prose, made two of the eleven in each of four runs, and eleven and
  three with the list in the tool's own text; those ran on a home with no session in it,
  where an arm that probed first rightly made no mark, and the scaffold was changed for
  it. The traces are kept on the machine that ran them.
- That an agent file not the author's is measured from the help and the README alone
  (§3, *The two jobs the eval knows*) was tried on 2026-12-07, on Sonnet, on this
  repository's own merged pull requests with a throwaway state directory; how it is
  counted was written down before any result was read. By hand first. A locator that
  names each file in bold with its line in words read 0.47 file recall on four cases and
  0 on the line columns, with one line on stderr saying why, and the same prompt asked
  for `path:LINE` read 0.28 line recall. A reviewer that reports under priority headings
  was read whole by the judge and found both of two plants; the verb as it stood before
  scored the same two runs as found 0.00, "no report". A second reviewer written to the
  documented entries filled `fixed` and `near`. Then a fresh headless session was given
  two agent files and told to use only `jig eval --help` and the README: it reached both
  tables in 18 tool calls, with no `jig eval` call failing and no file under `src/`
  opened, wrote its one plant by hand, and named what the texts had not told it, of which
  how to find a merge commit went into the help. One run of each shows the walk can be
  made and ranks nothing. On a copy of the author's own eval state, `score` for both jobs
  printed the same tables before and after, byte for byte, the review table with the
  scripts' one count given as `--calls`, and asked the judge nothing.
- The comparator of §3 was simulated on 2026-12-07, seeded, 4000 comparisons a cell,
  with the marks it had to meet written down before the first result was read. Loose
  sets, on the reading first tried (Satterthwaite's degrees of freedom): bell-shaped,
  the interval held a planted difference 95.0% to 96.5% of the time at even sizes from
  3 a side to 50 and 91.1% at 2 against 8, and with nothing planted read `moved` 8.8%
  of the time at 2 against 8 and 6.4% at 30 against 4, over the 6% allowed; yes or no
  at 30 against 4, 25.4%. On the reading kept: bell-shaped, 95.5% to 100% held and a
  false `moved` 4.4% at most; counts out of eleven, 5.4% at most; a long tail
  (lognormal), 4.6% at most but 7.2% at 50 against 10; shares in thirds, 5.4% at most
  but 8.1% at 30 against 4; yes or no, 4.2% at most, and 8.4% before the continuity
  correction. The mark for the interval was 93% to 97% on bell-shaped sets at every
  size, and the reading kept is over it at six a side and under, 98.0% at four: it
  fails that mark on the side that costs runs. Pairs, on the bootstrap `eval` and
  `fires` printed until then: bell-shaped, held 86.2%, 89.9%, 93.4% and 94.3% at 6, 10,
  24 and 50 pairs, a false `moved` 14.1%, 10.2%, 6.8% and 5.5%; shares of three runs,
  held 80.5%, 88.5%, 93.0% and 94.1%, a false `moved` 4.8%, 3.5%, 6.5% and 6.4%. Pairs
  on the reading kept, Student's t on the differences, with marks of its own written
  before its first result, at 6, 7, 8, 10, 11, 24 and 50 pairs: bell-shaped, held 94.7%
  to 95.7% and a false `moved` 4.5% to 5.5%, inside the marks of 93% to 97% and 6%;
  shares of three runs, a false `moved` 0.8%, 1.3%, 1.6%, 2.5%, 2.7%, 4.2% and 4.7%,
  inside the 6%, and with 3 phrases in 10 broken held 88.0%, 88.4%, 91.7%, 92.3%, 91.9%,
  94.2% and 95.1%. Beside the marks, a false `moved`: yes or no a case, 5.5% at most;
  shares of three with every phrase at a half, 6.6% at most, at eight pairs; a long
  tail, 3.7% at most; two-valued differences, 12.4% at seven pairs, 6.7% at eight and at
  twenty-four, as worked by hand before the run. At the number of pairs named from
  differences holding the true spread, 79.9% to 83.3% read `moved`; from pilots of six
  pairs the median named was 26, 56, 45 and 63 where 18, 52, 34 and 73 were needed. The
  phrases of the one recorded drop are not kept: of the eight ways to lose 8 runs over
  six phrases of three, only two lost whole and one losing two prints -0.44
  [-0.83,-0.11] on the old interval, in any order of the phrases. On four kept
  comparisons of fire results, 40 intervals, the one that left zero still does, and 12
  are wider. Runs still needed: at the
  size named from sets holding the true spread, 79.8% to 88.9% of draws read `moved`
  for the 80% claimed; from pilots of 4 and of 10 a side the median size named was 28
  and 48 for a true 30, and 59 and 157 for a true 395. A second count of 20000 a cell
  over seventeen pairs of sizes and three ratios of spread put the false `moved` of the
  reading kept at 4.9% at most on bell-shaped sets, and that of the first at 12.6%. The
  trial counts are those of the examples trial above, eleven calls counted two runs an
  arm, with one pair that entry leaves out, a second two runs with the calls nowhere
  that made five and four; what the comparator says of them is in §3. The interval for shares is method 11 of Newcombe,
  *Interval estimation for the difference between independent proportions* (Statistics
  in Medicine, 1998). Two papers read that day say why this is worth a verb: Miller,
  *Adding Error Bars to Evals* (arXiv 2411.00640), which recommends "the paired version
  of the standard error estimate wherever practicable" and power analysis to tell
  whether an eval can test a hypothesis at all; and Bjarnason, Silva and Monperrus, *On
  Randomness in Agentic Evals* (arXiv 2602.07150, third version), where single runs of
  coding agents on one benchmark varied by 2.2 to 6.0 percentage points, so that
  "reported improvements of 2--3 percentage points may reflect evaluation noise". The
  scripts and their output are kept on the machine that ran them.
- The size signal of §3 is the `loc` skill of the machine-configuration repository,
  whose script `jig loc` ported on 2026-10-27 with its JSON held equal to the script's;
  the skill names the verb since. The signals and the agent questions were set down the
  same day, before the first retro on jig's own verbs.
