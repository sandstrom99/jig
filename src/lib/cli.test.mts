// cli.test.mts: the shell every verb runs in: the exit arms, the header as usage, isMain,
// and answer in both of its modes.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { type CliBody, UsageError, answer, isMain, main, usageFromHeader } from "./cli.mts";

/** Runs `main(fn)` with stderr captured and the exit code read back. */
async function exitOf(fn: CliBody, argv: string[] = ["a"]) {
  const lines: string[] = [];
  const orig = console.error;
  const before = process.exitCode;
  console.error = (l: string) => lines.push(l);
  process.exitCode = undefined;
  try {
    await main(fn, { argv });
    return { code: process.exitCode ?? 0, stderr: lines.join("\n") };
  } finally {
    console.error = orig;
    process.exitCode = before;
  }
}

/** What `fn` wrote through console.log, one entry per call. */
function stdoutOf(fn: () => void): string[] {
  const out: string[] = [];
  const orig = console.log;
  console.log = (l: string) => out.push(l);
  try {
    fn();
    return out;
  } finally {
    console.log = orig;
  }
}

test("main: a UsageError is exit 2, any other error exit 1, a returned number the code, otherwise 0", async () => {
  assert.deepEqual(await exitOf(async () => {}), { code: 0, stderr: "" });
  assert.deepEqual(await exitOf(() => 3), { code: 3, stderr: "" });
  assert.deepEqual(
    await exitOf(() => {
      throw new UsageError("up <run>");
    }),
    { code: 2, stderr: "✗ usage: up <run>" },
  );
  assert.deepEqual(
    await exitOf(async () => {
      throw new Error("boom");
    }),
    { code: 1, stderr: "✗ boom" },
  );
  const seen: string[] = [];
  await exitOf(
    (argv: string[]) => {
      seen.push(...argv);
    },
    ["x", "y"],
  );
  assert.deepEqual(seen, ["x", "y"], "the body gets the argv");
});

test("usageFromHeader: the leading comment block, past a shebang, stops at the first code line", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-"));
  try {
    const f = join(dir, "tool.mjs");
    writeFileSync(
      f,
      '#!/usr/bin/env node\n// tool.mjs: what it does\n//\n//   node tool.mjs <verb>\n\nimport x from "y";\n// not usage\n',
    );
    assert.equal(
      usageFromHeader(pathToFileURL(f).href),
      "tool.mjs: what it does\n\n  node tool.mjs <verb>",
    );
    writeFileSync(f, "// no shebang\nconst a = 1;\n");
    assert.equal(usageFromHeader(pathToFileURL(f).href), "no shebang");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("isMain answers for the script node started, and not for a module it imported", () => {
  assert.equal(isMain(import.meta.url), true, "node --test runs this file as the script");
  assert.equal(isMain(new URL("./cli.mts", import.meta.url).href), false);
});

test("answer under --json prints the data as indented JSON, an empty list included", () => {
  const data = [{ id: "a", n: 1 }];
  assert.deepEqual(
    stdoutOf(() => answer(true, data, () => ["never"])),
    [JSON.stringify(data, null, 2)],
  );
  assert.deepEqual(
    stdoutOf(() => answer(true, [], () => [])),
    ["[]"],
  );
});

test("answer without --json prints one line per entry, and nothing for none", () => {
  const data = ["x", "y"];
  assert.deepEqual(
    stdoutOf(() => answer(false, data, (d) => d.map((s) => `- ${s}`))),
    ["- x", "- y"],
  );
  assert.deepEqual(
    stdoutOf(() => answer(false, data, () => [])),
    [],
  );
});
