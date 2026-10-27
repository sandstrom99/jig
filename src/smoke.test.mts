// smoke.test.mts: the real jig, under the real Node. The other tests import modules the
// type check has already resolved; this one spawns Node on main.mts for `--help` and for
// every verb's `--help`, which loads every module on the way and fails on the first
// import Node itself cannot follow. The last test runs bin/jig, the shim, as the install
// would.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, test } from "node:test";
import { ROOT } from "./lib/paths.mts";
import { VERBS } from "./verbs/index.mts";

const MAIN = join(ROOT, "src", "main.mts");

/** stdout of `node main.mts <args>`, or a throw carrying stderr, as Node would. */
const jig = (...args: string[]): string =>
  execFileSync(process.execPath, [MAIN, ...args], { encoding: "utf8", stdio: "pipe" });

describe("jig under node", () => {
  test("loads and lists every verb", () => {
    const out = jig("--help");
    for (const verb of VERBS) assert.ok(out.includes(verb.name), verb.name);
  });

  for (const verb of VERBS) {
    test(`loads the ${verb.name} verb and prints its header`, () => {
      assert.match(jig(verb.name, "--help"), new RegExp(`^jig ${verb.name} —`));
    });
  }

  test("--version prints the package's version", () => {
    assert.equal(jig("--version"), "0.1.0\n");
  });

  test("an unknown verb is a usage error, exit 2", () => {
    const r = spawnSync(process.execPath, [MAIN, "nope"], { encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /unknown verb/);
  });

  test("bin/jig resolves itself and runs main.mts", () => {
    const out = execFileSync(join(ROOT, "bin", "jig"), ["--help"], { encoding: "utf8" });
    assert.match(out, /^jig — tools about coding agents/);
  });
});
