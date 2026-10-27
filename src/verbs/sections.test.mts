// sections.test.mts: `jig sections` on Markdown files written to a temporary directory.
// The golden tests hold the CLI's stdout and stderr byte for byte to what the Python script
// it replaced printed for the same file, pasted in as it was.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import { ROOT } from "../lib/paths.mts";
import { runSync } from "../lib/proc.mts";
import { labelOf, run } from "./sections.mts";

const MAIN = join(ROOT, "src", "main.mts");
const dir = mkdtempSync(join(tmpdir(), "sections-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** `text` written to a file of its own in the temporary directory; its path. */
let files = 0;
function md(text: string): string {
  const path = join(dir, `${++files}.md`);
  writeFileSync(path, text);
  return path;
}

const SKILL = md(
  [
    "---",
    "name: demo",
    "description: words that are not counted",
    "---",
    "Intro has four words.",
    "",
    "## First section: here!",
    "one two three",
    "```md",
    "## not a heading",
    "```",
    "### Sub heading",
    "four five",
    "",
    "## abcdefghij abcdefghij abcdefg xyz.",
    "six",
    "",
  ].join("\n"),
);

/** `run` with stdout and stderr captured line by line. */
function sections(argv: string[]): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(...l.split("\n"));
  console.error = (l: string) => err.push(l);
  try {
    return { code: run(argv), out, err };
  } finally {
    console.log = log;
    console.error = error;
  }
}

test("frontmatter is skipped, and a heading inside a fence is text", () => {
  const { code, out } = sections([SKILL]);
  assert.equal(code, 0);
  // The fence lines and the `###` line are words of the section they sit in.
  assert.deepEqual(out, [
    "WORDS BY SECTION",
    "(intro) 4",
    "First section: here 14",
    "abcdefghij abcdefghij abcdefg 1",
  ]);
});

test("the total goes to stderr, in text and in --json alike", () => {
  assert.deepEqual(sections([SKILL]).err, ["total 19 words, 3 sections"]);
  assert.deepEqual(sections([SKILL, "--json"]).err, ["total 19 words, 3 sections"]);
});

test("--level 3 starts sections at ### and counts ## lines as words", () => {
  assert.deepEqual(sections([SKILL, "--level", "3"]).out, [
    "WORDS BY SECTION",
    "(intro) 17",
    "Sub heading 8",
  ]);
});

test("an intro with no words is left out, and a section with none is kept", () => {
  const { out, err } = sections([md("\n## Only\nword word\n## Empty\n")]);
  assert.deepEqual(out, ["WORDS BY SECTION", "Only 2", "Empty 0"]);
  assert.deepEqual(err, ["total 2 words, 2 sections"]);
});

test("a label loses closing punctuation and is cut at 30 characters", () => {
  assert.equal(labelOf("  Done.  "), "Done");
  assert.equal(labelOf("Why?!:"), "Why");
  assert.equal(labelOf("abcdefghij abcdefghij abcdefg xyz"), "abcdefghij abcdefghij abcdefg");
  assert.equal(labelOf("🎉".repeat(31)), "🎉".repeat(30));
  assert.equal(labelOf(" !!! "), "(untitled)");
});

test("--json prints each section and its words, indented by one", () => {
  const { out } = sections([SKILL, "--json"]);
  const want = [
    { section: "(intro)", words: 4 },
    { section: "First section: here", words: 14 },
    { section: "abcdefghij abcdefghij abcdefg", words: 1 },
  ];
  assert.deepEqual(JSON.parse(out.join("\n")), want);
  assert.equal(out[1], " {");
});

test("a bad --level, a missing file or no file is a usage error", () => {
  for (const argv of [
    [SKILL, "--level", "7"],
    [SKILL, "--level", "0"],
    [SKILL, "--level", "x"],
    [join(dir, "missing.md")],
    [dir],
    [],
    [SKILL, SKILL],
  ])
    assert.throws(() => sections(argv), UsageError, argv.join(" "));
});

test("the CLI exits 2 on a missing file", () => {
  const r = runSync(process.execPath, [MAIN, "sections", join(dir, "missing.md")]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^✗ usage: cannot read /);
});

const GOLDEN = md(
  [
    "---",
    "a: b",
    "---",
    "Intro\twith a tab.",
    "## Ünïcödé 🎉 heading that runs well past the cut",
    "x y",
    "~~~",
    "## fenced",
    "~~~",
    "## !!!",
    "## Last one:",
    "  lead  and  trail  ",
    "",
  ].join("\n"),
);

/** Lines as a stream prints them, each ending in a newline. */
const printed = (lines: string[]): string => lines.map((l) => `${l}\n`).join("");

/** `jig sections GOLDEN …` as the CLI runs it, held to what the script printed. */
function golden(argv: string[], stdout: string[], stderr: string[]): void {
  const r = runSync(process.execPath, [MAIN, "sections", GOLDEN, ...argv]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, printed(stdout));
  assert.equal(r.stderr, printed(stderr));
}

test("golden: jig sections prints what sections.py printed", () => {
  // python3 -I sections.py GOLDEN: stdout, then stderr.
  golden(
    [],
    [
      "WORDS BY SECTION",
      "(intro) 4",
      "Ünïcödé 🎉 heading that runs we 6",
      "(untitled) 0",
      "Last one 3",
    ],
    ["total 13 words, 4 sections"],
  );
});

test("golden: jig sections --json prints what sections.py --json printed", () => {
  // python3 -I sections.py GOLDEN --json: stdout, then stderr.
  golden(
    ["--json"],
    [
      "[",
      " {",
      '  "section": "(intro)",',
      '  "words": 4',
      " },",
      " {",
      '  "section": "Ünïcödé 🎉 heading that runs we",',
      '  "words": 6',
      " },",
      " {",
      '  "section": "(untitled)",',
      '  "words": 0',
      " },",
      " {",
      '  "section": "Last one",',
      '  "words": 3',
      " }",
      "]",
    ],
    ["total 13 words, 4 sections"],
  );
});
