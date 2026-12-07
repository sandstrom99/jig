// smoke.test.mts: the real jig, under the real Node. The other tests import modules the
// type check has already resolved; this one spawns Node on main.mts for `--help` and for
// every verb's `--help`, which loads every module on the way and fails on the first
// import Node itself cannot follow. The last tests run bin/jig, the shim, as the install
// would, and then on a PATH they build, where `node` is a script that only says which
// version it is: the shim's check of an old Node needs no old Node on the machine.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { ROOT } from "./lib/paths.mts";
import { which } from "./lib/proc.mts";
import { VERBS } from "./verbs/index.mts";

const MAIN = join(ROOT, "src", "main.mts");
const SHIM = join(ROOT, "bin", "jig");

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
    const out = execFileSync(SHIM, ["--help"], { encoding: "utf8" });
    assert.match(out, /^jig — tools about coding agents/);
  });
});

describe("bin/jig and the node on PATH", () => {
  const TMP = mkdtempSync(join(tmpdir(), "shim-"));
  after(() => rmSync(TMP, { recursive: true, force: true }));
  let made = 0;

  /**
   * The shim run on a PATH of one directory: what it calls itself, and a `node` that
   * answers --version with `version` and otherwise prints what it was asked to run. No
   * `node` at all when `version` is null.
   */
  const shim = (version: string | null): { status: number | null; out: string; err: string } => {
    const bin = join(TMP, String(made++));
    mkdirSync(bin);
    for (const tool of ["bash", "dirname", "readlink"]) symlinkSync(which(tool)!, join(bin, tool));
    if (version !== null) {
      const node = `#!/bin/sh\nif [ "$1" = --version ]; then ${version}; fi\necho "ran $*"\n`;
      writeFileSync(join(bin, "node"), node);
      chmodSync(join(bin, "node"), 0o755);
    }
    const r = spawnSync(SHIM, ["doctor", "--json"], { encoding: "utf8", env: { PATH: bin } });
    return { status: r.status, out: r.stdout, err: r.stderr.replaceAll(bin, "<bin>") };
  };
  const RAN = `ran ${join(ROOT, "bin")}/../src/main.mts doctor --json\n`;

  test("a node older than it needs gets one line naming both, and is never run", () => {
    assert.deepEqual(shim("echo v20.19.2; exit 0"), {
      status: 1,
      out: "",
      err: "✗ jig needs Node 24 or later, and the node on PATH is 20.19.2, at <bin>/node\n",
    });
    assert.equal(shim("echo v9.11.2; exit 0").status, 1, "compared as numbers, 9 is below 24");
  });

  test("no node on PATH gets one line too", () => {
    assert.deepEqual(shim(null), {
      status: 1,
      out: "",
      err: "✗ jig needs Node 24 or later, and there is no node on PATH\n",
    });
  });

  test("a node new enough runs main.mts with the arguments", () => {
    assert.deepEqual(shim("echo v24.0.0; exit 0"), { status: 0, out: RAN, err: "" });
    assert.deepEqual(shim("echo v100.1.0; exit 0"), { status: 0, out: RAN, err: "" });
  });

  test("a version it cannot read is let through, for node to speak for itself", () => {
    assert.deepEqual(shim("exit 3"), { status: 0, out: RAN, err: "" });
    assert.deepEqual(shim("echo nightly; exit 0"), { status: 0, out: RAN, err: "" });
  });

  test("it needs the Node that package.json's engines names", () => {
    const needs = /^NEEDS=(\d+)$/m.exec(readFileSync(SHIM, "utf8"))?.[1];
    const engines = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).engines.node;
    assert.equal(`>=${needs}`, engines);
  });
});
