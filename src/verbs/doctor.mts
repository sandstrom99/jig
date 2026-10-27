// jig doctor — is this install healthy.
//
//   jig doctor [--json]
//
// One row per thing a working install needs: pass, warn, fail or skip, each failing row
// with the command that fixes it. Exit 1 when any row fails, else 0. It reads the machine
// and writes nothing, so it is safe to run any time, and a session may run it unasked.
//
// It exists because the install is nothing but a clone and a symlink, and neither says
// when it is missing or points somewhere else: `doctor` says whether this machine has
// both, whether the `jig` on PATH is that install, and whether Claude Code has the plugin.

import { accessSync, constants, existsSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { type ArgSpec, onlyFlags, parseArgs } from "../lib/args.mts";
import { answer } from "../lib/cli.mts";
import { ROOT, binLink, installDir, stateDir } from "../lib/paths.mts";
import { type ProcResult, runSync, which } from "../lib/proc.mts";

export const name = "doctor";
export const summary = "is this install healthy";
export const spec: ArgSpec = { bool: ["json"] };

export type Status = "pass" | "warn" | "fail" | "skip";
export type Row = { id: string; status: Status; message: string; fix?: string[] };

/** Everything doctor asks of the machine, so a test hands in a machine of its own. */
export type World = {
  env: NodeJS.ProcessEnv;
  nodeVersion: string;
  root: string;
  exists: (p: string) => boolean;
  /** The realpath of `p` when `p` is a symlink, where it points when that is gone, else null. */
  linkTarget: (p: string) => string | null;
  /** Null when `p` does not exist. */
  realpath: (p: string) => string | null;
  which: (cmd: string) => string | null;
  run: (cmd: string, args: string[]) => ProcResult;
  /** True when `p` exists and this user may write it; never creates it. */
  writable: (p: string) => boolean;
};

export function realWorld(): World {
  const realpath = (p: string): string | null => {
    try {
      return realpathSync(p);
    } catch {
      return null;
    }
  };
  return {
    env: process.env,
    nodeVersion: process.versions.node,
    root: ROOT,
    exists: existsSync,
    linkTarget: (p) => {
      try {
        if (!lstatSync(p).isSymbolicLink()) return null;
        // A dangling link still names where it points, which is what the row reports.
        return realpath(p) ?? resolve(dirname(p), readlinkSync(p));
      } catch {
        return null;
      }
    },
    realpath,
    which: (cmd) => which(cmd),
    run: (cmd, args) => runSync(cmd, args),
    writable: (p) => {
      try {
        accessSync(p, constants.W_OK);
        return true;
      } catch {
        return false;
      }
    },
  };
}

const PLUGIN = "jig@jig";

/** The rows, in the order a broken install is repaired: each assumes the ones above it. */
export function diagnose(w: World): Row[] {
  const inst = installDir(w.env);
  const link = binLink(w.env);
  const want = join(inst, "bin", "jig");
  // With no install there is nothing to resolve, and the link is held to the path it would have.
  const wantReal = w.realpath(want) ?? want;
  return [
    nodeRow(w),
    installRow(w, inst),
    linkRow(w, link, want, wantReal),
    pathRow(w, link, wantReal),
    stateRow(w),
    pluginRow(w, inst),
  ];
}

function nodeRow(w: World): Row {
  const v = w.nodeVersion;
  if (Number(v.split(".")[0]) >= 24) return { id: "node", status: "pass", message: `Node ${v}` };
  return { id: "node", status: "fail", message: `Node ${v}; jig needs 24 or later` };
}

function installRow(w: World, inst: string): Row {
  if (!w.exists(join(inst, ".git")))
    return {
      id: "install",
      status: "fail",
      message: `no install at ${inst}`,
      fix: ["git clone https://github.com/sandstrom99/jig " + inst],
    };
  if (w.realpath(w.root) === w.realpath(inst))
    return { id: "install", status: "pass", message: `install at ${inst}` };
  // A development clone runs this, which is how work here is done, not a fault.
  return {
    id: "install",
    status: "warn",
    message: `running from ${w.root}, not the install at ${inst}`,
  };
}

function linkRow(w: World, link: string, want: string, wantReal: string): Row {
  const target = w.linkTarget(link);
  if (target === wantReal) return { id: "link", status: "pass", message: `${link} -> ${want}` };
  if (target !== null)
    return { id: "link", status: "warn", message: `${link} -> ${target}, not the install` };
  if (w.exists(link))
    return { id: "link", status: "warn", message: `${link} is a file, not a link` };
  return { id: "link", status: "fail", message: `no ${link}`, fix: ["ln -s " + want + " " + link] };
}

function pathRow(w: World, link: string, wantReal: string): Row {
  const found = w.which("jig");
  // Putting a directory on PATH is the shell's own config, which this machine owns.
  if (found === null)
    return {
      id: "path",
      status: "fail",
      message: `jig is not on PATH; put ${dirname(link)} on it`,
    };
  if ((w.realpath(found) ?? found) === wantReal)
    return { id: "path", status: "pass", message: "jig on PATH is the install" };
  return { id: "path", status: "warn", message: `jig on PATH is ${found}` };
}

function stateRow(w: World): Row {
  const dir = stateDir(w.env);
  // The first verb that records anything creates the directory and every parent it lacks,
  // so on a fresh account the nearest directory that exists is the one that has to be writable.
  let at = dir;
  while (!w.exists(at) && dirname(at) !== at) at = dirname(at);
  if (w.writable(at))
    return { id: "state", status: "pass", message: at === dir ? dir : `${dir} (not yet created)` };
  return { id: "state", status: "fail", message: `cannot write ${dir}` };
}

/** What `claude plugin list --json` prints per installed plugin, the fields read here. */
type PluginEntry = { id?: unknown; scope?: unknown; enabled?: unknown; projectEnabled?: unknown };

// Warn, never fail: the command works without the plugin; only the skills are missing.
function pluginRow(w: World, inst: string): Row {
  if (w.which("claude") === null)
    return { id: "plugin", status: "skip", message: "claude is not on PATH" };
  const r = w.run("claude", ["plugin", "list", "--json"]);
  if (r.status !== 0) {
    const last = r.stderr.trim().split("\n").at(-1) ?? "";
    return { id: "plugin", status: "warn", message: `claude plugin list failed: ${last}` };
  }
  let entries: PluginEntry[];
  try {
    const parsed: unknown = JSON.parse(r.stdout);
    entries = Array.isArray(parsed) ? (parsed as PluginEntry[]) : [];
  } catch {
    return { id: "plugin", status: "warn", message: "claude plugin list printed no JSON" };
  }
  // One plugin can be listed once per scope it is installed at; enabled at any is enough,
  // and the row names which, since a local scope holds for one project only.
  const ours = entries.filter((e) => e?.id === PLUGIN);
  const enabled = ours.filter((e) => e.enabled === true || e.projectEnabled === true);
  if (enabled.length > 0) {
    const scopes = [
      ...new Set(enabled.map((e) => (typeof e.scope === "string" ? e.scope : "unknown"))),
    ];
    return {
      id: "plugin",
      status: "pass",
      message: `plugin ${PLUGIN} enabled (${scopes.join(", ")})`,
    };
  }
  if (ours.length > 0)
    return {
      id: "plugin",
      status: "warn",
      message: `plugin ${PLUGIN} is disabled`,
      fix: [`claude plugin enable ${PLUGIN}`],
    };
  return {
    id: "plugin",
    status: "warn",
    message: `plugin ${PLUGIN} is not installed`,
    fix: ["claude plugin marketplace add " + inst, `claude plugin install ${PLUGIN}`],
  };
}

const MARK: Record<Status, string> = { pass: "✓ ", warn: "! ", fail: "✗ ", skip: "- " };

/** One line per row, ids in a column, and each fix on its own line beneath its row. */
function lines(rows: Row[]): string[] {
  const width = Math.max(...rows.map((r) => r.id.length));
  return rows.flatMap((r) => [
    `${MARK[r.status]}${r.id.padEnd(width)}  ${r.message}`,
    ...(r.fix ?? []).map((f) => `    ${f}`),
  ]);
}

export function run(argv: string[], w: World = realWorld()): number {
  const { pos, opts } = parseArgs(argv, spec);
  onlyFlags(pos, "jig doctor [--json]");
  const rows = diagnose(w);
  answer(opts.json === true, rows, lines);
  return rows.some((r) => r.status === "fail") ? 1 : 0;
}
