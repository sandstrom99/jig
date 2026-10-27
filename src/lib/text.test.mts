// text.test.mts: each splitter against what Python returned for the same string.

import assert from "node:assert/strict";
import { test } from "node:test";
import { int, rstrip, splitLines, strip, words } from "./text.mts";

// The expectations are python3's own: s.splitlines(), s.split(), s.strip(), s.rstrip(),
// and int(s), with null where it raised.
const MIXED = " a\tb\x1fc\x85d\u3000e\ufefff ";

test("splitLines breaks at every terminator Python knows, and \\r\\n once", () => {
  assert.deepEqual(splitLines("a\nb\r\nc\rd\x0be\x0cf\x1cg\x1dh\x1ei\x85j\u2028k\u2029l\x1fm\n"), [
    "a",
    "b",
    "c",
    "d",
    "e",
    "f",
    "g",
    "h",
    "i",
    "j",
    "k",
    "l\x1fm",
  ]);
});

test("splitLines leaves no empty last line, and keeps an empty one before it", () => {
  assert.deepEqual(splitLines(""), []);
  assert.deepEqual(splitLines("\n"), [""]);
  assert.deepEqual(splitLines("a\n\n"), ["a", ""]);
  assert.deepEqual(splitLines("x\r\n"), ["x"]);
});

test("words splits at Python's whitespace, U+001F and U+0085 in, U+FEFF out", () => {
  assert.deepEqual(words(MIXED), ["a", "b", "c", "d", "e\ufefff"]);
  assert.deepEqual(words("\ufeff"), ["\ufeff"]);
});

test("words of a blank line is empty", () => {
  assert.deepEqual(words(""), []);
  assert.deepEqual(words(" \t "), []);
});

test("strip and rstrip take Python's whitespace and leave a byte-order mark", () => {
  assert.equal(strip(MIXED), "a\tb\x1fc\x85d\u3000e\ufefff");
  assert.equal(rstrip(MIXED), " a\tb\x1fc\x85d\u3000e\ufefff");
  assert.equal(strip(" \t "), "");
  assert.equal(strip("\ufeff---"), "\ufeff---");
  assert.equal(strip("  merged by hand "), "merged by hand");
});

const INTS: [string, number | null][] = [
  ["7", 7],
  ["+7", 7],
  ["-7", -7],
  [" 7 ", 7],
  ["\t42\n", 42],
  ["007", 7],
  ["1_000", 1000],
  ["0_0", 0],
  ["-0", 0],
  ["1__0", null],
  ["_1", null],
  ["1_", null],
  ["", null],
  ["+", null],
  ["-", null],
  ["++1", null],
  ["1.0", null],
  ["1e3", null],
  ["0x10", null],
  ["3 4", null],
];

test("int reads what Python's int() reads, and null where it raises", () => {
  for (const [s, want] of INTS) assert.equal(int(s), want, JSON.stringify(s));
  assert.ok(Object.is(int("-0"), 0), "no negative zero");
});
