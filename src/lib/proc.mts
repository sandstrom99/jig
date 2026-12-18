// proc.mts: child processes, always with an argument array, never a shell string.
//
//   import { pool, run, runSync, which } from "../lib/proc.mts";
//   const { status, stdout, stderr } = runSync("git", ["status"]);
//   await pool(jobs, 6, async (job) => { await run("claude", […], { stdout: file }); });
//
// `runSync` wraps spawnSync, and a binary that cannot start is an answer, `status` null
// with the reason in `stderr`, rather than a throw: a verb that asks about the machine
// reports a missing tool, it does not crash on one. A child that outlives the `timeoutMs`
// it was given is killed and answered the same way. `run` is the same answer from a child
// that runs alongside others, its output streamed into a file when one is named, and a
// timeout that kills it is `status` null too. `pool` runs a list through an async function
// a few at a time, as Python's ThreadPoolExecutor did for the scripts the verbs replaced.
// `which` is `command -v` without a shell, over a PATH a test can hand in.
//
// A child started by a verb acts on the directory the verb names, never on whichever
// repository a hook or a parent set git's location variables for: both runners drop
// GIT_DIR, GIT_WORK_TREE and the rest from the child's environment. git exports them to
// its hooks, and a verb or a test run from one would otherwise read and write the wrong
// repository: a test that makes a repository of its own, run from the pre-push hook, would
// commit into and delete the refs of the one being pushed.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { spawn, spawnSync } from "node:child_process";
import { closeSync, openSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";

export type ProcResult = { status: number | null; stdout: string; stderr: string };

/** The variables that point git at a repository other than the one the working directory is in. */
const GIT_LOCATION = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_PREFIX",
];

/** `env`, or this process's, less git's location variables. */
function childEnv(env: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv {
  const out = { ...(env ?? process.env) };
  for (const k of GIT_LOCATION) delete out[k];
  return out;
}

export type RunSyncOpts = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  maxBuffer?: number;
  timeoutMs?: number;
};

export function runSync(cmd: string, args: string[], opts: RunSyncOpts = {}): ProcResult {
  const { timeoutMs, ...rest } = opts;
  const r = spawnSync(cmd, args, {
    ...rest,
    timeout: timeoutMs,
    env: childEnv(opts.env),
    encoding: "utf8",
  });
  if (r.error) {
    const timedOut = (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT";
    const reason = timedOut ? `${cmd} timed out after ${timeoutMs} ms` : r.error.message;
    return { status: null, stdout: r.stdout ?? "", stderr: reason };
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

export type RunOpts = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  /** A file the child's stdout is written to as it comes, rather than held in `stdout`. */
  stdout?: string;
  /** A file the child's stderr is written to as it comes, rather than held in `stderr`. */
  stderr?: string;
  timeoutMs?: number;
};

/**
 * What `run` hands back: `signal` names the signal that ended a child some other process
 * killed, and is null when it exited, timed out or never started, so a caller can tell a
 * session the machine killed from one that could not run.
 */
export type RunResult = ProcResult & { signal: NodeJS.Signals | null };

/**
 * One child, asynchronously. With no `input` its stdin is closed. A file named for stdout
 * or stderr is handed to the child as its descriptor, so output of any size goes straight
 * to disk, as Python's `stdout=open(…)` did; spawn rather than execFile for that reason,
 * since execFile buffers everything and kills the child past `maxBuffer`. Never a shell.
 */
export function run(cmd: string, args: string[], opts: RunOpts = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const fds: number[] = [];
    const sink = (file: string | undefined): number | "pipe" => {
      if (file === undefined) return "pipe";
      const fd = openSync(file, "w");
      fds.push(fd);
      return fd;
    };
    let out = "";
    let err = "";
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const settle = (
      status: number | null,
      reason?: string,
      signal: NodeJS.Signals | null = null,
    ): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const fd of fds) closeSync(fd);
      resolve({ status, stdout: out, stderr: reason ?? err, signal });
    };
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: childEnv(opts.env),
      stdio: [opts.input === undefined ? "ignore" : "pipe", sink(opts.stdout), sink(opts.stderr)],
    });
    child.stdout?.setEncoding("utf8").on("data", (d: string) => (out += d));
    child.stderr?.setEncoding("utf8").on("data", (d: string) => (err += d));
    let timedOut = false;
    if (opts.timeoutMs !== undefined)
      timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, opts.timeoutMs);
    // A CLI can exit before it consumes a long prompt. Wait for its own
    // diagnostic and reject a partial write even if the child exits zero.
    let inputError: string | undefined;
    child.stdin?.on("error", (e) => {
      inputError = e.message;
    });
    child.on("error", (e) => settle(null, e.message));
    child.on("close", (code, signal) => {
      if (timedOut) settle(null, `${cmd} timed out after ${opts.timeoutMs} ms`);
      else if (code === null) settle(null, `${cmd} was killed by ${signal}`, signal);
      else if (inputError) settle(code || null, err || inputError);
      else settle(code);
    });
    if (opts.input !== undefined) child.stdin?.end(opts.input);
  });
}

/**
 * `fn` over every item, at most `size` at a time. Every item runs even when one fails, and
 * the first failure in item order is thrown once all have finished: what
 * `ThreadPoolExecutor.map` inside its `with` block did.
 */
export async function pool<T>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  if (!Number.isInteger(size) || size < 1)
    throw new RangeError(`a pool runs at least one at a time, not ${size}`);
  const failed: { at: number; error: unknown }[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const at = next++;
      try {
        await fn(items[at]!);
      } catch (error) {
        failed.push({ at, error });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  if (failed.length > 0) throw failed.sort((a, b) => a.at - b.at)[0]!.error;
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
