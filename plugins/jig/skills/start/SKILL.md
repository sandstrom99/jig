---
name: start
description: Start a tool the jig way, or decide whether something should be a tool at all. Use it first, before looking at the repository or writing a file, the moment someone, in their own words, asks for a tool to be built or added or says "we should build a tool for this", "I think we should build X with jig", "automate this", "make a skill or a script or an agent for X", "is this worth a tool", "how would I start on a tool that…", or asks where a new tool belongs and what it needs on day one; nobody has to name the skill. Walks the ladder: what is done by hand today, where the tool lives, which rung this is, what it is built on, what it is called, the record it keeps from its first run, how it is proved, what it shows a person, and what is deliberately not built yet. Where it lives and what it is built on are the person's own, read from their rules and asked where those do not say. Ends with a one-screen plan, never with code.
disable-model-invocation: false
argument-hint: "<the thing to build, in a sentence>"
---

# Start

## How this skill is reached

By what the person says, not by its name. "We should build a tool for this", "let's make
X with jig", "could this be automated" is the moment, and the session takes it: one line
saying it is working the idea through jig's start, then a look at what the request and
the repository already answer, then the questions that are left, then the plan, and no
file written until the person has seen it. `/jig:start` exists for someone who wants to
name it, and is not the way. A session that waits to be told the skill's name has missed
the point of having it.

A new tool is a guess until it has run. The ones that lasted were built one rung at a
time: a procedure done by hand, then a skill that says how, then code the moment a
throwaway script would be written twice, then a measure before a model or an agent was
chosen, then a schedule, then a record for the question the first retro could not
answer. This skill works through the questions in that order and ends with a plan one
screen long. It writes no code and makes no file; the plan says what the first change
is, and that change is made the way the repository it lands in says work is done.

The order of the rungs, the record and the proof are what this skill holds a tool to.
Where the tool lives, what it is written in and how it draws are the person's. For
those it reads the rules this session has loaded, and asks for what they do not say.

## 1. What is done by hand today

What does the person do now, step by step, when this comes up? Write the answer down in
a sentence, taken from where it already is, in this order:

1. **What was said**, in the request and before it. "A tool for this" usually points at
   something the session has just watched or done.
2. **The repository the session is in.** The skill is reached before anything is opened
   so that nothing is built ahead of the plan; once it has loaded, open it. Read what
   the request names, a script, a command, a workflow, then the repository's own
   instructions and where its tools and their tests are: a handful of files. The look
   changes nothing and ends in a message to the person. After it the first change often
   looks small and obvious, and it still waits, because the person has not seen the
   plan. §2, §4 and §6 find most of their answers in the same look.
3. **The person.** Say back what was found, mark what is a guess, and ask only for what
   neither holds, usually how often this comes up and what they do with the result. A
   person asked where their scripts are, when those sit in the repository, has been
   handed work the session could have done.

If the answer is "nothing yet", the tool is not next; doing it by hand once is, and this
skill ends with that as the plan. A procedure nobody has run is a guess about what the
tool should do, and the guess is usually wrong in the second step.

Then the one test that decides whether code is due: **would a throwaway script be
written a second time?** Once is fine and is how the by-hand version is proved. Twice
means the script belongs in a repository, with a test, and the ladder's second rung has
been reached.

## 2. Where it lives

What the tool has to know picks its home. The homes are roles, and which repository or
directory fills each one is the person's: take it from the rules this session has
loaded, and ask for the one they do not name.

| It knows | It lives in | Shaped as |
|---|---|---|
| one product: its code, its deployments, its feature map | that product's own repository, beside the code it knows | a script in the product's tooling, written and tested the way that repository does it |
| one machine: its paths, its secrets, its schedule | where that machine's configuration is kept: a dotfiles repository if there is one, else the harness's user level and the machine's own scheduler | a rule, a setting or a scheduled job; never code |
| neither: it has to work the same on every repository | the person's own toolbox: a repository of theirs for the tools they use everywhere, its command on PATH | a skill every session loads, then a command with its test |

A person with no toolbox does not need one until §3 says code is due. A skill at the
harness's user level, `~/.claude/skills/<name>/` for Claude Code,
`~/.agents/skills/<name>/` for Codex, or `~/.gemini/config/skills/<name>/` for
Antigravity, already reaches every repository on that machine. Code needs a test and a gate, and those need a
repository: making the toolbox is then the plan's first change, and its name and layout
are the person's to say.

jig is its maintainers' toolbox, for tools about coding agents, and nobody else's home:
a plan for someone who does not maintain jig never ends in a verb there. A tool that
would serve anyone running coding agents can be proposed to jig as an issue, and it
still starts in the person's own toolbox.

Two checks before settling: is it a **kind of something that exists** rather than a new
thing, a column in a log the person already keeps, a flag or a subcommand of a command
they already have? And would it make the code know a project, a model, a tracker or a
person by name? If so it is either in the wrong home or that knowledge belongs in a
flag or in the skill's *In this repository* section, never in the code.

The same question, asked as reach: one session, one repository, every repository. A
procedure one session needs is a skill. A script one repository runs is that repository's
tooling, with its test, and not a file in the skill's folder, however few lines it has.
Only what has to run the same on every repository is a command on PATH. Reach says where
a tool lives and how much it does says which rung it is on; the two are separate
questions, and a tool that is small and reaches everywhere is still a command on PATH.

## 3. Which rung

| Rung | What exists | Go here when |
|---|---|---|
| 1 | a skill alone: `SKILL.md`, the procedure of §1 written for an agent | the procedure has been done by hand once |
| 2 | a script or a command with its test, named in the skill | a throwaway script would be written twice |
| 3 | a measure: cases with their points written before the run | the skill is about to choose a model or spawn an agent |
| 4 | a schedule, with a budget and a timeout, the tool knowing neither | it has run by hand often enough that its budget and its failures are known |
| 5 | a log column, or a log, for the question the last retro could not answer | a retro asks a question the records cannot answer |

One rung up from what exists, never two. Code for a procedure nobody has done by hand
is a guess; an agent nobody has measured is a cost nobody knows.

Rung 3 is also where a job becomes an agent, and two questions come before the measure
picks a model. Does the job need a context of its own? The reasons that have held are
breadth on a cheap model, so the lead reads pointers instead of files; independence from
the author's account, so a reviewer never sees the brief; and edits in isolation. Can its
output contract be written down, the sections its report always has? A job whose contract
cannot be written is not understood yet and stays at rung 1, by hand or as a skill, until
it can. Once the agent works, the same cases ask whether a cheaper model holds; that is
rung 3 revisited, not a new rung.

## 4. What it is built on

From rung 2 there is code, and two things about it are the person's to say:

- **The machines it runs on.** The session sees the one it is on, not the others: a
  second operating system, a server nobody sits at. Each brings its own shell, paths
  and scheduler, so the plan names every one the tool has to hold on.
- **The language**, for a tool this small and for what it may grow into. Many people
  keep two, and where the line falls is theirs.

Take each from where it is already said, in this order, and ask only for what is left:

1. **The home's own standards.** A home that has code has answered: a second language
   there starts with no lib, no tests and no gate.
2. **The person's rules**, as this session loaded them. A line about one repository's
   stack answers for that repository only.
3. **The person.** One question, with what was found beside it, so they confirm or
   correct instead of starting from nothing.

This skill has no view on the answer: a shell script, Python, TypeScript or anything
else is built right when it has its test and its record. The answer goes in the plan.
To have it remembered, the person puts a line in their own rules, which every session of
theirs reads; jig keeps no settings file for it.

## 5. What it keeps from the first run

Every number a retro will ask for comes from a record a tool wrote, never from memory.
So the plan names the log and its columns before the first run, and the first run writes
the first row:

```bash
jig log <name> schema --columns date,repo,task,outcome,<the one number this tool is for>
```

The record is the part jig carries for a tool that lives anywhere and is written in
anything. The columns that every tool keeps: `date`, `repo` (or whatever names the thing
it ran on), `task` (a few words) and `outcome` (`done`, `partial`, `abandoned`). Then one
or two the tool is for: minutes, tokens, findings, rows. Not ten. A column the first
retro asks for is added then, at the end; one declared on a hunch is a cost every run
pays. The skill tells the agent to append the row as the last step, with the columns it
filled and nothing typed by hand:

```bash
jig log <name> append date=… repo=… task=… outcome=…
```

## 6. How it is proved

Say what passing looks like before building: the command, and what it prints when the
tool works. For code, its test and the gate of the repository it lives in. For a port, a
byte-for-byte diff against what it replaces. For a skill, one run on the by-hand
procedure's own example, with the result in hand. For an agent, the measure of rung 3,
and the model chosen by it rather than by habit. The plan carries this line, because a
brief without it is one the coder fills in out of sight.

## 7. What it shows a person

Ask whether the tool has anything a person will look at: a split, a ranking, a before
and an after, a shape. If it has, the plan says what, and how the person wants to see
it. That is theirs to say, and their own rules may already say it; this skill has no
view on how a picture should look.

One thing is worth offering whatever they pick: a tool that prints its numbers plainly
under a flag can be drawn by anything. `jig draw bars` is one renderer for that shape,
a title line then `label value` lines per panel, and the `draw` skill says what it
takes. A tool that draws its own way is not built wrong.

## 8. What is not built yet

Write the list down. The parts of the idea that are not this rung, the second kind, the
schedule, the agent, go under a heading that says they were seen and left, with one
clause each on when they come. A design that says what it rules out is the one a later
session can trust.

## The plan

One screen, this shape, so two plans compare and a later retro can check it held:

```
<Name>: start
By hand today:   <the sentence from §1>, from <what was said | the repository | a guess to confirm>
Lives in:        <the repository or directory, by its own name>, as <a script | a skill | a command | a rule | a kind of …>
Rung:            <1 to 5>, because <what exists today>
Built on:        <no code yet | the machines it runs on; the language>, from <the home's standards | the person's rules | the person, asked>
Called:          <name>; <the command or the slash form a session will use>
Record:          jig log <name> schema --columns <…>; appended by <which step>
Proof:           <the command, and what passing prints>
Shows:           <nothing | what a person will look at, and how they want it drawn>
Not yet:         <one line each>
First change:    <the one change, in a sentence>
```

The plan is terminal text and goes nowhere else unless the person asks. Once they have
seen it and said to go on, the first change is made where the tool lives, the way that
repository's rules say work lands, and the row it writes on its first run is the
beginning of its record.

## What the home decides

Every home has its own standards for how a file is shaped, tested and named, a product's
repository, a configuration repository and a person's toolbox alike, and those win
there. What the ladder still says of a tool wherever it lives is the order of the rungs,
the record from the first run, and that the code knows no project, model or tracker by
name that a flag could carry instead. The `audit` skill holds an existing tool to the
same list.
