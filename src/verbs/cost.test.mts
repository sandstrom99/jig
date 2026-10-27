// cost.test.mts: `jig cost` over transcripts built here and a rates file of made-up
// prices. The golden tests hold the text to what session-cost.py, the script this verb
// replaced, printed for the same fixtures; no test reads ~/.claude.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import { type CostReport, pick, price, run } from "./cost.mts";

const RATES = {
  "claude-opus-5-5": { input: 4, write_5m: 5, write_1h: 8, read: 0.2, output: 20 },
  "claude-sonnet-5-5": { input: 2.5, write_5m: 3.125, write_1h: 5, read: 0.25, output: 12.5 },
  "claude-haiku-5-5": { input: 0.8, write_5m: 1, write_1h: 1.6, read: 0.08, output: 4 },
};

const reply = (model: string, id: string | null, usage: object, uuid = "u-0"): object => ({
  type: "assistant",
  uuid,
  timestamp: "2026-10-20T08:00:05.000Z",
  message: { ...(id ? { id } : {}), model, role: "assistant", content: [], usage },
});
const split = (w5: number, w1: number): object => ({
  ephemeral_5m_input_tokens: w5,
  ephemeral_1h_input_tokens: w1,
});

const IDS = {
  x: "e5e5e5e5-0000-4000-8000-000000000005",
  y: "f6f6f6f6-0000-4000-8000-000000000006",
  z: "a7a7a7a7-0000-4000-8000-000000000007",
};

/** Three sessions in one project, one with a subagent; returns the project directory. */
function buildCost(root: string): string {
  const dir = join(root, "projects", "-home-u-code-alpha-repo");
  const write = (path: string, records: object[]): void => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, records.map((r) => JSON.stringify(r)).join("\n") + "\n");
  };
  write(join(dir, `${IDS.x}.jsonl`), [
    { type: "summary", summary: "no timestamp" },
    {
      type: "user",
      timestamp: "2026-10-20T08:00:00.000Z",
      message: { content: "the twice-weekly digest" },
    },
    reply("claude-opus-5-5", "m1", {
      input_tokens: 12345,
      output_tokens: 40000,
      cache_read_input_tokens: 2345678,
      cache_creation_input_tokens: 400000,
      cache_creation: split(150000, 250000),
    }),
    reply("claude-opus-5-5", "m1", {
      input_tokens: 12345,
      output_tokens: 45678,
      cache_read_input_tokens: 2345678,
      cache_creation_input_tokens: 400000,
      cache_creation: split(150000, 250000),
    }),
    reply("claude-sonnet-5-5", "m2", {
      input_tokens: 10,
      output_tokens: 70,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 1234567,
    }),
    reply("<synthetic>", "m3", { input_tokens: 999999, output_tokens: 999999 }),
    reply(
      "claude-mystery-1",
      null,
      { input_tokens: 100, output_tokens: 5, cache_creation: {} },
      "u-5",
    ),
  ]);
  write(join(dir, IDS.x, "subagents", "agent-1.jsonl"), [
    reply("claude-haiku-5-5", "m1", {
      input_tokens: 2000,
      output_tokens: 9100,
      cache_read_input_tokens: 700000,
      cache_creation: split(40400, 0),
    }),
  ]);
  write(join(dir, `${IDS.y}.jsonl`), [
    {
      type: "user",
      timestamp: "2026-10-19T07:00:00.000Z",
      message: { content: 'run "twice-weekly" now' },
    },
    reply("claude-opus-5-5", "n1", {
      input_tokens: 3,
      output_tokens: 33333,
      cache_read_input_tokens: 1500000,
      cache_creation: split(0, 77777),
    }),
  ]);
  write(join(dir, `${IDS.z}.jsonl`), [
    { type: "user", timestamp: "2026-10-18T07:00:00.000Z", message: { content: "something else" } },
    reply("claude-haiku-5-5", "k1", {
      input_tokens: 50,
      output_tokens: 60,
      cache_read_input_tokens: 70,
      cache_creation: split(80, 90),
    }),
  ]);
  return dir;
}

const TMP = mkdtempSync(join(tmpdir(), "cost-"));
const DIR = buildCost(TMP);
const R = join(TMP, "rates.json");
writeFileSync(R, JSON.stringify(RATES));
const X = join(DIR, `${IDS.x}.jsonl`);
const Y = join(DIR, `${IDS.y}.jsonl`);
const Z = join(DIR, `${IDS.z}.jsonl`);
after(() => rmSync(TMP, { recursive: true, force: true }));

/** What `run` printed on stdout and stderr, each as the text a pipe would hold. */
function capture(argv: string[]): { code: unknown; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(`${l}\n`);
  console.error = (l: string) => err.push(`${l}\n`);
  try {
    return { code: run(argv, { HOME: TMP }), out: out.join(""), err: err.join("") };
  } finally {
    [console.log, console.error] = [log, error];
  }
}

test("each response is priced by its model's rates and its cache writes by their TTL", () => {
  const { report } = price([Y], RATES);
  // 3 input at $4, 77777 one-hour writes at $8, 1.5M reads at $0.2, 33333 output at $20.
  const want = (3 * 4 + 77777 * 8 + 1500000 * 0.2 + 33333 * 20) / 1e6;
  assert.equal(report.sessions[0]!.cost, Math.round(want * 100) / 100);
  assert.deepEqual(report.tokens, { input: 3, write: 77777, read: 1500000, output: 33333 });
  assert.equal(report.responses_without_ttl_split, 0);
});

test("a response with no TTL split is priced as 1-hour writes, and counted", () => {
  const { report, dollars } = price([X], RATES);
  // m2 on sonnet recorded only cache_creation_input_tokens, the mystery model only an empty split.
  assert.equal(report.responses_without_ttl_split, 2);
  const sonnetWrite = 1234567 * 5;
  const opusWrite = 150000 * 5 + 250000 * 8;
  const haikuWrite = 40400 * 1;
  assert.ok(Math.abs(dollars.write - (sonnetWrite + opusWrite + haikuWrite) / 1e6) < 1e-9);
});

test("a model with no rate is counted by its tokens and never priced", () => {
  const { report } = price([X], RATES);
  assert.deepEqual(report.unpriced_tokens, { "claude-mystery-1": 105 });
  assert.deepEqual(report.sessions[0]!.responses, {
    "claude-opus-5-5": 1,
    "claude-sonnet-5-5": 1,
    "claude-mystery-1": 1,
    "claude-haiku-5-5": 1,
  });
});

test("sessions sort by start, and per_session is over their rounded costs", () => {
  const { report } = price([X, Y, Z], RATES);
  assert.deepEqual(
    report.sessions.map((s) => s.session.slice(0, 8)),
    ["a7a7a7a7", "f6f6f6f6", "e5e5e5e5"],
  );
  assert.deepEqual(report.per_session, { mean: 4.03, median: 1.59, min: 0, max: 10.49 });
});

test("--dir --match picks the transcripts whose head holds the text, escaped or not", () => {
  assert.deepEqual(pick([], { dir: DIR, match: "twice-weekly" }), [X, Y]);
  // Ten characters in, neither transcript has reached its first user turn.
  assert.throws(() => pick([], { dir: DIR, match: "twice-weekly", head: 10 }), /no transcripts/);
  assert.deepEqual(pick(["~/a.jsonl"], {}, { HOME: "/home/test" }), ["/home/test/a.jsonl"]);
});

// python3 session-cost.py --rates <fixture>/rates.json <fixture>/projects/-home-u-code-alpha-repo/{e5e5e5e5…,f6f6f6f6…,a7a7a7a7…}.jsonl
const GOLDEN_TEXT = `
2026-10-18  a7a7a7a7      0.0M tok  $    0.00  claude-haiku-5-5 1
2026-10-19  f6f6f6f6      1.6M tok  $    1.59  claude-opus-5-5 1
2026-10-20  e5e5e5e5      4.8M tok  $   10.49  claude-haiku-5-5 1, claude-mystery-1 1, claude-opus-5-5 1, claude-sonnet-5-5 1

3 sessions, 6.4M tokens, $12.08 at the given rates
tokens  input 0.0M  write 1.8M  read 4.5M  output 0.1M
dollars input $0.05  write $9.59  read $0.83  output $1.62
per session: mean $4.03, median $1.59, min $0.0, max $10.49
`.slice(1);
// The same command's stderr; jig writes each line through warn, which prefixes "! ".
const GOLDEN_ERR = `
NOT PRICED (no rate given): {'claude-mystery-1': 105}
2 responses had no cache TTL split; priced as 1-hour writes
`.slice(1);

test("the text is what session-cost.py printed for the same transcripts", () => {
  const { code, out, err } = capture(["--rates", R, X, Y, Z]);
  assert.equal(code, 0);
  assert.equal(out, GOLDEN_TEXT);
  assert.equal(err, GOLDEN_ERR.replace(/^/gm, "! ").replace(/! $/, ""));
});

// python3 session-cost.py --rates <fixture>/rates.json --dir <fixture>/projects/-home-u-code-alpha-repo --match twice-weekly
const GOLDEN_DIR = `
2026-10-19  f6f6f6f6      1.6M tok  $    1.59  claude-opus-5-5 1
2026-10-20  e5e5e5e5      4.8M tok  $   10.49  claude-haiku-5-5 1, claude-mystery-1 1, claude-opus-5-5 1, claude-sonnet-5-5 1

2 sessions, 6.4M tokens, $12.08 at the given rates
tokens  input 0.0M  write 1.8M  read 4.5M  output 0.1M
dollars input $0.05  write $9.59  read $0.83  output $1.62
per session: mean $6.04, median $6.04, min $1.59, max $10.49
`.slice(1);

test("--dir --match prints what session-cost.py printed", () => {
  assert.equal(capture(["--rates", R, "--dir", DIR, "--match", "twice-weekly"]).out, GOLDEN_DIR);
});

test("--json prints session-cost.py's keys and nothing on stderr", () => {
  const { out, err } = capture(["--rates", R, "--json", X, Y, Z]);
  const doc = JSON.parse(out) as CostReport;
  assert.deepEqual(Object.keys(doc), [
    "sessions",
    "tokens",
    "dollars",
    "total_tokens",
    "total_cost",
    "per_session",
    "unpriced_tokens",
    "responses_without_ttl_split",
  ]);
  assert.deepEqual(Object.keys(doc.sessions[0]!), [
    "session",
    "start",
    "tokens",
    "cost",
    "responses",
  ]);
  assert.equal(doc.total_cost, 12.08);
  assert.equal(err, "");
});

test("no rates is a usage error; --dir without --match, or nothing to price, is a failure", () => {
  assert.throws(() => run([X], { HOME: TMP }), UsageError);
  assert.throws(() => run(["--rates", R, "--head", "lots", X], { HOME: TMP }), UsageError);
  assert.throws(
    () => run(["--rates", R, "--dir", DIR], { HOME: TMP }),
    (e) => !(e instanceof UsageError) && (e as Error).message.startsWith("--dir needs --match"),
  );
  const empty = join(TMP, "empty");
  mkdirSync(empty);
  assert.throws(
    () => run(["--rates", R, "--dir", empty, "--match", "x"], { HOME: TMP }),
    (e) => !(e instanceof UsageError) && (e as Error).message === "no transcripts given or matched",
  );
});
