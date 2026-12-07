// jig log — the run logs: one row per run, under a header the log owns.
//
//   jig log [--json]                                          every log, with its rows and period
//   jig log <name> [--since D] [--until D] [--split D] [--by COL] [--where EXPR]… [--ratio A/B]… [--show COL]… [--date COL] [--outcome COL] [--bars] [--json]
//   jig log <name> append COL=VALUE…                          one row; a column the header lacks is refused
//   jig log <name> schema [--columns a,b,c] [--json]           the columns; with --columns, declare them or add new ones at the end
//   jig log <name> import <file>                              rows from a TSV with a header, padded to this log's header
//
// A log is `<state>/log/<name>.tsv`. Its first line is the header and the header is the
// schema: every row is written as wide as it, blank where nothing was given, a tab or a
// newline inside a value becomes a space, and columns are only ever added at the end.
//
// The tally counts outcomes, sums and averages every column whose filled values are at
// least 80 percent numbers, and with --by groups the rows. A blank field is missing, never
// zero. A --where is COL=VAL, COL!=VAL, or a numeric COL>=N, COL<=N, COL>N, COL<N; every
// one must hold. The date and outcome columns are found by their values and names unless
// --date and --outcome name them. --bars prints the panels `jig draw bars` draws.
//
// --split D tallies the rows before D and the rows since apart, then says what moved
// between them: each outcome's share, each numeric column's mean and each --ratio, since
// less before, with its 95% interval, `moved`, `noise` or `too few`, and how many more
// rows since would tell a difference that size, or that it is too small to tell against
// the rows before, however many follow. Those are the comparator's three answers,
// and `jig compare --help` says how each is read. Split first at a date where nothing
// changed: what reads `moved` there is the log's own drift. Each line is read on its own
// at 1 in 20, so of twenty lines about one reads `moved` on a log where nothing changed:
// a number named before the split was read stands, and one found by looking down the
// block is measured again. Under --json the block is a third key, `moved`; --bars and
// --show print none.
//
// Every writer holds `<name>.tsv.lock`, a directory, while it reads and writes: a schema
// rewrite renames a new file over the log, and an append landing between its read and its
// rename would report a row the rename then drops. Readers take no lock.
//
// It exists because a run log an agent appended from instructions reached four header
// generations with no marker of which row was written under which. Here the header is
// the verb's, so a row can no longer be ragged. The tally is a port of the retro skill's
// runlog.py, and its tables are byte for byte what that printed, since other skills read
// them line by line. What moved is the verb's own, and comes after them.

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { type ArgSpec, type ArgValue, allow, list, parseArgs, text } from "../lib/args.mts";
import { UsageError, answer, say, warn } from "../lib/cli.mts";
import { fixed, general, mean, median, repr, roundHalfEven, sum } from "../lib/format.mts";
import { toJson } from "../lib/json.mts";
import { stateDir } from "../lib/paths.mts";
import { type Compared, compare, compareRatio, interval, more, places } from "../lib/stats.mts";
import { float } from "../lib/text.mts";

export const name = "log";
export const summary = "the run logs: list, tally, append, schema, import";
export const spec: ArgSpec = {
  bool: ["json", "bars"],
  value: ["since", "until", "split", "by", "date", "outcome", "columns"],
  list: ["where", "ratio", "show"],
};

const NAME = /^[a-z][a-z0-9-]*$/;
const COLUMN = /^[a-z][a-z0-9_]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}/;
const OUTCOME_NAMES = ["outcome", "status", "result", "verdict"];
const WHERE = /^([^!<>=]+)(!=|>=|<=|=|>|<)(.*)$/;
const NUMERIC_OPS: Record<string, (a: number, b: number) => boolean> = {
  ">=": (a, b) => a >= b,
  "<=": (a, b) => a <= b,
  ">": (a, b) => a > b,
  "<": (a, b) => a < b,
};

/** One row of a log, by column. */
export type Row = Record<string, string>;

/** Every line of a text, a CRLF read as one break, and no empty line after the last break. */
function splitLines(text: string): string[] {
  const lines = text.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** A line of whitespace alone holds no row, as runlog.py read it. */
const isBlank = (line: string): boolean => line.trim() === "";

/** The columns of a header line. */
export const parseHeader = (line: string): string[] => line.split("\t").map((h) => h.trim());

/** Refuses a list that could not be a header: a name that is not a column, or one twice. */
export function checkColumns(columns: string[]): void {
  const seen = new Set<string>();
  for (const c of columns) {
    if (!COLUMN.test(c))
      throw new UsageError(
        `"${c}" is not a column name; a column is a lowercase letter, then lowercase letters, digits or _`,
      );
    if (seen.has(c)) throw new UsageError(`column "${c}" is named twice`);
    seen.add(c);
  }
}

/** A value as one cell: the three characters that would break a row become spaces. */
const sanitize = (v: string): string => v.replace(/[\t\r\n]/g, " ");

export type Log = { header: string[]; rows: Row[]; cut: number };

/**
 * A log as the tally reads it: blank lines skipped, every cell trimmed, a short row padded
 * with blanks, and a long one cut to the header, counted in `cut`.
 */
export function readLog(text: string): Log {
  const lines = splitLines(text).filter((l) => !isBlank(l));
  if (lines.length === 0) return { header: [], rows: [], cut: 0 };
  const header = parseHeader(lines[0]);
  const n = header.length;
  let cut = 0;
  const rows = lines.slice(1).map((line) => {
    const cells = line.split("\t");
    if (cells.length > n) cut++;
    const kept = cells.slice(0, n).map((v) => v.trim());
    return Object.fromEntries(header.map((h, i) => [h, kept[i] ?? ""])) as Row;
  });
  return { header, rows, cut };
}

/** Days since the epoch of a `YYYY-MM-DD`; anything else throws, as `date.fromisoformat` does. */
function isoDay(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    // setUTCFullYear, not Date.UTC, which reads a year below 100 as 19xx.
    const at = new Date(0);
    at.setUTCFullYear(y, mo - 1, d);
    if (y >= 1 && at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d)
      return Math.round(at.getTime() / 86_400_000);
  }
  throw new Error(`Invalid isoformat string: '${s}'`);
}

/** The date column: `given` when named, else the first whose filled values all open with a date. */
export function findDate(header: string[], rows: Row[], given?: string): string | null {
  if (given) {
    if (!header.includes(given)) throw new UsageError(`no column "${given}"`);
    return given;
  }
  for (const h of header) {
    const vals = rows.map((r) => r[h]).filter((v) => v !== "");
    if (vals.length > 0 && vals.every((v) => DATE.test(v))) return h;
  }
  return null;
}

/** The outcome column: `given` when named, else the first of OUTCOME_NAMES the header has. */
export function findOutcome(header: string[], given?: string): string | null {
  if (given) {
    if (!header.includes(given)) throw new UsageError(`no column "${given}"`);
    return given;
  }
  const lower = new Map(header.map((h) => [h.toLowerCase(), h]));
  for (const n of OUTCOME_NAMES) if (lower.has(n)) return lower.get(n)!;
  return null;
}

/** The columns, the date's aside, whose filled values are at least 80 percent numbers. */
export function numericColumns(header: string[], rows: Row[], dateCol: string | null): string[] {
  return header.filter((h) => {
    if (h === dateCol) return false;
    const vals = rows.map((r) => r[h]).filter((v) => v !== "");
    return vals.length > 0 && vals.filter((v) => float(v) !== null).length >= 0.8 * vals.length;
  });
}

/** One test per --where expression; a row is kept when every one holds. */
export function parseWhere(exprs: string[], header: string[]): ((r: Row) => boolean)[] {
  return exprs.map((e) => {
    const m = WHERE.exec(e);
    if (!m || !header.includes(m[1]))
      throw new UsageError(`cannot read --where "${e}"; columns are ${header.join(", ")}`);
    const [, col, op, val] = m;
    const cmp = NUMERIC_OPS[op];
    if (cmp) {
      const n = float(val);
      if (n === null)
        throw new UsageError(`--where "${e}" compares with a number, "${val}" is not one`);
      return (r: Row) => {
        const x = float(r[col] || "x");
        return x !== null && cmp(x, n);
      };
    }
    return op === "=" ? (r: Row) => r[col] === val : (r: Row) => r[col] !== val;
  });
}

/** The filled values of `col` that are numbers. */
const numbersOf = (rows: Row[], col: string): number[] =>
  rows
    .filter((r) => r[col] !== "")
    .map((r) => float(r[col]))
    .filter((x) => x !== null);

/** Python's `Counter(values).most_common()`: by count, ties in the order first seen. */
function mostCommon(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return new Map([...counts].sort((a, b) => b[1] - a[1]));
}

/** Python's `max`, which keeps the first of equals and never replaces on a NaN. */
function pyMax(xs: number[]): number {
  let m = xs[0];
  for (const x of xs.slice(1)) if (x > m) m = x;
  return m;
}

/** The rows of `rows` whose `a` and `b` are both numbers, as the pairs a ratio sums. */
const pairsOf = (rows: Row[], a: string, b: string): [number, number][] =>
  rows
    .filter((r) => r[a] !== "" && r[b] !== "")
    .map((r) => [float(r[a]), float(r[b])])
    .filter((p): p is [number, number] => p[0] !== null && p[1] !== null);

export type Ctx = {
  date: string | null;
  outcome: string | null;
  numeric: string[];
};
export type TallyArgs = { by?: string; ratio: string[]; show: string[] };
export type Stats = {
  filled: number;
  sum: number;
  mean: number | null;
  median: number | null;
  max: number | null;
};
export type Ratio = {
  a: number;
  b: number;
  rows: number;
  percent: number | null;
};
export type Group = {
  rows: number;
  outcome: Map<string, number>;
  numeric: Map<string, { mean: number | null; median: number | null }>;
};
/** runlog.py's result, its keys kept; a Map holds what was a dict, so its order survives. */
export type Tally = {
  rows: number;
  period: [string, string] | null;
  per_week: number | null;
  outcome: Map<string, number>;
  numeric: Map<string, Stats>;
  ratios: Map<string, Ratio>;
  by: Map<string, Group>;
};

/** The days of the rows that have one, sorted. */
const daysOf = (rows: Row[], date: string | null): string[] =>
  date === null
    ? []
    : rows
        .map((r) => r[date])
        .filter((v) => v !== "")
        .map((v) => v.slice(0, 10))
        .sort();

export function tally(rows: Row[], ctx: Ctx, args: TallyArgs): Tally {
  const res: Tally = {
    rows: rows.length,
    period: null,
    per_week: null,
    outcome: new Map(),
    numeric: new Map(),
    ratios: new Map(),
    by: new Map(),
  };
  const dates = daysOf(rows, ctx.date);
  if (dates.length > 0) {
    const first = dates[0];
    const last = dates[dates.length - 1];
    const days = isoDay(last) - isoDay(first) + 1;
    res.period = [first, last];
    res.per_week = roundHalfEven(rows.length / (days / 7), 1);
  }
  const out = ctx.outcome;
  if (out !== null) res.outcome = mostCommon(rows.map((r) => r[out] || "(blank)"));
  for (const h of ctx.numeric) {
    const vals = numbersOf(rows, h);
    const some = vals.length > 0;
    res.numeric.set(h, {
      filled: vals.length,
      sum: sum(vals),
      mean: some ? mean(vals) : null,
      median: some ? median(vals) : null,
      max: some ? pyMax(vals) : null,
    });
  }
  for (const ratio of args.ratio) {
    const [a, b] = halves(ratio);
    const both = pairsOf(rows, a, b);
    const sa = sum(both.map((p) => p[0]));
    const sb = sum(both.map((p) => p[1]));
    res.ratios.set(ratio, {
      a: sa,
      b: sb,
      rows: both.length,
      percent: sb !== 0 ? roundHalfEven((100 * sa) / sb) : null,
    });
  }
  const by = args.by;
  if (by) {
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const g = r[by] || "(blank)";
      groups.set(g, [...(groups.get(g) ?? []), r]);
    }
    const ordered = [...groups].sort(
      (x, y) => y[1].length - x[1].length || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0),
    );
    for (const [g, members] of ordered) {
      const entry: Group = {
        rows: members.length,
        outcome: new Map(),
        numeric: new Map(),
      };
      if (out !== null) entry.outcome = mostCommon(members.map((r) => r[out] || "(blank)"));
      for (const h of ctx.numeric) {
        if (h === by) continue;
        const vals = numbersOf(members, h);
        const some = vals.length > 0;
        entry.numeric.set(h, {
          mean: some ? mean(vals) : null,
          median: some ? median(vals) : null,
        });
      }
      res.by.set(g, entry);
    }
  }
  return res;
}

/** `A/B` as its two sides, split at the first slash, as `str.partition` does. */
function halves(ratio: string): [string, string] {
  const at = ratio.indexOf("/");
  return at < 0 ? [ratio, ""] : [ratio.slice(0, at), ratio.slice(at + 1)];
}

const fmt = (x: number | null): string => (x === null ? "-" : fixed(x, 1));

/** The tally as text, line for line what runlog.py prints. */
export function printText(res: Tally, rows: Row[], ctx: Ctx, args: TallyArgs): string[] {
  const out: string[] = [];
  let head = `rows ${res.rows}`;
  if (res.period && res.per_week !== null)
    head += `  period ${res.period[0]}..${res.period[1]}  per week ${repr(res.per_week)}`;
  out.push(head);
  if (args.show.length > 0) {
    const date = ctx.date;
    for (const r of rows)
      out.push([...(date !== null ? [r[date]] : []), ...args.show.map((c) => r[c])].join("  "));
    return out;
  }
  if (res.outcome.size > 0) {
    out.push("");
    const w = Math.max(...[...res.outcome.keys()].map((k) => k.length));
    for (const [k, n] of res.outcome) {
      const pct = String(roundHalfEven((100 * n) / res.rows)).padStart(3);
      out.push(`${k.padEnd(w)}  ${String(n).padStart(4)}  ${pct}%`);
    }
  }
  if (res.numeric.size > 0) {
    out.push("");
    const w = Math.max(...[...res.numeric.keys()].map((h) => h.length));
    out.push(
      `${"column".padEnd(w)}  ${"filled".padStart(6)}  ${"sum".padStart(10)}  ${"mean".padStart(9)}  ${"median".padStart(9)}  ${"max".padStart(9)}`,
    );
    for (const [h, s] of res.numeric) {
      const mx = s.max === null ? "-" : fixed(s.max, Number.isInteger(s.max) ? 0 : 1);
      out.push(
        `${h.padEnd(w)}  ${String(s.filled).padStart(6)}  ${fixed(s.sum, 0).padStart(10)}  ${fmt(s.mean).padStart(9)}  ${fmt(s.median).padStart(9)}  ${mx.padStart(9)}`,
      );
    }
  }
  if (res.ratios.size > 0) {
    out.push("");
    for (const [ratio, r] of res.ratios) {
      const pct = r.percent === null ? "-" : `${r.percent}%`;
      out.push(`${ratio}  ${general(r.a)}/${general(r.b)}  ${pct}  (${r.rows} rows)`);
    }
  }
  for (const [g, e] of res.by) {
    out.push("");
    const counts = [...e.outcome].map(([k, n]) => `${k} ${n}`).join(" ");
    out.push(`${args.by}=${g}  rows ${e.rows}${counts ? `  ${counts}` : ""}`);
    for (const [h, s] of e.numeric)
      if (s.mean !== null) out.push(`  ${h}  mean ${fmt(s.mean)}  median ${fmt(s.median)}`);
  }
  return out;
}

/** The panels `jig draw bars` reads: the outcome counts, and the groups of --by. */
export function barBlocks(res: Tally, by: string | undefined, label: string | null): string[] {
  const suffix = label ? ` ${label.toUpperCase()}` : "";
  const blocks: string[] = [];
  if (res.outcome.size > 0)
    blocks.push(`OUTCOME${suffix}\n${[...res.outcome].map(([k, n]) => `${k} ${n}`).join("\n")}`);
  if (by && res.by.size > 0)
    blocks.push(
      `${by.toUpperCase()}${suffix}\n${[...res.by].map(([g, e]) => `${g} ${e.rows}`).join("\n")}`,
    );
  return blocks;
}

/**
 * What a split moved: each outcome's share of the rows, each numeric column's mean and
 * each --ratio, since the day less before it, through the comparator. Only the side since
 * can still take rows, so that is the side its count of rows still needed is for. A
 * measure one side has no number for is left out.
 */
export function moved(
  before: Row[],
  since: Row[],
  ctx: Ctx,
  args: TallyArgs,
): Map<string, Compared> {
  const res = new Map<string, Compared>();
  if (before.length === 0 || since.length === 0) return res;
  const out = ctx.outcome;
  if (out !== null) {
    const of = (r: Row): string => r[out] || "(blank)";
    for (const value of mostCommon([...before, ...since].map(of)).keys()) {
      const share = (rows: Row[]): number[] => rows.map((r) => (of(r) === value ? 1 : 0));
      res.set(`${out}=${value}`, compare(share(before), share(since), "after"));
    }
  }
  for (const h of ctx.numeric) {
    const [one, two] = [before, since].map((rows) => numbersOf(rows, h).filter(Number.isFinite));
    if (one.length > 0 && two.length > 0) res.set(h, compare(one, two, "after"));
  }
  for (const ratio of args.ratio) {
    const [a, b] = halves(ratio);
    const c = compareRatio(pairsOf(before, a, b), pairsOf(since, a, b), "after");
    if (c !== null) res.set(ratio, c);
  }
  return res;
}

/** The block a split ends with: a line per measure, its two sides, the difference and the verdict. */
export function movedText(res: Map<string, Compared>): string[] {
  if (res.size === 0) return [];
  const cells = [...res].map(([label, c]) => {
    const digits = places(c);
    const rows = more(c)?.[1];
    const told =
      c.verdict === "moved"
        ? ""
        : c.diff === 0
          ? `, the ${c.share ? "shares" : "means"} are equal`
          : rows === undefined
            ? c.n[0] === 1
              ? ", one row before shows no spread to tell by"
              : `, too small to tell against the ${c.n[0]} rows before, however many follow`
            : `, about ${rows} more rows would tell`;
    return [
      label,
      fixed(c.mean[0], digits),
      fixed(c.mean[1], digits),
      interval(c, digits),
      `${c.verdict}${told}`,
    ];
  });
  const wide = (i: number): number => Math.max(...cells.map((c) => c[i].length));
  const [w0, w1, w2, w3] = [wide(0), wide(1), wide(2), wide(3)];
  return [
    "== moved, since less before [95% interval]",
    ...cells.map(
      ([label, a, b, diff, told]) =>
        `${label.padEnd(w0)}  ${a.padStart(w1)} → ${b.padEnd(w2)}  ${diff.padEnd(w3)}  ${told}`,
    ),
  ];
}

type Opts = Record<string, ArgValue>;

const logDir = (env: NodeJS.ProcessEnv): string => join(stateDir(env), "log");

type Loaded = { text: string; header: string[]; rows: number };

const noLog = (name: string): Error =>
  new Error(`no log ${name}; declare it with jig log ${name} schema --columns …`);

/** The log `name` as written: its text, its header and its row count. */
function load(name: string, file: string): Loaded {
  if (!existsSync(file)) throw noLog(name);
  const content = readFileSync(file, "utf8");
  const lines = splitLines(content).filter((l) => !isBlank(l));
  return {
    text: content,
    header: lines.length > 0 ? parseHeader(lines[0]) : [],
    rows: Math.max(0, lines.length - 1),
  };
}

/** What goes before an append, so a file a person saved without a last newline stays whole. */
const lead = (content: string): string => (content === "" || content.endsWith("\n") ? "" : "\n");

/** How long a writer waits for another's lock before it gives up, in ms. */
export const LOCK_WAIT = 2000;
const LOCK_STEP = 20;

/** Blocks this thread for `ms`; a writer is synchronous from its read to its write. */
const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * Runs `fn` holding `<file>.lock`. mkdir is the lock because it is atomic on every
 * filesystem: of two writers, exactly one creates the directory.
 */
export function withLock<T>(file: string, name: string, fn: () => T, wait = LOCK_WAIT): T {
  const lock = `${file}.lock`;
  mkdirSync(dirname(file), { recursive: true });
  const until = Date.now() + wait;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (Date.now() >= until)
        throw new Error(`${name} is locked by another jig; if none is running, remove ${lock}`);
      sleep(LOCK_STEP);
    }
  }
  try {
    return fn();
  } finally {
    rmdirSync(lock);
  }
}

type Listed = { name: string; rows: number; period: [string, string] | null };

function listing(env: NodeJS.ProcessEnv, json: boolean): void {
  const dir = logDir(env);
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".tsv"))
        .map((f) => f.slice(0, -".tsv".length))
        .sort()
    : [];
  const logs: Listed[] = names.map((n) => {
    const { header, rows } = readLog(readFileSync(join(dir, `${n}.tsv`), "utf8"));
    const days = daysOf(rows, findDate(header, rows));
    return {
      name: n,
      rows: rows.length,
      period: days.length > 0 ? [days[0], days[days.length - 1]] : null,
    };
  });
  answer(json, logs, (ls) =>
    ls.map((l) => `${l.name}  rows ${l.rows}  period ${l.period ? l.period.join("..") : "-"}`),
  );
}

function schema(name: string, file: string, columns: string | undefined, json: boolean): void {
  if (columns === undefined) {
    answer(json, load(name, file).header, (h) => h);
    return;
  }
  const given = columns.split(",").map((c) => c.trim());
  checkColumns(given);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${given.join("\t")}\n`);
    say(`${name}: declared ${given.length} columns`);
    return;
  }
  const lines = splitLines(readFileSync(file, "utf8")).filter((l) => !isBlank(l));
  const existing = lines.length > 0 ? parseHeader(lines[0]) : [];
  existing.forEach((c, i) => {
    if (given[i] !== c)
      throw new UsageError(
        `column ${i + 1} is ${given[i] === undefined ? "missing" : `"${given[i]}"`} here and "${c}" in ${name}; columns are only added at the end`,
      );
  });
  const added = given.length - existing.length;
  if (added === 0) return;
  const rows = lines.slice(1).map((l) => {
    const cells = l.split("\t");
    while (cells.length < given.length) cells.push("");
    return cells.join("\t");
  });
  // Every row grows, so the file is rewritten; beside it and renamed, so a crash leaves the old one.
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, [given.join("\t"), ...rows].map((l) => `${l}\n`).join(""));
  renameSync(tmp, file);
  say(`${name}: added ${added} columns`);
}

function append(name: string, file: string, pairs: string[]): void {
  const log = load(name, file);
  const columns = log.header.join(", ");
  if (pairs.length === 0) throw new UsageError(`append takes COL=VALUE…; columns are ${columns}`);
  const given = new Map<string, string>();
  for (const p of pairs) {
    const eq = p.indexOf("=");
    if (eq < 0) throw new UsageError(`"${p}" is not COL=VALUE; columns are ${columns}`);
    const col = p.slice(0, eq);
    if (!log.header.includes(col))
      throw new UsageError(`no column "${col}" in ${name}; columns are ${columns}`);
    if (given.has(col)) throw new UsageError(`column "${col}" is given twice`);
    given.set(col, p.slice(eq + 1));
  }
  const cells = log.header.map((h) => sanitize(given.get(h) ?? ""));
  // A row of blanks reads back as a blank line, which no reader counts, so it is never written.
  if (cells.every(isBlank)) throw new UsageError("every value is blank; the row would be lost");
  appendFileSync(file, `${lead(log.text)}${cells.join("\t")}\n`);
  say(`${name}: row ${log.rows + 1}`);
}

function importFile(name: string, file: string, source: string): void {
  const lines = splitLines(readFileSync(source, "utf8"))
    .map((l, i) => ({ l, n: i + 1 }))
    .filter(({ l }) => !isBlank(l));
  if (lines.length === 0) throw new UsageError(`${source} is empty; import wants a header line`);
  const head = parseHeader(lines[0].l);
  checkColumns(head);
  const existing = existsSync(file) ? load(name, file) : null;
  const columns = existing?.header ?? head;
  head.forEach((c, i) => {
    if (columns[i] === c) return;
    throw new UsageError(
      i >= columns.length
        ? `column ${i + 1} of ${source}, "${c}", is not in ${name}; add it with jig log ${name} schema --columns …`
        : `column ${i + 1} is "${c}" in ${source} and "${columns[i]}" in ${name}; the file's header must begin ${name}'s`,
    );
  });
  const rows = lines.slice(1).map(({ l, n }) => {
    const cells = l.split("\t");
    if (cells.length > head.length)
      throw new UsageError(`line ${n} has ${cells.length} fields, the header has ${head.length}`);
    while (cells.length < columns.length) cells.push("");
    return `${cells.map(sanitize).join("\t")}\n`;
  });
  if (existing === null) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${columns.join("\t")}\n${rows.join("")}`);
  } else {
    appendFileSync(file, `${lead(existing.text)}${rows.join("")}`);
  }
  say(`${name}: imported ${rows.length} rows`);
}

/** runlog.py's main, from the read to the print, on the log `name`. */
function tallyLog(name: string, file: string, opts: Opts): void {
  const { header, rows: all, cut } = readLog(load(name, file).text);
  if (header.length === 0) throw new UsageError(`${name} is empty`);
  if (cut > 0) warn(`${cut} rows had more fields than the header; kept the first ${header.length}`);
  const args: TallyArgs = {
    by: text(opts, "by"),
    ratio: list(opts, "ratio"),
    show: list(opts, "show"),
  };
  const [since, until, split] = [text(opts, "since"), text(opts, "until"), text(opts, "split")];
  if (args.ratio.some((r) => halves(r).some((side) => side === "")))
    throw new UsageError("--ratio wants A/B");
  const named = [args.by, ...args.show, ...args.ratio.flatMap(halves)];
  for (const col of named)
    if (col && !header.includes(col))
      throw new UsageError(`no column "${col}"; columns are ${header.join(", ")}`);
  for (const d of [since, until, split])
    if (d && !DATE.test(d)) throw new UsageError(`"${d}" is not YYYY-MM-DD`);
  const date = findDate(header, all, text(opts, "date"));
  const outcome = findOutcome(header, text(opts, "outcome"));
  if ((since || until || split) && date === null)
    throw new UsageError("no date column found; name one with --date");
  const ctx: Ctx = {
    date,
    outcome,
    numeric: numericColumns(header, all, date),
  };

  const day = (r: Row): string => (date === null ? "" : r[date].slice(0, 10));
  let rows = all;
  if (since) rows = rows.filter((r) => day(r) !== "" && day(r) >= since);
  if (until) rows = rows.filter((r) => day(r) !== "" && day(r) <= until);
  const tests = parseWhere(list(opts, "where"), header);
  rows = rows.filter((r) => tests.every((t) => t(r)));

  const parts: [string | null, Row[]][] = split
    ? [
        [`before ${split}`, rows.filter((r) => day(r) !== "" && day(r) < split)],
        [`since ${split}`, rows.filter((r) => day(r) !== "" && day(r) >= split)],
      ]
    : [[null, rows]];
  const results = parts.map(([label, part]) => ({
    label,
    part,
    res: tally(part, ctx, args),
  }));
  const diff = split ? moved(parts[0][1], parts[1][1], ctx, args) : new Map<string, Compared>();

  if (opts.json === true) {
    const data = split
      ? new Map<string | null, unknown>([
          ...results.map(({ label, res }): [string | null, unknown] => [label, res]),
          ["moved", diff],
        ])
      : results[0].res;
    console.log(toJson(data));
    return;
  }
  if (opts.bars === true) {
    const blocks = results.flatMap(({ label, res }) => barBlocks(res, args.by, label));
    if (blocks.length === 0) throw new UsageError("--bars needs an outcome column or --by");
    console.log(blocks.join("\n\n"));
    return;
  }
  results.forEach(({ label, part, res }, i) => {
    if (label) console.log(`${i ? "\n" : ""}== ${label}`);
    for (const line of printText(res, part, ctx, args)) console.log(line);
  });
  // --show lists rows and tallies nothing, so it has nothing that moved.
  const block = args.show.length > 0 ? [] : movedText(diff);
  block.forEach((line, i) => console.log(i === 0 ? `\n${line}` : line));
}

/** Every flag the spec declares, except `skip`. */
const flagsBut = (skip: string): string[] =>
  [...(spec.bool ?? []), ...(spec.value ?? []), ...(spec.list ?? [])].filter((f) => f !== skip);

export function run(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
  lockWait = LOCK_WAIT,
): number {
  const { pos, opts } = parseArgs(argv, spec);
  const [logName, action, ...rest] = pos;
  if (logName === undefined) {
    allow(opts, ["json"], "jig log [--json]");
    listing(env, opts.json === true);
    return 0;
  }
  if (!NAME.test(logName))
    throw new UsageError(
      `"${logName}" is not a log name; a name is a lowercase letter, then lowercase letters, digits or -`,
    );
  const file = join(logDir(env), `${logName}.tsv`);
  switch (action) {
    case undefined:
      allow(
        opts,
        flagsBut("columns"),
        `jig log ${logName} [--by COL] [--where EXPR]… [--ratio A/B]… [--split D] …`,
      );
      tallyLog(logName, file, opts);
      return 0;
    case "append":
      allow(opts, [], `jig log ${logName} append COL=VALUE…`);
      // Checked before the lock, which would create the log directory for a log that is not there.
      if (!existsSync(file)) throw noLog(logName);
      withLock(file, logName, () => append(logName, file, rest), lockWait);
      return 0;
    case "schema": {
      allow(opts, ["columns", "json"], `jig log ${logName} schema [--columns a,b,c] [--json]`);
      if (rest.length > 0)
        throw new UsageError(
          `schema takes no positional: jig log ${logName} schema [--columns a,b,c]`,
        );
      const columns = text(opts, "columns");
      const json = opts.json === true;
      if (columns === undefined) schema(logName, file, columns, json);
      else withLock(file, logName, () => schema(logName, file, columns, json), lockWait);
      return 0;
    }
    case "import":
      allow(opts, [], `jig log ${logName} import <file>`);
      if (rest.length !== 1)
        throw new UsageError(`import takes one file: jig log ${logName} import <file>`);
      withLock(file, logName, () => importFile(logName, file, rest[0]), lockWait);
      return 0;
    default:
      throw new UsageError(`unknown action "${action}"; append, schema or import`);
  }
}
