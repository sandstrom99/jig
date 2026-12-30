import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { price } from "../verbs/cost.mts";
import {
  agyAgentMarkdown,
  agyArgs,
  agyEvents,
  agyInput,
  agyJudgeMatch,
  agyRole,
  isAntigravityFrontmatter,
} from "./antigravity-eval.mts";
import { antigravityRoots } from "./antigravity.mts";
import { ROOT } from "./paths.mts";
import { runSync } from "./proc.mts";

const home = mkdtempSync(join(tmpdir(), "jig-agy-"));
after(() => rmSync(home, { recursive: true, force: true }));

const env: NodeJS.ProcessEnv = {
  ...process.env,
  HOME: home,
  CLAUDE_CONFIG_DIR: join(home, "claude"),
  CODEX_HOME: join(home, "codex"),
};
delete env.AGY_DATA_DIR;

const t3Acp = join(
  home,
  ".t3",
  "userdata",
  "providers",
  "antigravity",
  "hash-1",
  "antigravity-acp",
);
const t3Brain = join(t3Acp, "brain");
const cliBrain = join(home, ".gemini", "antigravity-cli", "brain");
const extraData = join(home, "custom-agy");
const extraBrain = join(extraData, "brain");
mkdirSync(t3Brain, { recursive: true });
mkdirSync(cliBrain, { recursive: true });
mkdirSync(extraBrain, { recursive: true });

const writeTranscript = (brain: string, id: string, rows: (object | string)[]): string => {
  const path = join(brain, id, ".system_generated", "logs", "transcript.jsonl");
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(
    path,
    rows.map((r) => (typeof r === "string" ? r : JSON.stringify(r))).join("\n") + "\n{",
  );
  return path;
};

const step = (
  step_index: number,
  source: string,
  type: string,
  created_at: string,
  extra: object = {},
) => ({ step_index, source, type, status: "DONE", created_at, ...extra });

// Create sibling conversation_summaries.db for the T3 store.
const db = new DatabaseSync(join(t3Acp, "conversation_summaries.db"));
db.exec(`
  CREATE TABLE conversation_summaries (
    conversation_id TEXT PRIMARY KEY,
    workspace_uris TEXT NOT NULL DEFAULT '',
    parent_conversation_id TEXT NOT NULL DEFAULT '',
    non_top_level NUMERIC NOT NULL DEFAULT 0,
    spawner_conversation_id TEXT NOT NULL DEFAULT ''
  )
`);
const insert = db.prepare(
  "INSERT INTO conversation_summaries (conversation_id, workspace_uris, parent_conversation_id, non_top_level, spawner_conversation_id) VALUES (?, ?, ?, ?, ?)",
);

const TOP_ID = "11223344-5566-7788-99aa-bbccddeeff00";
const CHILD_NONTOP = "22222222-0000-0000-0000-000000000001";
const CHILD_PARENT = "22222222-0000-0000-0000-000000000002";
const CHILD_SPAWNER = "22222222-0000-0000-0000-000000000003";
const CLI_TOP = "33333333-4444-5555-6666-777777777777";
const CLI_ORPHAN = "44444444-5555-6666-7777-888888888888";
const EXTRA_ID = "55555555-6666-7777-8888-999999999999";

insert.run(TOP_ID, '["file:///src/otter"]', "", 0, "");
insert.run(CHILD_NONTOP, '["file:///src/otter"]', "", 1, "");
insert.run(CHILD_PARENT, '["file:///src/otter"]', TOP_ID, 0, "");
insert.run(CHILD_SPAWNER, '["file:///src/otter"]', "", 0, TOP_ID);
db.close();

const topFile = writeTranscript(t3Brain, TOP_ID, [
  step(0, "USER_EXPLICIT", "USER_INPUT", "2026-10-03T08:30:00Z", {
    content:
      "<USER_REQUEST>\n<t3_code_instructions>\nprivate instructions\n</t3_code_instructions>\n" +
      "<user_request>\nrun checks now\n</user_request><runtime_info>hidden</runtime_info>\n" +
      "</USER_REQUEST>\n<ADDITIONAL_METADATA>meta</ADDITIONAL_METADATA>",
  }),
  step(1, "MODEL", "PLANNER_RESPONSE", "2026-10-03T08:31:00Z", {
    model: "gemini-test",
    input_tokens: 3000,
    cache_read_tokens: 120000,
    output_tokens: 500,
    content: "Starting checks.",
    tool_calls: [
      {
        name: "run_command",
        args: { CommandLine: '"npm test"', WaitMsBeforeAsync: "5000" },
      },
      {
        name: "read_file",
        args: { Path: '"/home/u/.gemini/config/skills/retro/SKILL.md"' },
      },
      {
        name: "invoke_subagent",
        args: { TypeName: '"explorer"', Role: '"Repo Scout"' },
      },
      {
        name: "mcp_t3-code_delegate_task",
        args: { role: '"review"', title: '"Code review"' },
      },
      {
        name: "send_message",
        args: { Recipient: '"parent"', Message: '"done"' },
      },
      {
        name: "edit_file",
        args: { Path: "/src/otter/a.ts" },
      },
    ],
  }),
  step(2, "MODEL", "GENERIC", "2026-10-03T08:32:00Z", {
    exit_code: 1,
    content: "Command exited with code 1.",
  }),
  step(3, "MODEL", "GENERIC", "2026-10-03T08:32:30Z", {
    status: "ERROR",
    error: "file does not exist",
    content: "ignored when error is present",
  }),
  step(4, "USER_EXPLICIT", "USER_INPUT", "2026-10-03T08:33:00Z", {
    content:
      '<USER_REQUEST>\nDelegated task "Code review" [completed] in child thread t1.\n</USER_REQUEST>',
  }),
  step(5, "USER_EXPLICIT", "USER_INPUT", "2026-10-03T08:34:00Z", {
    content:
      "<USER_REQUEST>\n<runtime_info>skip</runtime_info>\nship it\n</USER_REQUEST>\n<ADDITIONAL_METADATA>time</ADDITIONAL_METADATA>",
  }),
  step(6, "MODEL", "PLANNER_RESPONSE", "2026-10-03T08:35:00Z", {
    model: "gemini-test",
    input_tokens: 1000,
    cache_read_tokens: 30000,
    output_tokens: 200,
    content: "All green.",
  }),
]);

// Child transcripts excluded via conversation_summaries.db.
writeTranscript(t3Brain, CHILD_NONTOP, [
  step(0, "USER_EXPLICIT", "USER_INPUT", "2026-10-03T08:31:00Z", { content: "child non top" }),
]);
writeTranscript(t3Brain, CHILD_PARENT, [
  step(0, "USER_EXPLICIT", "USER_INPUT", "2026-10-03T08:31:00Z", { content: "child parent" }),
]);
writeTranscript(t3Brain, CHILD_SPAWNER, [
  step(0, "USER_EXPLICIT", "USER_INPUT", "2026-10-03T08:31:00Z", { content: "child spawner" }),
]);

// No DB beside cliBrain: fallback checks for USER_INPUT / USER_EXPLICIT.
const cliTopFile = writeTranscript(cliBrain, CLI_TOP, [
  step(0, "USER_EXPLICIT", "USER_INPUT", "2026-10-04T09:00:00Z", { content: "cli question" }),
  step(1, "MODEL", "PLANNER_RESPONSE", "2026-10-04T09:01:00Z", {
    model: "gemini-other",
    input_tokens: 400,
    cache_read_tokens: 0,
    output_tokens: 100,
    content: "cli answer",
  }),
]);
writeTranscript(cliBrain, CLI_ORPHAN, [
  step(0, "SYSTEM", "SYSTEM_MESSAGE", "2026-10-04T09:00:00Z", { content: "subagent brief" }),
  step(1, "MODEL", "PLANNER_RESPONSE", "2026-10-04T09:01:00Z", { content: "orphan reply" }),
]);

// Directory symlink inside brain must never be followed.
const linkedTarget = join(home, "outside-conv");
mkdirSync(join(linkedTarget, ".system_generated", "logs"), { recursive: true });
writeFileSync(
  join(linkedTarget, ".system_generated", "logs", "transcript.jsonl"),
  JSON.stringify(
    step(0, "USER_EXPLICIT", "USER_INPUT", "2026-10-04T10:00:00Z", { content: "symlinked" }),
  ) + "\n",
);
symlinkSync(linkedTarget, join(cliBrain, "symlinked-conv"));

// Extra store reachable via AGY_DATA_DIR.
const extraFile = writeTranscript(extraBrain, EXTRA_ID, [
  step(0, "USER_EXPLICIT", "USER_INPUT", "2026-10-05T10:00:00Z", { content: "custom root" }),
]);

// One Claude session so --harness filtering is verified across harnesses.
const claudeProj = join(env.CLAUDE_CONFIG_DIR!, "projects", "-src-otter");
mkdirSync(claudeProj, { recursive: true });
writeFileSync(
  join(claudeProj, "claude-1.jsonl"),
  JSON.stringify({
    type: "user",
    timestamp: "2026-10-03T07:00:00Z",
    message: { content: "claude session" },
  }) + "\n",
);

const cli = (extraEnv: NodeJS.ProcessEnv, ...args: string[]) =>
  runSync(process.execPath, [join(ROOT, "src", "main.mts"), "sessions", ...args], {
    env: extraEnv,
  });

function sessions(extraEnv: NodeJS.ProcessEnv, ...args: string[]) {
  const r = cli(extraEnv, ...args, "--json");
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).sessions;
}

test("discovery finds CLI, T3 and AGY_DATA_DIR stores, skips children and symlinks", () => {
  assert.equal(sessions(env, "--harness", "antigravity").length, 2);
  assert.equal(sessions(env).length, 3);
  assert.equal(sessions(env, "--harness", "claude").length, 1);
  assert.equal(sessions(env, "--harness", "codex").length, 0);
  assert.equal(sessions(env, "--harness", "antigravity", "--project", "otter").length, 1);
  assert.equal(sessions(env, "--match", "private instructions").length, 0);
  assert.equal(sessions(env, "--match", "symlinked").length, 0);
  assert.equal(sessions(env, "--match", "child").length, 0);
  assert.equal(sessions(env, "--match", "subagent brief").length, 0);

  const withDataDir = { ...env, AGY_DATA_DIR: extraData };
  assert.equal(sessions(withDataDir, "--harness", "antigravity").length, 3);
  assert.equal(cli(withDataDir, "--match", "custom root", "--paths").stdout.trim(), extraFile);
  assert.ok(antigravityRoots(withDataDir).includes(extraBrain));
  assert.ok(antigravityRoots({ ...env, AGY_DATA_DIR: extraBrain }).includes(extraBrain));
  assert.equal(sessions(env, "--dir", t3Acp, "--harness", "antigravity").length, 1);
  assert.notEqual(cli(env, "--harness", "unknown").status, 0);
});

test("normalization unwraps args, maps tools/skills/agents/errors and cleans T3 wrappers", () => {
  const [s] = sessions(
    env,
    "--harness",
    "antigravity",
    "--skill",
    "retro",
    "--count",
    "test=^Bash .*npm test",
    "--grep",
    "said=run checks now|ship it|All green",
  );
  assert.equal(s.id, "11223344");
  assert.equal(s.project, "/src/otter");
  assert.equal(s.prompts, 2, "delegated task notice is not counted as a user prompt");
  assert.equal(
    s.tools,
    7,
    "read_file also emits Skill, plus Bash, 2x Agent, SendMessage, edit_file",
  );
  assert.equal(s.messages, 1);
  assert.equal(s.errors, 2);
  assert.deepEqual(s.agents, { explorer: 1, review: 1 });
  assert.deepEqual(s.skills, { retro: 1 });
  assert.deepEqual(s.count, { test: 1 });
  assert.deepEqual(s.grep, { said: 3 });
  assert.equal(
    cli(env, "--harness", "antigravity", "--agent", "review", "--paths").stdout.trim(),
    topFile,
  );
  assert.equal(
    cli(env, "--harness", "antigravity", "--match", "cli question", "--paths").stdout.trim(),
    cliTopFile,
  );
});

test("cost prices Antigravity without subtracting cache_read_tokens and uses conversation uuid", () => {
  const { report } = price([topFile, cliTopFile], {
    "gemini-test": { input: 2, read: 0.2, output: 10 },
  });
  // input: 3000 + 1000 + 400 = 4400; read: 120000 + 30000 = 150000; output: 500 + 200 + 100 = 800
  assert.deepEqual(report.tokens, { input: 4400, read: 150000, write: 0, output: 800 });
  assert.equal(report.total_tokens, 155200);
  assert.equal(report.responses_without_ttl_split, 0);
  assert.equal(report.sessions[0]?.session, TOP_ID);
  assert.equal(report.sessions[1]?.session, CLI_TOP);
  assert.deepEqual(report.unpriced_tokens, { "gemini-other": 500 });
  // gemini-test cost: (4000*2 + 150000*0.2 + 700*10) / 1e6 = (8000 + 30000 + 7000) / 1e6 = 0.045 -> 0.04 (roundHalfEven)
  assert.equal(report.sessions[0]?.cost, 0.04);
});

test("antigravity-eval parses roles, builds args/markdown and translates stream-json events", () => {
  const agyMeta = new Map([
    ["description", '"Find files"'],
    ["subagent", "true"],
    ["mainAgent", "false"],
    ["model", '"gemini-neon"'],
    ["effort", "high"],
    ["commandExecutionPolicy", "auto"],
    ["tools", "[read_file, run_command]"],
  ]);
  assert.equal(isAntigravityFrontmatter(agyMeta), true);
  assert.equal(isAntigravityFrontmatter(new Map([["tools", "Read, Grep"]])), false);
  assert.equal(isAntigravityFrontmatter(new Map([["tools", "edit_file"]])), true);

  const role = agyRole(agyMeta, "\nSearch carefully.\n", "scout", "scout.md");
  assert.deepEqual(role, {
    harness: "antigravity",
    description: "Find files",
    prompt: "Search carefully.",
    tools: ["read_file", "run_command"],
    model: "gemini-neon",
    effort: "high",
    subagent: true,
    mainAgent: false,
    commandExecutionPolicy: "auto",
  });

  const md = agyAgentMarkdown("v1", role);
  assert.match(md, /^---\nname: v1\n/);
  assert.match(md, /\nmainAgent: true\n/);
  assert.match(md, /\ntools: \[read_file, run_command\]\n/);
  assert.ok(md.endsWith("---\n\nSearch carefully.\n"));

  const whereArgs = agyArgs("where", role, "v1", "/repo/root");
  assert.ok(whereArgs.includes("--sandbox"));
  assert.ok(whereArgs.includes("default"));
  assert.ok(whereArgs.includes("--add-dir"));
  assert.ok(whereArgs.includes("/repo/root"));
  assert.ok(whereArgs.includes("--model"));
  assert.ok(whereArgs.includes("gemini-neon"));
  assert.ok(whereArgs.includes("--effort"));
  assert.ok(whereArgs.includes("high"));

  const reviewArgs = agyArgs("review", role, "v1");
  assert.ok(reviewArgs.includes("accept-edits"));
  assert.ok(!reviewArgs.includes("--add-dir"));

  const judgeArgs = agyArgs("judge", "gemini-neon");
  assert.ok(judgeArgs.includes("--json-schema"));
  assert.equal(agyInput("hello"), '{"event":"user","message":{"content":"hello"}}\n');

  const events = agyEvents([
    {
      event: "step_update",
      step_update: { step_index: 1, state: "RUNNING", step_type: "tool", tool_name: "run_command" },
    },
    {
      event: "step_update",
      step_update: {
        step_index: 1,
        state: "DONE",
        step_type: "tool",
        tool_name: "run_command",
        tool_info: { name: "run_command", parameters: { CommandLine: "rg foo" } },
      },
    },
    {
      event: "step_update",
      step_update: {
        step_index: 2,
        state: "DONE",
        step_type: "tool",
        tool_name: "edit_file",
        tool_info: { name: "edit_file", parameters: { Path: "a.ts" } },
        usage: { input_tokens: 1000, cache_read_tokens: 50000 },
      },
    },
    {
      event: "step_update",
      step_update: {
        step_index: 3,
        state: "DONE",
        step_type: "subagent",
        subagent_info: { subagents: [{ type_name: "explorer" }] },
      },
    },
    {
      event: "result",
      result: { status: "SUCCESS", response: "## Pointers\na.ts:1", num_turns: 4 },
    },
  ]);
  assert.deepEqual(events[0]?.message?.content, [
    { type: "tool_use", name: "Bash", input: { command: "rg foo" } },
  ]);
  assert.deepEqual(events[1]?.message?.content, [
    { type: "tool_use", name: "Edit", input: { file_path: "a.ts" } },
  ]);
  assert.deepEqual(events[1]?.message?.usage, {
    input_tokens: 1000,
    cache_read_input_tokens: 50000,
  });
  assert.deepEqual(events[2]?.message?.content, [
    { type: "tool_use", name: "Agent", input: { subagent_type: "explorer" } },
  ]);
  assert.deepEqual(events[3], {
    type: "result",
    harness: "antigravity",
    subtype: "success",
    result: "## Pointers\na.ts:1",
    num_turns: 4,
  });

  assert.equal(
    agyJudgeMatch(JSON.stringify({ event: "result", result: { structured_output: { match: 2 } } })),
    2,
  );
  assert.equal(agyJudgeMatch(JSON.stringify({ event: "result", response: '{"match":1}' })), 1);
});
