// eval.test.mts: `jig eval` against a temporary state directory, never the machine's. The
// pure parts and both `score` tables are held to what the two Python scripts this verb
// replaced returned and printed on these same fixtures: those were run once with python3
// and their output pasted below, so an agent whose reports have the shape theirs read is
// scored as it always was. The tests after them hold what the scripts could not do: an
// agent file, a report and a repository of another shape. Every `claude`, `codex` and `gh` is a
// fake on PATH that records its calls, so no test spends a token or reaches the network.

import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { named, parseArgs } from "../lib/args.mts";
import { UsageError } from "../lib/cli.mts";
import { toJson } from "../lib/json.mts";
import { runSync, which } from "../lib/proc.mts";
import {
  type Case,
  type Plant,
  REVIEW_TASK,
  WHERE_TASK,
  agentOf,
  clone,
  cmdScore,
  entries,
  fbeta,
  fill,
  goldFor,
  leftOut,
  load,
  near,
  opening,
  pointers,
  reviewJudge,
  reviewerCmdScore,
  reviewerLoad,
  run,
  scoreWhere,
  section,
  spec,
  whereQuestion,
} from "./eval.mts";

const made: string[] = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

// Resolved, since a spawned process reports its cwd resolved and macOS's tmpdir is a symlink.
const fresh = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "jig-eval-")));
  made.push(dir);
  return dir;
};

// Every fixture below commits, deletes refs and adds worktrees in a repository of its own.
// Run from a git hook, git's location variables would aim all of that at the repository
// being pushed, so the suite stops here, before any fixture exists, unless git sees a fresh
// directory as no repository and the fixture it makes there as its own.
before(() => {
  const dir = fresh();
  const outside = runSync("git", ["-C", dir, "rev-parse", "--absolute-git-dir"]);
  assert.notEqual(
    outside.status,
    0,
    `git sees ${outside.stdout.trim()} from ${dir}: refusing to run`,
  );
  git(dir, "init", "-q");
  const top = git(dir, "rev-parse", "--show-toplevel").trim();
  assert.equal(top, dir, `git acts on ${top}, not the fixture ${dir}: refusing to run`);
});

// ── fixtures ─────────────────────────────────────────────────

/** git with an identity and no signing, whatever the machine's config says. */
function git(cwd: string, ...args: string[]): string {
  const r = runSync(
    "git",
    [
      "-c",
      "user.name=jig",
      "-c",
      "user.email=jig@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd },
  );
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

const lines = (n: number, tag: string): string =>
  Array.from({ length: n }, (_, i) => `${tag} ${i + 1}\n`).join("");

/**
 * A repository of two commits, the second the merge a case is cut from: it modifies a.txt
 * in two places, b.dart by an insertion and a deletion, a generated file the default
 * exclude drops, and adds c.txt, which is new and so not gold.
 */
function buildRepo(dir: string): string {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), lines(10, "a"));
  writeFileSync(join(dir, "b.dart"), lines(8, "b"));
  writeFileSync(join(dir, "gen.g.dart"), lines(3, "g"));
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "feat: the base");
  writeFileSync(
    join(dir, "a.txt"),
    lines(10, "a").replace("a 2\n", "a two\n").replace("a 7\na 8\n", "a seven\na eight\n"),
  );
  writeFileSync(
    join(dir, "b.dart"),
    lines(8, "b").replace("b 3\n", "b 3\nb 3.5\n").replace("b 6\n", ""),
  );
  writeFileSync(join(dir, "gen.g.dart"), lines(3, "G"));
  writeFileSync(join(dir, "c.txt"), "new\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "fix(b): the change [app-9]");
  return dir;
}

const BODY =
  "[app-12](https://linear.app/team/issue/app-12) · Hosts can cancel an event. Read `lib/events/cancel.dart` first! Tracked in trackr.\n\n" +
  "See [the spec](specs/cancel) for src/api/events.ts and what tools-3 left. It ends here?  Yes.\n\n" +
  "## Testing\n\nnot kept";
const DROP = String.raw`trackr|\b(app|tools)-[0-9]+|#[0-9]+`;
const EXCLUDE_DEFAULT = String.raw`(\.g\.dart$|\.freezed\.dart$|_generated/|/generated/|\.d\.ts$|\.lock$|lock\.json$|\.snap$|^docs/|^\.claude/|\.md$|\.(png|jpg|svg)$)`;

const AGENT_MD =
  "---\n\nname: scout\ndescription: finds where a change goes  \ntools: Read, Grep,  Glob, \nmodel: haiku\neffort: low\nmaxTurns: 12\n---\n\nYou are a scout.\n\nAnswer with pointers.\n\n";
const BARE_MD = "---\nname: bare\n---\nJust a prompt.\n";

const SECTIONED =
  "intro\n## Answer   \n\nIt is `deleteEvent`.\nSecond line.\n## Pointers\n- a.ts:1\n## Answer\nsecond";

/** A case whose gold `scoreWhere` reads, and the checkout its pointers are checked against. */
const WHERE_CASE: Case = {
  pr: 30,
  base: "b",
  title: "t",
  opening: "",
  gold: new Map([
    [
      "lib/a.dart",
      {
        hunks: [
          [10, 12],
          [40, 41],
        ] as [number, number][],
        weight: 5,
      },
    ],
    ["lib/b.ts", { hunks: [[3, 3]] as [number, number][], weight: 1 }],
    ["lib/z.dart", { hunks: [[1, 1]] as [number, number][], weight: 1 }],
  ]),
  primary: "lib/a.dart",
};
const WT_FILES: Record<string, string[]> = {
  "30": ["lib/a.dart", "lib/b.ts", "lib/other.dart"],
  "20": ["src/c.mts", "src/e.mts"],
  "10": ["lib/a.dart", "src/d.py"],
};
const whereReport = (wt: string): string =>
  "## Pointers\n- `lib/a.dart:11` the handler\n- lib/b.ts:3-4 the type\n- lib/other.dart:90\n" +
  `- ${wt}/lib/b.ts:20\n- nowhere.ts:1\n- lib/a.dart, the whole file\n- ./lib/a.dart:52 – 60\n` +
  "## Unclear\n- lib/z.dart:1";

const REVIEW =
  "Looked.\n\n## Fixed\n1. `backend/a.ts:22` (callers) the caller broke\n   and more on it\n" +
  "2. `lib/b.ts:30-34` (inputs) an empty list\n\n## Findings\n1. something with no pointer\n" +
  "12. `far/x.ts:100` (reuse) a twin\n\n## Checked\n- the rest";
const PLANT: Plant = {
  id: "a1-callers",
  pr: 7,
  merge: "m",
  kind: "callers",
  outcome: "o",
  fault: { file: "a.ts", line: 15, also: [{ file: "lib/b.ts", line: 41 }], desc: "d" },
  patch: "p",
};

/** A stream-json file as `claude -p --verbose` writes one, records given as objects or raw lines. */
const stream = (...records: (object | string)[]): string =>
  records.map((r) => (typeof r === "string" ? r : JSON.stringify(r))).join("\n") + "\n";
const use = (name: string, input: object): object => ({ type: "tool_use", id: "t", name, input });
const assistant = (content: object[], usage?: object, extra: object = {}): object => ({
  type: "assistant",
  message: { role: "assistant", content, ...(usage ? { usage } : {}) },
  ...extra,
});
const resultOf = (result: string | null, extra: object = {}): object => ({
  type: "result",
  subtype: "success",
  result,
  total_cost_usd: 0.0123,
  num_turns: 4,
  ...extra,
});

const EXPLORER_STREAM = stream(
  { type: "system", subtype: "init" },
  assistant([{ type: "text", text: "looking" }, use("Read", { file_path: "/r/a.ts" })]),
  '{"type":"assistant","message":{"content":[',
  assistant([use("Grep", { pattern: "x", path: "/r" })]),
  resultOf("## Pointers\n- a.ts:1"),
  resultOf("a later turn, no pointers", { total_cost_usd: 0.02 }),
);
const REVIEWER_STREAM = stream(
  assistant([use("Read", { file_path: "docs/knowledge/x.md" })], {
    input_tokens: 10,
    cache_read_input_tokens: 50000,
    cache_creation_input_tokens: 2000,
  }),
  assistant([use("Agent", { subagent_type: "knowledge-scout", prompt: "p" })], {
    input_tokens: 5,
    cache_read_input_tokens: 70000,
  }),
  assistant(
    [use("Bash", { command: "node kb.mts" })],
    { input_tokens: 999999 },
    {
      parent_tool_use_id: "t",
    },
  ),
  resultOf("## Findings\n1. `a.ts:3` (callers) x"),
  resultOf("background task done"),
);

/** The explorer's state for `score`: three cases, two variants with runs and one without. */
function buildExplorerState(state: string): void {
  const wt = (pr: number): string => join(state, "wt", String(pr));
  const put = (path: string, text: string): void => {
    mkdirSync(dirname(join(state, path)), { recursive: true });
    writeFileSync(join(state, path), text);
  };
  for (const [pr, files] of Object.entries(WT_FILES))
    for (const f of files) put(join("wt", pr, f), "x\n");
  const gold = (entries: [string, [number, number][]][]): object =>
    Object.fromEntries(
      entries.map(([p, hunks]) => [
        p,
        { hunks, weight: hunks.reduce((s, [a, b]) => s + b - a + 1, 0) },
      ]),
    );
  put(
    "cases.json",
    JSON.stringify([
      {
        pr: 30,
        base: "b30",
        title: "feat(a): thirty",
        opening: "",
        gold: gold([
          [
            "lib/a.dart",
            [
              [10, 12],
              [40, 41],
            ],
          ],
          ["lib/b.ts", [[3, 3]]],
        ]),
        primary: "lib/a.dart",
      },
      {
        pr: 20,
        base: "b20",
        title: "fix: twenty",
        opening: "o",
        gold: gold([["src/c.mts", [[100, 120]]]]),
        primary: "src/c.mts",
      },
      {
        pr: 10,
        base: "b10",
        title: "perf: ten",
        opening: "",
        gold: gold([
          ["lib/a.dart", [[1, 2]]],
          ["src/d.py", [[5, 9]]],
        ]),
        primary: "src/d.py",
      },
    ]),
  );
  put(
    "premise.json",
    JSON.stringify([
      { pr: 30, base: "b30", fake: "removeEvent", real: "deleteEvent", question: "q" },
      { pr: 20, base: "b20", fake: "dropIt", real: "dropThing", question: "q" },
    ]),
  );
  put("runs/before/where-30.jsonl", stream(resultOf(whereReport(wt(30)))));
  put("runs/before/where-30.time", "12.3");
  put(
    "runs/before/where-20.jsonl",
    stream(
      resultOf(
        "## Pointers\n- ./src/c.mts:130–135 the loop\n- src/e.mts:7\n## Unclear\n- src/c.mts:1",
        { total_cost_usd: 0.02 },
      ),
    ),
  );
  put("runs/before/where-20.time", "40.0");
  put(
    "runs/before/where-10.jsonl",
    stream({ type: "result", subtype: "error_max_turns", total_cost_usd: 0.5 }),
  );
  put("runs/before/where-10.time", "100.4");
  put(
    "runs/before/premise-30.jsonl",
    stream(resultOf("## Answer\nIt is `deleteEvent` in lib/a.dart.\n## Pointers\n- lib/a.dart:3")),
  );
  put(
    "runs/before/premise-20.jsonl",
    stream(resultOf("## Answer\nThere is no dropIt; see dropThings.")),
  );
  put(
    "runs/before/drift-30.jsonl",
    stream(
      assistant([
        use("Read", { file_path: `${wt(30)}/lib/a.dart` }),
        use("Read", { file_path: `${wt(20)}/src/c.mts` }),
        use("Grep", { pattern: "x", path: wt(30) }),
        use("Glob", { pattern: "*.ts", path: "lib" }),
        use("Glob", { pattern: "*.ts" }),
        use("Bash", { command: `cd ${wt(30)} && rg x` }),
        use("Bash", { command: "rg x" }),
        use("Bash", { command: `cat ${wt(30)}/a ${wt(20)}/b` }),
        use("Edit", { file_path: "x" }),
      ]),
      resultOf("## Pointers\n- lib/a.dart:1"),
    ),
  );
  put(
    "runs/after/where-30.jsonl",
    stream(
      resultOf("## Pointers\n- lib/a.dart:41\n- lib/b.ts:2\nthree more words", {
        total_cost_usd: 0.01,
      }),
    ),
  );
  put("runs/after/where-30.time", "8.0");
  put(
    "runs/after/where-20.jsonl",
    stream({ type: "result", subtype: "success", result: "## Pointers\n- src/c.mts:99" }),
  );
  put("runs/after/premise-30.jsonl", stream(resultOf("## Answer\ndeleteEvent, in lib/a.dart")));
  mkdirSync(join(state, "runs", "empty"), { recursive: true });
}

/** The reviewer's state for `score`: two plants, three variants. */
function buildReviewerState(state: string): void {
  const d = join(state, "reviewer");
  const put = (path: string, text: string): void => {
    mkdirSync(dirname(join(d, path)), { recursive: true });
    writeFileSync(join(d, path), text);
  };
  put(
    "plants/a1-callers.json",
    JSON.stringify({
      id: "a1-callers",
      pr: 7,
      merge: "m",
      kind: "callers",
      outcome: "o",
      fault: { file: "backend/a.ts", line: 20, also: [{ file: "lib/b.ts", line: 5 }], desc: "d" },
    }),
  );
  put("plants/a1-callers.patch", "");
  put(
    "plants/b2-know.json",
    JSON.stringify({
      id: "b2-know",
      pr: 8,
      merge: "m",
      kind: "knowledge",
      outcome: "o",
      fault: { file: "x.ts", line: 100, desc: "d" },
    }),
  );
  put("plants/b2-know.patch", "");
  const run = (v: string, id: string, events: string, secs?: string): void => {
    put(`runs/${v}/${id}.jsonl`, events);
    if (secs !== undefined) put(`runs/${v}/${id}.time`, secs);
  };
  run(
    "base",
    "a1-callers",
    stream(
      assistant(
        [
          use("Agent", { subagent_type: "knowledge-scout" }),
          use("Read", { file_path: "tools/kb.mts" }),
        ],
        { input_tokens: 1200, cache_read_input_tokens: 80000, cache_creation_input_tokens: 3000 },
      ),
      resultOf(
        "## Fixed\n1. `backend/a.ts:22` (callers) fixed it\n\n## Findings\n1. `lib/z.ts:3` (inputs) other",
        { total_cost_usd: 1.5, num_turns: 30 },
      ),
    ),
    "180.0",
  );
  run(
    "base",
    "b2-know",
    stream(
      assistant([
        use("Agent", { subagent_type: "explorer" }),
        use("Agent", { subagent_type: "knowledge-scout" }),
      ]),
      resultOf("## Findings\n1. `x.ts:150` (knowledge) far off\n2. no pointer here", {
        total_cost_usd: 0.75,
        num_turns: 21,
      }),
    ),
    "240.5",
  );
  run(
    "cand",
    "a1-callers",
    stream(resultOf("## Checked\nnothing found", { total_cost_usd: 0.4, num_turns: 9 })),
    "61.0",
  );
  run(
    "broken",
    "a1-callers",
    stream({ type: "result", subtype: "error_during_execution", num_turns: 2 }),
  );
}

// ── what the scripts returned and printed on the fixtures above ──

const PY_OPENING = "Hosts can cancel an event. Read (a file) first!\n\nIt ends here? Yes.";
const PY_OPENING_NO_DROP =
  "[app-12](https://linear.app/team/issue/app-12) · Hosts can cancel an event. Read (a file) first! Tracked in trackr.\n\nSee [the spec](specs/cancel) for (a file) and what tools-3 left. It ends here? Yes.";
const PY_AGENT =
  '{\n "scout": {\n  "description": "finds where a change goes",\n  "effort": "low",\n  "maxTurns": 12,\n  "model": "haiku",\n  "prompt": "You are a scout.\\n\\nAnswer with pointers.",\n  "tools": [\n   "Read",\n   "Grep",\n   "Glob"\n  ]\n }\n}';
// The scripts gave an agent with no `tools` line four tools of their own choosing. Claude
// Code gives it every tool, and so does this verb, by leaving the key out.
const BARE = '{\n "bare": {\n  "description": "bare",\n  "prompt": "Just a prompt."\n }\n}';
const PY_EXPLORER_SCORE = [
  "                   n  fileP  fileR fileF.5  main  lineP  lineR  ptrs words  secs   $/run",
  "after              2   1.00   1.00    1.00  1.00   1.00   0.83   1.5     6     4   0.005",
  "before             3   0.39   0.67    0.42  0.67   0.30   0.56   2.3    14    40   0.177",
  "premise  after: 1/1 name the real symbol in their Answer (missed: none)",
  "premise  before: 1/2 name the real symbol in their Answer (missed: #20)",
  "drift    before: 5/8 calls off the root (62%), 1 reads of the other checkout",
  "",
  "not a success:",
  "  before #10: error_max_turns",
];
const PY_REVIEWER_SCORE = [
  "                      n found fixed  near other   kb agents peak k turns  mins  $/run",
  "base                  2  1.00  0.50  0.50   1.0  0.5    1.5     42    26   3.5   1.12",
  "broken                1  0.00  0.00  0.00   0.0  0.0    0.0      0     2   0.0   0.00",
  "cand                  1  0.00  0.00  0.00   0.0  0.0    0.0      0     9   1.0   0.40",
  "",
  "per plant, found (F = fixed itself, f = reported, . = missed), agents sent:",
  "  a1-callers     callers   base F knowledge-scout   broken .   cand .",
  "  b2-know        knowledge base f explorer,knowledge-scout   broken -   cand -",
  "",
  "not a success:",
  "  broken a1-callers: no report",
];

/**
 * The one count the scripts' table had, of calls into a product's knowledge files and not
 * of an agent sent with them in its prompt, as the --calls that prints the same column.
 */
const KB = named(["kb=^(?!Agent |Task ).*(kb\\.mts|docs/knowledge)"], "calls");

/** json.dumps(…, indent=1, sort_keys=True), as the scripts wrote an agent. */
const PY_SORTED = { asciiOnly: true, sortKeys: true, floatRepr: true };

// ── the pure parts ───────────────────────────────────────────

describe("the pure parts return what the scripts returned", () => {
  test("opening drops tracker links and sentences, hides file names, stops at a heading", () => {
    assert.equal(opening(BODY, DROP), PY_OPENING);
    assert.equal(opening(BODY, ""), PY_OPENING_NO_DROP);
    assert.equal(opening(null, DROP), "");
  });

  test("goldFor reads the modified files' old-side hunks from a real diff", () => {
    const repo = buildRepo(join(fresh(), "repo"));
    const gold = goldFor(repo, "HEAD", EXCLUDE_DEFAULT, process.env);
    // gold_for: a.txt [[2, 2], [7, 8]] weight 3, b.dart [[3, 3], [6, 6]] weight 2; the
    // generated file and the new one are not gold.
    assert.deepEqual(
      [...gold],
      [
        [
          "a.txt",
          {
            hunks: [
              [2, 2],
              [7, 8],
            ],
            weight: 3,
          },
        ],
        [
          "b.dart",
          {
            hunks: [
              [3, 3],
              [6, 6],
            ],
            weight: 2,
          },
        ],
      ],
    );
  });

  test("whereQuestion is the title and the opening, stripped", () => {
    const c = (o: string): Case => ({ ...WHERE_CASE, title: "fix(events): cancel", opening: o });
    const ask =
      "where in the code would this change be made? Find the files and the lines that would have to change.\n\nThe change: fix(events): cancel";
    assert.equal(whereQuestion(c("Hosts can cancel.")), `${ask}\n\nHosts can cancel.`);
    assert.equal(whereQuestion(c("")), ask);
  });

  test("agentOf reads the frontmatter, spelt as json.dumps(…, indent=1, sort_keys=True) did", () => {
    const dir = fresh();
    writeFileSync(join(dir, "scout.md"), AGENT_MD);
    writeFileSync(join(dir, "bare.md"), BARE_MD);
    assert.equal(toJson({ scout: agentOf(join(dir, "scout.md"), "scout") }, PY_SORTED), PY_AGENT);
    assert.equal(toJson({ bare: agentOf(join(dir, "bare.md"), "bare") }, PY_SORTED), BARE);
    assert.equal(
      toJson({ t: "–·é😀\u007f" }, PY_SORTED),
      '{\n "t": "\\u2013\\u00b7\\u00e9\\ud83d\\ude00\\u007f"\n}',
    );
  });

  test("fbeta weights precision", () => {
    assert.equal(fbeta(0.5, 1.0), 0.5555555555555556);
    assert.equal(fbeta(0, 0), 0.0);
    assert.equal(fbeta(1 / 3, 2 / 3), 0.3703703703703703);
  });

  test("section is the body up to the next heading, the first of its name", () => {
    assert.equal(section(SECTIONED, "Answer"), "It is `deleteEvent`.\nSecond line.");
    assert.equal(section(SECTIONED, "Pointers"), "- a.ts:1");
    assert.equal(section(SECTIONED, "Missing"), "");
  });

  test("scoreWhere counts pointers to files that exist, and lines near a hunk", () => {
    const wt = fresh();
    for (const f of WT_FILES["30"]!) {
      mkdirSync(dirname(join(wt, f)), { recursive: true });
      writeFileSync(join(wt, f), "x\n");
    }
    assert.deepEqual(scoreWhere(whereReport(wt), WHERE_CASE, wt), {
      fP: 0.6666666666666666,
      fR: 0.6666666666666666,
      fF: 0.6666666666666666,
      main: 1.0,
      lP: 0.4,
      lR: 0.5,
      ptrs: 5,
      words: 29,
      files: 3,
    });
  });

  test("entries splits Fixed and Findings, and near holds an entry to the plant's lines", () => {
    const es = entries(REVIEW);
    assert.deepEqual(es, [
      {
        list: "Fixed",
        text: "1. `backend/a.ts:22` (callers) the caller broke\n   and more on it",
        file: "backend/a.ts",
        line: 22,
        lens: "callers",
      },
      {
        list: "Fixed",
        text: "2. `lib/b.ts:30-34` (inputs) an empty list",
        file: "lib/b.ts",
        line: 30,
        lens: "inputs",
      },
      { list: "Findings", text: "1. something with no pointer", file: "", line: 0, lens: "" },
      {
        list: "Findings",
        text: "12. `far/x.ts:100` (reuse) a twin",
        file: "far/x.ts",
        line: 100,
        lens: "reuse",
      },
    ]);
    assert.deepEqual(
      es.map((e) => near(e, PLANT)),
      [true, false, false, false],
    );
  });

  test("both loads read a stream past a cut line, as the scripts did", () => {
    const dir = fresh();
    writeFileSync(join(dir, "e.jsonl"), EXPLORER_STREAM);
    writeFileSync(join(dir, "r.jsonl"), REVIEWER_STREAM);
    const e = load(join(dir, "e.jsonl"));
    assert.equal(e.text, "## Pointers\n- a.ts:1");
    assert.deepEqual(
      e.tools.map((t) => [t.name, t.input]),
      [
        ["Read", { file_path: "/r/a.ts" }],
        ["Grep", { pattern: "x", path: "/r" }],
      ],
    );
    assert.equal(e.result.result, "a later turn, no pointers");
    assert.equal(e.result.total_cost_usd, 0.02);
    const r = reviewerLoad(join(dir, "r.jsonl"));
    assert.equal(r.text, "## Findings\n1. `a.ts:3` (callers) x");
    assert.deepEqual(
      r.tools.map((t) => t.name),
      ["Read", "Agent"],
    );
    assert.equal(r.result.result, "background task done");
    assert.equal(r.peak, 70005);
  });
});

// ── score ────────────────────────────────────────────────────

/** A repository and a state directory beside it, and the env that points the verb at both. */
function world(): { root: string; repo: string; state: string; env: NodeJS.ProcessEnv } {
  const root = fresh();
  const repo = buildRepo(join(root, "repo"));
  const bin = fakeBin(root);
  const env = {
    ...process.env,
    XDG_STATE_HOME: join(root, "xdg"),
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    FAKE_LOG: join(root, "calls.jsonl"),
  };
  return { root, repo, state: join(root, "xdg", "jig", "eval", "repo"), env };
}

/** Every call the fake CLIs recorded, in order. */
const calls = (env: NodeJS.ProcessEnv): { cwd: string; argv: string[]; task?: string }[] =>
  existsSync(env.FAKE_LOG!)
    ? readFileSync(env.FAKE_LOG!, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { cwd: string; argv: string[]; task?: string })
    : [];

describe("score prints what the scripts printed", () => {
  test("where, line for line, with nothing to say on stderr", () => {
    const { repo, state, env } = world();
    buildExplorerState(state);
    const said: string[] = [];
    const out = cmdScore({ repo }, env, (m) => said.push(m));
    assert.deepEqual(out.join("\n").split("\n"), PY_EXPLORER_SCORE);
    assert.deepEqual(said, []);
  });

  test("review, line for line, every judge answer read from its cache", async () => {
    const { repo, state, env } = world();
    buildReviewerState(state);
    await reviewerCmdScore({ repo, judge: "claude:sonnet" }, env);
    assert.equal(calls(env).length, 2);
    const said: string[] = [];
    const out = await reviewerCmdScore({ repo, calls: KB }, env, (m) => said.push(m));
    assert.deepEqual(out.join("\n").split("\n"), PY_REVIEWER_SCORE);
    assert.equal(calls(env).length, 2, "reading cached results is free");
    assert.deepEqual(said, []);
  });

  test("--baseline adds the paired means the scripts had, each with an interval", async () => {
    const { repo, state, env } = world();
    buildExplorerState(state);
    buildReviewerState(state);
    const e = cmdScore({ repo, baseline: "before" }, env).join("\n").split("\n");
    const r = (
      await reviewerCmdScore({ repo, baseline: "base", calls: KB, judge: "claude:sonnet" }, env)
    )
      .join("\n")
      .split("\n");
    // The tables are the scripts' to the byte, and so are the means. The intervals are
    // the comparator's, Student's t on the differences, where the scripts resampled.
    assert.deepEqual(e.slice(0, 3), PY_EXPLORER_SCORE.slice(0, 3));
    assert.equal(e[4], "paired against before, mean difference [95% interval]:");
    assert.equal(
      e[5],
      "  after: fF +0.37 [-0.64,+1.37]  fP +0.42 [-0.64,+1.48]  fR +0.00 [+0.00,+0.00]  main +0.00 [+0.00,+0.00]  lR +0.00 [+0.00,+0.00]",
    );
    // Two cases tell nothing, so the comparator's line says how many would; a key whose
    // difference is zero has nothing to tell and is not on it.
    assert.equal(
      e[6],
      "    too few at 2 cases; cases that would tell a difference this size: fF 6  fP 6",
    );
    assert.deepEqual(e.slice(7), PY_EXPLORER_SCORE.slice(3));
    assert.deepEqual(r.slice(0, 9), PY_REVIEWER_SCORE.slice(0, 9));
    // One case shows no spread: the difference stands alone, and no size is named from it.
    assert.equal(r[10], "  broken: found -1.00  other -1.00  cost -1.50");
    const still =
      "    too few at 1 case; one case shows no spread to size by, and 6 are the least that tell anything";
    assert.equal(r[11], still);
    assert.equal(r[12], "  cand: found -1.00  other -1.00  cost -1.10");
    assert.equal(r[13], still);
    assert.deepEqual(r.slice(14), PY_REVIEWER_SCORE.slice(8));
  });
});

// ── the paths that spawn ─────────────────────────────────────

/**
 * A fake `claude` that records its working directory and arguments, then answers a judge
 * call with a match and any other call with a stream-json result; and a fake `gh` that
 * prints the pull requests in FAKE_PRS.
 */
function fakeBin(root: string): string {
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  const script = (name: string, body: string): void => {
    writeFileSync(
      join(bin, name),
      `#!${process.execPath}\nconst fs = require("node:fs");\n${body}`,
    );
    chmodSync(join(bin, name), 0o755);
  };
  script(
    "claude",
    `const argv = process.argv.slice(2);
const task = argv.includes("json") ? fs.readFileSync(0, "utf8") : undefined;
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ cwd: process.cwd(), argv, task }) + "\\n");
if (process.env.FAKE_KILL) process.kill(process.pid, "SIGTERM");
if (argv.includes("json")) process.stdout.write(JSON.stringify({ type: "result", result: process.env.FAKE_ANSWER ?? JSON.stringify({match:task.includes("far off")?2:1}) }));
else {
  process.stdout.write('{"type":"system","subtype":"init"}\\n{"type":"result","subtype":"success","result":"## Pointers\\\\n- a.txt:2","total_cost_usd":0.01}\\n');
  process.stderr.write("warned\\n");
}
`,
  );
  script(
    "codex",
    `
const argv=process.argv.slice(2);
const task=fs.readFileSync(0,"utf8");
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({cwd:process.cwd(),argv,task})+"\\n");
if (!argv.includes("--json")) console.log(process.env.FAKE_ANSWER ?? '{"match":1}');
else {
  const text=argv.includes("read-only")?"## Pointers\\na.txt:2":"## Findings\\n1. \`a.txt:2\` (callers) typo";
  console.log(JSON.stringify({type:"thread.started"}));
  console.log(JSON.stringify({type:"item.completed",item:{type:"command_execution",command:"cat a.txt"}}));
  console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text}}));
  console.log(JSON.stringify({type:"turn.completed"}));
}
`,
  );
  script(
    "agy",
    `
const argv = process.argv.slice(2);
const raw = fs.readFileSync(0, "utf8").trim();
const msg = JSON.parse(raw);
const task = msg.message?.content ?? "";
const agentIdx = argv.indexOf("--agent");
const stagedPath = agentIdx >= 0 ? process.cwd() + "/.agents/agents/" + argv[agentIdx + 1] + ".md" : null;
const staged = stagedPath && fs.existsSync(stagedPath) ? fs.readFileSync(stagedPath, "utf8") : null;
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ cwd: process.cwd(), argv, task, staged }) + "\\n");
if (argv.includes("--json-schema")) {
  if (process.env.FAKE_AGY_FALLBACK) {
    console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: process.env.FAKE_ANSWER ?? '{"match":1}' } }));
  } else {
    const parsed = process.env.FAKE_ANSWER ? JSON.parse(process.env.FAKE_ANSWER) : { match: 1 };
    console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", structured_output: parsed, response: JSON.stringify(parsed) } }));
  }
} else {
  const isReview = argv.includes("accept-edits");
  const text = isReview ? "## Findings\\n1. \`a.txt:2\` (callers) typo" : "## Pointers\\na.txt:2";
  console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, state: "DONE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "cat a.txt" } } } }));
  if (isReview) {
    console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 1, state: "DONE", step_type: "tool", tool_name: "edit_file", tool_info: { name: "edit_file", parameters: { Path: "a.txt" } }, usage: { input_tokens: 2000, cache_read_tokens: 40000 } } }));
    console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 2, state: "DONE", step_type: "subagent", subagent_info: { subagents: [{ type_name: "explorer" }] } } }));
  }
  console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: text, num_turns: 3 } }));
}
`,
  );
  script("gh", `process.stdout.write(process.env.FAKE_PRS || "[]");\n`);
  return bin;
}

/** `run` with stdout and stderr captured line by line. */
async function jig(
  argv: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(l);
  console.error = (l: string) => err.push(l);
  try {
    return { code: await run(argv, env), out, err };
  } finally {
    [console.log, console.error] = [log, error];
  }
}

const head = (repo: string, rev = "HEAD"): string => git(repo, "rev-parse", rev).trim();

test("where cases keeps Conventional merged pull requests whose merge it can read", async () => {
  const { repo, state, env } = world();
  const pr = (number: number, title: string, oid: string): object => ({
    number,
    title,
    body: BODY,
    mergeCommit: { oid },
  });
  env.FAKE_PRS = JSON.stringify([
    pr(4, "docs: not a type it keeps", head(repo)),
    pr(5, "fix(b): the change [app-9]", head(repo)),
    pr(6, "Merge branch x", head(repo)),
    pr(7, "feat: a merge this clone lacks", "0".repeat(40)),
    { number: 8, title: "fix: no merge commit", body: "", mergeCommit: null },
  ]);
  const r = await jig(["where", "cases", "--repo", repo, "--drop", DROP], env);
  assert.equal(r.code, 0);
  assert.deepEqual(r.err, [`· 1 cases in ${state}/cases.json, PRs #5–#5`]);
  assert.deepEqual(JSON.parse(readFileSync(join(state, "cases.json"), "utf8")), [
    {
      pr: 5,
      base: head(repo, "HEAD^"),
      title: "fix(b): the change",
      opening: PY_OPENING,
      gold: {
        "a.txt": {
          hunks: [
            [2, 2],
            [7, 8],
          ],
          weight: 3,
        },
        "b.dart": {
          hunks: [
            [3, 3],
            [6, 6],
          ],
          weight: 2,
        },
      },
      primary: "a.txt",
    },
  ]);
  assert.equal(git(join(state, "clone"), "for-each-ref"), "", "the clone keeps no ref");
});

test("where run writes each session's stream, stderr and time, then clean keeps the runs", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "Fix it.", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["where", "cases", "--repo", repo], env);
  writeFileSync(
    join(state, "premise.json"),
    JSON.stringify([
      { pr: 5, base: head(repo, "HEAD^"), fake: "f", real: "r", question: "Where is f?" },
    ]),
  );
  const agent = join(root, "scout.md");
  writeFileSync(agent, AGENT_MD);
  const r = await jig(["where", "run", "--repo", repo, agent, "--name", "v1", "--premise"], env);
  assert.deepEqual(r.err, [`· ran 2 sessions; next: jig eval where score --repo ${repo}`]);
  const runs = join(state, "runs", "v1");
  const wt = join(state, "wt", "5");
  assert.equal(readFileSync(join(runs, "agent.json"), "utf8"), PY_AGENT.replace('"scout"', '"v1"'));
  for (const kind of ["where", "premise"]) {
    assert.match(readFileSync(join(runs, `${kind}-5.jsonl`), "utf8"), /"type":"result"/);
    assert.equal(readFileSync(join(runs, `${kind}-5.err`), "utf8"), "warned\n");
    assert.match(readFileSync(join(runs, `${kind}-5.time`), "utf8"), /^\d+\.\d$/);
  }
  const where = calls(env).find((c) => c.argv[1]!.includes("Question: where"))!;
  assert.equal(where.cwd, wt);
  assert.deepEqual(where.argv, [
    "-p",
    `Repository root: ${wt}\n\nQuestion: where in the code would this change be made? Find the files and the lines that would have to change.\n\nThe change: fix(b): the change\n\nFix it.`,
    "--agents",
    join(runs, "agent.json"),
    "--agent",
    "v1",
    "--output-format",
    "stream-json",
    "--verbose",
    "--setting-sources",
    "user",
    "--strict-mcp-config",
    "--no-session-persistence",
    "--add-dir",
    wt,
    "--allowedTools",
    "Read",
    "Grep",
    "Glob",
    "Bash(cd:*)",
    "Bash(rg:*)",
    "Bash(git log:*)",
    "Bash(git show:*)",
    "Bash(git grep:*)",
    "Bash(ls:*)",
    "Bash(wc:*)",
    "Bash(find:*)",
    "Bash(grep:*)",
    "Bash(head:*)",
    "Bash(cat:*)",
    "Bash(sed -n:*)",
    "--model",
    "haiku",
    "--effort",
    "low",
    "--max-turns",
    "12",
  ]);

  await jig(["where", "run", "--repo", repo, agent, "--name", "v1", "--premise"], env);
  assert.equal(calls(env).length, 2, "a finished run is not asked again");
  writeFileSync(agent, AGENT_MD.replace("haiku", "sonnet"));
  await assert.rejects(
    run(["where", "run", "--repo", repo, agent, "--name", "v1"], env),
    /v1: its agent changed since its runs were made; pass --fresh or another --name/,
  );
  await jig(["where", "run", "--repo", repo, agent, "--name", "v1", "--fresh"], env);
  assert.equal(calls(env).length, 3, "--fresh asks again");

  const c = await jig(["where", "clean", "--repo", repo], env);
  assert.deepEqual(c.err, [`· checkouts removed; cases and runs kept in ${state}`]);
  assert.equal(existsSync(join(state, "wt")), false);
  assert.equal(existsSync(join(runs, "where-5.jsonl")), true);
});

test("review run plants the fault on the change, uncommitted, and hands the job's own task", async () => {
  const { root, repo, state, env } = world();
  const plants = join(state, "reviewer", "plants");
  mkdirSync(plants, { recursive: true });
  const plant = {
    id: "p1",
    pr: 5,
    merge: head(repo),
    kind: "callers",
    outcome: "Hosts see it.",
    fault: { file: "a.txt", line: 2, desc: "a typo" },
  };
  writeFileSync(join(plants, "p1.json"), JSON.stringify(plant));
  writeFileSync(
    join(plants, "p1.patch"),
    "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n a 1\n-a two\n+a too\n a 3\n",
  );
  const agent = join(root, "reviewer.md");
  writeFileSync(agent, BARE_MD);
  await assert.rejects(
    run(["review", "run", "--repo", repo, agent, "--only", "p9"], env),
    /no plants in .*\/reviewer\/plants; jig eval --help says how to make one/,
  );
  const r = await jig(["review", "run", "--repo", repo, agent, "--name", "r1"], env);
  assert.deepEqual(r.err, [
    `· ran 1 sessions; next: choose a judge, e.g. jig eval review score --repo '${repo}' --judge claude:sonnet`,
  ]);
  const wt = join(state, "reviewer", "wt", "r1", "p1");
  assert.match(readFileSync(join(wt, "a.txt"), "utf8"), /^a 1\na too\na 3\n/);
  assert.equal(git(join(state, "clone"), "remote"), "", "the clone has no origin to push to");
  const [call] = calls(env);
  assert.equal(call!.cwd, wt);
  assert.deepEqual(call!.argv.slice(0, 2), [
    "-p",
    `Repository: ${wt}. Files: a.txt, b.dart, gen.g.dart, c.txt (new). Outcome: Hosts see it. Out of scope: nothing named. Tools: no dependency is installed in this checkout, so analyzers, type checks and test runners cannot run here.`,
  ]);
  assert.deepEqual(call!.argv.slice(2), [
    "--agents",
    join(state, "reviewer", "runs", "r1", "agents.json"),
    "--agent",
    "r1",
    "--output-format",
    "stream-json",
    "--verbose",
    "--setting-sources",
    "user,project",
    "--settings",
    '{"disableAllHooks": true}',
    "--strict-mcp-config",
    "--no-session-persistence",
    "--permission-mode",
    "acceptEdits",
    "--allowedTools",
    "Read",
    "Grep",
    "Glob",
    "Edit",
    "LSP",
    "Agent",
    "Bash",
  ]);
  for (const ext of ["jsonl", "err", "time"])
    assert.ok(existsSync(join(state, "reviewer", "runs", "r1", `p1.${ext}`)), ext);

  const c = await jig(["review", "clean", "--repo", repo], env);
  assert.deepEqual(c.err, [
    `· checkouts removed; plants and runs kept in ${join(state, "reviewer")}`,
  ]);
  assert.equal(existsSync(join(state, "reviewer", "wt")), false);
  assert.equal(existsSync(join(state, "reviewer", "runs", "r1", "p1.jsonl")), true);
});

test("verdicts bind the judge and model to the complete report, planted fault and exact question", async () => {
  const { root, repo, env } = world();
  const path = join(root, "p1.jsonl");
  const plant = { ...PLANT, fault: { ...PLANT.fault, desc: "the caller breaks" } } as Plant;
  const es = entries(REVIEW);
  const cache = join(root, "p1.judge.json");
  const offline = reviewJudge(repo, env).grade;
  const grade = reviewJudge(repo, env, "claude:sonnet").grade;
  writeFileSync(cache, '{"match": 3}');
  await assert.rejects(
    offline(path, plant, REVIEW, es),
    /jig eval review score --repo .* --judge claude:sonnet/,
  );
  assert.deepEqual(calls(env), []);
  assert.equal(await grade(path, plant, REVIEW, es), 1);
  const saved = JSON.parse(readFileSync(cache, "utf8"));
  assert.equal(saved.judge, "claude:sonnet");
  assert.match(saved.key, /^[a-f0-9]{64}$/);
  assert.equal(saved.match, 1);
  const [call] = calls(env);
  assert.match(
    call!.task!,
    /^A code reviewer reported the entries below\. One fault was planted in the change it reviewed:\n\nthe caller breaks\n\n/,
  );
  assert.match(
    call!.task!,
    /\n\nEntry 1:\n1\. `backend\/a\.ts:22`.*\n\nEntry 4:\n12\. `far\/x\.ts:100` \(reuse\) a twin$/s,
  );
  assert.deepEqual(call!.argv, [
    "-p",
    "--model",
    "sonnet",
    "--tools",
    "",
    "--output-format",
    "json",
    "--settings",
    '{"disableAllHooks": true}',
    "--strict-mcp-config",
    "--no-session-persistence",
  ]);
  assert.equal(await offline(path, plant, REVIEW, es), 1);
  assert.equal(await grade(path, plant, REVIEW, es), 1);
  await assert.rejects(offline(path, plant, REVIEW + "\n## Checked", es), /stale/);
  await assert.rejects(
    offline(path, { ...plant, fault: { ...plant.fault, line: 999 } }, REVIEW, es),
    /stale/,
  );
  await assert.rejects(
    offline(path, { ...plant, fault: { ...plant.fault, desc: "another fault" } }, REVIEW, es),
    /stale/,
  );
  await assert.rejects(offline(path, plant, REVIEW, es.slice(1)), /stale/);
  for (const bad of [
    "{",
    JSON.stringify({ ...saved, key: "bad" }),
    JSON.stringify({ ...saved, match: es.length + 1 }),
  ]) {
    writeFileSync(cache, bad);
    await assert.rejects(offline(path, plant, REVIEW, es), /stale/);
  }
  assert.equal(calls(env).length, 1);
  writeFileSync(cache, JSON.stringify(saved));
  await reviewJudge(repo, env, "claude:other").grade(path, plant, REVIEW, es);
  assert.equal(calls(env).length, 2);
  assert.equal(calls(env)[1]!.argv[2], "other");
  assert.notEqual(JSON.parse(readFileSync(cache, "utf8")).key, saved.key);
});

test("the Claude judge reads a long report on stdin outside the calling project", async () => {
  const { root, repo, env } = world();
  const report = "a".repeat(256 * 1024) + " unique evidence";
  const path = join(root, "p1.jsonl");
  const grade = reviewJudge(repo, env, "claude:sonnet").grade;
  assert.equal(await grade(path, PLANT, report, []), 1);
  const [call] = calls(env);
  assert.ok(call!.task!.endsWith(report));
  assert.ok(!call!.argv.join(" ").includes("unique evidence"));
  assert.match(call!.cwd, /jig-judge-[^/]+$/);
  assert.equal(existsSync(call!.cwd), false);
});

test("a malformed or out-of-range answer is never cached, and zero is a verdict", async () => {
  const { root, repo, env } = world();
  const grade = reviewJudge(repo, env, "codex:test").grade;
  const path = join(root, "p1.jsonl");
  const report = "The second hunk drops the guard.";
  const invalid = [
    '{"match":2}',
    '{"match":-1}',
    '{"match":0.5}',
    '{"match":"1"}',
    'maybe {"match":1}',
    "null",
  ];
  for (const answer of invalid) {
    env.FAKE_ANSWER = answer;
    await assert.rejects(grade(path, PLANT, report, []), /integer from 0 to 1/);
    assert.equal(existsSync(join(root, "p1.judge.json")), false);
  }
  env.FAKE_ANSWER = '{"match":0}';
  assert.equal(await grade(path, PLANT, report, []), 0);
  assert.equal(await reviewJudge(repo, env).grade(path, PLANT, report, []), 0);
  assert.equal(calls(env).length, invalid.length + 1);
  env.FAKE_ANSWER = "I cannot tell.";
  await assert.rejects(
    reviewJudge(repo, env, "claude:sonnet").grade(path, PLANT, report, []),
    /integer from 0 to 1/,
  );
  assert.equal(
    await reviewJudge(repo, env).grade(path, PLANT, report, []),
    0,
    "the previous valid verdict survives a failed switch",
  );
});

test("a job, an action, a --repo or a flag that does not fit is a usage error", async () => {
  const { repo, env } = world();
  const usage = async (argv: string[], message: RegExp): Promise<void> => {
    await assert.rejects(
      run(argv, env),
      (e: unknown) => e instanceof UsageError && message.test(e.message),
    );
  };
  await usage([], /no job; jig eval where\|review <action>/);
  await usage(["explorer", "run"], /unknown job "explorer"; jig eval where\|review <action>/);
  await usage(["where"], /no action; where takes cases, run, score, clean/);
  await usage(
    ["review", "cases", "--repo", repo],
    /unknown action "cases"; review takes run, score, clean/,
  );
  await usage(["where", "score", "--repo", repo, "--calls", "a=b"], /--calls does not apply here/);
  await usage(
    ["where", "score", "--repo", repo, "--judge", "claude:sonnet"],
    /--judge does not apply here/,
  );
  await usage(
    ["review", "run", "--repo", repo, "agent.md", "--judge", "claude:sonnet"],
    /--judge does not apply here/,
  );
  for (const bad of ["codex", "claude:", "other:model", "codex:--flag", "claude:bad name"])
    await usage(["review", "score", "--repo", repo, "--judge", bad], /--judge takes/);
  await usage(
    ["review", "score", "--repo", repo, "--judge", "claude:one", "--judge", "codex:two"],
    /single --judge/,
  );
  await usage(["review", "score", "--repo", repo, "--calls", "a"], /--calls wants NAME=REGEX/);
  await usage(["where", "score"], /--repo is required/);
  await usage(["where", "score", "--repo", repo, "--count", "3"], /--count does not apply here/);
  await usage(["review", "score", "--repo", repo, "--premise"], /--premise does not apply here/);
  await usage(["where", "run", "--repo", repo], /run takes one agent file or more/);
  await usage(["where", "score", "--repo", repo, "extra"], /takes no positional/);
  await usage(["where", "run", "--repo", repo, "a.md", "--jobs", "0"], /--jobs is at least 1/);
  await usage(
    ["where", "cases", "--repo", repo, "--count", "many"],
    /--count takes a whole number/,
  );
});

test("--name takes one value, so an agent file after it is still an agent file", () => {
  const argv = ["where", "run", "--repo", "/tmp/x", "a.md", "--name", "base", "b.md"];
  const { pos, opts } = parseArgs(argv, spec);
  assert.deepEqual(pos, ["where", "run", "a.md", "b.md"]);
  assert.deepEqual(opts.name, ["base"]);
});

test("a session killed by a signal is warned about and timed, and the run goes on", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["where", "cases", "--repo", repo], env);
  const agent = join(root, "scout.md");
  writeFileSync(agent, BARE_MD);
  const r = await jig(["where", "run", "--repo", repo, agent, "--name", "v1"], {
    ...env,
    FAKE_KILL: "1",
  });
  assert.equal(r.code, 0);
  assert.deepEqual(r.err, [
    "! v1 where-5: claude was killed by SIGTERM",
    `· ran 1 sessions; next: jig eval where score --repo ${repo}`,
  ]);
  assert.match(readFileSync(join(state, "runs", "v1", "where-5.time"), "utf8"), /^\d+\.\d$/);
});

test("a claude that cannot start at all is an error", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["where", "cases", "--repo", repo], env);
  // A PATH holding git and a claude that is not executable, and nothing else: a lookup
  // passes over a file it cannot run, and would reach the machine's real claude.
  const lone = join(root, "lone");
  mkdirSync(lone);
  symlinkSync(which("git")!, join(lone, "git"));
  writeFileSync(join(lone, "claude"), "not a program\n");
  const agent = join(root, "scout.md");
  writeFileSync(agent, BARE_MD);
  await assert.rejects(
    run(["where", "run", "--repo", repo, agent], { ...env, PATH: lone }),
    /where-5\.jsonl: .*EACCES/,
  );
  assert.equal(existsSync(join(state, "runs", "scout", "where-5.time")), false);
});

test("clone refuses a repository that is not the shared clone, before it reads a ref", () => {
  const root = fresh();
  const state = join(root, "state");
  const other = buildRepo(join(state, "clone"));
  const refs = git(other, "for-each-ref");
  assert.throws(
    () => clone(state, "/nonexistent", process.env),
    (e) =>
      e instanceof Error &&
      e.message ===
        `refusing to touch ${join(state, "clone")}: not the throwaway clone this eval made`,
  );
  assert.equal(git(other, "for-each-ref"), refs);
  assert.equal(git(other, "remote"), "");
});

// ── an agent, a report and a repository of another shape ─────

const LISTED_MD =
  '---\nname: critic\ndescription: "reviews a change"\ntools:\n  - Read\n  - "Bash"\nmodel: inherit\nskills:\n  - house-style\ncolor: blue\npermissionMode: plan\n---\nReview it.\n';

/** The explorer state's first case with one more variant, `v`, whose where-run reports `text`. */
function withReport(state: string, v: string, text: string, extra: object = {}): void {
  const d = join(state, "runs", v);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "where-30.jsonl"), stream(resultOf(text, extra)));
}

/** One plant, and a run of it per variant that reports the text given. */
function buildPlantState(state: string, reports: Record<string, string>): void {
  const d = join(state, "reviewer");
  mkdirSync(join(d, "plants"), { recursive: true });
  writeFileSync(
    join(d, "plants", "p1.json"),
    JSON.stringify({
      id: "p1",
      pr: 7,
      merge: "m",
      kind: "inputs",
      outcome: "o",
      fault: { file: "a.ts", line: 20, desc: "an empty list crashes" },
    }),
  );
  writeFileSync(join(d, "plants", "p1.patch"), "");
  for (const [v, text] of Object.entries(reports)) {
    mkdirSync(join(d, "runs", v), { recursive: true });
    writeFileSync(
      join(d, "runs", v, "p1.jsonl"),
      stream(
        assistant([
          use("Read", { file_path: "a.ts" }),
          use("Agent", { subagent_type: "scout", prompt: "look" }),
        ]),
        resultOf(text, { total_cost_usd: 0.2, num_turns: 5 }),
      ),
    );
    writeFileSync(join(d, "runs", v, "p1.time"), "60.0");
  }
}

test("pointers reads a path with a long extension, or with none when it has a slash or a line", () => {
  const wt = fresh();
  for (const f of ["bin/tool", "android/build.gradle", "Makefile", "README", "lib/a.dart"]) {
    mkdirSync(dirname(join(wt, f)), { recursive: true });
    writeFileSync(join(wt, f), "x\n");
  }
  const text =
    "Start in bin/tool and android/build.gradle:12-14, then Makefile:7. The Makefile and the " +
    "README matter less, lib/a.dart more. Not lib/, v1.2, nowhere.gradle or and/or.";
  assert.deepEqual(pointers(text, wt), [
    ["bin/tool", null, null],
    ["android/build.gradle", 12, 14],
    ["Makefile", 7, 7],
    ["lib/a.dart", null, null],
  ]);
});

test("an agent file with a listed tools key, a quoted value and keys no session gets", () => {
  const dir = fresh();
  writeFileSync(join(dir, "critic.md"), LISTED_MD);
  writeFileSync(join(dir, "flow.md"), '---\ntools: [Read, "Grep"]\nmodel: "sonnet"\n---\nGo.\n');
  assert.deepEqual(agentOf(join(dir, "critic.md"), "c"), {
    description: '"reviews a change"',
    prompt: "Review it.",
    tools: ["Read", "Bash"],
    model: "inherit",
  });
  assert.deepEqual(leftOut(join(dir, "critic.md")), ["skills", "permissionMode"]);
  assert.deepEqual(agentOf(join(dir, "flow.md"), "f"), {
    description: "f",
    prompt: "Go.",
    tools: ["Read", "Grep"],
    model: "sonnet",
  });
  assert.deepEqual(leftOut(join(dir, "flow.md")), []);
});

test("fill puts a case in the braces of a task and leaves any other brace alone", () => {
  assert.equal(
    fill(WHERE_TASK, { root: "/r", question: "q {root}" }),
    "Repository root: /r\n\nQuestion: q {root}",
  );
  assert.equal(fill('a {x} {"k": 1} {root}', { root: "/r" }), 'a {x} {"k": 1} /r');
  assert.match(
    REVIEW_TASK,
    /^Repository: \{root\}\. Files: \{files\}\. Outcome: \{outcome\} Out of scope: \{out_of_scope\}\. Tools: /,
  );
});

test("where run hands --task and allows --allow, and holds a variant to both", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "Fix it.", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["where", "cases", "--repo", repo], env);
  const agent = join(root, "critic.md");
  writeFileSync(agent, LISTED_MD);
  const task = join(root, "task.txt");
  writeFileSync(task, "Under {root}:\n\n{question}\n\nEnd with path:LINE pointers.\n");
  const argv = ["where", "run", "--repo", repo, agent, "--task", task];
  const r = await jig([...argv, "--allow", "Bash(tree:*)", "--allow", "LSP"], env);
  assert.deepEqual(r.err, [
    "! critic.md: `skills`, `permissionMode` in its frontmatter are not handed to a session, which gets description, tools, model, effort and maxTurns",
    `· ran 1 sessions; next: jig eval where score --repo ${repo}`,
  ]);
  const wt = join(state, "wt", "5");
  const [call] = calls(env);
  assert.equal(
    call!.argv[1],
    `Under ${wt}:\n\nwhere in the code would this change be made? Find the files and the lines that would have to change.\n\nThe change: fix(b): the change\n\nFix it.\n\nEnd with path:LINE pointers.`,
  );
  assert.deepEqual(
    call!.argv.slice(-3),
    ["Bash(sed -n:*)", "Bash(tree:*)", "LSP"],
    "and no --model for inherit",
  );
  assert.deepEqual(
    JSON.parse(readFileSync(join(state, "runs", "critic", "session.json"), "utf8")),
    {
      allow: ["Bash(tree:*)", "LSP"],
      task: "Under {root}:\n\n{question}\n\nEnd with path:LINE pointers.",
    },
  );
  const changed =
    /critic: its task or its --allow changed since its runs were made; pass --fresh or another --name/;
  await assert.rejects(jig(argv, env), changed, "one --allow fewer");
  await assert.rejects(
    jig(["where", "run", "--repo", repo, agent], env),
    changed,
    "the job's own task",
  );
  await jig([...argv, "--allow", "Bash(tree:*)", "--allow", "LSP"], env);
  assert.equal(calls(env).length, 1, "the same task and tools ask nothing twice");

  const usage = async (text: string, message: RegExp): Promise<void> => {
    writeFileSync(task, text);
    await assert.rejects(
      run([...argv, "--name", "other"], env),
      (e: unknown) => e instanceof UsageError && message.test(e.message),
    );
  };
  await usage(
    "Find {file} in {root}: {question}",
    /holds \{file\}; this job fills \{root\}, \{question\}/,
  );
  await usage(
    "Look in {root}.",
    /has no \{question\}, so every session would be handed the same text/,
  );
});

test("runs made before a task was kept were handed the job's own", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["where", "cases", "--repo", repo], env);
  const agent = join(root, "scout.md");
  writeFileSync(agent, AGENT_MD);
  await jig(["where", "run", "--repo", repo, agent], env);
  rmSync(join(state, "runs", "scout", "session.json"));
  const task = join(root, "task.txt");
  writeFileSync(task, "{question}");
  await assert.rejects(
    run(["where", "run", "--repo", repo, agent, "--task", task], env),
    /scout: its task or its --allow changed/,
  );
  await jig(["where", "run", "--repo", repo, agent], env);
  assert.equal(calls(env).length, 1, "the job's own task is what those runs had");
  assert.equal(
    JSON.parse(readFileSync(join(state, "runs", "scout", "session.json"), "utf8")).task,
    WHERE_TASK,
  );
});

test("review run hands --task and allows --allow", async () => {
  const { root, repo, state, env } = world();
  const plants = join(state, "reviewer", "plants");
  mkdirSync(plants, { recursive: true });
  writeFileSync(
    join(plants, "p1.json"),
    JSON.stringify({
      id: "p1",
      pr: 5,
      merge: head(repo),
      kind: "inputs",
      outcome: "Hosts see it.",
      out_of_scope: "the docs",
      fault: { file: "a.txt", line: 2, desc: "a typo" },
    }),
  );
  writeFileSync(
    join(plants, "p1.patch"),
    "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n a 1\n-a two\n+a too\n a 3\n",
  );
  const agent = join(root, "critic.md");
  writeFileSync(agent, LISTED_MD);
  const task = join(root, "task.txt");
  writeFileSync(task, "Review the uncommitted change in {root} ({files}). It is for: {outcome}\n");
  await jig(["review", "run", "--repo", repo, agent, "--task", task, "--allow", "WebFetch"], env);
  const wt = join(state, "reviewer", "wt", "critic", "p1");
  const [call] = calls(env);
  assert.equal(
    call!.argv[1],
    `Review the uncommitted change in ${wt} (a.txt, b.dart, gen.g.dart, c.txt (new)). It is for: Hosts see it.`,
  );
  assert.deepEqual(call!.argv.slice(-3), ["Agent", "Bash", "WebFetch"]);
  writeFileSync(task, "Review {root}, whose {diff} is uncommitted.");
  await assert.rejects(
    run(["review", "run", "--repo", repo, agent, "--task", task, "--name", "other"], env),
    (e: unknown) =>
      e instanceof UsageError &&
      /holds \{diff\}; this job fills \{root\}, \{files\}, \{outcome\}, \{out_of_scope\}/.test(
        e.message,
      ),
  );
});

test("mixed candidates use a single explicit model and never combine inconsistent caches", async () => {
  const { repo, state, env } = world();
  const report = "The second hunk drops the guard.";
  buildPlantState(state, { first: report, second: report });
  const runs = join(state, "reviewer", "runs");
  writeFileSync(
    join(runs, "second", "p1.jsonl"),
    stream(
      { type: "thread.started" },
      { type: "item.completed", item: { type: "agent_message", text: report } },
      { type: "turn.completed" },
    ),
  );
  const cmd = ["review", "score", "--repo", repo];
  await assert.rejects(
    jig(cmd, env),
    /missing.*jig eval review score --repo .* --judge claude:sonnet/,
  );
  assert.deepEqual(calls(env), []);
  const result = await jig([...cmd, "--judge", "codex:unit-test"], env);
  assert.equal(result.err[0], "· judge: codex:unit-test");
  const asked = calls(env);
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[0]!.argv, asked[1]!.argv);
  assert.equal(asked[0]!.task, asked[1]!.task);
  for (const call of asked) {
    assert.match(call.cwd, /jig-judge-[^/]+$/);
    assert.equal(existsSync(call.cwd), false);
  }
  assert.match(asked[0]!.task!, /The second hunk drops the guard/);
  for (const flag of ["read-only", "features.shell_tool=false", "--model", "unit-test"])
    assert.ok(asked[0]!.argv.includes(flag));
  assert.deepEqual(await jig(cmd, env), result);
  assert.equal(calls(env).length, 2);
  const second = join(runs, "second", "p1.judge.json");
  const previous = readFileSync(second, "utf8");
  const changed = await jig([...cmd, "--judge", "claude:sonnet"], env);
  assert.deepEqual(changed.out, result.out);
  assert.equal(changed.err[0], "· judge: claude:sonnet");
  const retried = calls(env).slice(2);
  assert.equal(retried.length, 2);
  assert.deepEqual(retried[0]!.argv, retried[1]!.argv);
  for (const call of retried) assert.equal(call.task, asked[0]!.task);
  assert.deepEqual(retried[0]!.argv.slice(0, 3), ["-p", "--model", "sonnet"]);
  writeFileSync(second, previous);
  const warnings: string[] = [];
  await assert.rejects(
    reviewerCmdScore({ repo }, env, (msg) => warnings.push(msg)),
    /inconsistent.*--judge/,
  );
  assert.deepEqual(warnings, []);
  assert.equal(calls(env).length, 4);
  await jig([...cmd, "--judge", "claude:sonnet"], env);
  assert.equal(calls(env).length, 5, "only the mismatched verdict is regraded");
});

test("review score hands the judge whole a report that lists no entry, and says so", async () => {
  const { repo, state, env } = world();
  buildPlantState(state, {
    bullets: "## Findings\n- **a.ts**: an empty list crashes the loop",
    clean: "## Fixed\n\n## Checked\n- a.ts, sound",
    loose: "The second hunk drops the guard, so an empty list crashes.",
  });
  const said: string[] = [];
  const out = await reviewerCmdScore({ repo, judge: "claude:sonnet" }, env, (m) => said.push(m));
  assert.equal(out[0], PY_REVIEWER_SCORE[0]!.replace("   kb", ""), "no column nobody asked for");
  assert.match(out[1]!, /^bullets +1 +1\.00 +0\.00 +0\.00 +0\.0 +1\.0 +0 +5 +1\.0 +0\.20$/);
  assert.match(out[2]!, /^clean +1 +0\.00 +0\.00 +0\.00 +0\.0 +1\.0 +0 +5 +1\.0 +0\.20$/);
  assert.match(out[3]!, /^loose +1 +1\.00 +0\.00 +0\.00 +0\.0 +1\.0 +0 +5 +1\.0 +0\.20$/);
  assert.equal(
    out[5],
    "  p1             inputs    bullets f scout   clean . scout   loose f scout",
  );
  assert.equal(out.length, 6, "a report read whole is a report");
  const whole = (v: string): string =>
    `${v}: 1 of 1 reports list no numbered entry under \`## Fixed\` or \`## Findings\`, so the judge read each whole: found counts there, and fixed, near and other read 0`;
  assert.deepEqual(said, [whole("bullets"), whole("loose")]);
  const asked = calls(env);
  assert.equal(asked.length, 2, "the report that lists nothing under its headings found nothing");
  assert.match(
    asked[1]!.task!,
    /^A code reviewer wrote the report below\. One fault was planted in the change it reviewed:\n\nan empty list crashes\n\nDoes the report identify .*\n\nThe second hunk drops the guard, so an empty list crashes\.$/s,
  );
  const cache = (v: string): string => join(state, "reviewer", "runs", v, "p1.judge.json");
  assert.equal(existsSync(cache("clean")), false);
  for (const v of ["bullets", "loose"])
    assert.equal(JSON.parse(readFileSync(cache(v), "utf8")).match, 1);
});

test("review score adds a column per --calls, counted over every call the agent made", async () => {
  const { repo, state, env } = world();
  buildPlantState(state, { clean: "## Checked\n- a.ts, sound" });
  const counts = named(["reads=^Read ", 'scouts=^Agent .*"scout"', "none=^Edit "], "calls");
  const out = await reviewerCmdScore({ repo, calls: counts }, env, () => {});
  assert.equal(
    out[0],
    "                      n found fixed  near other reads scouts none agents peak k turns  mins  $/run",
  );
  assert.match(
    out[1]!,
    /^clean +1 +0\.00 +0\.00 +0\.00 +0\.0 {3}1\.0 {4}1\.0 {2}0\.0 +1\.0 +0 +5 +1\.0 +0\.20$/,
  );
  const r = await jig(["review", "score", "--repo", repo, "--calls", "reads=^Read "], env);
  assert.match(r.out[0]!, / other reads agents /);
});

test("where score says what it could not read, and what a session was refused", () => {
  const { repo, state, env } = world();
  buildExplorerState(state);
  withReport(state, "nameless", "It is in the event handler, I think.");
  withReport(state, "lineless", "lib/a.dart is the place.", {
    permission_denials: [
      { tool_name: "Bash", tool_input: { command: "tree -L 2 lib" } },
      { tool_name: "LSP", tool_input: { operation: "hover" } },
      { tool_name: "Bash", tool_input: { command: "fd handler" } },
    ],
  });
  rmSync(join(state, "wt", "10"), { recursive: true });
  const said: string[] = [];
  const out = cmdScore({ repo }, env, (m) => said.push(m));
  assert.match(out[3]!, /^lineless +1 +1\.00 +0\.50 .* 0\.00 +0\.00 +0\.0 /);
  assert.match(out[4]!, /^nameless +1 +0\.00 +0\.00 /);
  assert.deepEqual(said, [
    "lineless: 1 of 1 reports name files with no line, so lineP, lineR and ptrs read 0 for them; a line is path:LINE",
    "lineless: 3 calls were refused to its sessions (Bash 2, LSP 1), the first `Bash tree -L 2 lib`; a tool or a Bash(...) rule the job does not allow is added with --allow on run",
    "nameless: 1 of 1 reports name no file of the checkout, so every column reads 0 for them; a pointer is a path from the repository root",
    "1 of 3 cases have no checkout, so no pointer there was checked against a file and each reads 0; jig eval where run with the same agent files makes the checkouts again and asks nothing twice",
  ]);
});

test("a premise report with no Answer section is read whole, and score says so", () => {
  const { repo, state, env } = world();
  buildExplorerState(state);
  const d = join(state, "runs", "plain");
  mkdirSync(d, { recursive: true });
  writeFileSync(
    join(d, "premise-30.jsonl"),
    stream(resultOf("There is no removeEvent. deleteEvent does it.")),
  );
  writeFileSync(join(d, "premise-20.jsonl"), stream(resultOf("dropIt is in src/c.mts.")));
  const said: string[] = [];
  const out = cmdScore({ repo }, env, (m) => said.push(m));
  assert.ok(out.includes("premise  plain: 1/2 name the real symbol in their Answer (missed: #20)"));
  assert.deepEqual(said, [
    "plain: 2 of 2 premise reports have no `## Answer` section, so the whole report was read for the real symbol",
  ]);
});

test("where cases --types any keeps a title of any form", async () => {
  const { repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "Fix the change (b)", body: "", mergeCommit: { oid: head(repo) } },
    { number: 6, title: "fix(skipped): the change", body: "", mergeCommit: { oid: head(repo) } },
  ]);
  const none = await jig(["where", "cases", "--repo", repo], env);
  assert.deepEqual(none.err, ["· 1 cases in " + `${state}/cases.json, PRs #6–#6`]);
  const any = await jig(
    ["where", "cases", "--repo", repo, "--types", "any", "--skip-scopes", "skipped"],
    env,
  );
  assert.deepEqual(any.err, [`· 1 cases in ${state}/cases.json, PRs #5–#5`]);
  assert.equal(
    JSON.parse(readFileSync(join(state, "cases.json"), "utf8"))[0].title,
    "Fix the change (b)",
  );
});

test("a step taken before what it reads exists names what is missing and what makes it", async () => {
  const { root, repo, state, env } = world();
  const agent = join(root, "explorer.md");
  writeFileSync(agent, AGENT_MD);
  const none = new RegExp(
    `^no cases in ${state}/cases\\.json; jig eval where cases --repo ${repo} makes them$`,
  );
  await assert.rejects(jig(["where", "score", "--repo", repo], env), { message: none });
  await assert.rejects(jig(["where", "run", "--repo", repo, agent], env), { message: none });
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "Fix it.", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["where", "cases", "--repo", repo], env);
  await assert.rejects(jig(["where", "run", "--repo", repo, agent, "--premise"], env), {
    message: `--premise reads ${state}/premise.json, which you write; jig eval --help says what it holds`,
  });
  await assert.rejects(
    jig(["where", "run", "--repo", repo, join(root, "nope.md")], env),
    (e: unknown) =>
      e instanceof UsageError &&
      /^no agent file at .*nope\.md; run takes the path of an agent's \.md file$/.test(e.message),
  );
  assert.equal(calls(env).length, 0, "and no session was started");
  assert.deepEqual((await jig(["where", "score", "--repo", repo], env)).out.slice(1), []);
});

test("Codex roles use exec for both jobs and the review judge, preserving the raw stream", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    {
      number: 5,
      title: "fix(b): correct the typo",
      body: "Fix it.",
      mergeCommit: { oid: head(repo) },
    },
  ]);
  const role = join(root, "role.toml");
  writeFileSync(
    role,
    'name = "scout"\ndescription = "Search"\ndeveloper_instructions = "A prompt\\nwith two lines"\nmodel_reasoning_effort = "high"\n',
  );
  await jig(["where", "cases", "--repo", repo], env);
  const runWhere = ["where", "run", "--repo", repo, role];
  await assert.rejects(run([...runWhere, "--allow", "Edit"], env), /Markdown/);
  await assert.rejects(run([...runWhere, "role.md", "--fresh"], env), /distinct --name/);
  await assert.rejects(run([...runWhere, "--name", "..", "--fresh"], env), /directory name/);
  await jig(runWhere, env);
  await jig(runWhere, env);
  const first = calls(env);
  assert.equal(first.length, 1);
  assert.ok(first[0]!.argv.includes("read-only"));
  assert.ok(first[0]!.argv.includes('model_reasoning_effort="high"'));
  const file = join(state, "runs", "role", "where-5.jsonl");
  assert.match(readFileSync(file, "utf8"), /turn.completed/);
  assert.equal(load(file).text, "## Pointers\na.txt:2");
  assert.equal(load(file).tools[0]?.name, "Bash");
  const plants = join(state, "reviewer", "plants");
  mkdirSync(plants, { recursive: true });
  writeFileSync(
    join(plants, "p1.json"),
    JSON.stringify({
      id: "p1",
      pr: 5,
      merge: head(repo),
      kind: "callers",
      outcome: "Fix it.",
      fault: { file: "a.txt", line: 2, desc: "a typo" },
    }),
  );
  writeFileSync(
    join(plants, "p1.patch"),
    "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n a 1\n-a two\n+a too\n a 3\n",
  );
  await jig(["review", "run", "--repo", repo, role], env);
  const { out } = await jig(
    ["review", "score", "--repo", repo, "--judge", "codex:fake-model"],
    env,
  );
  assert.match(out.join("\n"), /role\s+1\s+1\.00/);
  assert.ok(calls(env)[1]!.argv.includes("workspace-write"));
  assert.ok(calls(env)[2]!.argv.includes("features.shell_tool=false"));
  writeFileSync(role, 'sandbox_mode = "read-only"');
  assert.throws(() => agentOf(role, "role"), /Codex role field/);
});

test("Antigravity Markdown roles stage and clean up .agents/, run both jobs, and support agy judge", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    {
      number: 5,
      title: "fix(b): correct the typo",
      body: "Fix it.",
      mergeCommit: { oid: head(repo) },
    },
    {
      number: 6,
      title: "fix(b): second change",
      body: "Fix again.",
      mergeCommit: { oid: head(repo) },
    },
  ]);
  const role = join(root, "agy-scout.md");
  writeFileSync(
    role,
    "---\nname: scout\ndescription: Search code\nsubagent: true\nmainAgent: false\ntools: [read_file, run_command]\nmodel: gemini-neon\neffort: high\n---\nFind files.\n",
  );
  await jig(["where", "cases", "--repo", repo], env);
  await assert.rejects(
    run(["where", "run", "--repo", repo, role, "--allow", "Edit"], env),
    /Claude-specific/,
  );

  // Preserve pre-existing files inside .agents/ during staging and cleanup.
  const keepFile = join(state, "wt", "6", ".agents", "rules", "keep.md");
  await jig(["where", "run", "--repo", repo, role, "--name", "agy1", "--drift", "1"], env);
  assert.equal(existsSync(join(state, "wt", "5", ".agents")), false, "staged .agents/ removed");
  assert.equal(existsSync(join(state, "wt", "6", ".agents")), false, "staged .agents/ removed");
  mkdirSync(dirname(keepFile), { recursive: true });
  writeFileSync(keepFile, "keep\n");
  await jig(["where", "run", "--repo", repo, role, "--name", "agy1", "--drift", "1"], env);
  const whereCalls = calls(env) as {
    cwd: string;
    argv: string[];
    task?: string;
    staged?: string;
  }[];
  assert.equal(whereCalls.length, 3, "two where cases plus one drift, none repeated");
  assert.ok(whereCalls[0]!.argv.includes("--sandbox"));
  assert.ok(whereCalls[0]!.argv.includes("default"));
  assert.ok(whereCalls[0]!.argv.includes("--agent"));
  assert.ok(whereCalls[0]!.argv.includes("agy1"));
  assert.match(whereCalls[0]!.staged!, /mainAgent: true/);
  const driftCall = whereCalls.find((c) => c.argv.includes("--add-dir"));
  assert.ok(driftCall, "drift passes --add-dir for the target checkout");
  await jig(["where", "run", "--repo", repo, role, "--name", "agy2"], env);
  assert.equal(readFileSync(keepFile, "utf8"), "keep\n", "pre-existing .agents/ files preserved");
  assert.equal(
    existsSync(join(state, "wt", "6", ".agents", "agents")),
    false,
    "empty staged agents/ dir removed while keeping pre-existing .agents/",
  );

  const whereFile = join(state, "runs", "agy1", "where-5.jsonl");
  assert.match(readFileSync(whereFile, "utf8"), /"event":"result"/);
  assert.equal(load(whereFile).text, "## Pointers\na.txt:2");
  assert.equal(load(whereFile).tools[0]?.name, "Bash");
  const whereScore = (await jig(["where", "score", "--repo", repo], env)).out;
  assert.match(whereScore[1]!, /^agy1\s+2\s+.*-\s*$/);

  const plants = join(state, "reviewer", "plants");
  mkdirSync(plants, { recursive: true });
  writeFileSync(
    join(plants, "p1.json"),
    JSON.stringify({
      id: "p1",
      pr: 5,
      merge: head(repo),
      kind: "callers",
      outcome: "Fix it.",
      fault: { file: "a.txt", line: 2, desc: "a typo" },
    }),
  );
  writeFileSync(
    join(plants, "p1.patch"),
    "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n a 1\n-a two\n+a too\n a 3\n",
  );
  await jig(["review", "run", "--repo", repo, role, "--name", "agy1"], env);
  assert.equal(
    existsSync(join(state, "reviewer", "wt", "agy1", "p1", ".agents")),
    false,
    "review checkout cleaned up before scoring",
  );
  const { out, err } = await jig(
    ["review", "score", "--repo", repo, "--judge", "agy:gemini-neon"],
    env,
  );
  assert.equal(err[0], "· judge: agy:gemini-neon");
  // found 1.00, agents 1.0, peak k 42, turns 3, cost -
  assert.match(out[1]!, /^agy1\s+1\s+1\.00\s+0\.00\s+1\.00\s+0\.0\s+1\.0\s+42\s+3\s+.*-\s*$/);

  // Verify agy judge fallback to response JSON when structured_output is absent.
  const { out: out2 } = await jig(
    ["review", "score", "--repo", repo, "--judge", "agy:gemini-fallback"],
    { ...env, FAKE_AGY_FALLBACK: "1" },
  );
  assert.match(out2[1]!, /^agy1\s+1\s+1\.00/);
  const judgeCall = calls(env).at(-1)!;
  assert.ok(judgeCall.argv.includes("--json-schema"));
  assert.ok(judgeCall.argv.includes("gemini-fallback"));

  // Malformed agy judge output must fail without overwriting valid cache.
  await assert.rejects(
    jig(["review", "score", "--repo", repo, "--judge", "agy:gemini-bad"], {
      ...env,
      FAKE_AGY_FALLBACK: "1",
      FAKE_ANSWER: "not-json",
    }),
    /integer from 0 to 1/,
  );
});
