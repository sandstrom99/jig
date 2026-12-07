---
name: start
description: Start a tool the jig way, or decide whether something should be a tool at all. Use the moment someone says, in their own words, "we should build a tool for this", "I think we should build X with jig", "automate this", "make a skill or a script or an agent for X", "is this worth a tool", "how would I start on a tool that…", or asks where a new tool belongs and what it needs on day one; nobody has to name the skill. Walks the ladder: what is done by hand today, where the tool lives (the product, agent-kit or jig), which rung this is, what it is called, the record it keeps from its first run, how it is proved, what it shows a person, and what is deliberately not built yet. Ends with a one-screen plan, never with code.
disable-model-invocation: false
argument-hint: "<the thing to build, in a sentence>"
---

# Start

## How this skill is reached

By what the person says, not by its name. "We should build a tool for this", "let's make
X with jig", "could this be automated" is the moment, and the session takes it: one line
saying it is working the idea through jig's start, then the questions below, then the
plan. `/jig:start` exists for someone who wants to name it, and is not the way. A
session that waits to be told the skill's name has missed the point of having it.

A new tool is a guess until it has run. The ones that lasted were built one rung at a
time: a procedure done by hand, then a skill that says how, then code the moment a
throwaway script would be written twice, then a measure before a model or an agent was
chosen, then a schedule, then a record for the question the first retro could not
answer. This skill asks the questions in that order and ends with a plan one screen
long. It writes no code and makes no file; the plan says what the first change is, and
that change is made the way the repository it lands in says work is done.

## 1. What is done by hand today

Ask, and write the answer down in a sentence: what does the person do now, step by step,
when this comes up? If the answer is "nothing yet", the tool is not next; doing it by
hand once is, and this skill ends with that as the plan. A procedure nobody has run is a
guess about what the tool should do, and the guess is usually wrong in the second step.

Then the one test that decides whether code is due: **would a throwaway script be
written a second time?** Once is fine and is how the by-hand version is proved. Twice
means the script belongs in a repository, with a test, and the ladder's second rung has
been reached.

## 2. Where it lives

Three homes, and the rule that picks one is what the tool has to know:

| It knows | It lives in | Shaped as |
|---|---|---|
| one product: its code, its deployments, its feature map | that product's own tooling, beside the code it knows | a script under the product's tools directory, following that repository's standards |
| one machine: its paths, its secrets, its schedule | agent-kit | a rule, a manifest line or a routine; never code |
| coding agents in general, on any repository | jig | a skill in the plugin, then a verb |

Two checks before settling: is it a **kind of something that exists** rather than a new
thing (a column in an existing log, a kind of `jig draw`, a flag on an existing verb)?
And would it make the code know a project, a model, a tracker or a person by name? If
so it is either in the wrong home or that knowledge belongs in a flag or in the skill's
*In this repository* section, never in the code.

The same question, asked as reach: one session, one repository, every repository. A
procedure one session needs is a skill. A script one repository runs is that repository's
tooling, with a test beside it, and not a file in the skill's folder, however few lines it
has. Only what has to run the same on every repository is a verb on PATH. Reach says
where a tool lives and how much it does says which rung it is on; the two are separate
questions, and a tool that is small and reaches everywhere is still a verb.

## 3. Which rung

| Rung | What exists | Go here when |
|---|---|---|
| 1 | a skill alone: `SKILL.md`, the procedure of §1 written for an agent | the procedure has been done by hand once |
| 2 | a verb or a script with its test, named in the skill | a throwaway script would be written twice |
| 3 | a measure: cases with their points written before the run | the skill is about to choose a model or spawn an agent |
| 4 | a schedule, with a budget and a timeout, the tool knowing neither | it has run by hand often enough that its budget and its failures are known |
| 5 | a log column, or a log, for the question the last retro could not answer | a retro asks a question the records cannot answer |

One rung up from what exists, never two. A verb for a procedure nobody has done by
hand is a guess; an agent nobody has measured is a cost nobody knows.

Rung 3 is also where a job becomes an agent, and two questions come before the measure
picks a model. Does the job need a context of its own? The reasons that have held are
breadth on a cheap model, so the lead reads pointers instead of files; independence from
the author's account, so a reviewer never sees the brief; and edits in isolation. Can its
output contract be written down, the sections its report always has? A job whose contract
cannot be written is not understood yet and stays at rung 1, by hand or as a skill, until
it can. Once the agent works, the same cases ask whether a cheaper model holds; that is
rung 3 revisited, not a new rung.

## 4. What it keeps from the first run

Every number a retro will ask for comes from a record a tool wrote, never from memory.
So the plan names the log and its columns before the first run, and the first run writes
the first row:

```bash
jig log <name> schema --columns date,repo,task,outcome,<the one number this tool is for>
```

The columns that every tool keeps: `date`, `repo` (or whatever names the thing it ran
on), `task` (a few words) and `outcome` (`done`, `partial`, `abandoned`). Then one or
two the tool is for: minutes, tokens, findings, rows. Not ten. A column the first retro
asks for is added then, at the end; one declared on a hunch is a cost every run pays.
The skill tells the agent to append the row as the last step, `jig log <name> append
date=… repo=… task=… outcome=…`, with the columns it filled and nothing typed by hand.

## 5. How it is proved

Say what passing looks like before building: the command, and what it prints when the
tool works. For a verb, the test beside it and the repository's gate. For a port, a
byte-for-byte diff against what it replaces. For a skill, one run on the by-hand
procedure's own example, with the result in hand. For an agent, the measure of rung 3,
and the model chosen by it rather than by habit. The plan carries this line, because a
brief without it is one the coder fills in out of sight.

## 6. What it shows a person

Ask whether the tool has anything a person will look at: a split, a ranking, a before
and an after, a shape. If it has, the plan says what, and how the person wants to see
it. That is theirs to say, and their own rules may already say it; this skill has no
view on how a picture should look.

One thing is worth offering whatever they pick: a tool that prints its numbers plainly
under a flag can be drawn by anything. `jig draw bars` is one renderer for that shape,
a title line then `label value` lines per panel, and the `draw` skill says what it
takes. A tool that draws its own way is not built wrong.

## 7. What is not built yet

Write the list down. The parts of the idea that are not this rung, the second kind, the
schedule, the agent, go under a heading that says they were seen and left, with one
clause each on when they come. A design that says what it rules out is the one a later
session can trust.

## The plan

One screen, this shape, so two plans compare and a later retro can check it held:

```
<Name>: start
By hand today:   <the sentence from §1>
Lives in:        <product | agent-kit | jig>, as <a script | a skill | a verb | a kind of …>
Rung:            <1 to 5>, because <what exists today>
Called:          <name>; <the command or the slash form a session will use>
Record:          jig log <name> schema --columns <…>; appended by <which step>
Proof:           <the command, and what passing prints>
Shows:           <nothing | what a person will look at, and how they want it drawn>
Not yet:         <one line each>
First change:    <the one pull request, in a sentence>
```

The plan is terminal text and goes nowhere else unless the person asks. Then the first
change is made where the tool lives, the way that repository's rules say work lands, and
the row it writes on its first run is the beginning of its record.

## For a tool that lives elsewhere

The product's own tooling and agent-kit have their own standards for how a file is
shaped, tested and named, and those win there. What jig's ladder still says about such a
tool is the order of the rungs, the record from the first run, and that the code knows
no project, model or tracker by name that a flag could carry instead. The `audit` skill
holds an existing tool to the same list.
