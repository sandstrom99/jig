// proc.test.mts: which over a PATH the test builds, and runSync on the running Node, so
// nothing depends on what the machine has installed.

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { runSync, which } from "./proc.mts";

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
