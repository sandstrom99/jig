// proc.test.mts: which over a PATH the test builds, runSync and run on the running Node, and
// pool over a fake job that counts how many run at once, so nothing depends on what the
// machine has installed.

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { pool, run, runSync, which } from "./proc.mts";

test("which finds a file on the PATH it is handed, and null for a name on none of it", () => {
  const dir = mkdtempSync(join(tmpdir(), "proc-"));
  try {
    const tool = join(dir, "fake-tool");
    writeFileSync(tool, "#!/bin/sh\nexit 0\n");
    chmodSync(tool, 0o755);
    const env = { PATH: ["/nonexistent", "", dir].join(delimiter) };
    assert.equal(which("fake-tool", env), tool);
    assert.equal(which("no-such-tool", env), null);
    assert.equal(which("fake-tool", {}), null, "no PATH, nothing found");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runSync hands back the status and the output as strings", () => {
  const r = runSync(process.execPath, ["-e", "console.log(1)"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "1\n");
});

test("runSync on a missing binary is status null with the reason, not a throw", () => {
  const r = runSync(join(tmpdir(), "no-such-binary-for-jig"), []);
  assert.equal(r.status, null);
  assert.match(r.stderr, /ENOENT/);
});

test("runSync kills a child that outlives its timeout, and says so as the reason", () => {
  const r = runSync(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { timeoutMs: 200 });
  assert.equal(r.status, null);
  assert.match(r.stderr, /timed out after 200 ms$/);
});

test("run hands back the status and the output, and feeds the input it is given", async () => {
  const r = await run(
    process.execPath,
    [
      "-e",
      "process.stdin.on('data', (d) => process.stdout.write(String(d).toUpperCase())); process.stdin.on('end', () => { console.error('done'); process.exitCode = 3; })",
    ],
    { input: "abc" },
  );
  assert.deepEqual(r, { status: 3, stdout: "ABC", stderr: "done\n", signal: null });
});

test("run preserves the diagnostic when a child exits before reading a long prompt", async () => {
  const r = await run(
    process.execPath,
    ["-e", "console.error('not signed in'); process.exitCode = 3"],
    { input: "x".repeat(4_000_000) },
  );
  assert.equal(r.status, 3);
  assert.equal(r.stderr, "not signed in\n");
});

test("run streams stdout and stderr into the files it is handed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "proc-"));
  try {
    const [out, err] = [join(dir, "out.jsonl"), join(dir, "out.err")];
    const r = await run(
      process.execPath,
      ["-e", "process.stdout.write('x'.repeat(200000)); console.error('warned')"],
      { stdout: out, stderr: err },
    );
    assert.deepEqual(r, { status: 0, stdout: "", stderr: "", signal: null });
    assert.equal(readFileSync(out, "utf8").length, 200000);
    assert.equal(readFileSync(err, "utf8"), "warned\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("run kills a child past its timeout, and a missing binary is status null, not a throw", async () => {
  const slow = await run(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], {
    timeoutMs: 100,
  });
  assert.equal(slow.status, null);
  assert.match(slow.stderr, /timed out after 100 ms/);
  assert.equal(slow.signal, null, "its own timeout is not a kill from outside");
  const missing = await run(join(tmpdir(), "no-such-binary-for-jig"), []);
  assert.equal(missing.status, null);
  assert.match(missing.stderr, /ENOENT/);
  assert.equal(missing.signal, null);
});

test("run names the signal that ended a child something else killed", async () => {
  const r = await run(process.execPath, ["-e", "process.kill(process.pid, 'SIGTERM')"]);
  assert.equal(r.status, null);
  assert.equal(r.signal, "SIGTERM");
  assert.match(r.stderr, /was killed by SIGTERM/);
});

test("pool runs every item, never more than its size at once", async () => {
  let running = 0;
  let peak = 0;
  const done: number[] = [];
  await pool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5 * (n % 3)));
    running--;
    done.push(n);
  });
  assert.equal(peak, 3);
  assert.deepEqual(done.sort(), [1, 2, 3, 4, 5, 6, 7]);
});

test("pool finishes every item before it throws the first failure in item order", async () => {
  const done: number[] = [];
  await assert.rejects(
    pool([1, 2, 3, 4], 2, async (n) => {
      await new Promise((r) => setTimeout(r, n === 2 ? 1 : 10));
      if (n === 2 || n === 3) throw new Error(`item ${n}`);
      done.push(n);
    }),
    /item 2/,
  );
  assert.deepEqual(done.sort(), [1, 4]);
  await assert.rejects(
    pool([1], 0, async () => {}),
    RangeError,
  );
});

test("a child never sees git's location variables, so git acts on the directory it is in", () => {
  const dir = mkdtempSync(join(tmpdir(), "proc-"));
  try {
    const repo = realpathSync(dir);
    assert.equal(
      runSync("git", ["init", "-q"], {
        cwd: repo,
        env: { ...process.env, GIT_DIR: "/nonexistent/.git" },
      }).status,
      0,
    );
    const env = { ...process.env, GIT_DIR: "/nonexistent/.git", GIT_WORK_TREE: "/nonexistent" };
    const r = runSync("git", ["rev-parse", "--show-toplevel"], { cwd: repo, env });
    assert.equal(r.stdout.trim(), repo);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("run drops them too", async () => {
  const r = await run(
    process.execPath,
    ["-e", "process.stdout.write(String(process.env.GIT_DIR))"],
    {
      env: { ...process.env, GIT_DIR: "/nonexistent/.git" },
    },
  );
  assert.equal(r.stdout, "undefined");
});
