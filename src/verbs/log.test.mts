// log.test.mts: `jig log` against a temporary state directory: the listing, schema, append
// and import on disk, the tally's every path on a fixture, then the tally's text held to
// what runlog.py printed on that fixture, since a byte-for-byte match is what the port
// promises.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import { ROOT } from "../lib/paths.mts";
import { numericColumns, parseHeader, readLog, run } from "./log.mts";

const made: string[] = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A state directory of its own, and the env that points the verb at it. */
function fresh(): { env: NodeJS.ProcessEnv; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "jig-log-"));
  made.push(dir);
  return { env: { ...process.env, XDG_STATE_HOME: dir }, dir };
}

const logFile = (dir: string, name: string): string => join(dir, "jig", "log", `${name}.tsv`);

/** `run` with stdout and stderr captured; `lockWait` is how long a writer waits for a lock. */
function jig(
  argv: string[],
  env: NodeJS.ProcessEnv,
  lockWait?: number,
): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(l);
  console.error = (l: string) => err.push(l);
  try {
    return { code: run(argv, env, lockWait), out, err };
  } finally {
    console.log = log;
    console.error = error;
  }
}

/** stdout as the terminal shows it, each console.log a line. */
const stdout = (argv: string[], env: NodeJS.ProcessEnv): string =>
  jig(argv, env)
    .out.map((l) => `${l}\n`)
    .join("");

const tsv = (rows: string[][]): string => rows.map((r) => `${r.join("\t")}\n`).join("");

// size is 8 numbers in 10 values, the 80 percent rule's edge; tag is 7 in 10, below it.
const FIXTURE = tsv([
  ["date", "repo", "task", "coders", "findings", "confirmed", "size", "tag", "outcome"],
  ["2026-10-01", "jig", "a", "1", "4", "3", "1", "1", "done"],
  ["2026-10-02", "jig", "b", "2", "2", "2", "2", "2", "done"],
  ["2026-10-03", "web", "c", "0", "5", "1", "3", "3", "partial"],
  ["2026-10-05", "web", "d", "1", "", "0", "4", "4", "done"],
  ["2026-10-08", "jig", "e", "3", "1", "1", "5", "5", "failed"],
  ["2026-10-09", "api", "f", "1", "3", "3", "6", "6", "done"],
  ["2026-10-10", "api", "g", "2", "0", "0", "7", "7", "partial"],
  ["2026-10-12", "jig", "h", "0", "6", "5", "8", "a", "done"],
  ["2026-10-14", "web", "i", "1", "2", "1", "x", "b", ""],
  ["2026-10-15", "jig", "j", "4", "2", "2", "y", "c", "done"],
]);

/** A state directory holding the fixture as the log `fix`, and the fixture's own path. */
function withFixture(): { env: NodeJS.ProcessEnv; source: string } {
  const { env, dir } = fresh();
  const source = join(dir, "fixture.tsv");
  writeFileSync(source, FIXTURE);
  assert.equal(jig(["fix", "import", source], env).code, 0);
  return { env, source };
}

const ORCHESTRATE = [
  "date",
  "repo",
  "task",
  "explorers",
  "coders",
  "redos",
  "agent_tokens",
  "outcome",
  "reviewers",
  "findings",
  "confirmed",
  "missed",
  "gaps",
  "quality",
  "accepted",
  "fixed",
  "reverted",
  "chunks",
];

describe("the listing", () => {
  test("no log directory prints nothing and exits 0", () => {
    const { env } = fresh();
    assert.deepEqual(jig([], env), { code: 0, out: [], err: [] });
  });

  test("one line per log, sorted, with its rows and period, and - without a date column", () => {
    const { env } = withFixture();
    jig(["bare", "schema", "--columns", "task,n"], env);
    jig(["bare", "append", "task=x", "n=1"], env);
    assert.deepEqual(jig([], env).out, [
      "bare  rows 1  period -",
      "fix  rows 10  period 2026-10-01..2026-10-15",
    ]);
    assert.deepEqual(JSON.parse(jig(["--json"], env).out.join("\n")), [
      { name: "bare", rows: 1, period: null },
      { name: "fix", rows: 10, period: ["2026-10-01", "2026-10-15"] },
    ]);
  });
});

describe("schema", () => {
  test("declares a new log, then prints its columns", () => {
    const { env, dir } = fresh();
    const r = jig(["runs", "schema", "--columns", "date,task,n"], env);
    assert.deepEqual([r.code, r.out, r.err], [0, [], ["· runs: declared 3 columns"]]);
    assert.equal(readFileSync(logFile(dir, "runs"), "utf8"), "date\ttask\tn\n");
    assert.deepEqual(jig(["runs", "schema"], env).out, ["date", "task", "n"]);
    assert.deepEqual(JSON.parse(jig(["runs", "schema", "--json"], env).out.join("\n")), [
      "date",
      "task",
      "n",
    ]);
  });

  test("extends a log at the end, every row padded to the new width", () => {
    const { env, dir } = fresh();
    jig(["runs", "schema", "--columns", "a,b,c"], env);
    jig(["runs", "append", "a=1", "b=2"], env);
    const r = jig(["runs", "schema", "--columns", "a,b,c,d,e"], env);
    assert.deepEqual(r.err, ["· runs: added 2 columns"]);
    assert.equal(readFileSync(logFile(dir, "runs"), "utf8"), "a\tb\tc\td\te\n1\t2\t\t\t\n");
    assert.deepEqual(jig(["runs", "schema", "--columns", "a,b,c,d,e"], env).err, []);
  });

  test("refuses a reorder, a bad name and a column twice", () => {
    const { env } = fresh();
    jig(["runs", "schema", "--columns", "a,b,c"], env);
    assert.throws(
      () => jig(["runs", "schema", "--columns", "b,a,c,d"], env),
      (e: Error) =>
        e instanceof UsageError &&
        /column 1 is "b" here and "a" in runs; columns are only added at the end/.test(e.message),
    );
    assert.throws(() => jig(["runs", "schema", "--columns", "a,b"], env), UsageError);
    assert.throws(() => jig(["new", "schema", "--columns", "a,B"], env), UsageError);
    assert.throws(() => jig(["new", "schema", "--columns", "a,a"], env), UsageError);
  });

  test("of a log that does not exist is a failure naming the declaration", () => {
    const { env } = fresh();
    assert.throws(
      () => jig(["runs", "schema"], env),
      (e: Error) =>
        !(e instanceof UsageError) &&
        e.message.startsWith("no log runs; declare it with jig log runs schema"),
    );
  });
});

describe("append", () => {
  test("writes one full-width row under the header and says its number", () => {
    const { env, dir } = fresh();
    jig(["runs", "schema", "--columns", "date,task,n,outcome"], env);
    const r = jig(["runs", "append", "task=probe", "date=2026-10-27"], env);
    assert.deepEqual([r.code, r.out, r.err], [0, [], ["· runs: row 1"]]);
    assert.deepEqual(jig(["runs", "append", "n=2"], env).err, ["· runs: row 2"]);
    assert.equal(
      readFileSync(logFile(dir, "runs"), "utf8"),
      "date\ttask\tn\toutcome\n2026-10-27\tprobe\t\t\n\t\t2\t\n",
    );
  });

  test("turns a tab, a CR and a newline inside a value into spaces", () => {
    const { env, dir } = fresh();
    jig(["runs", "schema", "--columns", "task,n"], env);
    jig(["runs", "append", "task=a\tb\nc\r\nd", "n=1"], env);
    assert.equal(readFileSync(logFile(dir, "runs"), "utf8"), "task\tn\na b c  d\t1\n");
  });

  test("refuses an unknown column, a column twice, a pair without = and a missing log", () => {
    const { env } = fresh();
    jig(["runs", "schema", "--columns", "task,n"], env);
    assert.throws(
      () => jig(["runs", "append", "nope=1"], env),
      (e: Error) =>
        e instanceof UsageError && e.message === 'no column "nope" in runs; columns are task, n',
    );
    assert.throws(() => jig(["runs", "append", "n=1", "n=2"], env), UsageError);
    assert.throws(() => jig(["runs", "append", "n"], env), UsageError);
    assert.throws(() => jig(["other", "append", "n=1"], env), /^Error: no log other/);
  });
});

describe("import", () => {
  test("creates a log from a file's header and rows, cells kept as given", () => {
    const { env, dir } = fresh();
    const source = join(dir, "in.tsv");
    writeFileSync(source, "a\tb\n 1 \t2\n\n3\n");
    assert.deepEqual(jig(["runs", "import", source], env).err, ["· runs: imported 2 rows"]);
    assert.equal(readFileSync(logFile(dir, "runs"), "utf8"), "a\tb\n 1 \t2\n3\t\n");
  });

  test("appends under an existing log whose columns the file's header begins", () => {
    const { env, dir } = fresh();
    jig(["runs", "schema", "--columns", "a,b,c,d"], env);
    const source = join(dir, "in.tsv");
    writeFileSync(source, "a\tb\n1\t2\n");
    jig(["runs", "import", source], env);
    assert.equal(readFileSync(logFile(dir, "runs"), "utf8"), "a\tb\tc\td\n1\t2\t\t\n");
    writeFileSync(source, "a\tc\n1\t2\n");
    assert.throws(() => jig(["runs", "import", source], env), /column 2 is "c" in .* and "b"/);
  });

  test("refuses a row longer than the file's header with its line, and writes nothing", () => {
    const { env, dir } = fresh();
    const source = join(dir, "in.tsv");
    writeFileSync(source, "a\tb\n1\t2\n\n1\t2\t3\n");
    assert.throws(
      () => jig(["runs", "import", source], env),
      (e: Error) =>
        e instanceof UsageError && e.message === "line 4 has 3 fields, the header has 2",
    );
    assert.equal(existsSync(logFile(dir, "runs")), false);
  });

  test("pads rows of 8, 13 and 17 fields to the orchestrate header of 18", () => {
    const { env, dir } = fresh();
    const source = join(dir, "log.tsv");
    const row = (n: number): string[] =>
      ["2026-10-01", "jig", "task", "1", "1", "0", "100", "done", ...Array(10).fill("1")].slice(
        0,
        n,
      );
    writeFileSync(source, tsv([ORCHESTRATE, row(8), row(13), row(17), row(18)]));
    jig(["orchestrate", "import", source], env);
    const lines = readFileSync(logFile(dir, "orchestrate"), "utf8").trimEnd().split("\n");
    assert.deepEqual(parseHeader(lines[0]), ORCHESTRATE);
    for (const line of lines) assert.equal(line.split("\t").length, 18);
    assert.equal(lines[1], [...row(8), ...Array(10).fill("")].join("\t"));
  });
});

describe("the writers' lock", () => {
  test("a held lock makes append fail after the wait, and leaves the log as it was", () => {
    const { env, dir } = fresh();
    jig(["runs", "schema", "--columns", "task,n"], env);
    const file = logFile(dir, "runs");
    mkdirSync(`${file}.lock`);
    assert.throws(
      () => jig(["runs", "append", "task=x"], env, 60),
      (e: Error) =>
        !(e instanceof UsageError) &&
        e.message === `runs is locked by another jig; if none is running, remove ${file}.lock`,
    );
    assert.equal(readFileSync(file, "utf8"), "task\tn\n");
    assert.ok(existsSync(`${file}.lock`), "another's lock is not taken away");
  });

  test("a lock released while append waits lets the row through", async () => {
    const { env, dir } = fresh();
    jig(["runs", "schema", "--columns", "task,n"], env);
    const file = logFile(dir, "runs");
    mkdirSync(`${file}.lock`);
    // Another process, since this thread is blocked for as long as append waits.
    const holder = spawn(process.execPath, [
      "-e",
      "setTimeout(() => require('node:fs').rmdirSync(process.argv[1]), 200)",
      `${file}.lock`,
    ]);
    const started = Date.now();
    const r = jig(["runs", "append", "task=x"], env, 10_000);
    assert.ok(Date.now() - started >= 150, "append waited for the lock");
    assert.deepEqual([r.code, r.err], [0, ["· runs: row 1"]]);
    assert.equal(readFileSync(file, "utf8"), "task\tn\nx\t\n");
    await once(holder, "close");
  });

  test("the lock is gone after every writer, and after a usage error inside it", () => {
    const { env, dir } = fresh();
    const lock = `${logFile(dir, "runs")}.lock`;
    const source = join(dir, "in.tsv");
    writeFileSync(source, "task\tn\ny\t2\n");
    jig(["runs", "schema", "--columns", "task,n"], env);
    assert.equal(existsSync(lock), false, "after a declaration");
    jig(["runs", "append", "task=x"], env);
    assert.equal(existsSync(lock), false, "after an append");
    jig(["runs", "import", source], env);
    assert.equal(existsSync(lock), false, "after an import");
    jig(["runs", "schema", "--columns", "task,n,m"], env);
    assert.equal(existsSync(lock), false, "after an extension");
    assert.throws(() => jig(["runs", "append", "nope=1"], env), UsageError);
    assert.equal(existsSync(lock), false, "after a usage error");
  });
});

describe("the tally", () => {
  test("rows, period and per week, outcome counts and percents, the numeric columns", () => {
    const { env } = withFixture();
    assert.equal(
      stdout(["fix"], env),
      `rows 10  period 2026-10-01..2026-10-15  per week 4.7

done        6   60%
partial     2   20%
failed      1   10%
(blank)     1   10%

column     filled         sum       mean     median        max
coders         10          15        1.5        1.0          4
findings        9          25        2.8        2.0          6
confirmed      10          18        1.8        1.5          5
size            8          36        4.5        4.5          8
`,
    );
  });

  test("a column is numeric when 80 percent of its filled values are numbers", () => {
    const { header, rows } = readLog(FIXTURE);
    assert.deepEqual(numericColumns(header, rows, "date"), [
      "coders",
      "findings",
      "confirmed",
      "size",
    ]);
  });

  test("--where with =, !=, >= and <, every one holding", () => {
    const { env } = withFixture();
    const rows = (...where: string[]): string => jig(["fix", "--where", ...where], env).out[0];
    assert.match(rows("repo=web"), /^rows 3 /);
    assert.match(rows("repo!=jig"), /^rows 5 /);
    assert.match(rows("coders>=2"), /^rows 4 /);
    assert.match(rows("findings<3"), /^rows 5 /, "a blank is not a number, so not below 3");
    assert.match(
      jig(["fix", "--where", "coders>=1", "--where", "repo=jig"], env).out[0],
      /^rows 4 /,
    );
  });

  test("--ratio sums both sides over the rows that fill both", () => {
    const { env } = withFixture();
    const out = jig(["fix", "--ratio", "confirmed/findings"], env).out;
    assert.equal(out.at(-1), "confirmed/findings  18/25  72%  (9 rows)");
  });

  test("--by orders the groups by count, then by name", () => {
    const { env } = withFixture();
    const heads = (by: string): string[] =>
      jig(["fix", "--by", by], env).out.filter((l) => l.startsWith(`${by}=`));
    assert.deepEqual(heads("repo"), [
      "repo=jig  rows 5  done 4 failed 1",
      "repo=web  rows 3  partial 1 done 1 (blank) 1",
      "repo=api  rows 2  done 1 partial 1",
    ]);
    assert.deepEqual(heads("outcome"), [
      "outcome=done  rows 6  done 6",
      "outcome=partial  rows 2  partial 2",
      "outcome=(blank)  rows 1  (blank) 1",
      "outcome=failed  rows 1  failed 1",
    ]);
  });

  test("--split tallies before the day and from it on", () => {
    const { env } = withFixture();
    const out = jig(["fix", "--split", "2026-10-09"], env).out;
    assert.equal(out[0], "== before 2026-10-09");
    assert.equal(out[1], "rows 5  period 2026-10-01..2026-10-08  per week 4.4");
    const since = out.indexOf("\n== since 2026-10-09");
    assert.ok(since > 0);
    assert.equal(out[since + 1], "rows 5  period 2026-10-09..2026-10-15  per week 5.0");
  });

  test("--show prints the rows' date and the columns named, after --where", () => {
    const { env } = withFixture();
    assert.deepEqual(jig(["fix", "--where", "repo=web", "--show", "task", "outcome"], env).out, [
      "rows 3  period 2026-10-03..2026-10-14  per week 1.8",
      "2026-10-03  c  partial",
      "2026-10-05  d  done",
      "2026-10-14  i  ",
    ]);
  });

  test("--since and --until keep the days between, both included", () => {
    const { env } = withFixture();
    assert.match(
      jig(["fix", "--since", "2026-10-05", "--until", "2026-10-10"], env).out[0],
      /^rows 4  period 2026-10-05\.\.2026-10-10 /,
    );
  });

  test("--bars prints the outcome and the --by panels", () => {
    const { env } = withFixture();
    assert.equal(
      stdout(["fix", "--by", "repo", "--bars"], env),
      "OUTCOME\ndone 6\npartial 2\nfailed 1\n(blank) 1\n\nREPO\njig 5\nweb 3\napi 2\n",
    );
    assert.match(
      stdout(["fix", "--split", "2026-10-09", "--bars"], env),
      /^OUTCOME BEFORE 2026-10-09\n[\s\S]*\n\nOUTCOME SINCE 2026-10-09\n/,
    );
  });

  test("--json holds runlog.py's keys, in its order, a group named 0 included", () => {
    const { env } = withFixture();
    const res = JSON.parse(stdout(["fix", "--json", "--ratio", "confirmed/findings"], env));
    assert.deepEqual(Object.keys(res), [
      "rows",
      "period",
      "per_week",
      "outcome",
      "numeric",
      "ratios",
      "by",
    ]);
    assert.deepEqual(res.numeric.findings, {
      filled: 9,
      sum: 25,
      mean: 2.7777777777777777,
      median: 2,
      max: 6,
    });
    assert.deepEqual(res.ratios["confirmed/findings"], { a: 18, b: 25, rows: 9, percent: 72 });
    // findings groups as 2, (blank), 0, 1, …; an object would hoist 0 and 1 above (blank).
    const text = stdout(["fix", "--json", "--by", "findings"], env);
    assert.ok(text.indexOf('"(blank)": {') < text.indexOf('"0": {'), "(blank) is kept before 0");
    const split = JSON.parse(stdout(["fix", "--json", "--split", "2026-10-09"], env));
    assert.deepEqual(Object.keys(split), ["before 2026-10-09", "since 2026-10-09", "moved"]);
    assert.deepEqual(Object.keys(split.moved), [
      "outcome=done",
      "outcome=partial",
      "outcome=failed",
      "outcome=(blank)",
      "coders",
      "findings",
      "confirmed",
      "size",
    ]);
    const size = split.moved.size;
    assert.deepEqual([size.n, size.mean, size.diff, size.verdict], [[5, 3], [3, 7], 4, "moved"]);
  });

  test("--split ends with what moved: each share, mean and ratio through the comparator", () => {
    const { env } = withFixture();
    const out = jig(["fix", "--split", "2026-10-09", "--ratio", "confirmed/findings"], env).out;
    assert.deepEqual(out.slice(out.indexOf("\n== moved, since less before [95% interval]") + 1), [
      "outcome=done        0.60 → 0.60  +0.00 [-0.54,+0.54]  noise, the shares are equal",
      "outcome=partial     0.20 → 0.20  +0.00 [-0.54,+0.54]  noise, the shares are equal",
      "outcome=failed      0.20 → 0.00  -0.20 [-0.70,+0.37]  noise, too small to tell against the 5 rows before, however many follow",
      "outcome=(blank)     0.00 → 0.20  +0.20 [-0.37,+0.70]  noise, too small to tell against the 5 rows before, however many follow",
      "coders              1.40 → 1.60  +0.20 [-2.16,+2.56]  noise, too small to tell against the 5 rows before, however many follow",
      "findings            3.00 → 2.60  -0.40 [-4.66,+3.86]  noise, too small to tell against the 4 rows before, however many follow",
      "confirmed           1.40 → 2.20  +0.80 [-1.98,+3.58]  noise, too small to tell against the 5 rows before, however many follow",
      "size                 3.0 → 7.0   +4.0 [+0.1,+7.9]     moved",
      "confirmed/findings  0.58 → 0.85  +0.26 [-0.46,+0.99]  noise, too small to tell against the 4 rows before, however many follow",
    ]);
  });

  test("a split with nothing on one side, or under --show, has nothing that moved", () => {
    const { env } = withFixture();
    const moved = (flags: string[]): boolean =>
      jig(["fix", ...flags], env).out.some((l) => l.includes("== moved"));
    assert.ok(moved(["--split", "2026-10-09"]));
    assert.ok(!moved(["--split", "2026-10-01"]));
    assert.ok(!moved(["--split", "2026-10-09", "--show", "task"]));
    assert.ok(!moved([]));
    const all = JSON.parse(stdout(["fix", "--json", "--split", "2026-10-01"], env));
    assert.deepEqual(all.moved, {});
  });

  test("two sides with one row each are too few, and a side of one shows no interval", () => {
    const { env } = fresh();
    jig(["runs", "schema", "--columns", "date,minutes"], env);
    jig(["runs", "append", "date=2026-10-01", "minutes=4"], env);
    jig(["runs", "append", "date=2026-10-02", "minutes=7"], env);
    assert.deepEqual(jig(["runs", "--split", "2026-10-02"], env).out.slice(-2), [
      "\n== moved, since less before [95% interval]",
      "minutes  4.0 → 7.0  +3.0  too few, one row before shows no spread to tell by",
    ]);
  });

  test("a header-only log is rows 0 and nothing else", () => {
    const { env } = fresh();
    jig(["runs", "schema", "--columns", "date,outcome,n"], env);
    assert.equal(stdout(["runs"], env), "rows 0\n");
  });

  test("--where on an unknown column and --split with no date column are usage errors", () => {
    const { env } = withFixture();
    assert.throws(() => jig(["fix", "--where", "nope=1"], env), UsageError);
    assert.throws(() => jig(["fix", "--where", "coders>=many"], env), UsageError);
    jig(["bare", "schema", "--columns", "task,n"], env);
    jig(["bare", "append", "task=x", "n=1"], env);
    assert.throws(
      () => jig(["bare", "--split", "2026-10-09"], env),
      (e: Error) => e instanceof UsageError && /no date column/.test(e.message),
    );
  });

  test("an unknown action, a bad name and a flag the action does not read are usage errors", () => {
    const { env } = withFixture();
    assert.throws(
      () => jig(["fix", "frob"], env),
      /unknown action "frob"; append, schema or import/,
    );
    assert.throws(() => jig(["Fix"], env), UsageError);
    assert.throws(() => jig(["fix", "append", "--by", "repo", "task=x"], env), UsageError);
    assert.throws(() => jig(["fix", "--columns", "a"], env), UsageError);
  });
});

// runlog.py's output on FIXTURE, written to fixture.tsv, pasted as it printed it on
// Python 3.13; its stderr was empty each time. The script is not run here, so the match
// holds on a machine that has neither it nor python3.
const GOLDEN: { flags: string[]; stdout: string; stderr: string }[] = [
  // python3 -I runlog.py fixture.tsv
  {
    flags: [],
    stdout: `rows 10  period 2026-10-01..2026-10-15  per week 4.7

done        6   60%
partial     2   20%
failed      1   10%
(blank)     1   10%

column     filled         sum       mean     median        max
coders         10          15        1.5        1.0          4
findings        9          25        2.8        2.0          6
confirmed      10          18        1.8        1.5          5
size            8          36        4.5        4.5          8
`,
    stderr: "",
  },
  // python3 -I runlog.py fixture.tsv --ratio confirmed/findings --by repo
  {
    flags: ["--ratio", "confirmed/findings", "--by", "repo"],
    stdout: `rows 10  period 2026-10-01..2026-10-15  per week 4.7

done        6   60%
partial     2   20%
failed      1   10%
(blank)     1   10%

column     filled         sum       mean     median        max
coders         10          15        1.5        1.0          4
findings        9          25        2.8        2.0          6
confirmed      10          18        1.8        1.5          5
size            8          36        4.5        4.5          8

confirmed/findings  18/25  72%  (9 rows)

repo=jig  rows 5  done 4 failed 1
  coders  mean 2.0  median 2.0
  findings  mean 3.0  median 2.0
  confirmed  mean 2.6  median 2.0
  size  mean 4.0  median 3.5

repo=web  rows 3  partial 1 done 1 (blank) 1
  coders  mean 0.7  median 1.0
  findings  mean 3.5  median 3.5
  confirmed  mean 0.7  median 1.0
  size  mean 3.5  median 3.5

repo=api  rows 2  done 1 partial 1
  coders  mean 1.5  median 1.5
  findings  mean 1.5  median 1.5
  confirmed  mean 1.5  median 1.5
  size  mean 6.5  median 6.5
`,
    stderr: "",
  },
  // python3 -I runlog.py fixture.tsv --where repo=web --show task
  {
    flags: ["--where", "repo=web", "--show", "task"],
    stdout: `rows 3  period 2026-10-03..2026-10-14  per week 1.8
2026-10-03  c
2026-10-05  d
2026-10-14  i
`,
    stderr: "",
  },
  // python3 -I runlog.py fixture.tsv --split 2026-10-09
  {
    flags: ["--split", "2026-10-09"],
    stdout: `== before 2026-10-09
rows 5  period 2026-10-01..2026-10-08  per week 4.4

done        3   60%
partial     1   20%
failed      1   20%

column     filled         sum       mean     median        max
coders          5           7        1.4        1.0          3
findings        4          12        3.0        3.0          5
confirmed       5           7        1.4        1.0          3
size            5          15        3.0        3.0          5

== since 2026-10-09
rows 5  period 2026-10-09..2026-10-15  per week 5.0

done        3   60%
partial     1   20%
(blank)     1   20%

column     filled         sum       mean     median        max
coders          5           8        1.6        1.0          4
findings        5          13        2.6        2.0          6
confirmed       5          11        2.2        2.0          5
size            3          21        7.0        7.0          8
`,
    stderr: "",
  },
];

/** What `--split` prints after runlog.py's two tables, which had no third block. */
const MOVED = `
== moved, since less before [95% interval]
outcome=done     0.60 → 0.60  +0.00 [-0.54,+0.54]  noise, the shares are equal
outcome=partial  0.20 → 0.20  +0.00 [-0.54,+0.54]  noise, the shares are equal
outcome=failed   0.20 → 0.00  -0.20 [-0.70,+0.37]  noise, too small to tell against the 5 rows before, however many follow
outcome=(blank)  0.00 → 0.20  +0.20 [-0.37,+0.70]  noise, too small to tell against the 5 rows before, however many follow
coders           1.40 → 1.60  +0.20 [-2.16,+2.56]  noise, too small to tell against the 5 rows before, however many follow
findings         3.00 → 2.60  -0.40 [-4.66,+3.86]  noise, too small to tell against the 4 rows before, however many follow
confirmed        1.40 → 2.20  +0.80 [-1.98,+3.58]  noise, too small to tell against the 5 rows before, however many follow
size              3.0 → 7.0   +4.0 [+0.1,+7.9]     moved
`;

describe("the tally prints what runlog.py printed", () => {
  for (const { flags, stdout: want, stderr } of GOLDEN) {
    test(`flags: ${flags.join(" ") || "none"}`, () => {
      const { env } = withFixture();
      const r = jig(["fix", ...flags], env);
      // The script's text to the byte, and under a split the comparator's block after it.
      const then = flags.includes("--split") ? MOVED : "";
      assert.equal(r.out.map((l) => `${l}\n`).join(""), want + then);
      assert.equal(r.err.map((l) => `${l}\n`).join(""), stderr);
    });
  }
});

describe("jig log under node", () => {
  const MAIN = join(ROOT, "src", "main.mts");
  const { env } = fresh();
  const spawn = (...args: string[]) =>
    spawnSync(process.execPath, [MAIN, "log", ...args], { encoding: "utf8", env });

  test("a log that does not exist is exit 1, an unknown action exit 2", () => {
    const missing = spawn("nope");
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /✗ no log nope; declare it with jig log nope schema --columns/);
    const action = spawn("orchestrate", "frob");
    assert.equal(action.status, 2);
    assert.match(action.stderr, /✗ usage: unknown action "frob"/);
  });
});
