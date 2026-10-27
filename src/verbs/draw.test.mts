// draw.test.mts: `jig draw` and its kinds on input handed in as text, never the real stdin. The golden
// tests hold the CLI's stdout and stderr byte for byte to what the Python script it
// replaced printed for the same input, pasted in as it was.

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import { ROOT } from "../lib/paths.mts";
import { runSync } from "../lib/proc.mts";
import { parse, parseTree, run } from "./draw.mts";

const MAIN = join(ROOT, "src", "main.mts");
const IN = "UPDATES MERGED\nstaging 35\nproduction 21\n\nPER MONTH\nbefore 12\nnow ~45\n";
const b = (n: number): string => "█".repeat(n);

/** The panel lines for IN, with `n` blocks per row. */
const panels = (n: [number, number, number, number]): string[] => [
  `UPDATES MERGED   staging      35  ${b(n[0])}`,
  `                 production   21  ${b(n[1])}`,
  "",
  `PER MONTH        before       12  ${b(n[2])}`,
  `                 now         ~45  ${b(n[3])}`,
];

/** `run` of the bars kind on `input` as stdin, with stdout and stderr captured line by line. */
function bars(argv: string[], input: string): { code: number; out: string[]; err: string[] } {
  return draw(["bars", ...argv], input);
}

/** `run` on `input` as stdin, with stdout and stderr captured line by line. */
function draw(argv: string[], input: string): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(...l.split("\n"));
  console.error = (l: string) => err.push(l);
  try {
    return { code: run(argv, () => input), out, err };
  } finally {
    console.log = log;
    console.error = error;
  }
}

test("no kind, or a kind that does not exist, is a usage error naming the kinds", () => {
  assert.throws(() => draw([], IN), { message: "jig draw <kind>; kinds: bars, tree" });
  assert.throws(() => draw(["pie"], IN), { message: 'unknown kind "pie"; kinds: bars, tree' });
  for (const argv of [[], ["pie"], ["--width", "10"]])
    assert.throws(() => draw(argv, IN), UsageError, argv.join(" "));
});

test("the bars kind draws, and a second positional after it is a usage error", () => {
  assert.equal(draw(["bars"], IN).code, 0);
  assert.throws(() => draw(["bars", "extra"], IN), UsageError);
});

test("two panels share one column layout, and a ~ value draws as its number", () => {
  const { code, out, err } = bars([], IN);
  assert.equal(code, 0);
  assert.deepEqual(out, panels([24, 14, 6, 24]));
  assert.deepEqual(err, ["UPDATES MERGED: 1 block = 1.45833", "PER MONTH: 1 block = 1.875"]);
});

test("--width sets the longest bar of each panel", () => {
  const { out, err } = bars(["--width", "10"], IN);
  assert.deepEqual(out, panels([10, 6, 3, 10]));
  assert.deepEqual(err, ["UPDATES MERGED: 1 block = 3.5", "PER MONTH: 1 block = 4.5"]);
});

test("--per fixes one scale for every panel", () => {
  const { out, err } = bars(["--per", "5"], IN);
  assert.deepEqual(out, panels([7, 4, 2, 9]));
  assert.deepEqual(err, ["UPDATES MERGED: 1 block = 5", "PER MONTH: 1 block = 5"]);
});

test("a positive value never vanishes, and zero draws nothing", () => {
  const { out } = bars([], "T\nbig 1000\nsmall 1\nnone 0\n");
  assert.deepEqual(out, [
    `T   big    1000  ${b(24)}`,
    `    small     1  ${b(1)}`,
    "    none      0",
  ]);
});

test("a label keeps its inner spaces; the value is what follows the last one", () => {
  assert.deepEqual(parse("T\nmerged by hand  ~3\n"), [
    { title: "T", rows: [{ label: "merged by hand", raw: "~3", value: 3 }] },
  ]);
});

test("no panels, a line with no value and a value that is not a number fail", () => {
  assert.throws(() => bars([], " \n\n"), { message: "no panels on stdin" });
  assert.throws(() => bars([], "T\nstaging\n"), { message: "no value on line 'staging'" });
  assert.throws(() => bars([], "T\nstaging x\n"), {
    message: "'x' is not a number on line 'staging x'",
  });
  assert.throws(() => bars([], "T\nit's 0x10\n"), {
    message: `'0x10' is not a number on line "it's 0x10"`,
  });
});

test("a bad --width, a bad --per or a positional is a usage error", () => {
  for (const argv of [["--width", "x"], ["--width", "0"], ["--per", "x"], ["extra"]])
    assert.throws(() => bars(argv, IN), UsageError, argv.join(" "));
});

const GOLDEN = `${IN}\nWITH ODDITIES\nnot much 0.4\n  spaced   out   1_000\nneg -3\n`;

/** Lines as a stream prints them, each ending in a newline. */
const printed = (lines: string[]): string => lines.map((l) => `${l}\n`).join("");

/** `jig draw bars …` on GOLDEN as the CLI runs it, held to what the script printed. */
function golden(argv: string[], stdout: string[], stderr: string[]): void {
  const r = runSync(process.execPath, [MAIN, "draw", "bars", ...argv], { input: GOLDEN });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, printed(stdout));
  assert.equal(r.stderr, printed(stderr));
}

test("golden: jig draw bars prints what bars.py printed", () => {
  // python3 -I bars.py < GOLDEN: stdout, then stderr.
  golden(
    [],
    [
      "UPDATES MERGED   staging          35  ████████████████████████",
      "                 production       21  ██████████████",
      "",
      "PER MONTH        before           12  ██████",
      "                 now             ~45  ████████████████████████",
      "",
      "WITH ODDITIES    not much        0.4  █",
      "                 spaced   out  1_000  ████████████████████████",
      "                 neg              -3",
    ],
    [
      "UPDATES MERGED: 1 block = 1.45833",
      "PER MONTH: 1 block = 1.875",
      "WITH ODDITIES: 1 block = 41.6667",
    ],
  );
});

test("golden: jig draw bars --width 10 prints what bars.py --width 10 printed", () => {
  // python3 -I bars.py --width 10 < GOLDEN: stdout, then stderr.
  golden(
    ["--width", "10"],
    [
      "UPDATES MERGED   staging          35  ██████████",
      "                 production       21  ██████",
      "",
      "PER MONTH        before           12  ███",
      "                 now             ~45  ██████████",
      "",
      "WITH ODDITIES    not much        0.4  █",
      "                 spaced   out  1_000  ██████████",
      "                 neg              -3",
    ],
    ["UPDATES MERGED: 1 block = 3.5", "PER MONTH: 1 block = 4.5", "WITH ODDITIES: 1 block = 100"],
  );
});

const TREE = [
  "src/",
  "    verbs/   one file per verb, its test beside it",
  "    lib/         what two verbs need",
  "plugins/jig/  the skills and agents the verbs serve",
].join("\n");

const TREE_DRAWN = [
  "src/",
  "  verbs/      one file per verb, its test beside it",
  "  lib/        what two verbs need",
  "plugins/jig/  the skills and agents the verbs serve",
];

test("a tree comes out two spaces a level, its comments in one column", () => {
  const { code, out, err } = draw(["tree"], TREE);
  assert.equal(code, 0);
  assert.deepEqual(out, TREE_DRAWN);
  assert.deepEqual(err, []);
});

test("a drawn tree drawn again is unchanged", () => {
  assert.deepEqual(draw(["tree"], TREE_DRAWN.join("\n")).out, TREE_DRAWN);
});

test("a dedent returns to the level it matches, however deep the levels were", () => {
  const nodes = parseTree("a\n      b\n          c\n      d\ne\n", false);
  assert.deepEqual(
    nodes.map((n) => n && n.depth),
    [0, 1, 2, 1, 0],
  );
});

test("an entry keeps its single spaces; the comment starts at the first run of two", () => {
  assert.deepEqual(parseTree("merged by hand  twice  over\n", false), [
    { mark: "", depth: 0, entry: "merged by hand", note: "twice  over" },
  ]);
});

test("a blank line starts a new tree; the comments of both share a column an uncommented entry does not set", () => {
  const { out } = draw(["tree"], "\n\na  x\n\n\nlonger\n  b  y\n\n");
  assert.deepEqual(out, ["a    x", "", "longer", "  b  y"]);
});

test("--diff keeps the marker column and indents what follows it", () => {
  const input = [
    " submitForm",
    "   createSession",
    "-    persistPrompt      old",
    "+    expandSkillMention  new",
    "     launchAgent",
  ].join("\n");
  assert.deepEqual(draw(["tree", "--diff"], input).out, [
    " submitForm",
    "   createSession",
    "-    persistPrompt       old",
    "+    expandSkillMention  new",
    "     launchAgent",
  ]);
});

test("a tree with no lines, a tab, a stray indent or a bare --diff line fails", () => {
  assert.throws(() => draw(["tree"], " \n\n"), { message: "no tree on stdin" });
  assert.throws(() => draw(["tree"], "a\n\tb\n"), {
    message: "indent with spaces, not tabs: '\\tb'",
  });
  assert.throws(() => draw(["tree"], "a\n    b\n  c\n"), {
    message: "indent matches no level above: '  c'",
  });
  assert.throws(() => draw(["tree", "--diff"], " a\nb\n"), {
    message: "under --diff a line opens with a space, + or -: 'b'",
  });
});

test("a flag of the other kind is a usage error", () => {
  assert.throws(() => draw(["tree", "--width", "10"], TREE), UsageError);
  assert.throws(() => draw(["bars", "--diff"], IN), UsageError);
  assert.throws(() => draw(["tree", "extra"], TREE), UsageError);
});

test("jig draw tree draws from the real stdin", () => {
  const r = runSync(process.execPath, [MAIN, "draw", "tree"], { input: TREE });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, printed(TREE_DRAWN));
  assert.equal(r.stderr, "");
});
