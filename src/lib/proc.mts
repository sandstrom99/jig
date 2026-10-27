// proc.mts: child processes, always with an argument array, never a shell string.
//
//   import { runSync, which } from "../lib/proc.mts";
//   const { status, stdout, stderr } = runSync("git", ["status"]);
//
// `runSync` wraps spawnSync, and a binary that cannot start is an answer, `status` null
// with the reason in `stderr`, rather than a throw: a verb that asks about the machine
// reports a missing tool, it does not crash on one. `which` is `command -v` without a
// shell, over a PATH a test can hand in.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { delimiter, join } from "node:path";

export type ProcResult = { status: number | null; stdout: string; stderr: string };

export function runSync(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string } = {},
): ProcResult {
  const r = spawnSync(cmd, args, { ...opts, encoding: "utf8" });
  if (r.error) return { status: null, stdout: r.stdout ?? "", stderr: r.error.message };
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** The first file `cmd` names on `env.PATH`, or null when there is none. */
export function which(cmd: string, env: NodeJS.ProcessEnv = process.env): string | null {
  for (const dir of (env.PATH || "").split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, cmd);
    try {
      if (statSync(p).isFile()) return p;
    } catch {
      // Not in this directory; the next one may have it.
    }
  }
  return null;
}
