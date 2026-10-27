// args.test.mts: the one parser, every shape of flag, and onlyFlags.

import assert from "node:assert/strict";
import { test } from "node:test";
import { onlyFlags, parseArgs } from "./args.mts";
import { UsageError } from "./cli.mts";

const SPEC = {
  bool: ["json", "watch"],
  value: ["session", "age"],
  list: ["paths", "add"],
  optional: ["long"],
};

test("bool, value, list and optional flags, in both spellings, with positionals around them", () => {
  const { pos, opts } = parseArgs(
    [
      "plan",
      "--paths",
      "a.dart",
      "b.dart",
      "--session",
      "web-a",
      "--json",
      "--age=3",
      "--add",
      "x",
      "y=z",
      "tail",
    ],
    SPEC,
  );
  assert.deepEqual(pos, ["plan"]);
  assert.deepEqual(opts, {
    paths: ["a.dart", "b.dart"],
    session: "web-a",
    json: true,
    age: "3",
    add: ["x", "y=z", "tail"],
  });
  assert.deepEqual(parseArgs(["--session=web-b", "x"], SPEC), {
    pos: ["x"],
    opts: { session: "web-b" },
  });
  assert.deepEqual(
    parseArgs(["--add", "a", "--add", "b", "--add=c"], SPEC).opts.add,
    ["a", "b", "c"],
    "a repeated list flag accumulates",
  );
  assert.deepEqual(
    parseArgs(["--session", "a", "--session", "b"], SPEC).opts.session,
    "b",
    "the last value wins",
  );
});

test("--json=1 is on, --json=0|no|false|off is off, --long is true bare and its value when given", () => {
  assert.equal(parseArgs(["--json=1"], SPEC).opts.json, true);
  for (const off of ["0", "no", "false", "off", "OFF"])
    assert.equal(parseArgs([`--json=${off}`], SPEC).opts.json, false, off);
  assert.equal(parseArgs(["--long"], SPEC).opts.long, true);
  assert.equal(parseArgs(["--long=1200"], SPEC).opts.long, "1200");
});

test("-- ends the flags, so a positional may start with --", () => {
  assert.deepEqual(parseArgs(["tap", "--", "--not-a-flag", "--json"], SPEC), {
    pos: ["tap", "--not-a-flag", "--json"],
    opts: {},
  });
});

test("an unknown flag and a value flag without a value are usage errors", () => {
  assert.throws(
    () => parseArgs(["--nope"], SPEC),
    (e) => e instanceof UsageError && /unknown option --nope/.test(e.message),
  );
  assert.throws(() => parseArgs(["--session"], SPEC), /--session takes a value/);
  assert.throws(() => parseArgs(["--session", "--json"], SPEC), /--session takes a value/);
  assert.throws(() => parseArgs(["--json"], {}), /unknown option/, "nothing is known by default");
});

test("onlyFlags passes no positionals and refuses any, with the usage", () => {
  onlyFlags([], "jig x [--json]");
  assert.throws(
    () => onlyFlags(["stray"], "jig x [--json]"),
    (e) =>
      e instanceof UsageError && e.message === "takes no positional, only flags: jig x [--json]",
  );
});
