// text.test.mts: each splitter against what Python returned for the same string.

import assert from "node:assert/strict";
import { test } from "node:test";
import { float, int, lstrip, rstrip, splitLines, strip, words } from "./text.mts";

// The expectations are python3's own: s.splitlines(), s.split(), s.strip(), s.lstrip(), s.rstrip(),
// int(s) and float(s), with null where they raised.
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

test("strip, lstrip and rstrip take Python's whitespace and leave a byte-order mark", () => {
  assert.equal(strip(MIXED), "a\tb\x1fc\x85d\u3000e\ufefff");
  assert.equal(lstrip(MIXED), "a\tb\x1fc\x85d\u3000e\ufefff ");
  assert.equal(lstrip("\x1c\x85\u2028x "), "x ");
  assert.equal(lstrip("\ufeffx"), "\ufeffx");
  assert.equal(rstrip(MIXED), " a\tb\x1fc\x85d\u3000e\ufefff");
  assert.equal(strip(" \t "), "");
  assert.equal(strip("\ufeff---"), "\ufeff---");
  assert.equal(strip("  merged by hand "), "merged by hand");
});

const INTS: [string, number | null][] = [
  ["\x1c4", null], // python3: int("\x1c4") raises, the separator is not whitespace to int()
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

const FLOATS: [string, number | null][] = [
  ["1", 1],
  [" 1.5 ", 1.5],
  ["+2.5", 2.5],
  ["-7", -7],
  ["1_000", 1000],
  ["1_000.5", 1000.5],
  ["1e3", 1000],
  ["1E-2", 0.01],
  ["1e1_0", 1e10],
  [".5", 0.5],
  ["5.", 5],
  ["-0", -0],
  ["007.50", 7.5],
  ["\t3\n", 3],
  ["\x854\u3000", 4],
  ["-inf", -Infinity],
  ["+Infinity", Infinity],
  ["INF", Infinity],
  ["NaN", NaN],
  ["-nan", NaN],
  ["\x1c4", null],
  ["\ufeff1", null],
  ["inf_", null],
  ["infinit", null],
  ["1__0", null],
  ["_1", null],
  ["1_", null],
  ["1_.5", null],
  ["1._5", null],
  ["", null],
  ["  ", null],
  [".", null],
  ["+", null],
  ["e3", null],
  ["1e", null],
  ["0x10", null],
  ["1,5", null],
  ["x", null],
  ["3 4", null],
];

test("float reads what Python's float() reads, and null where it raises", () => {
  for (const [s, want] of FLOATS) assert.equal(float(s), want, JSON.stringify(s));
  assert.ok(Object.is(float("-0"), -0), "a negative zero kept");
});
