---
name: impact-recap
description: Turn the track record of an agent, a scheduled routine or any automation into a short recap people outside the work can read and enjoy, with a one-paragraph overview, one text-bar visual and about ten plain numbers, ready for Slack, a PR or a doc. Also prices it, summing the token usage of the Claude Code sessions involved at current list rates. Use whenever someone asks how often something has run, what it has done, what it has been worth or what it has cost in tokens or dollars, wants "fun stats", "some numbers to share with the team", a brag post, a status for a channel, a "what has this saved me" summary, or a recap of a routine, a bot or agent tooling over a period, even when they do not say "report".
argument-hint: "[what to recap, and since when]"
---

# Impact recap

A recap is for someone who has never seen the work. They should finish it
knowing what the thing does, that it works, and why it is worth having, without
learning a single internal name. The shape is fixed because it works; the
content is different every time.

```
<one emoji at most> <Name>: <how long it has been at it>
<One paragraph: what it does, how often, and what the human still does.>

<one code block of text bars, one or two panels>

*By the numbers*
• *<bold number>* <one plain clause>
  ... about ten of these ...

_<a closing line, usually the human's part: "My part: one 'go' per run.">_
```

## 1. Find the record

Gather before you write. The numbers come from records, never from memory or
from what a run's own summary claims.

- **The run history.** A scheduler lists every run with its start, last
  activity, status and a summary. That gives runs, failures, durations, and
  runs that did nothing.
- **What it changed.** Commits, merges and PRs by the bot or the agent
  (`git log --author=…`, `gh pr list --search …`), tickets it closed, messages
  it sent. Count by whatever split a reader would recognise: environment,
  component, week.
- **A before.** The same measure over an equal window before the thing
  existed, or a per-month rate. A multiple ("~3.7× the pace") is the number
  people remember.
- **The notes it left.** Ledgers, memory files and closing comments say which
  follow-up work a run started. Count only what a note or a PR body ties to a
  run.

Two traps that have produced wrong numbers:

- `git log --since=2026-08-27` means that date *at the current time of day*,
  so a morning's work silently drops out. Write `--since=2026-08-27T00:00:00`.
- A run's duration is wall-clock time, and it includes hours spent waiting for
  a person. Keep a multi-day outlier out of averages and say so.

## 2. Mine more than you need, then cut to ten

Compute fifteen to twenty candidates and keep the ones a stranger would repeat.
The kinds that land:

| Kind | Example |
|---|---|
| volume | *85 updates merged* |
| reliability | *19 runs, 0 failed*, *0 reverts* |
| before and after | *~3.7× the pace. July had exactly one.* |
| time | *~60 hours on the clock*, *~13 minutes per merge* |
| a record | *Record day: 14 merges* |
| the favourite | *Prometheus is the most-upgraded component: 13 times* |
| the quiet runs | *the other 4 found nothing to do and stopped; the fastest took 8 minutes* |
| beyond the job, as a count | *6 of 19 runs found something worth fixing → 9 hardening PRs* |
| the human's part | *My part: one "go" per run.* |

What does not land, learned by having it cut:

- **Version numbers and internal identifiers.** "Upgraded 7 times, v2.9.4 to
  v2.9.6" means nothing to most readers. Say the count, or swap the bullet for a
  number everybody gets.
- **Stories about one fix.** Even a good finding reads as boring once it needs
  a sentence of context to impress. Fold all of them into one count ("6 of 19
  runs → 9 fixes") and drop the anecdotes. If the person wants the stories,
  they go in a second post or a thread, not this one.
- **A "beyond" section.** One count bullet inside *By the numbers* carries it.

The test for every bullet: would someone who has never heard of this repeat it
to a colleague? If it needs the backstory, cut it or turn it into a count.

## 3. Write it

- Lead each bullet with the bold number, then one short clause. Two clauses at
  most.
- The overview paragraph says what it does, how often it runs, and what a
  person still does. Leave out how it works inside.
- One emoji, in the title, or none. No hype words. The creativity is in the
  visual, the contrasts and the closing line, not in decoration.
- Mark every estimate with `~`. Under the draft, and never in the post, tell
  the person which numbers are estimates and how each was computed, so they can
  defend it when someone asks.
- Write in the language of the request.

## 4. The visual

One code block, one or two panels: a split of the main count, and the
before-and-after if there is one. Render it with `jig draw bars` so the
columns line up:

```bash
jig draw bars --per 2 <<'EOF'
UPDATES MERGED
staging 35
ops 29
production 21

PER MONTH
before 12
now ~45
EOF
```

```
UPDATES MERGED   staging      35  ██████████████████
                 ops          29  ███████████████
                 production   21  ███████████

PER MONTH        before       12  ██████
                 now         ~45  ███████████████████████
```

Keep the longest bar to about 24 blocks so it holds on a phone. `--per` sets
one scale for every panel; without it each panel scales on its own, and the
scale used is printed to stderr. Mention the scale to the person, not in the
post.

## 5. Iterate, then deliver

Show the draft in the conversation first. Expect cuts. When the person calls a
bullet boring, replace it with a number rather than rewording it. After each
change, show the whole message again, so what they copy is always complete.

Never send. When asked, save it as a draft where it will be posted (a Slack
draft, a PR description, a doc) and say where it landed. Formatting depends on
the destination: Slack's own mrkdwn uses `*bold*` when pasted, while a Slack
draft written through a tool usually takes standard markdown `**bold**`. Code
blocks survive both. Tell the person to check the code block renders before
they send.

When a correction changes a number already shown, say which one and why ("85,
not 80: the first count dropped a morning"), then show the full message again.

## 6. What it cost, when asked

Cost comes from the session transcripts, which record the token usage of
every model response. Never estimate it from run counts or durations.

1. **Find the transcripts.** Use `jig sessions --paths` with the marker that
   identifies the runs. Use `--harness claude`, `--harness codex` or
   `--harness antigravity` if needed. Codex rollouts and Antigravity
   transcripts (`~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl`,
   `~/.gemini/antigravity-cli/brain/…`, or
   `~/.t3/userdata/providers/antigravity/*/antigravity-acp/brain/…`) can be
   passed directly to `jig cost`. Name any separate child sessions left out.
   Claude Code keeps its transcripts at
   `~/.claude/projects/<working dir, / and . replaced by ->/<id>.jsonl`, with
   subagents under `<id>/subagents/`. The desktop app's `local_…` session ids
   are not the file names. Select by content instead: a desktop scheduled run
   opens with `<scheduled-task name="<task id>"`, which matches every run of
   that task and nothing else. Check that the count of matches equals the
   number of runs before going on.
2. **Get the rates fresh.** Write `rates.json` from the current price list,
   using the provider’s pricing page, and note its date. Codex and Antigravity
   need `input`, `read` (cached reads) and `output`. Claude also needs 5-minute
   and 1-hour cache writes. Price all buckets in dollars per million tokens.
   Rates change between model releases, so never reuse an old file and never
   price from memory.
3. **Run it:**

   ```bash
   jig cost --rates rates.json \
     --dir ~/.claude/projects/<slug> --match '<scheduled-task name="<task id>'
   ```

   It prints one line per session (date, tokens, cost, model mix), the
   totals by token type, and the per-session mean, median and range. Read
   the stderr lines too: a model with no rate is left unpriced, not priced
   at zero.

Report the total tokens from the verb's own total. Adding up the token
types by hand once turned 365M into 411M. Then, for the person, not for the
post:

- **It is the list price, not the bill.** Sessions on a Claude plan draw on
  the plan's allowance; only pay-per-token use is billed this way.
- **Say what is left out**: the sessions that acted on the runs' findings,
  the analysis session itself, and anything still running.
- **Name where the money went**, from the per-type split (cache writes,
  cache reads, output), and the model each run used. A run on a model other
  than the one the person chose is worth flagging.

For the post, append two or three sentences after the recap. Give the
tokens, the total, the cost per run and per unit of work. Add one honest
line on what could bring it down, backed by the split:

```
*What it costs:* the 19 runs used about *365M tokens*, which is roughly
*$323 at API list prices*. That's about *$17 per run* and *$3.80 per update
merged*. It's not tuned for cost yet: almost half the spend is building up
context at the start of each run, and the quiet runs that merge nothing don't
need the most expensive model.
```

Keep the cost out of *By the numbers* unless the person asks for it there. In
a recap about value, a dollar figure reads as the headline.
