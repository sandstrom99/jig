// compare.test.mts: `jig compare` on sets typed after its flags, on files in a temporary
// directory and on stdin, with the CLI spawned for what it prints and how it exits. What
// the comparator makes of two sets is held in src/lib/stats.test.mts; here it is what the
// verb reads, pairs and prints.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import { ROOT } from "../lib/paths.mts";
import { runSync } from "../lib/proc.mts";
import { compare as compareSets, comparePaired } from "../lib/stats.mts";
import { pairs, parse, report, run, typed } from "./compare.mts";

const MAIN = join(ROOT, "src", "main.mts");
const dir = mkdtempSync(join(tmpdir(), "jig-compare-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A file of the temporary directory holding `text`; its path. */
function file(named: string, text: string): string {
  const path = join(dir, named);
  writeFileSync(path, text);
  return path;
}

/** `jig compare …` as the CLI runs it: the exit code and each stream's lines. */
function jig(argv: string[], input = ""): { status: number | null; out: string[]; err: string[] } {
  const r = runSync(process.execPath, [MAIN, "compare", ...argv], { input });
  const lines = (s: string): string[] => (s === "" ? [] : s.replace(/\n$/, "").split("\n"));
  return { status: r.status, out: lines(r.stdout), err: lines(r.stderr) };
}

describe("two sets typed after their flags", () => {
  test("the three answers: a line a side, then the verdict, the difference and its interval", () => {
    const r = jig([
      "--before",
      "41",
      "38",
      "44",
      "40",
      "39",
      "43",
      "--after",
      "31,35,29",
      "33 30",
      "34",
    ]);
    assert.deepEqual(r, {
      status: 0,
      out: ["before   n 6   mean 40.8", "after    n 6   mean 32.0", "moved    -8.8 [-12.3,-5.4]"],
      err: [],
    });
  });

  test("under anything but moved the third answer follows the interval", () => {
    assert.deepEqual(jig(["--before", "8", "5", "--after", "8", "11"]).out, [
      "before   n 2   mean 6.5",
      "after    n 2   mean 9.5",
      "too few  +3.0 [-24.0,+30.0]; about 10 a side would tell a difference this size, 8 more each",
    ]);
  });

  test("one number a side names no size, only the least that tells anything", () => {
    assert.deepEqual(jig(["--before", "5", "--after", "7"]).out, [
      "before   n 1   mean 5.0",
      "after    n 1   mean 7.0",
      "too few  +2.0; neither side shows a spread to size by, and 4 a side is the least that tells anything",
    ]);
  });

  test("sizes of two widths line up, and a side past what it takes is not asked for more", () => {
    assert.deepEqual(
      jig(["--before", "11", "11", "--after", "8", "5", "8", "9", "5", "3", "5", "4", "8", "11"])
        .out,
      [
        "before   n  2   mean 11.0",
        "after    n 10   mean  6.6",
        "noise    -4.4 [-14.6,+5.8]; about 3 runs before would tell a difference this size, 1 more",
      ],
    );
  });

  test("nothing but 0 and 1 is printed as the share it is", () => {
    assert.deepEqual(jig(["--before", "1,1,0,1,1,1,0,1,1,0", "--after", "1", "1", "1", "1"]).out, [
      "before   n 10   share 0.70",
      "after    n  4   share 1.00",
      "noise    +0.30 [-0.34,+0.65]; about 43 a side would tell a difference this size, 33 and 39 more",
    ]);
  });

  test("a number below zero is a number, not a flag", () => {
    assert.equal(
      jig(["--before", "-3", "-2", "-4", "-3", "--after", "1", "2", "1", "2"]).out[2],
      "moved    +4.5 [+2.9,+6.1]",
    );
  });

  test("--json is the comparator's answer, with how many more each side would take", () => {
    const r = jig(["--before", "8", "5", "--after", "8", "11", "--json"]);
    assert.equal(r.status, 0);
    const data = JSON.parse(r.out.join("\n"));
    assert.deepEqual(Object.keys(data), [
      "paired",
      "share",
      "n",
      "mean",
      "diff",
      "low",
      "high",
      "verdict",
      "need",
      "more",
    ]);
    assert.deepEqual(
      [data.paired, data.n, data.mean, data.diff, data.verdict, data.need, data.more],
      [false, [2, 2], [6.5, 9.5], 3, "too few", [10, 10], [8, 8]],
    );
    assert.deepEqual(typed(["1,2", " 3 ", ""], "before"), [
      { label: "", value: 1 },
      { label: "", value: 2 },
      { label: "", value: 3 },
    ]);
  });
});

describe("two sets as files", () => {
  const before = file("before.txt", "41\n38\n\n44\n40\n39\n43\n");
  const afterIt = file("after.txt", "run-1 31\nrun-2 35\nrun-3 29\nrun-4 33\nrun-5 30\nrun-6 34\n");

  test("the number is the last word of a line, and what stands before it is its label", () => {
    assert.deepEqual(parse("a b 3\n\n  7.5  \nlast -1e2\n", "f"), [
      { label: "a b", value: 3 },
      { label: "", value: 7.5 },
      { label: "last", value: -100 },
    ]);
    assert.equal(jig([before, afterIt]).out[2], "moved    -8.8 [-12.3,-5.4]");
  });

  test("one of the two may be stdin", () => {
    assert.equal(
      jig(["-", afterIt], "41\n38\n44\n40\n39\n43\n").out[2],
      "moved    -8.8 [-12.3,-5.4]",
    );
    assert.equal(jig([before, "-"], "31 35\n").status, 0);
  });

  test("text that is not a number is refused with the line it stands on", () => {
    const bad = file("bad.txt", "3\n4\nfive\n");
    const r = jig([bad, afterIt]);
    assert.equal(r.status, 2);
    assert.deepEqual(r.out, []);
    assert.match(r.err[0]!, /usage: .*bad\.txt:3: "five" is not a number$/);
    assert.match(
      jig(["--before", "3", "x", "--after", "1"]).err[0]!,
      /--before: "x" is not a number$/,
    );
    assert.match(jig(["--before", "3", "--after", "Infinity"]).err[0]!, /is not a number$/);
  });
});

describe("--paired", () => {
  const one = "billing 1\nexport 0.67\nlogin 1\nsearch 0.33\nsignup 1\nupload 1\n";
  const two = "billing 1\nexport 0.33\nlogin 1\nsearch 0\nsignup 0.67\nupload 1\n";

  test("lines that open with a label pair by label, in whatever order each set holds them", () => {
    const shuffled = two.trim().split("\n").reverse().join("\n");
    const r = jig([file("p1.txt", one), file("p2.txt", shuffled), "--paired"]);
    const c = comparePaired([1, 0.67, 1, 0.33, 1, 1], [1, 0.33, 1, 0, 0.67, 1]);
    assert.deepEqual(r.out, report(c));
    assert.match(r.out[0]!, /^before {3}pairs 6 {3}mean /);
    assert.deepEqual(r.err, []);
  });

  test("a label's numbers are averaged first, and a label one set lacks is left out and counted", () => {
    const p = pairs(
      parse("a 1\na 3\nb 5\nonly-here 9\n", "x"),
      parse("b 6\na 4\nonly-there 0\nalso-there 0\n", "y"),
    );
    assert.deepEqual(p, { before: [2, 5], after: [4, 6], lone: 3 });
    const r = jig([file("l1.txt", `${one}gone 1\n`), file("l2.txt", `${two}new 0\n`), "--paired"]);
    assert.equal(r.status, 0);
    assert.deepEqual(r.err, ["· 2 labels have no pair in the other set and are left out"]);
    assert.deepEqual(jig([file("s1.txt", `${one}gone 1\n`), file("s2.txt", two), "--paired"]).err, [
      "· 1 label has no pair in the other set and is left out",
    ]);
  });

  test("bare numbers pair by position, and want two sets of one size", () => {
    const r = jig(["--before", "1,1,1,1,1,1", "--after", "1,1,0,1,1,1", "--paired"]);
    assert.deepEqual(r.out, [
      "before   pairs 6   mean 1.00",
      "after    pairs 6   mean 0.83",
      "noise    -0.17 [-0.60,+0.26]; about 50 pairs would tell a difference this size, 44 more",
    ]);
    assert.throws(
      () => pairs(typed(["1", "2"], "before"), typed(["1"], "after")),
      /one size, not 2 and 1/,
    );
  });

  test("one pair has no interval, and no size is named from it", () => {
    assert.deepEqual(jig(["--before", "5", "--after", "7", "--paired"]).out, [
      "before   pairs 1   mean 5.0",
      "after    pairs 1   mean 7.0",
      "too few  +2.0; one pair shows no spread to size by, and 6 pairs are the least that tell anything",
    ]);
  });

  test("the same numbers read loose and read as pairs are two answers", () => {
    const [a, b] = [
      [3, 9, 5, 12, 7, 10],
      [4, 10, 6, 13, 8, 11],
    ];
    assert.equal(compareSets(a, b).verdict, "noise");
    assert.equal(comparePaired(a, b).verdict, "moved");
  });

  test("labels on one set only, or on some lines only, are refused", () => {
    assert.throws(() => pairs(parse("a 1\nb 2\n", "x"), parse("1\n2\n", "y")), UsageError);
    assert.throws(
      () => pairs(parse("a 1\n2\n", "x"), parse("a 1\nb 2\n", "y")),
      /lines with a label and lines without/,
    );
  });

  test("no label in both sets is an error, not a usage error", () => {
    const r = jig([file("n1.txt", "a 1\n"), file("n2.txt", "b 1\n"), "--paired"]);
    assert.equal(r.status, 1);
    assert.match(r.err.at(-1)!, /no label is in both sets/);
  });
});

describe("what it refuses", () => {
  test("one flag without the other, a flag beside a file, one file or three", () => {
    for (const argv of [
      ["--before", "1", "2"],
      ["--after", "1", "2"],
      ["--before", "1", "--after", "2", "extra.txt"],
      ["only.txt"],
      ["a.txt", "b.txt", "c.txt"],
      [],
    ])
      assert.throws(() => run(argv), UsageError, argv.join(" "));
  });

  test("both sets on stdin, a file that is not there, a set with no number", () => {
    assert.throws(() => run(["-", "-"]), /only one set can be stdin/);
    assert.throws(() => run([join(dir, "missing.txt"), "-"], () => "1\n"), /cannot read/);
    assert.throws(() => run(["--before", "", "--after", "1"]), /the first set holds no number/);
    assert.throws(
      () => run(["-", file("some.txt", "1\n2\n")], () => "\n\n"),
      /the first set holds no number/,
    );
    assert.equal(jig(["--before", "1", "--after"]).status, 2);
  });
});
