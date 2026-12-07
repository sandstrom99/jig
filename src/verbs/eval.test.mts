// eval.test.mts: `jig eval` against a temporary state directory, never the machine's. The
// pure parts and both `score` tables are held to what explorer.py and reviewer.py, the
// scripts this verb replaced, returned and printed on these same fixtures: those were run
// once with python3 and their output pasted below. Every `claude` and `gh` is a fake on
// PATH that records its calls, so no test spends a token or reaches the network.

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
import { parseArgs } from "../lib/args.mts";
import { UsageError } from "../lib/cli.mts";
import { toJson } from "../lib/json.mts";
import { runSync, which } from "../lib/proc.mts";
import {
  type Case,
  type Plant,
  agentOf,
  clone,
  cmdScore,
  entries,
  fbeta,
  goldFor,
  judge,
  load,
  near,
  opening,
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

/** The reviewer's state for `score`: two plants, three variants, every run's judge answer cached. */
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
  const run = (v: string, id: string, events: string, match: number, secs?: string): void => {
    put(`runs/${v}/${id}.jsonl`, events);
    put(`runs/${v}/${id}.judge.json`, `{"match": ${match}}`);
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
    1,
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
    2,
    "240.5",
  );
  run(
    "cand",
    "a1-callers",
    stream(resultOf("## Checked\nnothing found", { total_cost_usd: 0.4, num_turns: 9 })),
    0,
    "61.0",
  );
  run(
    "broken",
    "a1-callers",
    stream({ type: "result", subtype: "error_during_execution", num_turns: 2 }),
    0,
  );
}

// ── what the scripts returned and printed on the fixtures above ──

const PY_OPENING = "Hosts can cancel an event. Read (a file) first!\n\nIt ends here? Yes.";
const PY_OPENING_NO_DROP =
  "[app-12](https://linear.app/team/issue/app-12) · Hosts can cancel an event. Read (a file) first! Tracked in trackr.\n\nSee [the spec](specs/cancel) for (a file) and what tools-3 left. It ends here? Yes.";
const PY_AGENT =
  '{\n "scout": {\n  "description": "finds where a change goes",\n  "effort": "low",\n  "maxTurns": 12,\n  "model": "haiku",\n  "prompt": "You are a scout.\\n\\nAnswer with pointers.",\n  "tools": [\n   "Read",\n   "Grep",\n   "Glob"\n  ]\n }\n}';
const PY_BARE =
  '{\n "bare": {\n  "description": "bare",\n  "prompt": "Just a prompt.",\n  "tools": [\n   "Read",\n   "Grep",\n   "Glob",\n   "Bash"\n  ]\n }\n}';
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
    assert.equal(toJson({ bare: agentOf(join(dir, "bare.md"), "bare") }, PY_SORTED), PY_BARE);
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

/** Every call the fake claude recorded, in order. */
const calls = (env: NodeJS.ProcessEnv): { cwd: string; argv: string[] }[] =>
  existsSync(env.FAKE_LOG!)
    ? readFileSync(env.FAKE_LOG!, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { cwd: string; argv: string[] })
    : [];

describe("score prints what the scripts printed", () => {
  test("explorer, line for line", () => {
    const { repo, state, env } = world();
    buildExplorerState(state);
    assert.deepEqual(cmdScore({ repo }, env).join("\n").split("\n"), PY_EXPLORER_SCORE);
  });

  test("reviewer, line for line, every judge answer read from its cache", async () => {
    const { repo, state, env } = world();
    buildReviewerState(state);
    const out = await reviewerCmdScore({ repo }, env);
    assert.deepEqual(out.join("\n").split("\n"), PY_REVIEWER_SCORE);
    assert.deepEqual(calls(env), [], "claude was not called");
  });

  test("--baseline adds the paired means the scripts had, each with an interval", async () => {
    const { repo, state, env } = world();
    buildExplorerState(state);
    buildReviewerState(state);
    const e = cmdScore({ repo, baseline: "before" }, env).join("\n").split("\n");
    const r = (await reviewerCmdScore({ repo, baseline: "base" }, env)).join("\n").split("\n");
    // The tables are the scripts' to the byte; the bootstrap draws are not Python's, so
    // only the means, which are, are held to theirs.
    assert.deepEqual(e.slice(0, 3), PY_EXPLORER_SCORE.slice(0, 3));
    assert.equal(e[4], "paired against before, mean difference [95% bootstrap interval]:");
    const iv = String.raw`[+-]\d\.\d\d \[[+-]\d\.\d\d,[+-]\d\.\d\d\]`;
    assert.match(
      e[5]!,
      new RegExp(`^  after: fF \\+0\\.37 \\[.*  fP \\+0\\.42 .*  fR ${iv}  main ${iv}  lR ${iv}$`),
    );
    assert.deepEqual(e.slice(6), PY_EXPLORER_SCORE.slice(3));
    assert.deepEqual(r.slice(0, 9), PY_REVIEWER_SCORE.slice(0, 9));
    assert.match(
      r[10]!,
      /^  broken: found -1\.00 \[.*\]  other -1\.00 \[.*\]  cost -1\.50 \[.*\]$/,
    );
    assert.match(r[11]!, /^  cand: found -1\.00 \[.*\]  other -1\.00 \[.*\]  cost -1\.10 \[.*\]$/);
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
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ cwd: process.cwd(), argv }) + "\\n");
if (process.env.FAKE_KILL) process.kill(process.pid, "SIGTERM");
if (argv.includes("json")) process.stdout.write(JSON.stringify({ type: "result", result: 'Entry 2: {"match": 2}' }));
else {
  process.stdout.write('{"type":"system","subtype":"init"}\\n{"type":"result","subtype":"success","result":"## Pointers\\\\n- a.txt:2","total_cost_usd":0.01}\\n');
  process.stderr.write("warned\\n");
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

test("explorer cases keeps Conventional merged pull requests whose merge it can read", async () => {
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
  const r = await jig(["explorer", "cases", "--repo", repo, "--drop", DROP], env);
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

test("explorer run writes each session's stream, stderr and time, then clean keeps the runs", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "Fix it.", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["explorer", "cases", "--repo", repo], env);
  writeFileSync(
    join(state, "premise.json"),
    JSON.stringify([
      { pr: 5, base: head(repo, "HEAD^"), fake: "f", real: "r", question: "Where is f?" },
    ]),
  );
  const agent = join(root, "scout.md");
  writeFileSync(agent, AGENT_MD);
  const r = await jig(["explorer", "run", "--repo", repo, agent, "--name", "v1", "--premise"], env);
  assert.deepEqual(r.err, [`· ran 2 sessions; next: jig eval explorer score --repo ${repo}`]);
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

  await jig(["explorer", "run", "--repo", repo, agent, "--name", "v1", "--premise"], env);
  assert.equal(calls(env).length, 2, "a finished run is not asked again");
  writeFileSync(agent, AGENT_MD.replace("haiku", "sonnet"));
  await assert.rejects(
    run(["explorer", "run", "--repo", repo, agent, "--name", "v1"], env),
    /v1: its agent changed since its runs were made; pass --fresh or another --name/,
  );
  await jig(["explorer", "run", "--repo", repo, agent, "--name", "v1", "--fresh"], env);
  assert.equal(calls(env).length, 3, "--fresh asks again");

  const c = await jig(["explorer", "clean", "--repo", repo], env);
  assert.deepEqual(c.err, [`· checkouts removed; cases and runs kept in ${state}`]);
  assert.equal(existsSync(join(state, "wt")), false);
  assert.equal(existsSync(join(runs, "where-5.jsonl")), true);
});

test("reviewer run plants the fault on the change, uncommitted, and prompts as orchestrate would", async () => {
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
    run(["reviewer", "run", "--repo", repo, agent, "--only", "p9"], env),
    /no plants in .*\/reviewer\/plants; jig eval --help says how to make one/,
  );
  const r = await jig(["reviewer", "run", "--repo", repo, agent, "--name", "r1"], env);
  assert.deepEqual(r.err, [`· ran 1 sessions; next: jig eval reviewer score --repo ${repo}`]);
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

  const c = await jig(["reviewer", "clean", "--repo", repo], env);
  assert.deepEqual(c.err, [
    `· checkouts removed; plants and runs kept in ${join(state, "reviewer")}`,
  ]);
  assert.equal(existsSync(join(state, "reviewer", "wt")), false);
  assert.equal(existsSync(join(state, "reviewer", "runs", "r1", "p1.jsonl")), true);
});

test("judge reads its cache without calling claude, and caches what claude answers", async () => {
  const { root, env } = world();
  const path = join(root, "p1.jsonl");
  const plant = { ...PLANT, fault: { ...PLANT.fault, desc: "the caller breaks" } } as Plant;
  const es = entries(REVIEW);
  writeFileSync(join(root, "p1.judge.json"), '{"match": 3}');
  assert.equal(await judge(path, plant, es, env), 3);
  assert.deepEqual(calls(env), []);
  rmSync(join(root, "p1.judge.json"));
  assert.equal(await judge(path, plant, es, env), 2);
  assert.equal(readFileSync(join(root, "p1.judge.json"), "utf8"), '{"match": 2}');
  const [call] = calls(env);
  assert.match(
    call!.argv[1]!,
    /^A code reviewer reported the entries below\. One fault was planted in the change it reviewed:\n\nthe caller breaks\n\n/,
  );
  assert.match(
    call!.argv[1]!,
    /\n\nEntry 1:\n1\. `backend\/a\.ts:22`.*\n\nEntry 4:\n12\. `far\/x\.ts:100` \(reuse\) a twin$/s,
  );
  assert.deepEqual(call!.argv.slice(2), [
    "--model",
    "sonnet",
    "--tools",
    "",
    "--output-format",
    "json",
    "--strict-mcp-config",
    "--no-session-persistence",
  ]);
  rmSync(join(root, "p1.judge.json"));
  assert.equal(await judge(path, plant, [], env), 0);
  assert.equal(calls(env).length, 1, "no entries, no call");
});

test("a kind, an action, a --repo or a flag that does not fit is a usage error", async () => {
  const { repo, env } = world();
  const usage = async (argv: string[], message: RegExp): Promise<void> => {
    await assert.rejects(
      run(argv, env),
      (e: unknown) => e instanceof UsageError && message.test(e.message),
    );
  };
  await usage([], /no agent kind/);
  await usage(["coder", "run"], /unknown agent kind "coder"/);
  await usage(["explorer"], /no action; explorer takes cases, run, score, clean/);
  await usage(
    ["reviewer", "cases", "--repo", repo],
    /unknown action "cases"; reviewer takes run, score, clean/,
  );
  await usage(["explorer", "score"], /--repo is required/);
  await usage(["explorer", "score", "--repo", repo, "--count", "3"], /--count does not apply here/);
  await usage(["reviewer", "score", "--repo", repo, "--premise"], /--premise does not apply here/);
  await usage(["explorer", "run", "--repo", repo], /run takes one agent file or more/);
  await usage(["explorer", "score", "--repo", repo, "extra"], /takes no positional/);
  await usage(["explorer", "run", "--repo", repo, "a.md", "--jobs", "0"], /--jobs is at least 1/);
  await usage(
    ["explorer", "cases", "--repo", repo, "--count", "many"],
    /--count takes a whole number/,
  );
});

test("--name takes one value, so an agent file after it is still an agent file", () => {
  const argv = ["explorer", "run", "--repo", "/tmp/x", "a.md", "--name", "base", "b.md"];
  const { pos, opts } = parseArgs(argv, spec);
  assert.deepEqual(pos, ["explorer", "run", "a.md", "b.md"]);
  assert.deepEqual(opts.name, ["base"]);
});

test("a session killed by a signal is warned about and timed, and the run goes on", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["explorer", "cases", "--repo", repo], env);
  const agent = join(root, "scout.md");
  writeFileSync(agent, BARE_MD);
  const r = await jig(["explorer", "run", "--repo", repo, agent, "--name", "v1"], {
    ...env,
    FAKE_KILL: "1",
  });
  assert.equal(r.code, 0);
  assert.deepEqual(r.err, [
    "! v1 where-5: claude was killed by SIGTERM",
    `· ran 1 sessions; next: jig eval explorer score --repo ${repo}`,
  ]);
  assert.match(readFileSync(join(state, "runs", "v1", "where-5.time"), "utf8"), /^\d+\.\d$/);
});

test("a claude that cannot start at all is an error", async () => {
  const { root, repo, state, env } = world();
  env.FAKE_PRS = JSON.stringify([
    { number: 5, title: "fix(b): the change", body: "", mergeCommit: { oid: head(repo) } },
  ]);
  await jig(["explorer", "cases", "--repo", repo], env);
  // A PATH holding git and a claude that is not executable, and nothing else: a lookup
  // passes over a file it cannot run, and would reach the machine's real claude.
  const lone = join(root, "lone");
  mkdirSync(lone);
  symlinkSync(which("git")!, join(lone, "git"));
  writeFileSync(join(lone, "claude"), "not a program\n");
  const agent = join(root, "scout.md");
  writeFileSync(agent, BARE_MD);
  await assert.rejects(
    run(["explorer", "run", "--repo", repo, agent], { ...env, PATH: lone }),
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
