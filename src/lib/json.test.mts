// json.test.mts: the one JSON writer, in both the spellings the verbs need: `jig log
// --json`'s, which is JSON.stringify's with Maps kept in order, and `jig eval`'s, which is
// Python's json.dumps(…, indent=1) for the state files the scripts wrote. The Python
// spellings below are what json.dumps printed for the same values.

import assert from "node:assert/strict";
import { test } from "node:test";
import { toJson } from "./json.mts";

test("a Map keeps its order, an integer-like key included, where JSON.stringify would move it", () => {
  const tally = new Map<string, unknown>([
    ["rows", 3],
    [
      "by",
      new Map([
        ["b", { rows: 2 }],
        ["1", { rows: 1 }],
      ]),
    ],
  ]);
  assert.equal(
    toJson(tally),
    '{\n "rows": 3,\n "by": {\n  "b": {\n   "rows": 2\n  },\n  "1": {\n   "rows": 1\n  }\n }\n}',
  );
});

test("without options it is JSON.stringify(x, null, 1) with Maps as objects", () => {
  const value = {
    period: ["2026-10-01", "2026-10-15"],
    per_week: 4.5,
    none: null,
    empty: [],
    nothing: {},
    named: "på dansk",
    flag: true,
    big: 1e21,
  };
  assert.equal(toJson(value), JSON.stringify(value, null, 1));
  assert.equal(toJson(new Map()), "{}");
  assert.equal(toJson([new Map([["a", [1, 2]]])]), '[\n {\n  "a": [\n   1,\n   2\n  ]\n }\n]');
  assert.equal(toJson(undefined), "null");
  assert.equal(toJson({ a: 1 }, { indent: 2 }), '{\n  "a": 1\n}');
});

test("asciiOnly, sortKeys and floatRepr spell it as json.dumps(indent=1, sort_keys=True)", () => {
  const opts = { asciiOnly: true, sortKeys: true, floatRepr: true };
  // json.dumps({"t": "–·é😀\x7f", "b": [0.1, 1e-05, 3, 2.5], "a": None}, indent=1, sort_keys=True)
  assert.equal(
    toJson({ t: "–·é😀\u007f", b: [0.1, 1e-5, 3, 2.5], a: null }, opts),
    '{\n "a": null,\n "b": [\n  0.1,\n  1e-05,\n  3,\n  2.5\n ],\n "t": "\\u2013\\u00b7\\u00e9\\ud83d\\ude00\\u007f"\n}',
  );
  // A float with no fraction reads back as a whole number, which JavaScript cannot tell from
  // an int, so it is written as one: 2.5e16 is 25000000000000000, where Python wrote 2.5e+16.
  assert.equal(toJson(2.5e16, opts), "25000000000000000");
  // Without sortKeys the order is the object's, as json.dumps keeps a dict's.
  assert.equal(
    toJson(
      {
        pr: 5,
        title: "x – y",
        gold: new Map([
          ["b.dart", 2],
          ["a.txt", 3],
        ]),
      },
      { asciiOnly: true },
    ),
    '{\n "pr": 5,\n "title": "x \\u2013 y",\n "gold": {\n  "b.dart": 2,\n  "a.txt": 3\n }\n}',
  );
  assert.equal(
    toJson({ é: 1 }, { asciiOnly: true }),
    '{\n "\\u00e9": 1\n}',
    "keys are escaped too",
  );
});
