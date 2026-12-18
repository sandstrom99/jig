import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, after } from "node:test";
import { zstdCompressSync } from "node:zlib";
import { price } from "../verbs/cost.mts";
import { runSync } from "./proc.mts";
import { ROOT } from "./paths.mts";

const home = mkdtempSync(join(tmpdir(), "jig-harness-"));
after(() => rmSync(home, { recursive: true, force: true }));
const env = {
  ...process.env,
  HOME: home,
  CLAUDE_CONFIG_DIR: join(home, "claude"),
  CODEX_HOME: join(home, "codex"),
};
const day = join(env.CODEX_HOME, "sessions", "2026", "10", "03");
mkdirSync(day, { recursive: true });
const row = (type: string, payload: object) => ({
  timestamp: "2026-10-03T08:30:00Z",
  type,
  payload,
});
const event = (type: string, data: object) => row("event_msg", { type, ...data });
const response = (type: string, data: object) => row("response_item", { type, ...data });
const msg = (role: string, text: string) => response("message", { role, content: [{ text }] });
const turn = (type: string, text: string) =>
  event("item_completed", { item: { type, content: [{ text }] } });
const jsonl = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n{";
const meta = row("session_meta", { cwd: "/src/otter", id: "aabbccdd-eeff" });
const usage = {
  input_tokens: 100,
  cached_input_tokens: 70,
  output_tokens: 20,
  reasoning_output_tokens: 15,
};
const count = event("token_count", { info: { total_token_usage: usage, last_token_usage: usage } });
const ledger = row("token_usage_record", { response_id: "r", model: "gpt-test", usage });
const file = join(day, "rollout-2026-10-03T08-30-00-aabbccdd-eeff.jsonl");
writeFileSync(
  file,
  jsonl([
    meta,
    msg("developer", "private"),
    msg("user", "<environment_context>private"),
    msg("user", "run checks"),
    turn("UserMessage", "run checks"),
    event("user_message", { message: "run checks" }),
    msg("user", "<skill>\n<name>draw</name>\nprivate</skill>"),
    response("function_call", { name: "exec_command", arguments: '{"cmd":"npm test"}' }),
    event("item_completed", {
      item: {
        type: "CommandExecution",
        command: ["bash", "-lc", "npm test"],
        status: "failed",
        exit_code: 1,
        aggregated_output: "private",
      },
    }),
    response("function_call", { name: "spawn_agent", arguments: '{"agent_type":"reviewer"}' }),
    msg("assistant", "final"),
    turn("AgentMessage", "final"),
    count,
    ledger,
    ledger,
  ]),
);
const old = join(day, "rollout-legacy.jsonl.zst");
writeFileSync(
  old,
  zstdCompressSync(
    jsonl([
      row("session_meta", { cwd: "/src/bird", id: "older" }),
      row("turn_context", { model: "gpt-test" }),
      event("user_message", { message: "older run" }),
      response("function_call", { name: "shell_command", arguments: '{"command":"make"}' }),
      response("function_call_output", { output: "Exit code: 2" }),
      count,
      count,
    ]),
  ),
);
writeFileSync(
  join(day, "rollout-child.jsonl"),
  jsonl([
    row("session_meta", { cwd: "/src/otter", source: { subagent: {} } }),
    msg("user", "child task"),
  ]),
);
const project = join(env.CLAUDE_CONFIG_DIR, "projects", "-src-otter");
mkdirSync(project, { recursive: true });
writeFileSync(
  join(project, "other.jsonl"),
  jsonl([{ type: "user", timestamp: meta.timestamp, message: { content: "other" } }]),
);

const cli = (...args: string[]) =>
  runSync(process.execPath, [join(ROOT, "src", "main.mts"), "sessions", ...args], { env });
function sessions(...args: string[]) {
  const r = cli(...args, "--json");
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).sessions;
}

test("both harnesses by default, project filters and explicit roots, no child or injected prompts", () => {
  assert.equal(sessions().length, 3);
  assert.equal(sessions("--harness", "claude").length, 1);
  assert.equal(sessions("--harness", "codex").length, 2);
  assert.equal(sessions("--dir", day, "--project", "otter").length, 1);
  assert.equal(sessions("--match", "private").length, 0);
  assert.notEqual(cli("--harness", "unknown").status, 0);
  assert.equal(cli("--agent", "reviewer", "--paths").stdout.trim(), file);
});
test("mirrored messages, commands, calls and results count once", () => {
  const [s] = sessions(
    "--skill",
    "draw",
    "--count",
    "test=^Bash .*npm test",
    "--grep",
    "said=run checks|final",
  );
  assert.equal(s.id, "aabbccdd");
  assert.equal(s.prompts, 1);
  assert.equal(s.tools, 3);
  assert.equal(s.errors, 1);
  assert.deepEqual(s.agents, { reviewer: 1 });
  assert.deepEqual(s.count, { test: 1 });
  assert.deepEqual(s.grep, { said: 2 });
  const [legacy] = sessions("--match", "older run");
  assert.equal(legacy.errors, 1);
  assert.equal(legacy.tools, 1);
});
test("codex rates count cache hits and reasoning once across both record generations", () => {
  const { report } = price([file, old], { "gpt-test": { input: 1, read: 0.1, output: 2 } });
  assert.deepEqual(report.tokens, { input: 60, read: 140, write: 0, output: 40 });
  assert.equal(report.total_tokens, 240);
  assert.equal(report.responses_without_ttl_split, 0);
  assert.equal(report.sessions[0]?.session, "aabbccdd-eeff");
  assert.equal(price([file], {}).report.unpriced_tokens["gpt-test"], 120);
});
