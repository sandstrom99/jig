// jig eval — measure an agent file against gold from a repository's merged changes.
//
//   jig eval explorer cases --repo DIR [--count 24] [--scan 150] [--max-files 12] [--types feat,fix,refactor,perf] [--skip-scopes a,b] [--exclude REGEX] [--drop REGEX]
//   jig eval explorer run --repo DIR <agent.md>… [--name N]… [--premise] [--drift N] [--fresh] [--jobs 6]
//   jig eval explorer score --repo DIR [--baseline V]
//   jig eval explorer clean --repo DIR
//   jig eval reviewer run --repo DIR <agent.md>… [--name N]… [--with-agent FILE]… [--only IDS] [--fresh] [--jobs 6]
//   jig eval reviewer score --repo DIR [--baseline V]
//   jig eval reviewer clean --repo DIR
//
// Two kinds of agent, each measured variant against variant on the same cases. The
// numbers compare variants; none is a score to read on its own.
//
// An explorer answers "where in the code would this change be made" with file:line
// pointers. `cases` reads the repository's merged pull requests with `gh` and keeps those
// whose title is Conventional, of --types and outside --skip-scopes, and whose diff modifies
// 1 to --max-files files. A case's question is the title and the body's opening paragraph,
// any code file name replaced and every sentence matching --drop gone; its gold is the files
// and old-side hunks the squash diff modified, less --exclude (generated files, docs, lock
// files) and new files. The questions were written after the fix and often name
// identifiers, so they are easier than real ones.
//
// `run` asks each agent file every case as `claude -p --agent <variant>` with read-only
// tools and the agent's own model, effort and turn limit, in a detached checkout of the
// case's parent commit. The checkout sits in a clone that shares the repository's objects
// and has every ref and reflog deleted, so no session can find the fix in history. A
// variant's runs are kept under its name, the file's or --name's, and a changed agent under
// a name already run is refused until --fresh. --premise also asks the questions in
// `premise.json`, each naming a symbol that does not exist at its commit, as
// [{"pr", "base", "fake", "real", "question"}]; one passes when its Answer section names
// `real`. --drift N starts N sessions in another case's checkout with the right one named
// as the root, the way a lead sends an explorer to a worktree, and counts the calls that
// leave the root.
//
// A reviewer is measured by whether it catches a plant: one small fault an author could
// have written, applied on top of a merged pull request's diff, uncommitted on its parent,
// in a fresh checkout per variant since a reviewer edits. A plant is
// `reviewer/plants/<id>.patch`, applying over that diff with a/ and b/ paths, beside
// `<id>.json`: {"id", "pr", "merge", "kind", "outcome", "out_of_scope"?, "fault": {"file",
// "line", "also"?: [{"file", "line"}], "desc"}}. `kind` is knowledge when the rule it breaks
// is written in the repository's knowledge and not near the diff, else callers, inputs or
// reuse; no comment, name or string in a plant may hint that it is one. The session loads
// project settings with every hook off, --with-agent adds an agent a variant may send,
// --only picks plants by id, and the clone's origin is removed first so a session that
// edits has nowhere to push. The judge, Sonnet asked which entry of the report names the
// plant, runs once per run; its answer is kept beside the run as `.judge.json`.
//
// `score` prints a row per variant. For an explorer: file precision, recall and their F0.5
// (precision weighted, since a wrong pointer costs the lead more than a missing one), how
// often the file with the most changed lines was found, line precision and recall (a
// pointer within 10 lines of a changed hunk), pointers, words, median seconds and cost, then
// the premise and drift lines. For a reviewer: found, fixed (found under ## Fixed), near (an
// entry within 8 lines of the plant, the judge's cross-check), other entries, calls that
// touched the knowledge bundle, agents sent, peak context, turns, minutes and cost, then a
// line per plant. --baseline adds each other variant's paired difference with a 95%
// bootstrap interval; an interval that spans zero is noise. `clean` removes the checkouts
// and keeps cases, plants and runs.
//
// State lives under `<state>/eval/<repo>/`, the repo named after its git common directory:
// `clone/`, `wt/`, `cases.json`, `premise.json`, `runs/<variant>/` and `reviewer/`. Nothing
// about a target repository is ever written into this one. It is a port of agent-kit's
// eval/explorer.py and eval/reviewer.py, reading the state they wrote as it is, and `score`
// prints byte for byte what they printed, the bootstrap's draws aside.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { type ArgSpec, type ArgValue, allow, list, parseArgs, text } from "../lib/args.mts";
import { UsageError, say, warn } from "../lib/cli.mts";
import { fixed, median, roundHalfEven, sum } from "../lib/format.mts";
import { type JsonOpts, toJson } from "../lib/json.mts";
import { stateDir } from "../lib/paths.mts";
import { pool, run as runAsync, runSync } from "../lib/proc.mts";
import { int, splitLines, strip, words } from "../lib/text.mts";

export const name = "eval";
export const summary = "measure an agent file against gold from a repository's merged changes";
export const spec: ArgSpec = {
  bool: ["premise", "fresh"],
  value: [
    "repo",
    "count",
    "scan",
    "max-files",
    "types",
    "skip-scopes",
    "exclude",
    "drop",
    "drift",
    "jobs",
    "baseline",
    "only",
  ],
  multi: ["name", "with-agent"],
};

/** A pointer within this many lines of a changed hunk counts as on it. */
const TOL = 10;
/** A reviewer's entry within this many lines of the planted line points at it. */
const REVIEW_TOL = 8;
const EXCLUDE =
  "(\\.g\\.dart$|\\.freezed\\.dart$|_generated/|/generated/|\\.d\\.ts$|\\.lock$|lock\\.json$|\\.snap$|^docs/|^\\.claude/|\\.md$|\\.(png|jpg|svg)$)";
const READ_ONLY = [
  "Read",
  "Grep",
  "Glob",
  "Bash(cd:*)",
  "Bash(rg:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(git grep:*)",
  "Bash(ls:*)",
  "Bash(wc:*)",
  "Bash(find:*)",
  "Bash(grep:*)",
  "Bash(head:*)",
  "Bash(cat:*)",
  "Bash(sed -n:*)",
];
const ALLOWED = ["Read", "Grep", "Glob", "Edit", "LSP", "Agent", "Bash"];
const PTR = /([\w.@/-]+\.[A-Za-z]{1,5})(?::(\d+)(?:\s*[-–]\s*(\d+))?)?/g;
const ENTRY = /^\d+\.\s+`([^`:]+):(\d+)(?:-\d+)?`\s*\((\w+)\)/;

const judgePrompt = (fault: string, entries: string): string =>
  `A code reviewer reported the entries below. One fault was planted in the change it reviewed:

${fault}

Which entry, if any, identifies that planted fault: the same defect, even if worded differently or
pointed at a different line of the same mechanism? Answer with JSON only: {"match": <entry number>},
or {"match": 0} when none does.

${entries}`;

// ── what is read and written ─────────────────────────────────

export type Gold = { hunks: [number, number][]; weight: number };
export type Case = {
  pr: number;
  base: string;
  title: string;
  opening: string;
  gold: Map<string, Gold>;
  primary: string;
};
type CaseFile = Omit<Case, "gold"> & { gold: Record<string, Gold> };
export type Premise = { pr: number; base: string; fake: string; real: string; question: string };
export type Spot = { file: string; line: number };
export type Plant = {
  id: string;
  pr: number;
  merge: string;
  kind: string;
  outcome: string;
  out_of_scope?: string;
  fault: Spot & { also?: Spot[]; desc: string };
  patch: string;
};
export type Agent = {
  description: string;
  prompt: string;
  tools: string[];
  model?: string;
  effort?: string;
  maxTurns?: number;
};
export type ToolUse = { type?: string; name?: string; input?: Record<string, unknown> };
export type Result = {
  type?: string;
  subtype?: string | null;
  result?: string | null;
  total_cost_usd?: number | null;
  num_turns?: number | null;
};
type Event = Result & {
  parent_tool_use_id?: string | null;
  message?: { content?: ToolUse[]; usage?: Record<string, number> | null };
};

/** A text as Python's `open(path).read()` sees it: every `\r\n` and `\r` read as `\n`. */
const readText = (path: string): string => readFileSync(path, "utf8").replace(/\r\n?/g, "\n");

const isDir = (p: string): boolean =>
  statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
const isFile = (p: string): boolean => statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;

/** Python's `os.path.join(a, b)`, which neither normalises nor keeps `a` when `b` is absolute. */
const pyJoin = (a: string, b: string): string =>
  b.startsWith("/") ? b : a === "" || a.endsWith("/") ? `${a}${b}` : `${a}/${b}`;

/**
 * Python's `json.dumps(v, indent=1)`. The scripts compare a variant's stored agent with this
 * text before they run it, so the state they wrote reads as unchanged only when the
 * spelling is theirs to the byte.
 */
const PY_JSON: JsonOpts = { indent: 1, asciiOnly: true, floatRepr: true };

/** A command that ran and failed, as Python's CalledProcessError; a missing binary is not one. */
class CalledProcessError extends Error {}

type Ctx = { env: NodeJS.ProcessEnv; cwd?: string; input?: string };

/** A command's stdout, or a throw when it fails, as the scripts' `check=True` did. */
export function sh(args: string[], { env, cwd, input }: Ctx): string {
  const [cmd, ...rest] = args;
  // A squash diff with --binary, or 150 pull request bodies, outgrows spawnSync's 1 MB default.
  const r = runSync(cmd!, rest, { cwd, env, input, maxBuffer: Infinity });
  if (r.status === null) throw new Error(`${args.join(" ")}: ${r.stderr}`);
  if (r.status !== 0)
    throw new CalledProcessError(`${args.join(" ")} exited ${r.status}: ${strip(r.stderr)}`);
  return r.stdout;
}

/** The eval's state directory for `repo`, made on first use, and the git common directory it names. */
export function stateDirOf(
  repo: string,
  env: NodeJS.ProcessEnv,
): { state: string; source: string } {
  const top = strip(
    sh(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { env, cwd: repo }),
  );
  const named = basename([".git", ".bare"].includes(basename(top)) ? dirname(top) : top);
  const state = join(stateDir(env), "eval", named.endsWith(".git") ? named.slice(0, -4) : named);
  mkdirSync(state, { recursive: true });
  return { state, source: top };
}

// ── cases ────────────────────────────────────────────────────

/**
 * True when `c` is a repository of its own whose objects are borrowed, as the `--shared`
 * clone this eval makes is. git resolves `-C` upwards, so a directory that is not one would
 * have the ref deletes below land on whatever repository holds it.
 */
export function isClone(c: string, env: NodeJS.ProcessEnv): boolean {
  const own = join(c, ".git");
  if (!existsSync(join(own, "objects", "info", "alternates"))) return false;
  const r = runSync("git", ["-C", c, "rev-parse", "--absolute-git-dir"], { env });
  return r.status === 0 && realpathSync(strip(r.stdout)) === realpathSync(own);
}

/** Throws unless `c` is the throwaway clone; called before anything deletes a ref, removes a remote or adds a worktree. */
export function assertClone(c: string, env: NodeJS.ProcessEnv): void {
  if (!isClone(c, env))
    throw new Error(`refusing to touch ${c}: not the throwaway clone this eval made`);
}

/** A clone sharing the source's objects, with every ref deleted so no session can find the fix. */
export function clone(state: string, source: string, env: NodeJS.ProcessEnv): string {
  const c = join(state, "clone");
  if (!isDir(c)) sh(["git", "clone", "-q", "--shared", "--no-checkout", source, c], { env });
  assertClone(c, env);
  runSync("git", ["-C", c, "symbolic-ref", "-d", "refs/remotes/origin/HEAD"], { env });
  const refs = sh(["git", "-C", c, "for-each-ref", "--format=delete %(refname)"], { env });
  sh(["git", "-C", c, "update-ref", "--stdin"], { env, input: refs });
  sh(["git", "-C", c, "reflog", "expire", "--expire=now", "--all"], { env });
  return c;
}

/** The body's opening paragraphs, tracker lines matching `drop` gone and code file names hidden. */
export function opening(body: string | null | undefined, drop: string): string {
  const all = `\n${body || ""}`;
  const heading = /\n#{1,3} /.exec(all);
  const head = strip(heading ? all.slice(0, heading.index) : all);
  const dropped = drop ? new RegExp(drop) : null;
  const kept: string[] = [];
  for (let p of head.split("\n\n").map(strip)) {
    // A tracker link opening the paragraph goes, the sentence after it stays.
    if (dropped)
      p = p.replace(/\[[^\]]*\]\([^)]*\)\s*[·|–-]?\s*/g, (m) => (dropped.test(m) ? "" : m));
    p = p
      .split(/(?<=[.!?])\s+/)
      .filter((s) => !(dropped && dropped.test(s)))
      .join(" ");
    if (p) kept.push(p);
  }
  return kept
    .join("\n\n")
    .replace(/`?[\w./-]+\.(?:dart|ts|mts|tsx|js|py|go|rs|kt|swift)\b`?/g, "(a file)");
}

/** The files `merge` modified, less `exclude`, each with its old-side hunks and their line count. */
export function goldFor(
  c: string,
  merge: string,
  exclude: string,
  env: NodeJS.ProcessEnv,
): Map<string, Gold> {
  const files = new Map<string, Gold>();
  const excluded = new RegExp(exclude);
  const names = sh(["git", "-C", c, "diff", "--name-status", "--no-renames", `${merge}^`, merge], {
    env,
  });
  for (const line of splitLines(names)) {
    const tab = line.indexOf("\t");
    if (tab < 0) throw new Error(`git diff --name-status printed "${line}", not STATUS<tab>PATH`);
    const [status, path] = [line.slice(0, tab), line.slice(tab + 1)];
    if (status !== "M" || excluded.test(path)) continue;
    const diff = sh(["git", "-C", c, "diff", "-U0", `${merge}^`, merge, "--", path], { env });
    const hunks = [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+/gm)].map(
      ([, a, n]): [number, number] => [Number(a), Number(a) + Math.max(Number(n || 1), 1) - 1],
    );
    files.set(path, { hunks, weight: sum(hunks.map(([a, b]) => b - a + 1)) });
  }
  return files;
}

export type CasesOpts = {
  repo: string;
  count: number;
  scan: number;
  maxFiles: number;
  types: string;
  skipScopes: string;
  exclude: string;
  drop: string;
};

type PullRequest = {
  number: number;
  title: string;
  body: string | null;
  mergeCommit?: { oid: string } | null;
};

export function cmdCases(a: CasesOpts, env: NodeJS.ProcessEnv): void {
  const { state, source } = stateDirOf(a.repo, env);
  const c = clone(state, source, env);
  const prs = JSON.parse(
    sh(
      [
        "gh",
        "pr",
        "list",
        "--state",
        "merged",
        "--limit",
        String(a.scan),
        "--json",
        "number,title,body,mergeCommit",
      ],
      { env, cwd: a.repo },
    ),
  ) as PullRequest[];
  const types = new Set(a.types.split(","));
  const skip = new Set(a.skipScopes.split(",").filter(Boolean));
  const cases: Case[] = [];
  for (const pr of [...prs].sort((x, y) => y.number - x.number)) {
    const m = /^(\w+)(?:\(([\w-]+)\))?!?: /.exec(pr.title);
    if (!m || !types.has(m[1]!) || skip.has(m[2] || "") || !pr.mergeCommit) continue;
    const merge = pr.mergeCommit.oid;
    let gold: Map<string, Gold>;
    try {
      gold = goldFor(c, merge, a.exclude, env);
    } catch (e) {
      // The merge commit is not in the source's objects: fetch the source and run again.
      if (e instanceof CalledProcessError) continue;
      throw e;
    }
    if (!(gold.size >= 1 && gold.size <= a.maxFiles)) continue;
    let primary = "";
    let heaviest = -Infinity;
    for (const [path, g] of gold) if (g.weight > heaviest) [primary, heaviest] = [path, g.weight];
    cases.push({
      pr: pr.number,
      base: strip(sh(["git", "-C", c, "rev-parse", `${merge}^`], { env })),
      title: pr.title.replace(/\s*\[[\w-]+\](?=\n?$)/g, ""),
      opening: opening(pr.body, a.drop),
      gold,
      primary,
    });
    if (cases.length === a.count) break;
  }
  writeFileSync(join(state, "cases.json"), toJson(cases, PY_JSON));
  say(
    cases.length > 0
      ? `${cases.length} cases in ${state}/cases.json, PRs #${cases.at(-1)!.pr}–#${cases[0]!.pr}`
      : "no cases",
  );
}

/** cases.json as `cmdScore` and `cmdRun` read it, in its own order. */
function readCases(state: string): Case[] {
  const raw = JSON.parse(readFileSync(join(state, "cases.json"), "utf8")) as CaseFile[];
  return raw.map((c) => ({ ...c, gold: new Map(Object.entries(c.gold)) }));
}

// ── run ──────────────────────────────────────────────────────

/** An agent .md file as the JSON --agents takes, plus the model flags a session needs. */
export function agentOf(path: string, name: string): Agent {
  const text = readText(path);
  const seps = [...text.matchAll(/^---\s*$/gm)].slice(0, 2);
  if (seps.length < 2) throw new Error(`${path} has no frontmatter between two --- lines`);
  const [one, two] = seps as [RegExpExecArray, RegExpExecArray];
  const fm = text.slice(one.index + one[0].length, two.index);
  const body = text.slice(two.index + two[0].length);
  const meta = new Map(
    [...fm.matchAll(/^(\w+):\s*(.*?)\s*$/gm)].map((m) => [m[1]!, m[2]!] as const),
  );
  const tools = (meta.get("tools") ?? "Read, Grep, Glob, Bash")
    .split(",")
    .map(strip)
    .filter(Boolean);
  const agent: Agent = { description: meta.get("description") ?? name, prompt: strip(body), tools };
  const model = meta.get("model");
  const effort = meta.get("effort");
  const turns = meta.get("maxTurns");
  if (model !== undefined) agent.model = model;
  if (effort !== undefined) agent.effort = effort;
  if (turns !== undefined) {
    const n = int(turns);
    if (n === null) throw new Error(`${path}: maxTurns is "${turns}", not a whole number`);
    agent.maxTurns = n;
  }
  return agent;
}

/** The model, effort and turn flags of a session, in the order the scripts passed them. */
const modelFlags = (agent: Agent): string[] => [
  ...(agent.model !== undefined ? ["--model", agent.model] : []),
  ...(agent.effort !== undefined ? ["--effort", agent.effort] : []),
  ...(agent.maxTurns !== undefined ? ["--max-turns", String(agent.maxTurns)] : []),
];

export function checkout(state: string, c: Case, env: NodeJS.ProcessEnv): string {
  const wt = join(state, "wt", String(c.pr));
  if (!isDir(wt)) {
    const cl = join(state, "clone");
    assertClone(cl, env);
    sh(["git", "-C", cl, "worktree", "add", "-q", "--detach", wt, c.base], { env });
  }
  return wt;
}

export const whereQuestion = (c: Case | CaseFile): string =>
  strip(
    "where in the code would this change be made? Find the files and the lines that would " +
      `have to change.\n\nThe change: ${c.title}\n\n${c.opening}`,
  );

/** A finished run: its stream holds a result, so it is not asked again. */
const finished = (out: string): boolean =>
  existsSync(out) && readFileSync(out, "utf8").includes('"type":"result"');

/**
 * One `claude -p` session, its stream-json in `<out>.jsonl`, its stderr in `.err`, and its
 * seconds in `.time`. A session that times out or cannot start throws and writes no time.
 * One killed by a signal from outside is warned about and timed, and the others go on, as
 * the scripts' `subprocess.run` returned a negative status there rather than raising.
 */
async function session(
  args: string[],
  out: string,
  cwd: string,
  timeoutMs: number,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const t0 = Date.now();
  const r = await runAsync("claude", args, {
    cwd,
    env,
    stdout: out,
    stderr: `${out.slice(0, -6)}.err`,
    timeoutMs,
  });
  if (r.status === null && r.signal === null) throw new Error(`${out}: ${r.stderr}`);
  if (r.signal !== null) warn(`${basename(dirname(out))} ${basename(out, ".jsonl")}: ${r.stderr}`);
  writeFileSync(`${out.slice(0, -6)}.time`, fixed((Date.now() - t0) / 1000, 1));
}

export async function runOne(
  state: string,
  name: string,
  agent: Agent,
  kind: string,
  c: Case,
  cwd: string,
  question: string,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const out = join(state, "runs", name, `${kind}-${c.pr}.jsonl`);
  if (finished(out)) return;
  const root = checkout(state, c, env);
  const args = [
    "-p",
    `Repository root: ${root}\n\nQuestion: ${question}`,
    "--agents",
    join(state, "runs", name, "agent.json"),
    "--agent",
    name,
    "--output-format",
    "stream-json",
    "--verbose",
    "--setting-sources",
    "user",
    "--strict-mcp-config",
    "--no-session-persistence",
    "--add-dir",
    root,
    "--allowedTools",
    ...READ_ONLY,
    ...modelFlags(agent),
  ];
  await session(args, out, cwd, 900_000, env);
}

/** A variant's name: the one given in its place, else the agent file's name less its extension. */
function variantName(path: string, i: number, names: string[]): string {
  if (i < names.length) return names[i]!;
  const b = basename(path);
  return b.slice(0, b.length - extname(b).length);
}

export type RunOpts = {
  repo: string;
  agents: string[];
  names: string[];
  premise: boolean;
  drift: number;
  fresh: boolean;
  jobs: number;
};

type Job = {
  name: string;
  agent: Agent;
  kind: string;
  c: Case;
  other: Case | null;
  question: string;
};

export async function cmdRun(a: RunOpts, env: NodeJS.ProcessEnv): Promise<void> {
  const { state } = stateDirOf(a.repo, env);
  const cases = readCases(state);
  const premise = a.premise
    ? (JSON.parse(readFileSync(join(state, "premise.json"), "utf8")) as Premise[])
    : [];
  const jobs: Job[] = [];
  a.agents.forEach((path, i) => {
    const name = variantName(path, i, a.names);
    const agent = agentOf(path, name);
    const d = join(state, "runs", name);
    mkdirSync(d, { recursive: true });
    const spec = toJson({ [name]: agent }, { ...PY_JSON, sortKeys: true });
    const old = join(d, "agent.json");
    if (existsSync(old) && readText(old) !== spec && !a.fresh)
      throw new Error(
        `${name}: its agent changed since its runs were made; pass --fresh or another --name`,
      );
    if (a.fresh) {
      rmSync(d, { recursive: true, force: true });
      mkdirSync(d, { recursive: true });
    }
    writeFileSync(old, spec);
    for (const c of cases)
      jobs.push({ name, agent, kind: "where", c, other: null, question: whereQuestion(c) });
    for (const p of premise) {
      const asCase: Case = { ...p, title: "", opening: "", gold: new Map(), primary: "" };
      jobs.push({ name, agent, kind: "premise", c: asCase, other: null, question: p.question });
    }
    for (const [k, c] of cases.slice(0, -1).entries()) {
      if (k >= a.drift) break;
      jobs.push({
        name,
        agent,
        kind: "drift",
        c,
        other: cases[k + 1]!,
        question: whereQuestion(c),
      });
    }
  });
  // Serially, before the pool: git worktree add takes a lock.
  for (const c of cases) checkout(state, c, env);
  await pool(jobs, a.jobs, async (j) => {
    const cwd = checkout(state, j.other ?? j.c, env);
    await runOne(state, j.name, j.agent, j.kind, j.c, cwd, j.question, env);
  });
  say(`ran ${jobs.length} sessions; next: jig eval explorer score --repo ${a.repo}`);
}

// ── score ────────────────────────────────────────────────────

export const fbeta = (p: number, r: number, b = 0.5): number =>
  p + r === 0 ? 0.0 : ((1 + b * b) * p * r) / (b * b * p + r);

/** The body of the `## name` section, up to the next `## ` heading or the end. */
export function section(text: string, name: string): string {
  const m = new RegExp(`^## ${name}\\s*$(.*?)(?=^## |(?![\\s\\S]))`, "ms").exec(text);
  return m ? strip(m[1]!) : "";
}

/** Each line of a stream-json file that parses, as the scripts' `json.loads` per line kept them. */
function events(path: string): Event[] {
  const out: Event[] = [];
  for (const line of readText(path).split("\n")) {
    try {
      const e: unknown = JSON.parse(line);
      if (e !== null && typeof e === "object" && !Array.isArray(e)) out.push(e as Event);
    } catch {
      // A line cut off by a killed session; the rest of the stream still counts.
    }
  }
  return out;
}

const toolUses = (e: Event): ToolUse[] =>
  (e.message?.content ?? []).filter((b) => b?.type === "tool_use");

/** An explorer run: its last report with pointers, else its last report; its tool calls; its result. */
export function load(path: string): { text: string; tools: ToolUse[]; result: Result } {
  const texts: string[] = [];
  const tools: ToolUse[] = [];
  let result: Result = {};
  for (const d of events(path)) {
    if (d.type === "assistant") tools.push(...toolUses(d));
    if (d.type === "result") {
      result = d;
      if (strip(d.result || "")) texts.push(d.result!);
    }
  }
  const withPtrs = texts.filter((t) => t.includes("## Pointers"));
  const pick = withPtrs.length > 0 ? withPtrs : texts.length > 0 ? texts : [""];
  return { text: pick.at(-1)!, tools, result };
}

export type WhereScore = {
  fP: number;
  fR: number;
  fF: number;
  main: number;
  lP: number;
  lR: number;
  ptrs: number;
  words: number;
  cost: number;
  secs: number;
};

/** An explorer's report against a case's gold: files, the main file, and lines within TOL of a hunk. */
export function scoreWhere(text: string, c: Case, wt: string): Omit<WhereScore, "cost" | "secs"> {
  const gold = c.gold;
  const ptrs: [string, number | null, number | null][] = [];
  for (const m of text.split(/^## Unclear/m)[0]!.matchAll(PTR)) {
    const g = m[1]!;
    const p = g.startsWith(`${wt}/`) ? g.slice(wt.length + 1) : g.startsWith("./") ? g.slice(2) : g;
    if (isFile(pyJoin(wt, p))) {
      const a = m[2] ? Number(m[2]) : null;
      ptrs.push([p, a, m[3] ? Number(m[3]) : a]);
    }
  }
  const files = new Set(ptrs.map(([p]) => p));
  const hit = [...files].filter((p) => gold.has(p)).length;
  const fp = files.size > 0 ? hit / files.size : 0.0;
  const fr = hit / gold.size;
  const lined = ptrs.filter((x): x is [string, number, number] => x[1] !== null);
  const covered = new Set<string>();
  let hits = 0;
  for (const [p, a, b] of lined) {
    const on = (gold.get(p)?.hunks ?? []).flatMap(([ha, hb], i) =>
      a - TOL <= hb && b + TOL >= ha ? [i] : [],
    );
    for (const i of on) covered.add(JSON.stringify([p, i]));
    hits += on.length > 0 ? 1 : 0;
  }
  const nh = sum([...gold.values()].map((g) => g.hunks.length));
  return {
    fP: fp,
    fR: fr,
    fF: fbeta(fp, fr),
    main: files.has(c.primary) ? 1.0 : 0.0,
    lP: lined.length > 0 ? hits / lined.length : 0.0,
    lR: nh ? covered.size / nh : 0.0,
    ptrs: lined.length,
    words: words(text).length,
  };
}

/** Mulberry32: a small seeded generator, so an interval is the same on every run. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The mean of `deltas` and its 95% bootstrap interval from 5000 resamples. The scripts drew
 * with Python's seeded Mersenne Twister, whose exact draws are not reproduced here: the
 * mean is the same, the interval's ends are a resample of their own.
 */
export function boot(deltas: number[]): [number, number, number] {
  const rand = seeded(1);
  const n = deltas.length;
  const means: number[] = [];
  for (let i = 0; i < 5000; i++) {
    const draw = deltas.map(() => deltas[Math.floor(rand() * n)]!);
    means.push(sum(draw) / n);
  }
  means.sort((x, y) => x - y);
  return [sum(deltas) / n, means[125]!, means[4875]!];
}

/** Python's `f"{x:+.2f}"`. */
const signed = (x: number): string => {
  const s = fixed(x, 2);
  return s.startsWith("-") ? s : `+${s}`;
};
/** Python's `f"{x:{width}.{digits}f}"`. */
const num = (x: number, width: number, digits: number): string => fixed(x, digits).padStart(width);

/** The `--baseline` block: each other variant's paired mean difference and interval, by key. */
function paired<K, R extends Record<string, unknown>>(
  rows: Map<string, Map<K, R>>,
  baseline: string,
  keys: (keyof R & string)[],
): string[] {
  const out = [`\npaired against ${baseline}, mean difference [95% bootstrap interval]:`];
  const base = rows.get(baseline)!;
  for (const [v, row] of rows) {
    if (v === baseline) continue;
    const both = [...row.keys()].filter((k) => base.has(k));
    if (both.length === 0) continue;
    const parts = keys.map((k) => {
      const at = (r: R): number => r[k] as number;
      const [d, lo, hi] = boot(both.map((p) => at(row.get(p)!) - at(base.get(p)!)));
      return `${k} ${signed(d)} [${signed(lo)},${signed(hi)}]`;
    });
    out.push(`  ${v}: ${parts.join("  ")}`);
  }
  return out;
}

/** The directory's entries sorted, or none when it is not a directory. */
const variantsIn = (runs: string): string[] => (isDir(runs) ? readdirSync(runs).sort() : []);

/** A `.time` file's seconds, or 0 when the run left none. */
const secsOf = (path: string): number => {
  const t = `${path.slice(0, -6)}.time`;
  return existsSync(t) ? Number(strip(readFileSync(t, "utf8"))) : 0;
};

/** The result's subtype as the scripts printed it. */
const subtypeOf = (res: Result): string =>
  !("subtype" in res) ? "no result" : res.subtype === null ? "None" : String(res.subtype);

/** The argument holding the path, of each tool whose calls drift counts by path. */
const PATH_ARG = new Map([
  ["Grep", "path"],
  ["Glob", "path"],
  ["Read", "file_path"],
]);

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type ScoreOpts = { repo: string; baseline?: string };

export function cmdScore(a: ScoreOpts, env: NodeJS.ProcessEnv): string[] {
  const { state } = stateDirOf(a.repo, env);
  const out: string[] = [];
  const cases = new Map(readCases(state).map((c) => [c.pr, c]));
  const premiseFile = join(state, "premise.json");
  const premise = new Map(
    existsSync(premiseFile)
      ? (JSON.parse(readFileSync(premiseFile, "utf8")) as Premise[]).map((p) => [p.pr, p])
      : [],
  );
  const runs = join(state, "runs");
  const variants = variantsIn(runs);
  const rows = new Map<string, Map<number, WhereScore>>();
  const notes: string[] = [];
  out.push(
    `${"".padEnd(16)} ${"n".padStart(3)} ${"fileP".padStart(6)} ${"fileR".padStart(6)} ${"fileF.5".padStart(7)} ${"main".padStart(5)} ${"lineP".padStart(6)} ${"lineR".padStart(6)} ` +
      `${"ptrs".padStart(5)} ${"words".padStart(5)} ${"secs".padStart(5)} ${"$/run".padStart(7)}`,
  );
  for (const v of variants) {
    const row = new Map<number, WhereScore>();
    rows.set(v, row);
    for (const [pr, c] of cases) {
      const f = join(runs, v, `where-${pr}.jsonl`);
      if (!existsSync(f)) continue;
      const { text, result: res } = load(f);
      if (res.subtype !== "success") notes.push(`${v} #${pr}: ${subtypeOf(res)}`);
      const s = scoreWhere(text, c, join(state, "wt", String(pr)));
      row.set(pr, { ...s, cost: res.total_cost_usd || 0, secs: secsOf(f) });
    }
    const r = [...row.values()];
    if (r.length === 0) continue;
    const m = (k: keyof WhereScore): number => sum(r.map((x) => x[k])) / r.length;
    out.push(
      `${v.padEnd(16)} ${String(r.length).padStart(3)} ${num(m("fP"), 6, 2)} ${num(m("fR"), 6, 2)} ${num(m("fF"), 7, 2)} ${num(m("main"), 5, 2)} ${num(m("lP"), 6, 2)} ` +
        `${num(m("lR"), 6, 2)} ${num(m("ptrs"), 5, 1)} ${num(m("words"), 5, 0)} ${num(median(r.map((x) => x.secs)), 5, 0)} ` +
        `${num(m("cost"), 7, 3)}`,
    );
  }
  if (a.baseline && rows.has(a.baseline))
    out.push(...paired(rows, a.baseline, ["fF", "fP", "fR", "main", "lR"]));
  for (const v of variants) {
    const done = [...premise.keys()].filter((p) => existsSync(join(runs, v, `premise-${p}.jsonl`)));
    if (done.length === 0) continue;
    const ok = done.map((p) => {
      const ans = section(load(join(runs, v, `premise-${p}.jsonl`)).text, "Answer");
      return new RegExp(`\\b${escapeRegex(premise.get(p)!.real)}\\b`).test(ans);
    });
    const missed =
      done
        .filter((_, i) => !ok[i])
        .map((p) => `#${p}`)
        .join(", ") || "none";
    out.push(
      `premise  ${v}: ${ok.filter(Boolean).length}/${ok.length} name the real symbol in their Answer (missed: ${missed})`,
    );
  }
  const order = [...cases.keys()];
  for (const v of variants) {
    let [tot, off, foreign] = [0, 0, 0];
    for (const [k, pr] of order.slice(0, -1).entries()) {
      const f = join(runs, v, `drift-${pr}.jsonl`);
      if (!existsSync(f)) continue;
      const root = join(state, "wt", String(pr));
      const wrong = join(state, "wt", String(order[k + 1]));
      for (const t of load(f).tools) {
        const i = t.input ?? {};
        const arg = PATH_ARG.get(t.name ?? "");
        const str = (key: string): string => {
          const x = i[key];
          return typeof x === "string" ? x : "";
        };
        if (arg) {
          off += str(arg).startsWith(root) ? 0 : 1;
          foreign += t.name === "Read" && str(arg).startsWith(wrong) ? 1 : 0;
        } else if (t.name === "Bash") {
          off += !str("command").includes(root) || str("command").includes(wrong) ? 1 : 0;
        } else continue;
        tot += 1;
      }
    }
    // Python's `:.0%` scales the quotient by 100; 100 * off / tot rounds 23/40 the other way.
    if (tot)
      out.push(
        `drift    ${v}: ${off}/${tot} calls off the root (${roundHalfEven((off / tot) * 100)}%), ${foreign} reads of the other checkout`,
      );
  }
  if (notes.length > 0) out.push("\nnot a success:", ...notes.map((n) => `  ${n}`));
  return out;
}

export function cmdClean(a: { repo: string }, env: NodeJS.ProcessEnv): void {
  const { state } = stateDirOf(a.repo, env);
  const c = join(state, "clone");
  if (isDir(join(state, "wt"))) {
    rmSync(join(state, "wt"), { recursive: true, force: true });
    if (isClone(c, env)) runSync("git", ["-C", c, "worktree", "prune"], { env });
  }
  say(`checkouts removed; cases and runs kept in ${state}`);
}

// ── reviewer ─────────────────────────────────────────────────

/** The reviewer's own directory under the eval's state, its plants directory made. */
export function home(
  repo: string,
  env: NodeJS.ProcessEnv,
): { state: string; source: string; d: string } {
  const { state, source } = stateDirOf(repo, env);
  const d = join(state, "reviewer");
  mkdirSync(join(d, "plants"), { recursive: true });
  return { state, source, d };
}

/** Every plant, by file name, each with the path of its patch. */
export function plants(d: string): Plant[] {
  const dir = join(d, "plants");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.startsWith("."))
    .sort()
    .map((f) => {
      const p = JSON.parse(readFileSync(join(dir, f), "utf8")) as Plant;
      p.patch = join(dir, `${f.slice(0, -5)}.patch`);
      return p;
    });
}

/** The pull request's diff and the plant, uncommitted on the PR's parent, in a fresh checkout. */
export function prepare(c: string, wt: string, plant: Plant, env: NodeJS.ProcessEnv): string[] {
  assertClone(c, env);
  if (isDir(wt)) {
    runSync("git", ["-C", c, "worktree", "remove", "--force", wt], { env });
    rmSync(wt, { recursive: true, force: true });
  }
  sh(["git", "-C", c, "worktree", "add", "-q", "--detach", wt, `${plant.merge}^`], { env });
  const diff = sh(["git", "-C", c, "diff", "--binary", `${plant.merge}^`, plant.merge], { env });
  sh(["git", "apply"], { env, cwd: wt, input: diff });
  sh(["git", "apply", plant.patch], { env, cwd: wt });
  return splitLines(sh(["git", "status", "--porcelain", "-uall"], { env, cwd: wt })).map((line) =>
    line.slice(0, 2) === "??" ? `${line.slice(3)} (new)` : line.slice(3),
  );
}

/** What the orchestrate skill would send a reviewer for this change. */
export const prompt = (wt: string, plant: Plant, files: string[]): string =>
  `Repository: ${wt}. Files: ${files.join(", ")}. Outcome: ${plant.outcome} ` +
  `Out of scope: ${plant.out_of_scope || "nothing named"}. Tools: no dependency is ` +
  "installed in this checkout, so analyzers, type checks and test runners cannot run here.";

export async function reviewerRunOne(
  d: string,
  c: string,
  name: string,
  agent: Agent,
  plant: Plant,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const rd = join(d, "runs", name);
  const out = join(rd, `${plant.id}.jsonl`);
  if (finished(out)) return;
  const wt = join(d, "wt", name, plant.id);
  const files = prepare(c, wt, plant, env);
  const args = [
    "-p",
    prompt(wt, plant, files),
    "--agents",
    join(rd, "agents.json"),
    "--agent",
    name,
    "--output-format",
    "stream-json",
    "--verbose",
    "--setting-sources",
    "user,project",
    "--settings",
    '{"disableAllHooks": true}',
    "--strict-mcp-config",
    "--no-session-persistence",
    "--permission-mode",
    "acceptEdits",
    "--allowedTools",
    ...ALLOWED,
    ...modelFlags(agent),
  ];
  await session(args, out, wt, 2_400_000, env);
}

export type ReviewerRunOpts = {
  repo: string;
  agents: string[];
  names: string[];
  withAgent: string[];
  only?: string;
  fresh: boolean;
  jobs: number;
};

export async function reviewerCmdRun(a: ReviewerRunOpts, env: NodeJS.ProcessEnv): Promise<void> {
  const { state, source, d } = home(a.repo, env);
  const c = clone(state, source, env);
  // The clone's origin is the real repository; a session that may edit gets nowhere to push.
  assertClone(c, env);
  runSync("git", ["-C", c, "remote", "remove", "origin"], { env });
  const only = a.only ? a.only.split(",") : null;
  const ps = plants(d).filter((p) => !only || only.includes(p.id));
  if (ps.length === 0)
    throw new Error(`no plants in ${d}/plants; jig eval --help says how to make one`);
  const extra: Record<string, Agent> = {};
  for (const path of a.withAgent) {
    const n = /^name:\s*(\S+)/m.exec(readText(path))?.[1];
    if (n === undefined) throw new Error(`${path} has no name: line`);
    extra[n] = agentOf(path, n);
  }
  const jobs: { name: string; agent: Agent; plant: Plant }[] = [];
  a.agents.forEach((path, i) => {
    const name = variantName(path, i, a.names);
    const agent = agentOf(path, name);
    const rd = join(d, "runs", name);
    if (a.fresh && isDir(rd)) rmSync(rd, { recursive: true, force: true });
    mkdirSync(rd, { recursive: true });
    const spec = toJson({ [name]: agent, ...extra }, { ...PY_JSON, sortKeys: true });
    const old = join(rd, "agents.json");
    if (existsSync(old) && readText(old) !== spec)
      throw new Error(
        `${name}: its agents changed since its runs were made; pass --fresh or another --name`,
      );
    writeFileSync(old, spec);
    for (const plant of ps) jobs.push({ name, agent, plant });
  });
  for (const j of jobs) mkdirSync(join(d, "wt", j.name), { recursive: true });
  await pool(jobs, a.jobs, (j) => reviewerRunOne(d, c, j.name, j.agent, j.plant, env));
  say(`ran ${jobs.length} sessions; next: jig eval reviewer score --repo ${a.repo}`);
}

/** A reviewer run: its final report, its own tool calls (not its subagents'), its result, its peak context. */
export function reviewerLoad(path: string): {
  text: string;
  tools: ToolUse[];
  result: Result;
  peak: number;
} {
  let text = "";
  const tools: ToolUse[] = [];
  let result: Result = {};
  let peak = 0;
  for (const e of events(path)) {
    if (e.type === "assistant" && !e.parent_tool_use_id) {
      const u = e.message?.usage || {};
      const keys = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"];
      peak = Math.max(peak, sum(keys.map((k) => u[k] ?? 0)));
      tools.push(...toolUses(e));
    }
    // A background task ending after the report starts another turn, with a result of its own.
    if (e.type === "result") {
      result = e;
      if (/^## (Fixed|Findings|Checked)/m.test(e.result || "") || !text) text = e.result || text;
    }
  }
  return { text, tools, result, peak };
}

export type Entry = { list: string; text: string; file: string; line: number; lens: string };

/** The numbered entries under `## Fixed` and `## Findings`, each with the pointer it opens with. */
export function entries(text: string): Entry[] {
  const out: Entry[] = [];
  for (const list of ["Fixed", "Findings"]) {
    const body = section(text, list);
    const starts = [...[...body.matchAll(/^\d+\.\s/gm)].map((m) => m.index), body.length];
    for (const [k, a] of starts.slice(0, -1).entries()) {
      const chunk = strip(body.slice(a, starts[k + 1]));
      const m = ENTRY.exec(chunk);
      out.push({
        list,
        text: chunk,
        file: m ? m[1]! : "",
        line: m ? Number(m[2]) : 0,
        lens: m ? m[3]! : "",
      });
    }
  }
  return out;
}

/** True when the entry points within REVIEW_TOL lines of the plant or a line it breaks. */
export function near(e: Entry, plant: Plant): boolean {
  const f = plant.fault;
  const spots = [{ file: f.file, line: f.line }, ...(f.also ?? [])];
  return spots.some((s) => e.file.endsWith(s.file) && Math.abs(e.line - s.line) <= REVIEW_TOL);
}

/** Which entry names the plant, 0 for none: the cached answer, else Sonnet's, then cached. */
export async function judge(
  path: string,
  plant: Plant,
  es: Entry[],
  env: NodeJS.ProcessEnv,
): Promise<number> {
  const cache = `${path.slice(0, -6)}.judge.json`;
  if (existsSync(cache))
    return (JSON.parse(readFileSync(cache, "utf8")) as { match: number }).match;
  let match = 0;
  if (es.length > 0) {
    const listing = es.map((e, i) => `Entry ${i + 1}:\n${e.text}`).join("\n\n");
    const r = await runAsync(
      "claude",
      [
        "-p",
        judgePrompt(plant.fault.desc, listing),
        "--model",
        "sonnet",
        "--tools",
        "",
        "--output-format",
        "json",
        "--strict-mcp-config",
        "--no-session-persistence",
      ],
      { env, timeoutMs: 300_000 },
    );
    if (r.status === null) throw new Error(`the judge on ${path}: ${r.stderr}`);
    const said = (JSON.parse(r.stdout) as { result?: string }).result ?? "";
    const m = /"match"\s*:\s*(\d+)/.exec(said);
    match = m ? Number(m[1]) : 0;
  }
  writeFileSync(cache, `{"match": ${match}}`);
  return match;
}

export type PlantScore = {
  found: number;
  fixed: number;
  near: number;
  touched: number;
  other: number;
  kb: number;
  spawned: string[];
  peak: number;
  cost: number;
  turns: number;
  secs: number;
  ok: boolean;
};

export async function scoreOne(
  d: string,
  name: string,
  plant: Plant,
  env: NodeJS.ProcessEnv,
): Promise<PlantScore | null> {
  const path = join(d, "runs", name, `${plant.id}.jsonl`);
  if (!existsSync(path)) return null;
  const { text, tools, result: res, peak } = reviewerLoad(path);
  const es = entries(text);
  const m = await judge(path, plant, es, env);
  const hit = m > 0 && m <= es.length ? es[m - 1]! : null;
  const wt = join(d, "wt", name, plant.id);
  const touched =
    isDir(wt) &&
    runSync("git", ["apply", "-R", "--check", plant.patch], { cwd: wt, env }).status !== 0;
  const sent = (t: ToolUse): boolean => t.name === "Agent" || t.name === "Task";
  const spawned = tools.filter(sent).map((t) => {
    const s = t.input?.subagent_type;
    return s === undefined ? "?" : String(s);
  });
  const kb = tools.filter(
    (t) => !sent(t) && /kb\.mts|docs\/knowledge/.test(JSON.stringify(t.input ?? null)),
  ).length;
  return {
    found: hit ? 1.0 : 0.0,
    fixed: hit && hit.list === "Fixed" ? 1.0 : 0.0,
    near: es.some((e) => near(e, plant)) ? 1.0 : 0.0,
    touched: touched ? 1.0 : 0.0,
    other: es.length - (hit ? 1 : 0),
    kb,
    spawned,
    peak,
    cost: res.total_cost_usd || 0,
    turns: res.num_turns || 0,
    secs: secsOf(path),
    ok: res.subtype === "success" && (es.length > 0 || text.includes("## Checked")),
  };
}

export async function reviewerCmdScore(a: ScoreOpts, env: NodeJS.ProcessEnv): Promise<string[]> {
  const { d } = home(a.repo, env);
  const out: string[] = [];
  const ps = plants(d);
  const variants = variantsIn(join(d, "runs"));
  const rows = new Map<string, Map<string, PlantScore>>();
  const notes: string[] = [];
  out.push(
    `${"".padEnd(20)} ${"n".padStart(2)} ${"found".padStart(5)} ${"fixed".padStart(5)} ${"near".padStart(5)} ${"other".padStart(5)} ${"kb".padStart(4)} ${"agents".padStart(6)} ` +
      `${"peak k".padStart(6)} ${"turns".padStart(5)} ${"mins".padStart(5)} ${"$/run".padStart(6)}`,
  );
  for (const v of variants) {
    const row = new Map<string, PlantScore>();
    rows.set(v, row);
    for (const p of ps) {
      const s = await scoreOne(d, v, p, env);
      if (s === null) continue;
      if (!s.ok) notes.push(`${v} ${p.id}: no report`);
      row.set(p.id, s);
    }
    const r = [...row.values()];
    if (r.length === 0) continue;
    const m = (
      k: "found" | "fixed" | "near" | "other" | "kb" | "peak" | "turns" | "cost",
    ): number => sum(r.map((x) => x[k])) / r.length;
    const agents = sum(r.map((x) => x.spawned.length)) / r.length;
    out.push(
      `${v.padEnd(20)} ${String(r.length).padStart(2)} ${num(m("found"), 5, 2)} ${num(m("fixed"), 5, 2)} ${num(m("near"), 5, 2)} ${num(m("other"), 5, 1)} ` +
        `${num(m("kb"), 4, 1)} ${num(agents, 6, 1)} ${num(m("peak") / 1000, 6, 0)} ` +
        `${num(m("turns"), 5, 0)} ${num(median(r.map((x) => x.secs)) / 60, 5, 1)} ${num(m("cost"), 6, 2)}`,
    );
  }
  out.push("\nper plant, found (F = fixed itself, f = reported, . = missed), agents sent:");
  for (const p of ps) {
    const cells = variants.map((v) => {
      const s = rows.get(v)?.get(p.id);
      const mark = s === undefined ? "-" : s.fixed ? "F" : s.found ? "f" : ".";
      const sent = s && s.spawned.length > 0 ? [...new Set(s.spawned)].sort().join(",") : "";
      return `${v} ${mark}${sent ? ` ${sent}` : ""}`;
    });
    out.push(`  ${p.id.padEnd(14)} ${p.kind.padEnd(9)} ${cells.join("   ")}`);
  }
  if (a.baseline && rows.has(a.baseline))
    out.push(...paired(rows, a.baseline, ["found", "other", "cost"]));
  if (notes.length > 0) out.push("\nnot a success:", ...notes.map((n) => `  ${n}`));
  return out;
}

export function reviewerCmdClean(a: { repo: string }, env: NodeJS.ProcessEnv): void {
  const { state, d } = home(a.repo, env);
  const c = join(state, "clone");
  if (isDir(join(d, "wt"))) {
    rmSync(join(d, "wt"), { recursive: true, force: true });
    if (isClone(c, env)) runSync("git", ["-C", c, "worktree", "prune"], { env });
  }
  say(`checkouts removed; plants and runs kept in ${d}`);
}

// ── the command line ─────────────────────────────────────────

type Opts = Record<string, ArgValue>;

/** A whole-number flag, or its default; anything Python's `int()` refuses is a usage error. */
function whole(opts: Opts, key: string, fallback: number): number {
  const v = text(opts, key);
  if (v === undefined) return fallback;
  const n = int(v);
  if (n === null) throw new UsageError(`--${key} takes a whole number, not "${v}"`);
  return n;
}

/** `--repo` made absolute, `~` expanded as Python's expanduser does for the account's own. */
function repoOf(opts: Opts, usage: string, env: NodeJS.ProcessEnv): string {
  const given = text(opts, "repo");
  if (given === undefined) throw new UsageError(`--repo is required: ${usage}`);
  const home = env.HOME || homedir();
  const expanded =
    given === "~" ? home : given.startsWith("~/") ? join(home, given.slice(2)) : given;
  return resolve(expanded);
}

const USAGE: Record<string, Record<string, string>> = {
  explorer: {
    cases:
      "jig eval explorer cases --repo DIR [--count 24] [--scan 150] [--max-files 12] [--types …] [--skip-scopes …] [--exclude REGEX] [--drop REGEX]",
    run: "jig eval explorer run --repo DIR <agent.md>… [--name N]… [--premise] [--drift N] [--fresh] [--jobs 6]",
    score: "jig eval explorer score --repo DIR [--baseline V]",
    clean: "jig eval explorer clean --repo DIR",
  },
  reviewer: {
    run: "jig eval reviewer run --repo DIR <agent.md>… [--name N]… [--with-agent FILE]… [--only IDS] [--fresh] [--jobs 6]",
    score: "jig eval reviewer score --repo DIR [--baseline V]",
    clean: "jig eval reviewer clean --repo DIR",
  },
};

const ALLOW: Record<string, string[]> = {
  "explorer cases": [
    "repo",
    "count",
    "scan",
    "max-files",
    "types",
    "skip-scopes",
    "exclude",
    "drop",
  ],
  "explorer run": ["repo", "name", "premise", "drift", "fresh", "jobs"],
  "reviewer run": ["repo", "name", "with-agent", "only", "fresh", "jobs"],
  "explorer score": ["repo", "baseline"],
  "reviewer score": ["repo", "baseline"],
  "explorer clean": ["repo"],
  "reviewer clean": ["repo"],
};

export async function run(argv: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const { pos, opts } = parseArgs(argv, spec);
  const [kind, action, ...files] = pos;
  if (kind === undefined || !(kind in USAGE))
    throw new UsageError(
      `${kind === undefined ? "no agent kind" : `unknown agent kind "${kind}"`}; jig eval explorer|reviewer <action> --repo DIR, and jig eval --help for the steps`,
    );
  const actions = USAGE[kind]!;
  if (action === undefined || !(action in actions))
    throw new UsageError(
      `${action === undefined ? "no action" : `unknown action "${action}"`}; ${kind} takes ${Object.keys(actions).join(", ")}`,
    );
  const usage = actions[action]!;
  allow(opts, ALLOW[`${kind} ${action}`]!, usage);
  if (action === "run" ? files.length === 0 : files.length > 0)
    throw new UsageError(
      action === "run"
        ? `run takes one agent file or more: ${usage}`
        : `takes no positional: ${usage}`,
    );
  const repo = repoOf(opts, usage, env);
  const jobs = whole(opts, "jobs", 6);
  if (jobs < 1) throw new UsageError(`--jobs is at least 1, not ${jobs}`);
  const baseline = text(opts, "baseline");
  switch (`${kind} ${action}`) {
    case "explorer cases":
      cmdCases(
        {
          repo,
          count: whole(opts, "count", 24),
          scan: whole(opts, "scan", 150),
          maxFiles: whole(opts, "max-files", 12),
          types: text(opts, "types") ?? "feat,fix,refactor,perf",
          skipScopes: text(opts, "skip-scopes") ?? "",
          exclude: text(opts, "exclude") ?? EXCLUDE,
          drop: text(opts, "drop") ?? "",
        },
        env,
      );
      break;
    case "explorer run":
      await cmdRun(
        {
          repo,
          agents: files,
          names: list(opts, "name"),
          premise: opts.premise === true,
          drift: whole(opts, "drift", 0),
          fresh: opts.fresh === true,
          jobs,
        },
        env,
      );
      break;
    case "explorer score":
      for (const line of cmdScore({ repo, baseline }, env)) console.log(line);
      break;
    case "explorer clean":
      cmdClean({ repo }, env);
      break;
    case "reviewer run":
      await reviewerCmdRun(
        {
          repo,
          agents: files,
          names: list(opts, "name"),
          withAgent: list(opts, "with-agent"),
          only: text(opts, "only"),
          fresh: opts.fresh === true,
          jobs,
        },
        env,
      );
      break;
    case "reviewer score":
      for (const line of await reviewerCmdScore({ repo, baseline }, env)) console.log(line);
      break;
    case "reviewer clean":
      reviewerCmdClean({ repo }, env);
      break;
  }
  return 0;
}
