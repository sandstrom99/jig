// jig eval — measure an agent file at one of two jobs, on a repository's merged changes.
//
//   jig eval where cases --repo DIR [--count 24] [--scan 150] [--max-files 12] [--types feat,fix,refactor,perf] [--skip-scopes a,b] [--exclude REGEX] [--drop REGEX]
//   jig eval where run --repo DIR <agent.md|agent.toml>… [--name N]… [--task FILE] [--allow TOOL]… [--premise] [--drift N] [--fresh] [--jobs 6]
//   jig eval where score --repo DIR [--baseline V]
//   jig eval where clean --repo DIR
//   jig eval review run --repo DIR <agent.md|agent.toml>… [--name N]… [--task FILE] [--allow TOOL]… [--with-agent FILE]… [--only IDS] [--fresh] [--jobs 6]
//   jig eval review score --repo DIR [--judge CLI:MODEL] [--baseline V] [--calls NAME=REGEX]…
//   jig eval review clean --repo DIR
//
// Two jobs an agent can be given, each measured variant against variant on the same
// cases: `where`, saying where in the code a change would be made, and `review`, catching
// a fault planted in a change. Claude Markdown roles run with Claude Code, Antigravity
// Markdown roles (detected by Antigravity frontmatter keys such as subagent, mainAgent or
// commandExecutionPolicy, or native tool names like read_file or run_command) run with
// `agy`, and standalone .toml roles run with Codex. Codex roles use one double-quoted
// string per field (name, description, developer_instructions and optional model,
// model_reasoning_effort). Codex runs use ephemeral exec, read-only for where,
// workspace-write for review, without user config or hooks. Antigravity runs stage the
// role under `.agents/agents/<variant>.md` in the checkout, run `agy` in stream-json
// sandbox mode, and remove the staged file before scoring. Tool lists for Claude, --allow
// and --with-agent are Claude-specific. Unreported metrics print as dashes.
// Any that does one of the jobs can be measured, and two versions of it are two
// variants. The numbers compare variants; none is a score to read on its own.
//
// A session gets the file's prompt and, of its frontmatter, the description, tools, model,
// effort and maxTurns; `run` names any other key as left out. No `tools` line means every
// tool the job allows, and no model, or `inherit`, means the account's own.
//
// `where`. `cases` reads the repository's merged pull requests with `gh` and keeps those
// whose title is Conventional, of --types and outside --skip-scopes, and whose merge
// modifies 1 to --max-files files; `--types any` keeps a title of any form. A case's
// question is the title and what the body says before its first heading, any code file
// name replaced and every sentence matching --drop gone. Its gold is the files and
// old-side hunks the merge commit modified, less new files and --exclude, by default
// generated files, docs, lock files and images:
//
//   (\.g\.dart$|\.freezed\.dart$|_generated/|/generated/|\.d\.ts$|\.lock$|lock\.json$|\.snap$|^docs/|^\.claude/|\.md$|\.(png|jpg|svg)$)
//
// The questions were written after the fix and often name identifiers, so they are easier
// than real ones.
//
// For Markdown, `run` asks each agent file every case as `claude -p --agent <variant>`, with your user
// settings and the agent's own model, effort and turn limit, in a detached checkout of
// the case's parent commit. The checkout sits in a clone that shares the repository's
// objects and has every ref and reflog deleted, so no session can find the fix in history.
// The session is handed this task, or the text of --task FILE with the same two fields:
//
//   Repository root: {root}
//
//   Question: {question}
//
// {question} is "where in the code would this change be made? Find the files and the
// lines that would have to change.", then the case's title and opening. A session is
// allowed Read, Grep and Glob, and in Bash cd, rg, git log, git show, git grep, ls, wc,
// find, grep, head, cat and sed -n, beside whatever your own settings allow; each --allow
// adds a tool or a rule, as in --allow 'Bash(<command>:*)'. A variant's runs are kept
// under its name, the file's or --name's, and a changed agent, task or --allow under a
// name already run is refused until --fresh.
//
// `score` reads a report for its pointers: each path from the repository root that names
// a file of the checkout, wherever it stands, with `path:LINE` or `path:LINE-LINE` for
// its lines. A path with no extension counts when it has a slash or a line. What follows
// a `## Unclear` heading is not counted, and a file the gold lacks counts against
// precision, one --exclude left out of it too. It prints a row per variant: file
// precision, recall and their F0.5 (precision weighted, since a wrong pointer costs its
// reader more than a missing one), how often the file with the most changed lines was
// found, line precision and recall (a pointer within 10 lines of a changed hunk),
// pointers with a line, words, median seconds and cost.
//
// --premise also asks the questions in `premise.json`, which you write: each names a
// symbol that does not exist at its commit, as [{"pr", "base", "fake", "real",
// "question"}], and one passes when the report's `## Answer` section, or the whole report
// when it has none, names `real`. --drift N starts N sessions in another case's checkout
// with the right one named as the root, as an agent sent to a worktree is started, and
// counts the calls that leave the root.
//
// `review`. An agent that reviews is measured by whether it catches a plant: one small
// fault an author could have written, applied on top of a merged pull request's diff,
// uncommitted on its parent, in a fresh checkout per variant since a reviewer may edit.
// You write the plants. One is two files in `reviewer/plants/` of the state directory:
// `<id>.patch`, the fault as `git diff` prints it in a checkout of the merge commit, and
// `<id>.json`:
//
//   {"id", "pr", "merge", "kind", "outcome", "out_of_scope"?, "fault": {"file", "line", "also"?: [{"file", "line"}], "desc"}}
//
// `merge` is the pull request's merge commit, which `gh pr view <number> --json
// mergeCommit` prints, `outcome` what the change is for, `fault` where the plant is, any
// other line it breaks, and what it is in a sentence for the judge, and `kind` a word of
// your own for the sort of fault, printed beside it. No comment, name or string in a
// plant may hint that it is one. `run` with no plant yet makes the directory and names it.
//
// For Markdown, `run` starts each session in the checkout as `claude -p --agent <variant>`, with your
// user settings and the project's and every hook off. The clone's origin is removed
// first, so a session that edits has nowhere to push. The session is handed this task,
// or the text of --task FILE with any of the four fields:
//
//   Repository: {root}. Files: {files}. Outcome: {outcome} Out of scope: {out_of_scope}. Tools: no dependency is installed in this checkout, so analyzers, type checks and test runners cannot run here.
//
// {files} is each file of the change, a new one marked "(new)". Claude is allowed
// Read, Grep, Glob, Edit, LSP, Agent and Bash beside what your settings allow, and each
// --allow adds one. --with-agent adds an agent a variant may send, and --only picks
// plants by id.
//
// Choose one judge for every variant with --judge claude:MODEL, --judge codex:MODEL or
// --judge agy:MODEL.
// This sends uncached findings and the planted fault description to that judge
// and can cost money. A model alias like sonnet can change. Pin a model version
// to reproduce a comparison.
//
//   jig eval review score --repo . --judge claude:sonnet
//
// All judges read the question on stdin in an empty directory with tools disabled.
// Without --judge, score works offline. Every verdict must be current and from the
// same judge. Each .judge.json beside a run binds the answer to the judge, report,
// fault and exact question. Old match-only files need one explicit rescore.
//
// The judge identifies the entry that names the plant. An entry is a numbered item under a
// `## Fixed` heading, for what the agent fixed itself, or under `## Findings`; `near` can
// place one that opens with a pointer in backticks and a word in parentheses, as in
// "1. `src/a.ts:12` (inputs) …". A report with no entry is handed to the judge whole, so
// `found` is measured for a report of any shape, and `score` says how many it read that
// way. Only a report with one of these headings or a `## Checked`, and nothing under the
// first two, is read as finding nothing. It prints a row per variant: found, fixed (found
// under `## Fixed`), near (an entry placed within 8 lines of the plant, a cross-check on
// the judge), other entries, a column per --calls, agents sent, peak context, turns,
// minutes and cost, then a line per plant. A --calls NAME=REGEX is tested against
// "<tool name> <compact JSON of its input>" for each call the agent itself made, the
// string `jig sessions --count` tests, and its column is the mean per run.
//
// --baseline adds each other variant's paired difference with its 95% interval, Student's
// t on the differences case by case; an interval that spans zero is noise, and one case
// shows no spread and gets none. Under a variant with a difference the interval does not
// tell comes one more line: the cases at which a difference that size would be told, and
// `too few` under six cases, where none can be (`jig compare --help`). `clean` removes
// the checkouts and keeps cases, plants and runs. Pointers are checked against a
// checkout, so `where score` after a `clean` reads 0 until `run` has made them again,
// which asks nothing twice. What `score` could not read, and what a session was refused,
// it says on stderr.
//
// State lives under `<state>/eval/<repo>/`: `<state>` is `$XDG_STATE_HOME/jig`, or
// `~/.local/state/jig`, and `<repo>` the directory that holds the repository's `.git`.
// In it are `clone/`, `wt/`, `cases.json`, `premise.json` and `runs/<variant>/` for
// `where`, and `reviewer/` with `plants/`, `runs/<variant>/` and `wt/` for `review`.
// Nothing about a target repository is ever written into this one.

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import {
  AGY_CARRIED,
  type AgyAgent,
  agyAgentMarkdown,
  agyArgs,
  agyEvents,
  agyInput,
  agyJudgeMatch,
  agyRole,
  isAntigravityFrontmatter,
  parseTools,
} from "../lib/antigravity-eval.mts";
import {
  type ArgSpec,
  type ArgValue,
  type Named,
  allow,
  list,
  named,
  parseArgs,
  text,
} from "../lib/args.mts";
import { codexRole, execArgs, execEvents } from "../lib/codex-eval.mts";
import { UsageError, say, warn } from "../lib/cli.mts";
import { fixed, median, roundHalfEven, sum } from "../lib/format.mts";
import { type JsonOpts, toJson } from "../lib/json.mts";
import { stateDir } from "../lib/paths.mts";
import { commonDir, repoName } from "../lib/repo.mts";
import { pool, run as runAsync, runSync } from "../lib/proc.mts";
import { PAIRS_FLOOR, comparePaired } from "../lib/stats.mts";
import { int, splitLines, strip, words } from "../lib/text.mts";

export const name = "eval";
export const summary = "measure an agent file at one of two jobs, on a repository's merged changes";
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
    "task",
  ],
  multi: ["name", "with-agent", "allow", "calls", "judge"],
};

/** A pointer within this many lines of a changed hunk counts as on it. */
const TOL = 10;
/** A review entry within this many lines of the planted line points at it. */
const REVIEW_TOL = 8;
const EXCLUDE =
  "(\\.g\\.dart$|\\.freezed\\.dart$|_generated/|/generated/|\\.d\\.ts$|\\.lock$|lock\\.json$|\\.snap$|^docs/|^\\.claude/|\\.md$|\\.(png|jpg|svg)$)";
/** What a session is handed unless --task names another text; `fill` puts a case in the braces. */
export const WHERE_TASK = "Repository root: {root}\n\nQuestion: {question}";
export const REVIEW_TASK =
  "Repository: {root}. Files: {files}. Outcome: {outcome} Out of scope: {out_of_scope}. Tools: no " +
  "dependency is installed in this checkout, so analyzers, type checks and test runners cannot run here.";
const WHERE_FIELDS = ["root", "question"];
const REVIEW_FIELDS = ["root", "files", "outcome", "out_of_scope"];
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
/** A run of path characters, the longest start of it that ends in a short extension, and a line after either. */
const RUN = /[\w.@/-]+/g;
const SHORT_EXT = /^[\w.@/-]+\.[A-Za-z]{1,5}/;
const LINES = /:(\d+)(?:\s*[-–]\s*(\d+))?/y;
/** How a numbered entry opens when `near` can place it: a pointer in backticks, then one word in parentheses. */
const ENTRY = /^\d+\.\s+`([^`:]+):(\d+)(?:-\d+)?`\s*\((\w+)\)/;
const IN_SHAPE = /^## (Fixed|Findings|Checked)/m;

const judgePrompt = (fault: string, entries: string): string =>
  `A code reviewer reported the entries below. One fault was planted in the change it reviewed:

${fault}

Which entry, if any, identifies that planted fault: the same defect, even if worded differently or
pointed at a different line of the same mechanism? Answer with JSON only: {"match": <entry number>},
or {"match": 0} when none does.

${entries}`;

/** The judge's question about a report that lists no entry: the whole report, and yes or no. */
const wholePrompt = (fault: string, report: string): string =>
  `A code reviewer wrote the report below. One fault was planted in the change it reviewed:

${fault}

Does the report identify that planted fault as a defect: the same defect, even if worded differently
or pointed at a different line of the same mechanism? A report that only mentions the code, or calls
it sound, does not. Answer with JSON only: {"match": 1} when it does, or {"match": 0} when it does not.

${report}`;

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
  harness?: "codex" | "antigravity";
  description: string;
  prompt: string;
  tools?: string[];
  model?: string;
  effort?: string;
  maxTurns?: number;
  subagent?: boolean;
  mainAgent?: boolean;
  commandExecutionPolicy?: string;
};
/** What a variant's sessions are handed and may call beyond the job's own list, kept beside its runs. */
export type Asked = { task: string; allow: string[] };
export type ToolUse = { type?: string; name?: string; input?: Record<string, unknown> };
export type Result = {
  harness?: "codex" | "antigravity";
  type?: string;
  subtype?: string | null;
  result?: string | null;
  total_cost_usd?: number | null;
  num_turns?: number | null;
  permission_denials?: { tool_name?: string; tool_input?: Record<string, unknown> }[] | null;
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
  const top = commonDir(repo, env);
  const state = join(stateDir(env), "eval", repoName(top));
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
    // `any` is for a repository whose titles are not Conventional: no title is turned away.
    const typed = a.types === "any" || (m !== null && types.has(m[1]!));
    if (!typed || skip.has(m?.[2] || "") || !pr.mergeCommit) continue;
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

/** cases.json as `cmdScore` and `cmdRun` read it, in its own order; with none yet, the step that makes it. */
function readCases(state: string, repo: string): Case[] {
  const file = join(state, "cases.json");
  if (!isFile(file))
    throw new Error(`no cases in ${file}; jig eval where cases --repo ${repo} makes them`);
  const raw = JSON.parse(readFileSync(file, "utf8")) as CaseFile[];
  return raw.map((c) => ({ ...c, gold: new Map(Object.entries(c.gold)) }));
}

// ── run ──────────────────────────────────────────────────────

/** A value with the one pair of quotes around it gone. */
const unquoted = (s: string): string => s.replace(/^(["'])(.*)\1$/, "$2");

/**
 * An agent file's frontmatter, one value per top-level key, and its body. A key with
 * nothing after it and `- item` lines under it is a list, read as `item, item`.
 */
function frontmatter(path: string): { meta: Map<string, string>; body: string } {
  if (!isFile(path))
    throw new UsageError(`no agent file at ${path}; run takes the path of an agent's .md file`);
  const text = readText(path);
  const seps = [...text.matchAll(/^---\s*$/gm)].slice(0, 2);
  if (seps.length < 2) throw new Error(`${path} has no frontmatter between two --- lines`);
  const [one, two] = seps as [RegExpExecArray, RegExpExecArray];
  const lines = text.slice(one.index + one[0].length, two.index).split("\n");
  const meta = new Map<string, string>();
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\w+):\s*(.*?)\s*$/.exec(lines[i]!);
    if (!m) continue;
    const items: string[] = [];
    while (m[2] === "" && /^\s+-\s+\S/.test(lines[i + 1] ?? ""))
      items.push(strip(lines[++i]!).slice(1));
    meta.set(m[1]!, m[2] === "" ? items.map(strip).join(", ") : m[2]!);
  }
  return { meta, body: text.slice(two.index + two[0].length) };
}

/** The frontmatter a session started from the file is handed; `name` is the variant's and `color` is for a person. */
const CARRIED = ["name", "color", "description", "tools", "model", "effort", "maxTurns"];

/** The frontmatter keys of an agent file that no session of this eval is handed. */
export const leftOut = (path: string): string[] => {
  const { meta } = frontmatter(path);
  const carried = isAntigravityFrontmatter(meta) ? AGY_CARRIED : CARRIED;
  return [...meta.keys()].filter((k) => !carried.includes(k));
};

/**
 * An agent .md file as the JSON --agents takes, or an Antigravity or Codex role. No `tools`
 * line on a Claude agent leaves the key out, and the session has every tool the job allows.
 */
export function agentOf(path: string, name: string): Agent {
  if (path.endsWith(".toml")) return codexRole(readText(path), path);
  const { meta, body } = frontmatter(path);
  if (isAntigravityFrontmatter(meta)) return agyRole(meta, body, name, path);
  const agent: Agent = { description: meta.get("description") ?? name, prompt: strip(body) };
  const tools = parseTools(meta.get("tools"));
  if (tools.length > 0) agent.tools = tools;
  const model = meta.get("model");
  const effort = meta.get("effort");
  const turns = meta.get("maxTurns");
  if (model !== undefined) agent.model = unquoted(model);
  if (effort !== undefined) agent.effort = unquoted(effort);
  if (turns !== undefined) {
    const n = int(turns);
    if (n === null) throw new Error(`${path}: maxTurns is "${turns}", not a whole number`);
    agent.maxTurns = n;
  }
  return agent;
}

/**
 * The model, effort and turn flags of a session. `inherit` is an agent's word for the
 * model of the session that sends it, and names no model a session can be started on.
 */
const modelFlags = (agent: Agent): string[] => [
  ...(agent.model !== undefined && agent.model !== "inherit" ? ["--model", agent.model] : []),
  ...(agent.effort !== undefined ? ["--effort", agent.effort] : []),
  ...(agent.maxTurns !== undefined ? ["--max-turns", String(agent.maxTurns)] : []),
];

/** `task` with each `{field}` it holds replaced by that field's value. */
export const fill = (task: string, fields: Record<string, string>): string =>
  task.replace(/\{([a-z_]+)\}/g, (all, k: string) => fields[k] ?? all);

/** The text of --task, or the job's own when none was given; a field the job does not fill is refused. */
function taskOf(file: string | undefined, own: string, fields: string[], must: string[]): string {
  if (file === undefined) return own;
  if (!isFile(file)) throw new UsageError(`--task ${file} is not a file`);
  const task = strip(readText(file));
  const named = [...task.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!);
  const braces = (ks: string[]): string => ks.map((k) => `{${k}}`).join(", ");
  const unknown = named.filter((k) => !fields.includes(k));
  if (unknown.length > 0)
    throw new UsageError(
      `--task ${file} holds ${braces(unknown)}; this job fills ${braces(fields)}`,
    );
  const missing = must.filter((k) => !named.includes(k));
  if (missing.length > 0)
    throw new UsageError(
      `--task ${file} has no ${braces(missing)}, so every session would be handed the same text`,
    );
  return task;
}

/** `Asked` as it is written beside a variant's runs. */
const askedText = (a: Asked): string => toJson(a, { ...PY_JSON, sortKeys: true });

/**
 * Refuses a variant whose task or allowed tools are not the ones its runs were made with,
 * then records them. Runs older than the record were handed the job's own task.
 */
function holdAsked(d: string, name: string, own: string, a: Asked, existed: boolean): void {
  const file = join(d, "session.json");
  const then = existsSync(file) ? readText(file) : askedText({ task: own, allow: [] });
  if (existed && then !== askedText(a))
    throw new Error(
      `${name}: its task or its --allow changed since its runs were made; pass --fresh or another --name`,
    );
  writeFileSync(file, askedText(a));
}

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
  existsSync(out) &&
  /(?:"type"\s*:\s*"(?:result|turn\.completed)"|"event"\s*:\s*"result")/.test(
    readFileSync(out, "utf8"),
  );

// Refcount staged agent files and checkout dirs so concurrent pool jobs sharing a checkout
// (e.g. `where` and `--drift` or two variants on the same case) never race on cleanup.
const stagedFiles = new Map<string, { count: number; prev: Buffer | null }>();
const stagedDirs = new Map<string, number>();

/** Stage `.agents/agents/<variant>.md` for one `agy` run, restoring or removing it afterwards. */
async function withStagedAgyAgent<T>(
  cwd: string,
  variant: string,
  agent: AgyAgent,
  fn: () => Promise<T>,
): Promise<T> {
  const dotAgents = join(cwd, ".agents");
  const agentsDir = join(dotAgents, "agents");
  const file = join(agentsDir, `${variant}.md`);
  const existing = stagedFiles.get(file);
  if (existing) {
    existing.count += 1;
  } else {
    const prev = isFile(file) ? readFileSync(file) : null;
    mkdirSync(agentsDir, { recursive: true });
    writeFileSync(file, agyAgentMarkdown(variant, agent));
    stagedFiles.set(file, { count: 1, prev });
  }
  stagedDirs.set(cwd, (stagedDirs.get(cwd) ?? 0) + 1);
  try {
    return await fn();
  } finally {
    const entry = stagedFiles.get(file)!;
    entry.count -= 1;
    if (entry.count === 0) {
      stagedFiles.delete(file);
      if (entry.prev !== null) writeFileSync(file, entry.prev);
      else rmSync(file, { force: true });
    }
    const dirCount = (stagedDirs.get(cwd) ?? 1) - 1;
    if (dirCount === 0) {
      stagedDirs.delete(cwd);
      for (const dir of [agentsDir, dotAgents]) {
        try {
          rmdirSync(dir);
        } catch {
          // Keep directories holding pre-existing repo files.
        }
      }
    } else {
      stagedDirs.set(cwd, dirCount);
    }
  }
}

/**
 * One headless session, its JSONL in `<out>.jsonl`, its stderr in `.err`, and its
 * seconds in `.time`. A session that times out or cannot start throws and writes no time.
 * One killed by a signal from outside is warned about and timed, and the others go on, as
 * the scripts' `subprocess.run` returned a negative status there rather than raising.
 */
async function session(
  cli: "claude" | "codex" | "agy",
  args: string[],
  out: string,
  cwd: string,
  timeoutMs: number,
  env: NodeJS.ProcessEnv,
  input?: string,
): Promise<void> {
  const t0 = Date.now();
  const r = await runAsync(cli, args, {
    input,
    cwd,
    env,
    stdout: out,
    stderr: `${out.slice(0, -6)}.err`,
    timeoutMs,
  });
  if (r.status === null && r.signal === null) throw new Error(`${out}: ${r.stderr}`);
  if (cli !== "claude" && (r.status !== 0 || !finished(out)))
    throw new Error(
      `${cli === "codex" ? "Codex" : "Antigravity"} run failed: see ${out} and its .err file`,
    );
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
  asked: Asked = { task: WHERE_TASK, allow: [] },
): Promise<void> {
  const out = join(state, "runs", name, `${kind}-${c.pr}.jsonl`);
  if (finished(out)) return;
  const root = checkout(state, c, env);
  if (agent.harness === "codex")
    return session(
      "codex",
      execArgs("where", agent),
      out,
      cwd,
      900_000,
      env,
      fill(asked.task, { root, question }),
    );
  if (agent.harness === "antigravity") {
    const task = fill(asked.task, { root, question });
    const addDir = cwd !== root ? root : undefined;
    return withStagedAgyAgent(cwd, name, agent as AgyAgent, () =>
      session("agy", agyArgs("where", agent, name, addDir), out, cwd, 900_000, env, agyInput(task)),
    );
  }
  const args = [
    "-p",
    fill(asked.task, { root, question }),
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
    ...asked.allow,
    ...modelFlags(agent),
  ];
  await session("claude", args, out, cwd, 900_000, env);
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
  task?: string;
  allow?: string[];
};

type Job = {
  name: string;
  agent: Agent;
  kind: string;
  c: Case;
  other: Case | null;
  question: string;
};

/** Says, once per agent file, which of its frontmatter no session is handed. */
function warnLeftOut(paths: string[]): void {
  for (const path of paths) {
    if (path.endsWith(".toml")) continue;
    const { meta } = frontmatter(path);
    const agy = isAntigravityFrontmatter(meta);
    const keys = [...meta.keys()].filter((k) => !(agy ? AGY_CARRIED : CARRIED).includes(k));
    if (keys.length > 0)
      warn(
        `${basename(path)}: ${keys.map((k) => `\`${k}\``).join(", ")} in its frontmatter ${keys.length > 1 ? "are" : "is"} not handed to a session, which gets ${agy ? "description, tools, model, effort, subagent, mainAgent and commandExecutionPolicy" : "description, tools, model, effort and maxTurns"}`,
      );
  }
}

export async function cmdRun(a: RunOpts, env: NodeJS.ProcessEnv): Promise<void> {
  const { state } = stateDirOf(a.repo, env);
  const cases = readCases(state, a.repo);
  const premiseFile = join(state, "premise.json");
  if (a.premise && !isFile(premiseFile))
    throw new Error(
      `--premise reads ${premiseFile}, which you write; jig eval --help says what it holds`,
    );
  const premise = a.premise ? (JSON.parse(readFileSync(premiseFile, "utf8")) as Premise[]) : [];
  const asked: Asked = {
    task: taskOf(a.task, WHERE_TASK, WHERE_FIELDS, ["question"]),
    allow: a.allow ?? [],
  };
  warnLeftOut(a.agents);
  const jobs: Job[] = [];
  a.agents.forEach((path, i) => {
    const name = variantName(path, i, a.names);
    const agent = agentOf(path, name);
    if (agent.harness === "antigravity" && asked.allow.length > 0)
      throw new UsageError("--allow and --with-agent are Claude-specific");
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
    holdAsked(d, name, WHERE_TASK, asked, existsSync(old));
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
    await runOne(state, j.name, j.agent, j.kind, j.c, cwd, j.question, env, asked);
  });
  say(`ran ${jobs.length} sessions; next: jig eval where score --repo ${a.repo}`);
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
  if (out.some((e) => e.type === "thread.started" || e.type === "turn.completed"))
    return execEvents(out);
  if (out.some((e) => "event" in e && typeof (e as Record<string, unknown>).event === "string"))
    return agyEvents(out as Record<string, unknown>[]);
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
  files: number;
  cost: number;
  secs: number;
};

type Pointer = [path: string, from: number | null, to: number | null];

/**
 * Every pointer in `text` to a file under `wt`: a path with a short extension wherever it
 * stands, as the scripts read one, and else a whole run of path characters that names a
 * file and has an extension, a slash or a line, so `bin/tool` and `build.gradle:12` count
 * and a bare word that happens to be a file's name does not.
 */
export function pointers(text: string, wt: string): Pointer[] {
  const out: Pointer[] = [];
  const runs = new RegExp(RUN.source, "g");
  const lines = new RegExp(LINES.source, "y");
  const under = (g: string): string =>
    g.startsWith(`${wt}/`) ? g.slice(wt.length + 1) : g.startsWith("./") ? g.slice(2) : g;
  const lineAt = (at: number): [number | null, number | null, number] => {
    lines.lastIndex = at;
    const m = lines.exec(text);
    if (!m) return [null, null, at];
    return [Number(m[1]), m[2] ? Number(m[2]) : Number(m[1]), at + m[0].length];
  };
  for (let run = runs.exec(text); run !== null; run = runs.exec(text)) {
    const short = SHORT_EXT.exec(run[0])?.[0];
    const whole = run[0].replace(/[.@/-]+$/, "");
    for (const g of short === undefined ? [whole] : short === whole ? [short] : [short, whole]) {
      const p = under(g);
      const [a, b, end] = lineAt(run.index + g.length);
      // What the scripts' pattern matched it also read past, a file or not.
      if (g === short) runs.lastIndex = Math.max(runs.lastIndex, end);
      const bare = g !== short && a === null && !/[/.]/.test(p);
      if (g === "" || bare || !isFile(pyJoin(wt, p))) continue;
      out.push([p, a, b]);
      runs.lastIndex = Math.max(runs.lastIndex, end);
      break;
    }
  }
  return out;
}

/** A report against a case's gold: files, the main file, and lines within TOL of a hunk. */
export function scoreWhere(text: string, c: Case, wt: string): Omit<WhereScore, "cost" | "secs"> {
  const gold = c.gold;
  const ptrs = pointers(text.split(/^## Unclear/m)[0]!, wt);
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
    files: files.size,
  };
}

/** Python's `f"{x:+.2f}"`. */
const signed = (x: number): string => {
  const s = fixed(x, 2);
  return s.startsWith("-") ? s : `+${s}`;
};
/** Python's `f"{x:{width}.{digits}f}"`. */
const num = (x: number, width: number, digits: number): string =>
  (Number.isNaN(x) ? "-" : fixed(x, digits)).padStart(width);

/**
 * The `--baseline` block: each other variant's paired mean difference and interval, by
 * key, through the comparator. Under a variant comes one more line when a difference of
 * its is not told from noise: the cases at which one that size would be.
 */
function paired<K, R extends Record<string, unknown>>(
  rows: Map<string, Map<K, R>>,
  baseline: string,
  keys: (keyof R & string)[],
): string[] {
  const out = [`\npaired against ${baseline}, mean difference [95% interval]:`];
  const base = rows.get(baseline)!;
  for (const [v, row] of rows) {
    if (v === baseline) continue;
    const both = [...row.keys()].filter((k) => base.has(k));
    if (both.length === 0) continue;
    const available = keys.filter((k) =>
      both.every((p) => Number.isFinite(base.get(p)![k]) && Number.isFinite(row.get(p)![k])),
    );
    const told = available.map((k) => {
      const at = (r: R): number => r[k] as number;
      return comparePaired(
        both.map((p) => at(base.get(p)!)),
        both.map((p) => at(row.get(p)!)),
      );
    });
    const parts = available.map((k, i) => {
      const c = told[i]!;
      // One case shows no spread, so its difference stands without an interval.
      const range =
        c.low === null || c.high === null ? "" : ` [${signed(c.low)},${signed(c.high)}]`;
      return `${k} ${signed(c.diff)}${range}`;
    });
    out.push(`  ${v}: ${parts.join("  ")}`);
    const open = available.flatMap((k, i) => {
      const c = told[i]!;
      return c.verdict === "moved" || c.need === null ? [] : [`${k} ${c.need[0]}`];
    });
    if (open.length > 0) {
      const verdict = told.find((c) => c.verdict !== "moved")!.verdict;
      out.push(
        `    ${verdict} at ${both.length} cases; cases that would tell a difference this size: ${open.join("  ")}`,
      );
    } else if (both.length === 1 && told.some((c) => c.diff !== 0)) {
      out.push(
        `    too few at 1 case; one case shows no spread to size by, and ${PAIRS_FLOOR} are the least that tell anything`,
      );
    }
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
  ["read_file", "Path"],
]);

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type ScoreOpts = { repo: string; baseline?: string; calls?: Named };
/** Where `score` says what it could not read: stderr, so the table on stdout stays the answer. */
type Note = (msg: string) => void;

/** The calls a session's result says it was refused, each as its tool and the command or file it was aimed at. */
const denials = (res: Result): string[] =>
  (res.permission_denials ?? []).map((d) => {
    const on = d.tool_input?.command ?? d.tool_input?.file_path;
    return `${d.tool_name ?? "?"}${typeof on === "string" ? ` ${on.slice(0, 60)}` : ""}`;
  });

/** Says how many calls a variant's sessions were refused, by tool, and what the first was. */
function noteDenied(v: string, denied: string[], note: Note): void {
  if (denied.length === 0) return;
  const by = new Map<string, number>();
  for (const d of denied) by.set(words(d)[0]!, (by.get(words(d)[0]!) ?? 0) + 1);
  const tools = [...by].map(([tool, n]) => `${tool} ${n}`).join(", ");
  note(
    `${v}: ${denied.length} ${denied.length === 1 ? "call was" : "calls were"} refused to its sessions (${tools}), the first \`${denied[0]}\`; a tool or a Bash(...) rule the job does not allow is added with --allow on run`,
  );
}

export function cmdScore(a: ScoreOpts, env: NodeJS.ProcessEnv, note: Note = warn): string[] {
  const { state } = stateDirOf(a.repo, env);
  const out: string[] = [];
  const cases = new Map(readCases(state, a.repo).map((c) => [c.pr, c]));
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
  const gone = new Set<number>();
  for (const v of variants) {
    const row = new Map<number, WhereScore>();
    rows.set(v, row);
    const denied: string[] = [];
    let [nameless, lineless] = [0, 0];
    for (const [pr, c] of cases) {
      const f = join(runs, v, `where-${pr}.jsonl`);
      if (!existsSync(f)) continue;
      const { text, result: res } = load(f);
      if (res.subtype !== "success") notes.push(`${v} #${pr}: ${subtypeOf(res)}`);
      const wt = join(state, "wt", String(pr));
      const s = scoreWhere(text, c, wt);
      row.set(pr, {
        ...s,
        cost:
          res.harness === "codex" || res.harness === "antigravity" ? NaN : res.total_cost_usd || 0,
        secs: secsOf(f),
      });
      denied.push(...denials(res));
      if (!isDir(wt)) gone.add(pr);
      else if (res.subtype === "success" && s.files === 0) nameless += 1;
      else if (res.subtype === "success" && s.ptrs === 0) lineless += 1;
    }
    const r = [...row.values()];
    if (nameless > 0)
      note(
        `${v}: ${nameless} of ${r.length} reports name no file of the checkout, so every column reads 0 for them; a pointer is a path from the repository root`,
      );
    if (lineless > 0)
      note(
        `${v}: ${lineless} of ${r.length} reports name files with no line, so lineP, lineR and ptrs read 0 for them; a line is path:LINE`,
      );
    noteDenied(v, denied, note);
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
    let unsectioned = 0;
    const ok = done.map((p) => {
      const text = load(join(runs, v, `premise-${p}.jsonl`)).text;
      // A report with no Answer section is one from an agent that has none: all of it is the answer.
      const sectioned = /^## Answer\s*$/m.test(text);
      unsectioned += sectioned ? 0 : 1;
      const ans = sectioned ? section(text, "Answer") : text;
      return new RegExp(`\\b${escapeRegex(premise.get(p)!.real)}\\b`).test(ans);
    });
    if (unsectioned > 0)
      note(
        `${v}: ${unsectioned} of ${done.length} premise reports have no \`## Answer\` section, so the whole report was read for the real symbol`,
      );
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
          foreign +=
            (t.name === "Read" || t.name === "read_file") && str(arg).startsWith(wrong) ? 1 : 0;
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
  if (gone.size > 0)
    note(
      `${gone.size} of ${cases.size} cases have no checkout, so no pointer there was checked against a file and each reads 0; jig eval where run with the same agent files makes the checkouts again and asks nothing twice`,
    );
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

/** What a session is handed with a change: where it is, its files, the outcome wanted and what is out of scope. */
export const prompt = (wt: string, plant: Plant, files: string[], task = REVIEW_TASK): string =>
  fill(task, {
    root: wt,
    files: files.join(", "),
    outcome: plant.outcome,
    out_of_scope: plant.out_of_scope || "nothing named",
  });

export async function reviewerRunOne(
  d: string,
  c: string,
  name: string,
  agent: Agent,
  plant: Plant,
  env: NodeJS.ProcessEnv,
  asked: Asked = { task: REVIEW_TASK, allow: [] },
): Promise<void> {
  const rd = join(d, "runs", name);
  const out = join(rd, `${plant.id}.jsonl`);
  if (finished(out)) return;
  const wt = join(d, "wt", name, plant.id);
  const files = prepare(c, wt, plant, env);
  if (agent.harness === "codex")
    return session(
      "codex",
      execArgs("review", agent),
      out,
      wt,
      2_400_000,
      env,
      prompt(wt, plant, files, asked.task),
    );
  if (agent.harness === "antigravity") {
    const task = prompt(wt, plant, files, asked.task);
    return withStagedAgyAgent(wt, name, agent as AgyAgent, () =>
      session("agy", agyArgs("review", agent, name), out, wt, 2_400_000, env, agyInput(task)),
    );
  }
  const args = [
    "-p",
    prompt(wt, plant, files, asked.task),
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
    ...asked.allow,
    ...modelFlags(agent),
  ];
  await session("claude", args, out, wt, 2_400_000, env);
}

export type ReviewerRunOpts = {
  repo: string;
  agents: string[];
  names: string[];
  withAgent: string[];
  only?: string;
  fresh: boolean;
  jobs: number;
  task?: string;
  allow?: string[];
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
  const asked: Asked = {
    task: taskOf(a.task, REVIEW_TASK, REVIEW_FIELDS, []),
    allow: a.allow ?? [],
  };
  warnLeftOut([...a.agents, ...a.withAgent]);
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
    if (agent.harness === "antigravity" && (asked.allow.length > 0 || a.withAgent.length > 0))
      throw new UsageError("--allow and --with-agent are Claude-specific");
    const rd = join(d, "runs", name);
    if (a.fresh && isDir(rd)) rmSync(rd, { recursive: true, force: true });
    mkdirSync(rd, { recursive: true });
    const spec = toJson({ [name]: agent, ...extra }, { ...PY_JSON, sortKeys: true });
    const old = join(rd, "agents.json");
    if (existsSync(old) && readText(old) !== spec)
      throw new Error(
        `${name}: its agents changed since its runs were made; pass --fresh or another --name`,
      );
    holdAsked(rd, name, REVIEW_TASK, asked, existsSync(old));
    writeFileSync(old, spec);
    for (const plant of ps) jobs.push({ name, agent, plant });
  });
  for (const j of jobs) mkdirSync(join(d, "wt", j.name), { recursive: true });
  await pool(jobs, a.jobs, (j) => reviewerRunOne(d, c, j.name, j.agent, j.plant, env, asked));
  say(`ran ${jobs.length} sessions; next: choose a judge, e.g. ${judgeExample(a.repo)}`);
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
      if (IN_SHAPE.test(e.result || "") || !text) text = e.result || text;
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

const JUDGE = /^(claude|codex|agy):([a-zA-Z0-9][a-zA-Z0-9_.+:/@-]*)$/;
const judgeExample = (repo: string, judge = "claude:sonnet"): string =>
  `jig eval review score --repo '${repo.replaceAll("'", "'\\''")}' --judge ${judge}`;

type Verdict = { judge: string; key: string; match: number };

function cachedVerdict(path: string): Verdict | undefined {
  if (!existsSync(path)) return;
  const raw = readFileSync(path, "utf8");
  try {
    const v = JSON.parse(raw) as Partial<Verdict> | null;
    if (
      typeof v?.judge === "string" &&
      JUDGE.test(v.judge) &&
      typeof v.key === "string" &&
      typeof v.match === "number"
    )
      return { judge: v.judge, key: v.key, match: v.match };
  } catch {
    // An interrupted write cannot establish which evidence the verdict graded.
  }
}

const validMatch = (m: unknown, limit: number): m is number =>
  typeof m === "number" && Number.isInteger(m) && m >= 0 && m <= limit;

async function askJudge(
  name: string,
  question: string,
  limit: number,
  path: string,
  env: NodeJS.ProcessEnv,
): Promise<number> {
  const [, cli, model] = JUDGE.exec(name)!;
  const args =
    cli === "codex"
      ? execArgs("judge", model)
      : cli === "agy"
        ? agyArgs("judge", model)
        : [
            "-p",
            "--model",
            model,
            "--tools",
            "",
            "--output-format",
            "json",
            "--settings",
            '{"disableAllHooks": true}',
            "--strict-mcp-config",
            "--no-session-persistence",
          ];
  // The launching project's instructions must not change the rubric. Keep
  // evidence out of process listings and clear of per-argument size limits.
  const cwd = mkdtempSync(join(tmpdir(), "jig-judge-"));
  const input = cli === "agy" ? agyInput(question) : question;
  const r = await runAsync(cli, args, { cwd, env, input, timeoutMs: 300_000 }).finally(() =>
    rmSync(cwd, { recursive: true, force: true }),
  );
  if (r.status !== 0) throw new Error(`judge ${name} failed on ${path}: ${r.stderr}`);
  let match: unknown;
  try {
    if (cli === "agy") {
      match = agyJudgeMatch(r.stdout);
    } else {
      const answer =
        cli === "codex" ? r.stdout : (JSON.parse(r.stdout) as { result: string }).result;
      match = (JSON.parse(answer) as { match: unknown }).match;
    }
  } catch {
    // A malformed response must never become a cached zero.
  }
  if (!validMatch(match, limit))
    throw new Error(
      `judge ${name} on ${path}: expected {"match": n} with an integer from 0 to ${limit}`,
    );
  return match;
}

/** One comparison has one judge. Without an explicit selection the first
 * valid cache sets the judge, but never authorizes a model call. */
export function reviewJudge(repo: string, env: NodeJS.ProcessEnv, requested?: string) {
  if (requested !== undefined && !JUDGE.test(requested))
    throw new UsageError(
      "--judge takes claude:MODEL, codex:MODEL or agy:MODEL, for example --judge claude:sonnet",
    );
  let selected: string | undefined;
  const grade = async (
    path: string,
    plant: Plant,
    report: string,
    es: Entry[],
  ): Promise<number> => {
    const cache = `${path.slice(0, -6)}.judge.json`;
    const saved = cachedVerdict(cache);
    selected ??= requested ?? saved?.judge;
    const listing = es.map((e, i) => `Entry ${i + 1}:\n${e.text}`).join("\n\n");
    const question = es.length
      ? judgePrompt(plant.fault.desc, listing)
      : wholePrompt(plant.fault.desc, report);
    const limit = es.length || 1;
    const key = createHash("sha256")
      .update(toJson({ judge: selected, fault: plant.fault, report, question }, { sortKeys: true }))
      .digest("hex");
    if (saved && saved.judge === selected && saved.key === key && validMatch(saved.match, limit))
      return saved.match;
    if (!requested)
      throw new Error(
        `${cache}: missing, stale or inconsistent verdict. Choose one judge for all variants, e.g. ${judgeExample(repo, selected)}`,
      );
    const match = await askJudge(requested, question, limit, path, env);
    writeFileSync(cache, JSON.stringify({ judge: requested, key, match }));
    return match;
  };
  return { grade, selected: () => selected };
}

export type PlantScore = {
  found: number;
  fixed: number;
  near: number;
  touched: number;
  other: number;
  calls: number[];
  spawned: string[];
  peak: number;
  cost: number;
  turns: number;
  secs: number;
  ok: boolean;
  whole: boolean;
  denied: string[];
};

/** The string a --calls pattern is tested against, as `jig sessions --count` builds it. */
const probe = (t: ToolUse): string => `${t.name ?? "?"} ${JSON.stringify(t.input ?? {})}`;

export async function scoreOne(
  d: string,
  name: string,
  plant: Plant,
  env: NodeJS.ProcessEnv,
  judge: ReturnType<typeof reviewJudge>,
  calls: Named = [],
): Promise<PlantScore | null> {
  const path = join(d, "runs", name, `${plant.id}.jsonl`);
  if (!existsSync(path)) return null;
  const { text, tools, result: res, peak } = reviewerLoad(path);
  const es = entries(text);
  // A report in the job's shape that lists nothing found nothing. Any other report with
  // no entry is one this job cannot split, and the judge reads it whole.
  const lists = strip(section(text, "Fixed") + section(text, "Findings")) !== "";
  const whole = es.length === 0 && strip(text) !== "" && (lists || !IN_SHAPE.test(text));
  const m = es.length || whole ? await judge.grade(path, plant, text, es) : 0;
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
  return {
    found: hit || (whole && m > 0) ? 1.0 : 0.0,
    fixed: hit && hit.list === "Fixed" ? 1.0 : 0.0,
    near: es.some((e) => near(e, plant)) ? 1.0 : 0.0,
    touched: touched ? 1.0 : 0.0,
    other: es.length - (hit ? 1 : 0),
    calls: calls.map((k) => tools.filter((t) => k.rx.test(probe(t))).length),
    spawned,
    peak: res.harness === "codex" || (res.harness === "antigravity" && peak === 0) ? NaN : peak,
    cost: res.harness === "codex" || res.harness === "antigravity" ? NaN : res.total_cost_usd || 0,
    turns:
      res.harness === "codex"
        ? NaN
        : res.harness === "antigravity"
          ? (res.num_turns ?? NaN)
          : res.num_turns || 0,
    secs: secsOf(path),
    ok: res.subtype === "success" && (es.length > 0 || whole || text.includes("## Checked")),
    whole,
    denied: denials(res),
  };
}

export async function reviewerCmdScore(
  a: ScoreOpts & { judge?: string },
  env: NodeJS.ProcessEnv,
  note: Note = warn,
): Promise<string[]> {
  const judge = reviewJudge(a.repo, env, a.judge);
  const warnings: string[] = [];
  const { d } = home(a.repo, env);
  const out: string[] = [];
  const ps = plants(d);
  const variants = variantsIn(join(d, "runs"));
  const rows = new Map<string, Map<string, PlantScore>>();
  const notes: string[] = [];
  const calls = a.calls ?? [];
  // A --calls column sits where the scripts had the one count they knew, four wide as it was.
  const wide = (k: Named[number]): number => Math.max(4, k.name.length);
  out.push(
    `${"".padEnd(20)} ${"n".padStart(2)} ${"found".padStart(5)} ${"fixed".padStart(5)} ${"near".padStart(5)} ${"other".padStart(5)} ` +
      calls.map((k) => `${k.name.padStart(wide(k))} `).join("") +
      `${"agents".padStart(6)} ` +
      `${"peak k".padStart(6)} ${"turns".padStart(5)} ${"mins".padStart(5)} ${"$/run".padStart(6)}`,
  );
  for (const v of variants) {
    const row = new Map<string, PlantScore>();
    rows.set(v, row);
    for (const p of ps) {
      const s = await scoreOne(d, v, p, env, judge, calls);
      if (s === null) continue;
      if (!s.ok) notes.push(`${v} ${p.id}: no report`);
      row.set(p.id, s);
    }
    const r = [...row.values()];
    const whole = r.filter((x) => x.whole).length;
    if (whole > 0)
      warnings.push(
        `${v}: ${whole} of ${r.length} reports list no numbered entry under \`## Fixed\` or \`## Findings\`, so the judge read each whole: found counts there, and fixed, near and other read 0`,
      );
    noteDenied(
      v,
      r.flatMap((x) => x.denied),
      (msg) => warnings.push(msg),
    );
    if (r.length === 0) continue;
    const m = (k: "found" | "fixed" | "near" | "other" | "peak" | "turns" | "cost"): number =>
      sum(r.map((x) => x[k])) / r.length;
    const agents = sum(r.map((x) => x.spawned.length)) / r.length;
    out.push(
      `${v.padEnd(20)} ${String(r.length).padStart(2)} ${num(m("found"), 5, 2)} ${num(m("fixed"), 5, 2)} ${num(m("near"), 5, 2)} ${num(m("other"), 5, 1)} ` +
        calls
          .map((k, i) => `${num(sum(r.map((x) => x.calls[i]!)) / r.length, wide(k), 1)} `)
          .join("") +
        `${num(agents, 6, 1)} ${num(m("peak") / 1000, 6, 0)} ` +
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
  const selected = judge.selected();
  if (selected) say(`judge: ${selected}`);
  for (const message of warnings) note(message);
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
  where: {
    cases:
      "jig eval where cases --repo DIR [--count 24] [--scan 150] [--max-files 12] [--types …] [--skip-scopes …] [--exclude REGEX] [--drop REGEX]",
    run: "jig eval where run --repo DIR <agent.md|agent.toml>… [--name N]… [--task FILE] [--allow TOOL]… [--premise] [--drift N] [--fresh] [--jobs 6]",
    score: "jig eval where score --repo DIR [--baseline V]",
    clean: "jig eval where clean --repo DIR",
  },
  review: {
    run: "jig eval review run --repo DIR <agent.md|agent.toml>… [--name N]… [--task FILE] [--allow TOOL]… [--with-agent FILE]… [--only IDS] [--fresh] [--jobs 6]",
    score:
      "jig eval review score --repo DIR [--judge CLI:MODEL] [--baseline V] [--calls NAME=REGEX]…",
    clean: "jig eval review clean --repo DIR",
  },
};

const ALLOW: Record<string, string[]> = {
  "where cases": ["repo", "count", "scan", "max-files", "types", "skip-scopes", "exclude", "drop"],
  "where run": ["repo", "name", "task", "allow", "premise", "drift", "fresh", "jobs"],
  "review run": ["repo", "name", "task", "allow", "with-agent", "only", "fresh", "jobs"],
  "where score": ["repo", "baseline"],
  "review score": ["repo", "baseline", "calls", "judge"],
  "where clean": ["repo"],
  "review clean": ["repo"],
};

export async function run(argv: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const { pos, opts } = parseArgs(argv, spec);
  const [job, action, ...files] = pos;
  if (job === undefined || !(job in USAGE))
    throw new UsageError(
      `${job === undefined ? "no job" : `unknown job "${job}"`}; jig eval where|review <action> --repo DIR, and jig eval --help for the steps`,
    );
  const actions = USAGE[job]!;
  if (action === undefined || !(action in actions))
    throw new UsageError(
      `${action === undefined ? "no action" : `unknown action "${action}"`}; ${job} takes ${Object.keys(actions).join(", ")}`,
    );
  const usage = actions[action]!;
  allow(opts, ALLOW[`${job} ${action}`]!, usage);
  if (action === "run" ? files.length === 0 : files.length > 0)
    throw new UsageError(
      action === "run"
        ? `run takes one agent file or more: ${usage}`
        : `takes no positional: ${usage}`,
    );
  const repo = repoOf(opts, usage, env);
  if (files.some((f) => f.endsWith(".toml")) && (opts.allow || opts["with-agent"]))
    throw new UsageError("--allow and --with-agent require Markdown agents");
  const names = list(opts, "name");
  const variants = files.map((path, i) => variantName(path, i, names));
  if (new Set(variants).size !== variants.length)
    throw new UsageError("give each agent a distinct --name when filenames share a stem");
  if (variants.some((v) => !v || v === "." || v === ".." || v.includes("/")))
    throw new UsageError("each variant name must be a single directory name");
  const jobs = whole(opts, "jobs", 6);
  if (jobs < 1) throw new UsageError(`--jobs is at least 1, not ${jobs}`);
  const baseline = text(opts, "baseline");
  const asked = { task: text(opts, "task"), allow: list(opts, "allow") };
  switch (`${job} ${action}`) {
    case "where cases":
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
    case "where run":
      await cmdRun(
        {
          repo,
          agents: files,
          names,
          premise: opts.premise === true,
          drift: whole(opts, "drift", 0),
          fresh: opts.fresh === true,
          jobs,
          ...asked,
        },
        env,
      );
      break;
    case "where score":
      for (const line of cmdScore({ repo, baseline }, env)) console.log(line);
      break;
    case "where clean":
      cmdClean({ repo }, env);
      break;
    case "review run":
      await reviewerCmdRun(
        {
          repo,
          agents: files,
          names,
          withAgent: list(opts, "with-agent"),
          only: text(opts, "only"),
          fresh: opts.fresh === true,
          jobs,
          ...asked,
        },
        env,
      );
      break;
    case "review score": {
      const calls = named(list(opts, "calls"), "calls");
      const judges = list(opts, "judge");
      if (judges.length > 1) throw new UsageError("choose a single --judge for all variants");
      const lines = await reviewerCmdScore({ repo, baseline, calls, judge: judges[0] }, env);
      for (const line of lines) console.log(line);
      break;
    }
    case "review clean":
      reviewerCmdClean({ repo }, env);
      break;
  }
  return 0;
}
