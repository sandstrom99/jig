// transcripts.test.mts: each reader of Claude Code's transcripts, against records and
// directories built here, so no test reads ~/.claude.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  NOT_PROMPTS,
  SKILL_BODY,
  candidates,
  commandOf,
  expandHome,
  matchNeedles,
  notifications,
  parseTs,
  projectsDir,
  readText,
  resultText,
  textBlocks,
  transcripts,
  transcriptsIn,
  usageOf,
  userText,
} from "./transcripts.mts";

const TMP = mkdtempSync(join(tmpdir(), "transcripts-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

/** Writes `lines` as a file under TMP, making its directories, and returns its path. */
function file(rel: string, lines: (object | string)[]): string {
  const path = join(TMP, rel);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(
    path,
    lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n",
  );
  return path;
}

test("projectsDir and expandHome take HOME from the env handed in, without its trailing slash", () => {
  assert.equal(projectsDir({ HOME: "/home/test" }), "/home/test/.claude/projects");
  assert.equal(expandHome("~/x", { HOME: "/home/test/" }), "/home/test/x");
  assert.equal(expandHome("~", { HOME: "/home/test" }), "/home/test");
  assert.equal(expandHome("~other/x", { HOME: "/home/test" }), "~other/x");
  assert.equal(expandHome("/abs/~/x", { HOME: "/home/test" }), "/abs/~/x");
});

test("the harness's own openings are not prompts, the skill body among them", () => {
  assert.ok(NOT_PROMPTS.includes(SKILL_BODY));
  assert.ok(NOT_PROMPTS.includes("<task-notification>"));
});

test("matchNeedles spells text as typed, JSON-escaped in ASCII, and with / as \\/", () => {
  const spell = (t: string): string[] => matchNeedles(t).map((b) => b.toString("utf8"));
  assert.deepEqual(spell("plain"), ["plain"]);
  assert.deepEqual(spell('<a href="/x">é'), [
    '<a href="/x">é',
    '<a href=\\"/x\\">\\u00e9',
    '<a href=\\"\\/x\\">\\u00e9',
  ]);
});

test("candidates reads <dir>/*/*.jsonl sorted, filters projects, and guards agent needles", () => {
  const dir = join(TMP, "cand");
  const b = file("cand/-proj-b/2.jsonl", [{ type: "user", message: { content: "needle" } }]);
  const a = file("cand/-proj-a/1.jsonl", [{ type: "user", message: { content: 'say "needle"' } }]);
  file("cand/-proj-a/.hidden.jsonl", ["needle"]);
  file("cand/.hidden-proj/3.jsonl", ["needle"]);
  file("cand/-proj-a/4.txt", ["needle"]);
  const agent = file("cand/-proj-c/5.jsonl", [
    {
      type: "assistant",
      message: { content: [{ type: "tool_use", input: { subagent_type: "reviewer" } }] },
    },
  ]);
  file("cand/-proj-c/6.jsonl", ["ask the reviewer"]);

  const paths = (needles: Buffer[], agents: string[] = [], projects: string[] = []): string[] =>
    [
      ...candidates(
        [dir],
        projects,
        needles,
        agents.map((n) => Buffer.from(n)),
      ),
    ].map((c) => c.path);
  assert.deepEqual(paths(matchNeedles("needle")), [a, b]);
  assert.deepEqual(paths(matchNeedles("needle"), [], ["proj-b"]), [b]);
  assert.deepEqual(paths(matchNeedles('say "needle"')), [a], "found by its escaped spelling");
  assert.deepEqual(paths([], ["reviewer"]), [agent], "prose naming the agent is no spawn");
  const [c] = candidates([dir], ["proj-c"], [], [Buffer.from("reviewer")]);
  assert.equal(c?.project, "-proj-c");
  assert.ok(c?.raw.includes("subagent_type"));
  assert.deepEqual([...candidates([join(TMP, "absent")], [], matchNeedles("x"), [])], []);
});

test("candidates guards skill needles the same way, and transcripts hands over every file", () => {
  const dir = join(TMP, "skill");
  const called = file("skill/-proj-a/1.jsonl", [
    {
      type: "assistant",
      message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "retro" } }] },
    },
  ]);
  const prose = file("skill/-proj-a/2.jsonl", [{ type: "user", message: { content: "a retro" } }]);
  const other = file("skill/-proj-b/3.jsonl", [{ type: "user", message: { content: "hello" } }]);
  const skill = [Buffer.from("retro")];
  assert.deepEqual(
    [...candidates([dir], [], [], [], skill)].map((c) => c.path),
    [called],
    "prose naming the skill is no call",
  );
  assert.deepEqual(
    [...transcripts([dir], [])].map((c) => c.path),
    [called, prose, other],
  );
  assert.deepEqual(
    [...transcripts([dir], ["proj-b"])].map((c) => c.path),
    [other],
  );
  assert.deepEqual([...transcripts([join(TMP, "absent")], [])], []);
});

test("commandOf reads a slash command from a turn the harness opened with its tags", () => {
  assert.equal(
    commandOf("<command-name>/retro</command-name>\n<command-message>retro</command-message>"),
    "/retro",
  );
  assert.equal(
    commandOf(
      "<command-message>jig:start</command-message>\n<command-name>/jig:start</command-name>",
    ),
    "/jig:start",
  );
  assert.equal(commandOf("search for <command-name>/retro</command-name> in the logs"), null);
  assert.equal(commandOf("<command-message>no name follows</command-message>"), null);
  assert.equal(
    commandOf(
      "<command-message>retro</command-message>\n<command-name>retro</command-name>\n<skill-format>true</skill-format>",
    ),
    null,
    "no slash: the harness loaded it, nobody typed it",
  );
  assert.equal(commandOf("plain words"), null);
});

test("userText is a turn's typed text, and null for tool results or no text", () => {
  assert.equal(userText("hello"), "hello");
  assert.equal(
    userText([{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }]),
    "a\nb",
  );
  assert.equal(userText([{ type: "text", text: "a" }, { type: "tool_result" }]), null);
  assert.equal(userText([{ type: "image" }]), null);
  assert.equal(userText([{ type: "text", text: "" }]), "", "an empty text block is still text");
  assert.equal(userText(undefined), null);
});

test("textBlocks lists every text block, and a string content as one", () => {
  assert.deepEqual(textBlocks("s"), ["s"]);
  assert.deepEqual(
    textBlocks([{ type: "text", text: "a" }, { type: "tool_use" }, "loose", { type: "text" }]),
    ["a", ""],
  );
  assert.deepEqual(textBlocks(null), []);
});

test("resultText collapses whitespace and keeps the first 80 characters", () => {
  assert.equal(resultText({ content: "  a\n\tb\u0085c  " }), "a b c");
  assert.equal(
    resultText({ content: [{ type: "text", text: "x  y" }, { text: "z" }, "loose"] }),
    "x y z",
  );
  assert.equal(resultText({ content: "é".repeat(100) }), "é".repeat(80));
  assert.equal(resultText({}), "");
});

test("notifications reads each span's task, tool and tokens, and skips spans without both", () => {
  const span = (inner: string): string => `<task-notification>${inner}</task-notification>`;
  const line =
    "noise " +
    span(
      "<task-id>t1</task-id><tool-use-id>u1</tool-use-id><subagent_tokens>1_200</subagent_tokens>",
    ) +
    span("<task-id>t2</task-id><subagent_tokens> 30 </subagent_tokens>") +
    span("<task-id>t3</task-id>") +
    "<task-id>t4</task-id><subagent_tokens>9</subagent_tokens></task-notification>";
  assert.deepEqual(notifications(line), [
    { task: "t1", tool: "u1", tokens: 1200 },
    { task: "t2", tool: null, tokens: 30 },
  ]);
  // Tags a session quoted, not a count the harness wrote: one such line must not end the run.
  assert.deepEqual(
    notifications(span("<task-id>t</task-id><subagent_tokens>${tokens}</subagent_tokens>")),
    [],
  );
});

test("parseTs reads what Python's fromisoformat reads, and null for what it refuses", () => {
  const iso = (s: string): string | undefined => parseTs(s)?.toISOString();
  assert.equal(iso("2026-10-20T08:00:00.123Z"), "2026-10-20T08:00:00.123Z");
  assert.equal(iso("2026-10-20 10:00:00+02:00"), "2026-10-20T08:00:00.000Z");
  assert.equal(iso("2026-10-20T08:00:00.123456789Z"), "2026-10-20T08:00:00.123Z");
  assert.equal(iso("20261020T0800Z"), "2026-10-20T08:00:00.000Z");
  assert.equal(iso("2026-10-20"), "2026-10-20T00:00:00.000Z");
  for (const bad of [
    "",
    "yesterday",
    "2026-13-01T00:00:00Z",
    "2026-02-29T00:00:00Z",
    "2026-10-20T24:00:00Z",
    "2026-10-20T08:00:60Z",
  ])
    assert.equal(parseTs(bad), null, bad);
  assert.equal(iso("2024-02-29T00:00:00Z"), "2024-02-29T00:00:00.000Z");
});

test("usageOf keeps one usage per response, counts subagents, and skips synthetic ones", () => {
  const reply = (model: string, id: string | null, output: number, uuid = "u"): object => ({
    type: "assistant",
    uuid,
    message: { ...(id ? { id } : {}), model, usage: { output_tokens: output } },
  });
  const path = file("usage/s1.jsonl", [
    { type: "summary" },
    { type: "user", timestamp: "2026-10-20T08:00:00.000Z" },
    reply("opus", "m1", 1),
    reply("opus", "m1", 2),
    reply("<synthetic>", "m2", 99),
    "{broken",
    reply("haiku", null, 3, "u7"),
    { type: "assistant", message: { id: "m3", model: "opus" } },
  ]);
  file("usage/s1/subagents/agent-a.jsonl", [
    { type: "user", timestamp: "2026-10-19T00:00:00.000Z" },
    reply("sonnet", "m1", 4),
  ]);
  const { start, responses } = usageOf(path);
  assert.equal(start, "2026-10-20T08:00:00.000Z", "from the session's own file");
  assert.deepEqual(responses, [
    { model: "opus", usage: { output_tokens: 2 } },
    { model: "haiku", usage: { output_tokens: 3 } },
    { model: "sonnet", usage: { output_tokens: 4 } },
  ]);
});

test("transcriptsIn lists a directory's *.jsonl sorted, hidden ones left out, spelled as glob spells them", () => {
  const b = file("listing/b.jsonl", ["{}"]);
  const a = file("listing/a.jsonl", ["{}"]);
  file("listing/.c.jsonl", ["{}"]);
  file("listing/d.txt", ["{}"]);
  assert.deepEqual(transcriptsIn(join(TMP, "listing")), [a, b]);
  assert.deepEqual(transcriptsIn(join(TMP, "listing") + "//"), [a, b]);
  assert.deepEqual(transcriptsIn(join(TMP, "absent")), []);
});

test("readText reads as Python's text mode: \\r\\n and \\r as \\n, and read(n) counts characters", () => {
  const path = join(TMP, "text.txt");
  writeFileSync(path, "é\r\nb\rc\n");
  assert.equal(readText(path), "é\nb\nc\n");
  assert.equal(readText(path, 3), "é\nb");
  assert.equal(readText(path, 0), "");
  assert.equal(readText(path, 100), "é\nb\nc\n");
});
