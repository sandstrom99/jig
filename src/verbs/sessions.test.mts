// sessions.test.mts: `jig sessions` over a projects directory built here, six sessions in
// three projects that between them hold every record shape the tally reads. The golden
// tests hold the text to what sessions.py, the script this verb replaced, printed for the
// first four; the last two call skills and type slash commands, which only the first look
// and --skill read. No test reads ~/.claude.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import { candidates, matchNeedles } from "../lib/transcripts.mts";
import { named } from "../lib/args.mts";
import { type Session, aggregate, lookLines, run, tally } from "./sessions.mts";

const ORCH = "<command-name>/orchestrate</command-name>";
const at = (hm: string, day = "2026-10-20"): string => `${day}T${hm}.000Z`;
const user = (ts: string, content: unknown, extra: object = {}): object => ({
  type: "user",
  timestamp: ts,
  message: { role: "user", content },
  ...extra,
});
const assistant = (ts: string, content: unknown[]): object => ({
  type: "assistant",
  timestamp: ts,
  message: { role: "assistant", content },
});
const text = (t: string): object => ({ type: "text", text: t });
const use = (id: string, name: string, input: object): object => ({
  type: "tool_use",
  id,
  name,
  input,
});
const result = (id: string, content: unknown, isError = false): object => ({
  type: "tool_result",
  tool_use_id: id,
  content,
  ...(isError ? { is_error: true } : {}),
});
const note = (task: string, tool: string | null, tokens: number): string =>
  `<task-notification><task-id>${task}</task-id>${tool ? `<tool-use-id>${tool}</tool-use-id>` : ""}<status>completed</status><subagent_tokens>${tokens}</subagent_tokens></task-notification>`;

const IDS = {
  alpha: "a1a1a1a1-0000-4000-8000-000000000001",
  beta: "b2b2b2b2-0000-4000-8000-000000000002",
  gamma: "c3c3c3c3-0000-4000-8000-000000000003",
  delta: "d4d4d4d4-0000-4000-8000-000000000004",
  epsilon: "e5e5e5e5-0000-4000-8000-000000000005",
  zeta: "f6f6f6f6-0000-4000-8000-000000000006",
};

/** Six sessions in three projects under `<root>/projects`; returns that directory. */
function buildSessions(root: string): string {
  const projects = join(root, "projects");
  const write = (project: string, id: string, records: (object | string)[]): void => {
    mkdirSync(join(projects, project), { recursive: true });
    const lines = records.map((r) => (typeof r === "string" ? r : JSON.stringify(r)));
    writeFileSync(join(projects, project, `${id}.jsonl`), lines.join("\n") + "\n");
  };
  // alpha: an orchestrate run with a coder, an error, notifications, an idle gap and both marks.
  write("-home-u-code-alpha-repo", IDS.alpha, [
    { type: "summary", summary: "not a turn" },
    user(at("08:00:00"), `${ORCH} build the thing`),
    user(at("08:00:01"), [
      text(
        `Base directory for this skill: /skills/orchestrate\n## Not done is quoted here, as is ${ORCH}`,
      ),
    ]),
    assistant(at("08:01:00"), [
      text("Plan first. ## Not done yet"),
      use("tu1", "Agent", { subagent_type: "coder", prompt: "write it" }),
    ]),
    user(at("08:02:00"), [result("tu1", "Async agent launched")], {
      toolUseResult: { agentId: "ag1" },
    }),
    assistant(at("08:03:00"), [
      use("tu2", "Bash", { command: "ls /nope" }),
      use("tu9", "Workflow", { name: "sweep" }),
    ]),
    user(at("08:04:00"), [result("tu2", [text("ls: cannot   access\n'/nope'")], true)]),
    user(at("08:05:00"), [result("tu9", "ok")]),
    "this line is not JSON",
    "",
    user(at("08:06:00"), note("ag1", "tu1", 1200) + "\n" + note("wf1", "tu9", 300)),
    user(at("08:07:00"), [text(note("ag1", "tu1", 900) + note("lost", null, 50))]),
    user(at("08:08:00"), "  <system-reminder>not a prompt</system-reminder>"),
    user(at("08:09:00"), "line one still the same record"),
    assistant(at("08:30:00"), [
      use("tu3", "SendMessage", { to: "ag1", message: "status?" }),
      use("tu4", "Bash", { command: "gh pr create --title x" }),
    ]),
    user(at("08:30:30"), [result("tu3", "sent")], { toolUseResult: { agentId: "ag1" } }),
    assistant(at("08:31:00"), [text("done ## Not done\n## Not done")]),
    user(at("08:32:00"), [result("tu4", "https://example.invalid/pr/1", true)]),
    {
      type: "cost-state",
      totalCostUSD: 1.235,
      totalDuration: 1920000,
      modelUsage: { "claude-opus-5-5": {}, "claude-haiku-5-5": {} },
      startTime: Date.parse(at("08:00:00")),
    },
  ]);
  // beta: the match only in its escaped spelling, a resumed cost-state, a general-purpose agent.
  write("-home-u-code-beta-app", IDS.beta, [
    user(at("09:00:00", "2026-10-21"), [text(`${ORCH} say "hi"`)]),
    assistant(at("09:05:00", "2026-10-21"), [
      use("tb1", "Agent", { subagent_type: "reviewer" }),
      use("tb2", "Agent", { prompt: "anything" }),
    ]),
    user(at("09:06:00", "2026-10-21"), [result("tb2", "bad", true)]),
    user(at("09:07:00", "2026-10-21"), [result("tb2", "bad", true)]),
    user(at("09:10:00", "2026-10-21"), "and again"),
    {
      type: "cost-state",
      totalCostUSD: 0.5,
      totalDuration: 600000,
      modelUsage: { "claude-sonnet-5-5": {} },
      startTime: Date.parse(at("09:20:00", "2026-10-21")),
    },
  ]);
  // gamma: no orchestrate, but it spawned a reviewer.
  write("-home-u-code-alpha-repo", IDS.gamma, [
    user(at("10:00:00", "2026-10-22"), "review this"),
    assistant(at("10:01:00", "2026-10-22"), [use("tg1", "Agent", { subagent_type: "reviewer" })]),
    user(at("10:02:30", "2026-10-22"), "thanks"),
  ]);
  // delta: names the reviewer in prose only, so no Agent call made it a candidate.
  write("-home-u-code-beta-app", IDS.delta, [
    user(at("11:00:00", "2026-10-23"), "ask the reviewer about subagent_type"),
    assistant(at("11:00:10", "2026-10-23"), [text("ok")]),
  ]);
  // epsilon: a skill the session reached on its own, which leaves a Skill call and no
  // command in any user turn, then a slash command typed.
  write("-home-u-code-gamma-tool", IDS.epsilon, [
    user(at("12:00:00", "2026-10-24"), "where is this slow"),
    assistant(at("12:00:30", "2026-10-24"), [use("te1", "Skill", { skill: "retro" })]),
    user(at("12:00:31", "2026-10-24"), [result("te1", "Launching skill: retro")]),
    user(at("12:00:32", "2026-10-24"), [text("Base directory for this skill: /skills/retro")], {
      isMeta: true,
    }),
    assistant(at("12:02:00", "2026-10-24"), [use("te2", "Skill", { skill: "retro" })]),
    user(at("12:02:01", "2026-10-24"), [result("te2", "Launching skill: retro")]),
    user(
      at("12:04:00", "2026-10-24"),
      "<command-message>compact</command-message>\n<command-name>/compact</command-name>",
    ),
  ]);
  // zeta: the same skill typed as a slash command, a second skill called, and a prompt
  // that only quotes a command tag.
  write("-home-u-code-gamma-tool", IDS.zeta, [
    user(at("13:00:00", "2026-10-25"), "<command-name>/retro</command-name>\non the reviewer"),
    assistant(at("13:01:00", "2026-10-25"), [use("tz1", "Skill", { skill: "jig:draw" })]),
    user(at("13:01:01", "2026-10-25"), [result("tz1", "Launching skill: jig:draw")]),
    user(at("13:03:00", "2026-10-25"), "grep for <command-name>/nope</command-name> and retro"),
  ]);
  return projects;
}

const TMP = mkdtempSync(join(tmpdir(), "sessions-"));
const DIR = buildSessions(TMP);
after(() => rmSync(TMP, { recursive: true, force: true }));

/** What `run` printed on stdout and stderr, each as the text a pipe would hold. */
function capture(
  argv: string[],
  env: NodeJS.ProcessEnv = { HOME: TMP },
): { code: unknown; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(`${l}\n`);
  console.error = (l: string) => err.push(`${l}\n`);
  try {
    return { code: run(argv, env), out: out.join(""), err: err.join("") };
  } finally {
    [console.log, console.error] = [log, error];
  }
}

const MARKS = [
  "--mark",
  'code=^Agent .*"subagent_type":"coder"',
  "--mark",
  "pr=^Bash .*gh pr create",
];
const GREPS = ["--grep", "notdone=## Not done"];
const COUNTS = ["--count", "bash=^Bash ", "--count", "pr=^Bash .*gh pr create"];

/** The tallied session of `id`, picked with `picks`, under the fixture's marks, greps and counts. */
function tallied(id: string, match: string[] = [ORCH], agent: string[] = []): Session {
  const c = [
    ...candidates(
      [DIR],
      [],
      match.flatMap(matchNeedles),
      agent.map((a) => Buffer.from(a)),
    ),
  ];
  const found = c.find((x) => x.path.includes(id));
  assert.ok(found, `${id} is a candidate`);
  const s = tally(
    found,
    { match, agent, skill: [], idle: 15 },
    named(
      MARKS.filter((_, i) => i % 2),
      "mark",
    ),
    named([GREPS[1]!], "grep"),
    named(
      COUNTS.filter((_, i) => i % 2),
      "count",
    ),
  );
  assert.ok(s, `${id} matched`);
  return s;
}

test("--match picks sessions by a user turn, in its raw or its JSON-escaped spelling", () => {
  const ids = (argv: string[]): string[] =>
    capture(["--dir", DIR, ...argv, "--paths"])
      .out.trim()
      .split("\n")
      .filter(Boolean);
  assert.deepEqual(ids(["--match", ORCH]), [
    join(DIR, "-home-u-code-alpha-repo", `${IDS.alpha}.jsonl`),
    join(DIR, "-home-u-code-beta-app", `${IDS.beta}.jsonl`),
  ]);
  // beta's file holds the quote only as \", so only the escaped needle finds it.
  assert.deepEqual(ids(["--match", 'say "hi"']), [
    join(DIR, "-home-u-code-beta-app", `${IDS.beta}.jsonl`),
  ]);
});

test("a match only inside the loaded skill text does not count", () => {
  const c = [...candidates([DIR], [], matchNeedles("is quoted here"), [])];
  assert.equal(c.length, 1, "the bytes are there");
  const picks = { match: ["is quoted here"], agent: [], skill: [], idle: 15 };
  assert.equal(tally(c[0]!, picks, [], [], []), null);
});

test("--agent picks sessions that spawned that kind, never one naming it in prose", () => {
  const { out } = capture(["--dir", DIR, "--agent", "reviewer", "--paths"]);
  assert.deepEqual(out.trim().split("\n"), [
    join(DIR, "-home-u-code-beta-app", `${IDS.beta}.jsonl`),
    join(DIR, "-home-u-code-alpha-repo", `${IDS.gamma}.jsonl`),
  ]);
});

test("--project keeps the project folders whose name holds the text", () => {
  const { out } = capture(["--dir", DIR, "--agent", "reviewer", "--project", "alpha", "--paths"]);
  assert.deepEqual(out.trim().split("\n"), [
    join(DIR, "-home-u-code-alpha-repo", `${IDS.gamma}.jsonl`),
  ]);
});

test("the default directory is ~/.claude/projects under HOME", () => {
  const home = join(TMP, "home");
  buildSessions(join(home, ".claude"));
  const { out } = capture(["--agent", "reviewer", "--paths"], { HOME: home });
  assert.equal(out.trim().split("\n").length, 2);
  assert.ok(out.startsWith(join(home, ".claude", "projects")));
});

test("--since and --until hold the UTC date of the first timestamp", () => {
  const { out } = capture([
    "--dir",
    DIR,
    "--match",
    ORCH,
    "--agent",
    "reviewer",
    "--since",
    "2026-10-21",
    "--until",
    "2026-10-21",
    "--paths",
  ]);
  assert.deepEqual(out.trim().split("\n"), [
    join(DIR, "-home-u-code-beta-app", `${IDS.beta}.jsonl`),
  ]);
});

test("prompts leave out the harness's turns and the skill body; errors keep their text", () => {
  const s = tallied(IDS.alpha);
  assert.equal(s.prompts, 2, "the command and the U+2028 line; not the reminder or the skill");
  assert.equal(s.tools, 5);
  assert.equal(s.messages, 1);
  assert.equal(s.errors, 2);
  assert.deepEqual(
    [...s.error_texts],
    [
      ["ls: cannot access '/nope'", 1],
      ["https://example.invalid/pr/1", 1],
    ],
  );
  assert.deepEqual(s.grep, { notdone: 3 }, "two assistant turns, not the skill text");
  assert.equal(s.date, "2026-10-20");
  assert.equal(s.id, "a1a1a1a1");
});

test("marks start phases, and an idle gap counts in none", () => {
  const s = tallied(IDS.alpha);
  assert.equal(s.wall, 32);
  assert.equal(s.active, 11);
  assert.deepEqual(s.mark_minute, { code: 1, pr: 9 });
  assert.deepEqual(s.phases, [1, 8, 2]);
});

test("counts add one for every tool call a pattern matches", () => {
  assert.deepEqual(
    tallied(IDS.alpha).count,
    { bash: 2, pr: 1 },
    "two Bash calls, one of them the pr",
  );
  assert.deepEqual(
    tallied(IDS.beta).count,
    { bash: 0, pr: 0 },
    "no Bash call; a name is never missing",
  );
});

test("agent tokens take the largest of an agent's repeats, by the kind that spawned it", () => {
  const s = tallied(IDS.alpha);
  assert.equal(s.agent_tok, 1550);
  assert.deepEqual(
    [...s.agent_tok_by_type],
    [
      ["coder", 1200],
      ["(workflow)", 300],
      ["(unlinked)", 50],
    ],
  );
});

test("a cost-state started after a resume is dropped and marked partial", () => {
  const alpha = tallied(IDS.alpha);
  assert.equal(alpha.cost_partial, false);
  assert.deepEqual(alpha.cost?.models, ["claude-haiku-5-5", "claude-opus-5-5"]);
  const beta = tallied(IDS.beta);
  assert.equal(beta.cost_partial, true);
  assert.equal(beta.cost, null);
  assert.deepEqual(
    [...beta.agents],
    [
      ["reviewer", 1],
      ["general-purpose", 1],
    ],
  );
});

test("the aggregate sums, takes medians and keeps the most common first", () => {
  const ss = [tallied(IDS.alpha), tallied(IDS.beta), tallied(IDS.gamma, [ORCH], ["reviewer"])];
  const marks = named(["code=^Agent", "pr=gh pr create"], "mark");
  const a = aggregate(
    ss,
    marks,
    named(["notdone=## Not done"], "grep"),
    named(["bash=^Bash ", "pr=^Bash .*gh pr create"], "count"),
  );
  assert.equal(a.sessions, 3);
  assert.deepEqual(a.period, ["2026-10-20", "2026-10-22"]);
  assert.deepEqual(a.active_minutes, { sum: 23.5, median: 10, max: 11 });
  assert.deepEqual(a.agents, { reviewer: 2, coder: 1, "general-purpose": 1 });
  assert.deepEqual(a.errors.top, [
    ["bad", 2],
    ["ls: cannot access '/nope'", 1],
    ["https://example.invalid/pr/1", 1],
  ]);
  assert.deepEqual(a.cost, { usd: 1.24, priced: 1, resumed: 1, unpriced: 2 });
  assert.deepEqual(a.grep, { notdone: { sessions: 1, hits: 3 } });
  assert.deepEqual(a.count, { bash: { sessions: 1, calls: 2 }, pr: { sessions: 1, calls: 1 } });
});

// python3 sessions.py --dir <fixture>/projects --match '<command-name>/orchestrate</command-name>' \
//   --agent reviewer --mark code='^Agent .*"subagent_type":"coder"' --mark pr='^Bash .*gh pr create' \
//   --grep notdone='## Not done'
// with one line reworded: the script pointed at session-cost.py, which `jig cost` replaces.
const GOLDEN_TEXT = `
date        id        project     wall  active  prompts  tools  agents                        messages  errors  agent_tok  cost$  code  pr
2026-10-20  a1a1a1a1  alpha-repo  32    11.0    2        5      coder:1                       1         2       1550       1.24   1     9
2026-10-21  b2b2b2b2  beta-app    10    10.0    2        2      reviewer:1 general-purpose:1  0         2       -          -      -     -
2026-10-22  c3c3c3c3  alpha-repo  2     2.5     2        1      reviewer:1                    0         0       -          -      -     -

sessions 3  period 2026-10-20..2026-10-22
active minutes  sum 24 / median 10.0 / max 11.0
prompts median 2  tools median 2
agents spawned  reviewer:2 coder:1 general-purpose:1
messages  1 in 1 sessions
agent tokens  sum 1550  median 1550 per session  (1 sessions reported)
agent tokens by type  coder:1200 (workflow):300 (unlinked):50
errors  4
     2  bad
     1  ls: cannot access '/nope'
     1  https://example.invalid/pr/1
cost  $1.24  priced by Claude Code: 1 of 3, 1 resumed and left unpriced; price the rest with jig cost over --paths
phases (active minutes)
  (start)     13.5   57%
  code         8.0   34%
  pr           2.0    9%
grep notdone  1 sessions, 3 hits
top tools  Agent:4 Bash:2 Workflow:1 SendMessage:1
`.slice(1);

test("the text is what sessions.py printed for the same transcripts", () => {
  const { code, out, err } = capture([
    "--dir",
    DIR,
    "--match",
    ORCH,
    "--agent",
    "reviewer",
    ...MARKS,
    ...GREPS,
  ]);
  assert.equal(code, 0);
  assert.equal(out, GOLDEN_TEXT);
  assert.equal(err, "");
});

// python3 sessions.py --dir <fixture>/projects --match 'say "hi"'
// with the same line reworded.
const GOLDEN_ESCAPED = `
date        id        project   wall  active  prompts  tools  agents                        messages  errors  agent_tok  cost$
2026-10-21  b2b2b2b2  beta-app  10    10.0    2        2      reviewer:1 general-purpose:1  0         2       -          -

sessions 1  period 2026-10-21..2026-10-21
active minutes  sum 10 / median 10.0 / max 10.0
prompts median 2  tools median 2
agents spawned  reviewer:1 general-purpose:1
messages  0 in 0 sessions
agent tokens  sum 0  median 0 per session  (0 sessions reported)
errors  2
     2  bad
cost  $0.00  priced by Claude Code: 0 of 1, 1 resumed and left unpriced; price the rest with jig cost over --paths
top tools  Agent:2
`.slice(1);

test("a session found by its escaped spelling tallies as sessions.py tallied it", () => {
  assert.equal(capture(["--dir", DIR, "--match", 'say "hi"']).out, GOLDEN_ESCAPED);
});

// python3 sessions.py --dir <fixture>/projects --match '<command-name>/orchestrate</command-name>' \
//   --agent reviewer --mark code='^Agent .*"subagent_type":"coder"' --mark pr='^Bash .*gh pr create' --bars
const GOLDEN_BARS = `
ACTIVE MINUTES
(start) 14
code 8
pr 2

AGENTS SPAWNED
reviewer 2
coder 1
general-purpose 1
`.slice(1);

test("--bars prints the panels sessions.py printed", () => {
  assert.equal(
    capture(["--dir", DIR, "--match", ORCH, "--agent", "reviewer", ...MARKS, "--bars"]).out,
    GOLDEN_BARS,
  );
});

test("count lines follow the grep lines, in the order given", () => {
  const { out } = capture([
    "--dir",
    DIR,
    "--match",
    ORCH,
    "--agent",
    "reviewer",
    ...MARKS,
    ...GREPS,
    ...COUNTS,
  ]);
  assert.ok(
    out.includes(
      "grep notdone  1 sessions, 3 hits\ncount bash  1 sessions, 2 calls\ncount pr  1 sessions, 1 calls\ntop tools  ",
    ),
    out,
  );
});

test("--bars adds a TOOL CALLS panel when counts were given", () => {
  const { out } = capture([
    "--dir",
    DIR,
    "--match",
    ORCH,
    "--agent",
    "reviewer",
    ...MARKS,
    ...COUNTS,
    "--bars",
  ]);
  assert.ok(out.endsWith("\n\nTOOL CALLS\nbash 2\npr 1\n"), out);
  assert.ok(out.startsWith(GOLDEN_BARS.trimEnd()), "the two panels before it are unchanged");
});

test("no session matched warns, prints the bare header and exits 0", () => {
  // python3 sessions.py --dir <fixture>/projects --agent nobody
  const { code, out, err } = capture(["--dir", DIR, "--agent", "nobody"]);
  assert.equal(code, 0);
  assert.equal(
    out,
    "date  id  project  wall  active  prompts  tools  agents  messages  errors  agent_tok  cost$\n",
  );
  assert.equal(err, "! no session matched\n");
  assert.equal(capture(["--dir", DIR, "--agent", "nobody", "--bars"]).out, "\n");
});

test("--json prints every session and the aggregate under sessions.py's keys, then skills and commands", () => {
  const { out } = capture(["--dir", DIR, "--match", ORCH, ...MARKS, ...GREPS, ...COUNTS, "--json"]);
  const doc = JSON.parse(out) as {
    sessions: Record<string, unknown>[];
    aggregate: Record<string, unknown>;
  };
  assert.deepEqual(Object.keys(doc.sessions[0]!), [
    "date",
    "id",
    "project",
    "path",
    "wall",
    "active",
    "prompts",
    "tools",
    "agents",
    "skills",
    "commands",
    "messages",
    "errors",
    "agent_tok",
    "agent_tok_by_type",
    "cost",
    "cost_partial",
    "duration_ms",
    "models",
    "marks",
    "phases",
    "grep",
    "count",
  ]);
  assert.deepEqual(Object.keys(doc.aggregate), [
    "sessions",
    "period",
    "active_minutes",
    "prompts_median",
    "tools_median",
    "agents",
    "messages",
    "agent_tokens",
    "errors",
    "cost",
    "phases",
    "grep",
    "count",
    "tools",
    "skills",
    "commands",
  ]);
  const alpha = doc.sessions[0]!;
  assert.equal(alpha.cost, 1.24);
  assert.deepEqual(alpha.marks, { code: 1, pr: 9 });
  assert.deepEqual(alpha.phases, { "(start)": 1, code: 8, pr: 2 });
  assert.deepEqual(alpha.count, { bash: 2, pr: 1 });
  assert.deepEqual(doc.aggregate.count, {
    bash: { sessions: 1, calls: 2 },
    pr: { sessions: 1, calls: 1 },
  });
  assert.equal(alpha.duration_ms, 1920000);
  assert.ok(out.startsWith('{\n "sessions": [\n  {\n'), "one space of indent");
});

const GOLDEN_LOOK = `
sessions 6  period 2026-10-20..2026-10-25
active minutes  sum 31 / median 3.5 / max 11.0
prompts median 2  tools median 1.5
agents spawned  reviewer:2 coder:1 general-purpose:1
messages  1 in 1 sessions
agent tokens  sum 1550  median 1550 per session  (1 sessions reported)
agent tokens by type  coder:1200 (workflow):300 (unlinked):50
errors  4
     2  bad
     1  ls: cannot access '/nope'
     1  https://example.invalid/pr/1
cost  $1.24  priced by Claude Code: 1 of 6, 1 resumed and left unpriced; price the rest with jig cost over --paths
top tools  Agent:4 Skill:3 Bash:2 Workflow:1 SendMessage:1
skills, by sessions  retro:1 jig:draw:1
commands, by sessions  /orchestrate:2 /compact:1 /retro:1
`.slice(1);

test("with no pick every session is one summary, then the skills and commands to pick by", () => {
  const { code, out, err } = capture(["--dir", DIR]);
  assert.equal(code, 0);
  assert.equal(out, GOLDEN_LOOK);
  assert.equal(
    err,
    "· this is every session; next: pick a name above and run jig sessions --skill NAME, --agent NAME or --match TEXT\n",
  );
});

test("the first look keeps to --since, --until and --project", () => {
  const dated = capture(["--dir", DIR, "--since", "2026-10-24"]).out;
  assert.ok(dated.startsWith("sessions 2  period 2026-10-24..2026-10-25\n"), dated);
  assert.ok(dated.endsWith("commands, by sessions  /compact:1 /retro:1\n"), dated);
  const one = capture(["--dir", DIR, "--project", "alpha", "--until", "2026-10-20"]).out;
  assert.ok(one.startsWith("sessions 1  period 2026-10-20..2026-10-20\n"), one);
  assert.ok(one.endsWith("skills, by sessions  -\ncommands, by sessions  /orchestrate:1\n"), one);
});

test("the first look counts a skill by the sessions that called it, and a command by its turn", () => {
  const { out } = capture(["--dir", DIR, "--json"]);
  const doc = JSON.parse(out) as {
    sessions: { id: string; skills: object; commands: object }[];
    aggregate: { skills: object; commands: object };
  };
  assert.equal(doc.sessions.length, 6);
  const of = (id: string): { skills: object; commands: object } =>
    doc.sessions.find((s) => s.id === id.slice(0, 8))!;
  assert.deepEqual(of(IDS.epsilon).skills, { retro: 2 }, "calls, in the session's own row");
  assert.deepEqual(of(IDS.epsilon).commands, { "/compact": 1 });
  assert.deepEqual(of(IDS.zeta).commands, { "/retro": 1 }, "the tag quoted in prose is no command");
  assert.deepEqual(doc.aggregate.skills, { retro: 1, "jig:draw": 1 });
  assert.deepEqual(doc.aggregate.commands, { "/orchestrate": 2, "/compact": 1, "/retro": 1 });
});

test("the first look prints ten names of a kind, and --paths every transcript", () => {
  const { out } = capture(["--dir", DIR, "--paths"]);
  assert.equal(out.trim().split("\n").length, 6);
  const a = aggregate([tallied(IDS.alpha)], [], [], []);
  a.skills = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i}`, 12 - i]));
  assert.equal(
    lookLines(a, [], []).at(-2),
    "skills, by sessions  s0:12 s1:11 s2:10 s3:9 s4:8 s5:7 s6:6 s7:5 s8:4 s9:3",
  );
});

test("the first look of a directory with no session warns and prints nothing", () => {
  const empty = join(TMP, "none");
  const { code, out, err } = capture(["--dir", empty]);
  assert.equal(code, 0);
  assert.equal(out, "");
  assert.equal(err, `! no session under ${empty}\n`);
  const later = capture(["--dir", DIR, "--since", "2027-01-01"]);
  assert.equal(later.out, "");
  assert.equal(later.err, "! no session matched\n", "a date emptied it, the directory did not");
});

test("--skill picks sessions that called it, never one typing or naming it", () => {
  const paths = (argv: string[]): string[] =>
    capture(["--dir", DIR, ...argv, "--paths"])
      .out.trim()
      .split("\n")
      .filter(Boolean);
  const epsilon = join(DIR, "-home-u-code-gamma-tool", `${IDS.epsilon}.jsonl`);
  const zeta = join(DIR, "-home-u-code-gamma-tool", `${IDS.zeta}.jsonl`);
  // zeta typed /retro and named it in prose, and its one Skill call was another skill's.
  assert.deepEqual(paths(["--skill", "retro"]), [epsilon]);
  assert.deepEqual(paths(["--skill", "jig:draw"]), [zeta]);
  assert.deepEqual(paths(["--skill", "retro", "--match", "<command-name>/retro</command-name>"]), [
    epsilon,
    zeta,
  ]);
  assert.deepEqual(paths(["--skill", "nobody"]), []);
});

test("a picked set keeps its table, and prints neither skills nor commands", () => {
  const { out, err } = capture(["--dir", DIR, "--skill", "retro"]);
  assert.ok(out.startsWith("date        id        project     wall  active"), out);
  assert.ok(out.includes("\n2026-10-24  e5e5e5e5  gamma-tool  4     4.0     2        2 "), out);
  assert.ok(!out.includes("by sessions"), out);
  assert.equal(err, "");
});

test("wrong arguments are usage errors", () => {
  const usage = (argv: string[], message: RegExp): void =>
    assert.throws(
      () => run([...argv, "--dir", DIR], { HOME: TMP }),
      (e) => e instanceof UsageError && message.test(e.message),
    );
  usage(["--agent", "x", "--mark", "bad=("], /^--mark bad: /);
  usage(["--agent", "x", "--grep", "=x"], /^--grep wants NAME=REGEX, got '=x'$/);
  usage(["--agent", "x", "--count", "=x"], /^--count wants NAME=REGEX, got '=x'$/);
  usage(["--agent", "x", "--count", "bad=("], /^--count bad: /);
  usage(["--agent", "x", "--since", "2026-02-30"], /^--since wants YYYY-MM-DD, got '2026-02-30'$/);
  usage(["--agent", "x", "--until", "10/20"], /^--until wants YYYY-MM-DD/);
  usage(["--agent", "x", "--idle", "soon"], /^--idle wants a number/);
  usage(["stray", "--agent", "x"], /takes no positional/);
});
