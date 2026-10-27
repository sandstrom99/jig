// args.test.mts: the one parser, every shape of flag, onlyFlags, and the readers of what it parsed.

import assert from "node:assert/strict";
import { test } from "node:test";
import { allow, list, onlyFlags, parseArgs, text } from "./args.mts";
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

test("allow passes the flags an action reads and refuses any other, with the usage", () => {
  const { opts } = parseArgs(["--json", "--session", "s1"], SPEC);
  allow(opts, ["json", "session"], "jig x [--json] [--session S]");
  allow({}, [], "jig x");
  assert.throws(
    () => allow(opts, ["json"], "jig x [--json]"),
    (e) => e instanceof UsageError && e.message === "--session does not apply here: jig x [--json]",
  );
});

test("text is a value flag's string and list a list flag's values, else undefined and []", () => {
  const { opts } = parseArgs(["--session", "s1", "--paths", "a", "b", "--json", "--long"], SPEC);
  assert.equal(text(opts, "session"), "s1");
  assert.equal(text(opts, "age"), undefined, "not given");
  assert.equal(text(opts, "json"), undefined, "a bool is not a value");
  assert.equal(text(opts, "paths"), undefined, "a list is not a value");
  assert.deepEqual(list(opts, "paths"), ["a", "b"]);
  assert.deepEqual(list(opts, "add"), [], "not given");
  assert.deepEqual(list(opts, "session"), [], "a value is not a list");
  assert.deepEqual(list(parseArgs(["--add=x", "--add=y"], SPEC).opts, "add"), ["x", "y"]);
});

test("a multi flag takes one value each time and accumulates, leaving what follows a positional", () => {
  const spec = { value: ["repo"], multi: ["name", "with-agent"] };
  const { pos, opts } = parseArgs(
    [
      "--repo",
      "r",
      "a.md",
      "--name",
      "base",
      "b.md",
      "--name=cand",
      "--with-agent",
      "k.md",
      "c.md",
    ],
    spec,
  );
  assert.deepEqual(pos, ["a.md", "b.md", "c.md"]);
  assert.deepEqual(opts, { repo: "r", name: ["base", "cand"], "with-agent": ["k.md"] });
  assert.deepEqual(list(opts, "name"), ["base", "cand"]);
  assert.deepEqual(
    parseArgs(["--name="], spec).opts,
    { name: [""] },
    "an empty `=` value is a value",
  );
  for (const argv of [["--name"], ["--name", "--repo", "r"], ["a.md", "--name"]])
    assert.throws(
      () => parseArgs(argv, spec),
      (e) => e instanceof UsageError && e.message === "--name takes a value",
      argv.join(" "),
    );
});
