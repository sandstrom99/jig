// jig doctor — is this install healthy.
//
//   jig doctor [--fix] [--json]
//
// One row per thing a working install needs: pass, warn, fail or skip, each failing row
// with the command that fixes it. Exit 1 when any row fails, else 0. It reads the machine
// and writes nothing, so it is safe to run any time, and a session may run it unasked.
//
// --fix runs those commands, top row first, and reads the machine again after each, since
// a row assumes the ones above it; then it prints the rows as they stand. After the clone
// that is the whole setup of a new machine, and later the update of an old one. It is the
// one way doctor changes anything, and the person's call, never a session's own. A fix
// that belongs to the shell, a directory on PATH, is printed and never run.
//
// It exists because the install is nothing but a clone and a symlink, and neither says
// when it is missing, points somewhere else or has fallen behind: `doctor` says whether
// this machine has both, whether the clone is at its origin's main, whether the `jig` on
// PATH is that install, and whether the installed agents see its skills.
// With Codex on PATH, or Antigravity installed, check the user skills against the install.
// Existing files belong to their installer. --fix only adds missing links on a standalone install.

import {
  readFileSync,
  readdirSync,
  accessSync,
  constants,
  existsSync,
  lstatSync,
  readlinkSync,
  realpathSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type ArgSpec, onlyFlags, parseArgs } from "../lib/args.mts";
import { answer, say, warn } from "../lib/cli.mts";
import { ROOT, binLink, installDir, stateDir } from "../lib/paths.mts";
import { type ProcResult, runSync, which } from "../lib/proc.mts";

export const name = "doctor";
export const summary = "is this install healthy";
export const spec: ArgSpec = { bool: ["fix", "json"] };

export type Status = "pass" | "warn" | "fail" | "skip";

/**
 * `fix` is the commands as a person pastes them. `steps` is the same commands as argument
 * arrays, the ones `--fix` runs; a fix with no steps is the person's alone to make.
 */
export type Row = {
  id: string;
  status: Status;
  message: string;
  fix?: string[];
  steps?: string[][];
};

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
  /** `status` null when the command could not start or outlived `timeoutMs`. */
  run: (cmd: string, args: string[], opts?: { timeoutMs?: number }) => ProcResult;
  /** True when `p` exists and this user may write it; never creates it. */
  writable: (p: string) => boolean;
  skills: (dir: string) => string[];
  sameFile: (a: string, b: string) => boolean;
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
    // A remote that wants a login makes git ask for one on the terminal, and a session
    // that runs doctor unasked has nobody at it: git fails instead of waiting.
    run: (cmd, args, opts) =>
      runSync(cmd, args, { ...opts, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }),
    skills: (dir) =>
      existsSync(dir) ? readdirSync(dir).filter((id) => existsSync(join(dir, id, "SKILL.md"))) : [],
    sameFile: (a, b) => {
      try {
        return readFileSync(a).equals(readFileSync(b));
      } catch {
        return false;
      }
    },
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

const REPO = "https://github.com/sandstrom99/jig";
const PLUGIN = "jig@jig";

/** How long doctor waits on origin before it says it could not ask. */
const ASK_MS = 5000;

const lastLine = (text: string): string => text.trim().split("\n").at(-1) ?? "";

/** A step as a person pastes it: an argument a shell would split or expand goes in quotes. */
const shown = (step: string[]): string =>
  step.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replaceAll("'", "'\\''")}'`)).join(" ");

/** A fix `--fix` runs: each step once as its line and once as its argument array. */
const fixBy = (...steps: string[][]): { fix: string[]; steps: string[][] } => ({
  fix: steps.map(shown),
  steps,
});

const agyConfigDir = (env: NodeJS.ProcessEnv): string =>
  env.AGY_CONFIG_DIR || join(env.HOME || homedir(), ".gemini", "config");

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
    originRow(w, inst),
    linkRow(w, link, want, wantReal),
    pathRow(w, link, wantReal),
    stateRow(w),
    pluginRow(w, inst),
    ...(w.which("codex") ? [codexRow(w, inst)] : []),
    ...(w.which("agy") || w.exists(agyConfigDir(w.env)) ? [antigravityRow(w, inst)] : []),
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
      ...fixBy(["git", "clone", REPO, inst]),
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

// Warn, never fail: an install that is behind still works, it only lacks what came after.
function originRow(w: World, inst: string): Row {
  const id = "origin";
  if (!w.exists(join(inst, ".git")))
    return { id, status: "skip", message: "no install to compare with its origin" };
  const git = (args: string[], opts?: { timeoutMs?: number }): ProcResult =>
    w.run("git", ["-C", inst, ...args], opts);
  const head = git(["log", "-1", "--format=%H %cs"]);
  const [mine = "", date = ""] = head.stdout.trim().split(" ");
  if (head.status !== 0 || mine === "")
    return {
      id,
      status: "warn",
      message: `git could not read the install: ${lastLine(head.stderr)}`,
    };
  const at = `${mine.slice(0, 7)} of ${date}`;
  const branch = git(["symbolic-ref", "--short", "-q", "HEAD"]).stdout.trim();
  if (branch !== "main")
    return {
      id,
      status: "warn",
      message: `the install is on ${branch || "no branch"}, not main`,
      ...fixBy(["git", "-C", inst, "checkout", "main"]),
    };
  // ls-remote asks origin and writes nothing, where a fetch would move the install's refs.
  const asked = git(["ls-remote", "origin", "refs/heads/main"], { timeoutMs: ASK_MS });
  const theirs = /^[0-9a-f]{40,}/.exec(asked.stdout)?.[0];
  if (asked.status !== 0 || theirs === undefined)
    return {
      id,
      status: "skip",
      message: `could not ask origin: ${lastLine(asked.stderr) || "it has no main"}`,
    };
  if (theirs === mine)
    return { id, status: "pass", message: `the install is at origin's main, ${at}` };
  // A commit of origin's that is already here, under HEAD, is an install with work of its own.
  if (git(["merge-base", "--is-ancestor", theirs, "HEAD"]).status === 0)
    return { id, status: "warn", message: `the install has commits origin's main lacks, ${at}` };
  return {
    id,
    status: "warn",
    message: `the install is behind origin's main, at ${at}`,
    ...fixBy(["git", "-C", inst, "pull", "--ff-only"]),
  };
}

function linkRow(w: World, link: string, want: string, wantReal: string): Row {
  const target = w.linkTarget(link);
  if (target === wantReal) return { id: "link", status: "pass", message: `${link} -> ${want}` };
  if (target !== null)
    return { id: "link", status: "warn", message: `${link} -> ${target}, not the install` };
  if (w.exists(link))
    return { id: "link", status: "warn", message: `${link} is a file, not a link` };
  // A new account has no ~/.local/bin, and ln does not make it.
  const dir = dirname(link);
  const steps = [...(w.exists(dir) ? [] : [["mkdir", "-p", dir]]), ["ln", "-s", want, link]];
  return { id: "link", status: "fail", message: `no ${link}`, ...fixBy(...steps) };
}

function pathRow(w: World, link: string, wantReal: string): Row {
  const found = w.which("jig");
  // Putting a directory on PATH is the shell's own config, which this machine owns: the
  // line is printed for the person to place, and has no step for --fix to run.
  if (found === null) {
    const home = w.env.HOME || "";
    const dir = dirname(link);
    const spelled =
      home !== "" && dir.startsWith(`${home}/`) ? `$HOME${dir.slice(home.length)}` : dir;
    return {
      id: "path",
      status: "fail",
      message: "jig is not on PATH; this line in your shell's startup file puts it there",
      fix: [`export PATH="${spelled}:$PATH"`],
    };
  }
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

function skillsRow(w: World, inst: string, id: string, dest: string): Row {
  const source = join(inst, "plugins", "jig", "skills");
  const names = w.skills(source);
  if (!names.length) return { id, status: "skip", message: "no skills to compare in the install" };
  const changed: string[] = [];
  const steps: string[][] = [];
  let managed = false;
  for (const name of names) {
    const from = join(source, name);
    const to = join(dest, name);
    const target = w.linkTarget(to);
    if (target !== null && target !== (w.realpath(from) ?? from)) managed = true;
    if (w.sameFile(join(from, "SKILL.md"), join(to, "SKILL.md"))) continue;
    changed.push(name);
    if (!w.exists(to) && target === null) steps.push(["ln", "-s", from, to]);
  }
  if (!changed.length)
    return { id, status: "pass", message: `all ${names.length} user skills match the install` };
  const row: Row = {
    id,
    status: "warn",
    message: `missing or different user skills in ${dest}: ${changed.join(", ")}`,
  };
  if (managed)
    return { ...row, message: `${row.message}. Refresh through the existing skill installer.` };
  if (steps.length === 0) return row;
  if (!w.exists(dest)) steps.unshift(["mkdir", "-p", dest]);
  return { ...row, ...fixBy(...steps) };
}

function codexRow(w: World, inst: string): Row {
  return skillsRow(w, inst, "codex", join(w.env.HOME || homedir(), ".agents", "skills"));
}

function antigravityRow(w: World, inst: string): Row {
  return skillsRow(w, inst, "antigravity", join(agyConfigDir(w.env), "skills"));
}

/** What `claude plugin list --json` prints per installed plugin, the fields read here. */
type PluginEntry = {
  id?: unknown;
  scope?: unknown;
  enabled?: unknown;
  projectEnabled?: unknown;
  installPath?: unknown;
  readFromFolder?: unknown;
};

// Warn, never fail: the command works without the plugin; only the skills are missing.
function pluginRow(w: World, inst: string): Row {
  if (w.which("claude") === null)
    return { id: "plugin", status: "skip", message: "claude is not on PATH" };
  const r = w.run("claude", ["plugin", "list", "--json"]);
  if (r.status !== 0)
    return {
      id: "plugin",
      status: "warn",
      message: `claude plugin list failed: ${lastLine(r.stderr)}`,
    };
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
  if (enabled.length > 0) return sourceRow(w, inst, enabled);
  if (ours.length > 0)
    return {
      id: "plugin",
      status: "warn",
      message: `plugin ${PLUGIN} is disabled`,
      ...fixBy(["claude", "plugin", "enable", PLUGIN]),
    };
  return {
    id: "plugin",
    status: "warn",
    message: `plugin ${PLUGIN} is not installed`,
    ...fixBy(
      ["claude", "plugin", "marketplace", "add", inst],
      ["claude", "plugin", "install", PLUGIN],
    ),
  };
}

/**
 * Where sessions get the skills of an enabled plugin. Claude Code reads a plugin whose
 * marketplace is a folder from that folder, and its listing names it; one it names no
 * folder for is loaded from the copy it made. Read from the install, a pull there is the
 * whole update. Read from anywhere else, the skills and the `jig` they call come apart.
 */
function sourceRow(w: World, inst: string, enabled: PluginEntry[]): Row {
  const scopes = [
    ...new Set(enabled.map((e) => (typeof e.scope === "string" ? e.scope : "unknown"))),
  ];
  const on = `plugin ${PLUGIN} enabled (${scopes.join(", ")})`;
  const folder = join(inst, "plugins", "jig");
  const real = (p: string): string => w.realpath(p) ?? p;
  // Adding the install as the marketplace again points one added from anywhere else at it.
  const repoint = fixBy(["claude", "plugin", "marketplace", "add", inst]);
  let told = false;
  for (const e of enabled) {
    if (typeof e.readFromFolder === "string") {
      told = true;
      if (real(e.readFromFolder) !== real(folder))
        return {
          id: "plugin",
          status: "warn",
          message: `plugin ${PLUGIN} is read from ${e.readFromFolder}, not from the install`,
          ...repoint,
        };
    } else if (typeof e.installPath === "string")
      return {
        id: "plugin",
        status: "warn",
        message: `plugin ${PLUGIN} is a copy at ${e.installPath}, not read from the install`,
        ...repoint,
      };
  }
  // A listing that names neither says nothing about where, and the row claims nothing.
  return { id: "plugin", status: "pass", message: told ? `${on}, read from the install` : on };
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

/**
 * `--fix`: the steps of the first row that has any, then the machine read again, until no
 * row is left to try. A row is tried once, so a fix that does not take cannot loop, and a
 * step that fails ends the run, since the rows below assume the one above.
 */
export function repair(w: World): Row[] {
  const tried = new Set<string>();
  for (;;) {
    const rows = diagnose(w);
    const next = rows.find((r) => r.steps !== undefined && !tried.has(r.id));
    if (next === undefined) return rows;
    tried.add(next.id);
    for (const step of next.steps!) {
      say(shown(step));
      const r = w.run(step[0]!, step.slice(1));
      if (r.status === 0) continue;
      warn(`${shown(step)} failed: ${lastLine(r.stderr) || lastLine(r.stdout)}`);
      return diagnose(w);
    }
  }
}

export function run(argv: string[], w: World = realWorld()): number {
  const { pos, opts } = parseArgs(argv, spec);
  onlyFlags(pos, "jig doctor [--fix] [--json]");
  const rows = opts.fix === true ? repair(w) : diagnose(w);
  answer(opts.json === true, rows, lines);
  return rows.some((r) => r.status === "fail") ? 1 : 0;
}
