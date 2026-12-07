// doctor.test.mts: every row of `jig doctor`, against a fake machine. The helper builds a
// world where the install is whole, and each test breaks one thing in it, so no test
// reads ~/.local, PATH or the real `claude`.

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import type { ProcResult } from "../lib/proc.mts";
import { type Row, type World, diagnose, run } from "./doctor.mts";

const HOME = "/home/test";
const INST = join(HOME, ".local", "share", "jig");
const LINK = join(HOME, ".local", "bin", "jig");
const WANT = join(INST, "bin", "jig");
const STATE = join(HOME, ".local", "state");
const STATE_DIR = join(STATE, "jig");

const listed = (entries: unknown[]): ProcResult => ({
  status: 0,
  stdout: JSON.stringify(entries),
  stderr: "",
});

/**
 * A machine with a whole install; `over` replaces what a test breaks. `canWrite` is what
 * this user may write, and only what exists is writable, so no test can make a missing
 * directory pass as one.
 */
function world(over: Partial<World> = {}, canWrite: string[] = [STATE_DIR]): World {
  const files = new Set([
    join(INST, ".git"),
    WANT,
    LINK,
    STATE_DIR,
    STATE,
    join(HOME, ".local"),
    HOME,
    "/home",
    "/",
  ]);
  const w: World = {
    env: {
      HOME,
      XDG_DATA_HOME: join(HOME, ".local", "share"),
      XDG_STATE_HOME: join(HOME, ".local", "state"),
    },
    nodeVersion: "24.22.0",
    root: INST,
    exists: (p) => files.has(p),
    linkTarget: (p) => (p === LINK ? WANT : null),
    realpath: (p) => (p === LINK ? WANT : files.has(p) || p === INST ? p : null),
    which: (cmd) => (cmd === "jig" ? LINK : cmd === "claude" ? "/usr/bin/claude" : null),
    run: () => listed([{ id: "jig@jig", scope: "user", enabled: true }]),
    writable: (p) => w.exists(p) && canWrite.includes(p),
    ...over,
  };
  return w;
}

/** The row with `id`, which every diagnosis has. */
function row(rows: Row[], id: string): Row {
  const found = rows.find((r) => r.id === id);
  assert.ok(found, `no ${id} row`);
  return found;
}

/** `run` with stdout captured, so a test reads what it printed and the code it returned. */
function runCaptured(argv: string[], w: World): { code: number; out: string[] } {
  const out: string[] = [];
  const orig = console.log;
  console.log = (l: string) => out.push(l);
  try {
    return { code: run(argv, w), out };
  } finally {
    console.log = orig;
  }
}

test("diagnose returns the six rows in order", () => {
  assert.deepEqual(
    diagnose(world()).map((r) => r.id),
    ["node", "install", "link", "path", "state", "plugin"],
  );
});

test("a whole install passes every row, and run returns 0", () => {
  for (const r of diagnose(world())) assert.equal(r.status, "pass", `${r.id}: ${r.message}`);
  const { code, out } = runCaptured([], world());
  assert.equal(code, 0);
  assert.equal(out.length, 6, "one line per row, and no fix lines");
  assert.match(out[0], /^✓ node     Node 24\.22\.0$/);
});

test("--json prints the rows as JSON and nothing else", () => {
  const { code, out } = runCaptured(["--json"], world());
  assert.equal(code, 0);
  const rows = JSON.parse(out.join("\n")) as Row[];
  assert.equal(rows.length, 6);
});

test("Node before 24 fails the node row, and run returns 1", () => {
  const w = world({ nodeVersion: "22.1.0" });
  const r = row(diagnose(w), "node");
  assert.equal(r.status, "fail");
  assert.equal(r.message, "Node 22.1.0; jig needs 24 or later");
  assert.equal(r.fix, undefined);
  const { code, out } = runCaptured([], w);
  assert.equal(code, 1);
  assert.match(out[0], /^✗ node /);
});

test("no clone at the install fails the install row with the clone", () => {
  const base = world();
  const r = row(
    diagnose(world({ exists: (p) => p !== join(INST, ".git") && base.exists(p) })),
    "install",
  );
  assert.equal(r.status, "fail");
  assert.equal(r.message, `no install at ${INST}`);
  assert.deepEqual(r.fix, [`git clone https://github.com/sandstrom99/jig ${INST}`]);
});

test("running from another clone warns on the install row", () => {
  const r = row(diagnose(world({ root: "/home/test/code/jig" })), "install");
  assert.equal(r.status, "warn");
  assert.equal(r.message, `running from /home/test/code/jig, not the install at ${INST}`);
});

test("no bin link fails the link row with the ln -s", () => {
  const base = world();
  const r = row(
    diagnose(world({ linkTarget: () => null, exists: (p) => p !== LINK && base.exists(p) })),
    "link",
  );
  assert.equal(r.status, "fail");
  assert.equal(r.message, `no ${LINK}`);
  assert.deepEqual(r.fix, [`ln -s ${WANT} ${LINK}`]);
});

test("a link elsewhere, or a file in its place, warns on the link row", () => {
  const elsewhere = row(diagnose(world({ linkTarget: () => "/opt/jig/bin/jig" })), "link");
  assert.equal(elsewhere.status, "warn");
  assert.equal(elsewhere.message, `${LINK} -> /opt/jig/bin/jig, not the install`);
  const file = row(diagnose(world({ linkTarget: () => null })), "link");
  assert.equal(file.status, "warn");
  assert.equal(file.message, `${LINK} is a file, not a link`);
});

test("jig missing from PATH fails the path row, with no command to run", () => {
  const base = world();
  const r = row(
    diagnose(world({ which: (cmd) => (cmd === "jig" ? null : base.which(cmd)) })),
    "path",
  );
  assert.equal(r.status, "fail");
  assert.equal(r.message, `jig is not on PATH; put ${dirname(LINK)} on it`);
  assert.equal(r.fix, undefined);
});

/** The state row with `absent` removed from a whole world, and `canWrite` writable. */
function stateWith(absent: string[], canWrite: string[]): Row {
  const base = world();
  return row(
    diagnose(world({ exists: (p) => !absent.includes(p) && base.exists(p) }, canWrite)),
    "state",
  );
}

test("a state directory that exists and is writable passes with its path", () => {
  assert.deepEqual(stateWith([], [STATE_DIR]), { id: "state", status: "pass", message: STATE_DIR });
});

test("a state directory that exists and is not writable fails, whatever its parent", () => {
  const r = stateWith([], [STATE]);
  assert.equal(r.status, "fail");
  assert.equal(r.message, `cannot write ${STATE_DIR}`);
});

test("an absent state directory under a writable parent passes, not yet created", () => {
  const r = stateWith([STATE_DIR], [STATE]);
  assert.equal(r.status, "pass");
  assert.equal(r.message, `${STATE_DIR} (not yet created)`);
});

test("a fresh account, no ~/.local/state, passes on a writable ~/.local", () => {
  const r = stateWith([STATE_DIR, STATE], [join(HOME, ".local")]);
  assert.equal(r.status, "pass");
  assert.equal(r.message, `${STATE_DIR} (not yet created)`);
});

test("an absent state directory whose nearest existing ancestor is not writable fails", () => {
  const r = stateWith([STATE_DIR, STATE], [STATE, STATE_DIR]);
  assert.equal(r.status, "fail");
  assert.equal(r.message, `cannot write ${STATE_DIR}`);
});

test("an enabled plugin names its scope, and every scope it is enabled at", () => {
  const one = row(diagnose(world()), "plugin");
  assert.equal(one.message, "plugin jig@jig enabled (user)");
  const several = row(
    diagnose(
      world({
        run: () =>
          listed([
            { id: "jig@jig", scope: "user", enabled: true },
            { id: "jig@jig", scope: "local", enabled: false, projectEnabled: true },
            { id: "jig@jig", scope: "project", enabled: false, projectEnabled: false },
          ]),
      }),
    ),
    "plugin",
  );
  assert.equal(several.status, "pass");
  assert.equal(several.message, "plugin jig@jig enabled (user, local)");
});

test("no claude on PATH skips the plugin row", () => {
  const base = world();
  const r = row(
    diagnose(world({ which: (cmd) => (cmd === "claude" ? null : base.which(cmd)) })),
    "plugin",
  );
  assert.equal(r.status, "skip");
  assert.equal(r.message, "claude is not on PATH");
});

test("a disabled plugin warns with the enable", () => {
  const r = row(
    diagnose(world({ run: () => listed([{ id: "jig@jig", enabled: false }]) })),
    "plugin",
  );
  assert.equal(r.status, "warn");
  assert.equal(r.message, "plugin jig@jig is disabled");
  assert.deepEqual(r.fix, ["claude plugin enable jig@jig"]);
});

test("no jig in the plugin list warns with the marketplace and the install", () => {
  const r = row(
    diagnose(world({ run: () => listed([{ id: "other@other", enabled: true }]) })),
    "plugin",
  );
  assert.equal(r.status, "warn");
  assert.equal(r.message, "plugin jig@jig is not installed");
  assert.deepEqual(r.fix, [
    `claude plugin marketplace add ${INST}`,
    "claude plugin install jig@jig",
  ]);
});

test("a failing plugin list warns with the last line of its stderr, and never fails", () => {
  const w = world({ run: () => ({ status: 1, stdout: "", stderr: "first\nnot logged in\n" }) });
  const r = row(diagnose(w), "plugin");
  assert.equal(r.status, "warn");
  assert.equal(r.message, "claude plugin list failed: not logged in");
  assert.equal(runCaptured([], w).code, 0);
});

test("a positional is a usage error", () => {
  assert.throws(() => run(["extra"], world()), UsageError);
});
