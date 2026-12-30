// jig cost — what sessions cost at list price, from their transcripts.
//
//   jig cost --rates FILE [<transcript>…] [--dir DIR --match TEXT] [--head BYTES] [--json]
//
// Picks sessions by transcript path, or by text their opening contains, which for a
// scheduled task is its prompt: --dir is one project's transcript directory, and every
// transcript in it whose first --head characters (200000 by default) hold --match counts.
//
//   jig cost --rates rates.json ~/.claude/projects/<slug>/<id>.jsonl …
//   jig cost --rates rates.json --dir ~/.claude/projects/<slug> --match "twice-weekly"
//   jig sessions --skill jig:retro --paths | xargs jig cost --rates rates.json
//
// For Codex or Antigravity use the paths from jig sessions --harness codex|antigravity --paths.
// Rates for those models use input, read (cached input) and output.
// The rates file maps a model id to dollars per million tokens. Rates change, so write
// it fresh from the current price list each time and keep its date:
//
//   {"claude-opus-5-5": {"input": 4, "write_5m": 5, "write_1h": 8, "read": 0.2, "output": 20}}
//
// A cache write is priced at its TTL, and a response that recorded no TTL split at the
// dearer 1-hour rate, with a count of them on stderr. A model the file has no rate for is
// counted and named on stderr, never priced. Subagent transcripts under <id>/subagents/
// are counted with their session.

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { type ArgSpec, parseArgs } from "../lib/args.mts";
import { UsageError, answer, warn } from "../lib/cli.mts";
import { fixed, median, repr, roundHalfEven, sum } from "../lib/format.mts";
import { int } from "../lib/text.mts";
import {
  byCodePoint,
  expandHome,
  isDict,
  matchNeedles,
  readText,
  transcriptsIn,
  usageOf,
} from "../lib/transcripts.mts";

export const name = "cost";
export const summary = "what sessions cost at list price, from their transcripts";
export const spec: ArgSpec = { bool: ["json"], value: ["rates", "dir", "match", "head"] };

const KINDS = ["input", "write", "read", "output"] as const;
type Kind = (typeof KINDS)[number];
type ByKind = Record<Kind, number>;

/** Dollars per million tokens, per model, as the rates file holds them. */
export type Rates = Record<string, Record<string, number> | null>;

export type SessionCost = {
  session: string;
  start: string | null;
  tokens: number;
  cost: number;
  responses: Record<string, number>;
};

export type CostReport = {
  sessions: SessionCost[];
  tokens: ByKind;
  dollars: ByKind;
  total_tokens: number;
  total_cost: number;
  per_session: { mean: number; median: number; min: number; max: number };
  unpriced_tokens: Record<string, number>;
  responses_without_ttl_split: number;
};

/** Python's `[:n]` and `[:-n]` on a string, which count code points. */
const cut = (s: string, end: number): string => Array.from(s).slice(0, end).join("");

/** Python's `repr` of a string: single quotes unless only double ones avoid an escape. */
function pyStrRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  const named: Record<string, string> = { "\n": "\\n", "\r": "\\r", "\t": "\\t" };
  let out = q;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (ch === q || ch === "\\") out += `\\${ch}`;
    else if (named[ch] !== undefined) out += named[ch];
    else if (ch !== " " && /[\p{C}\p{Z}]/u.test(ch)) {
      const [p, w] = cp < 0x100 ? ["x", 2] : cp < 0x10000 ? ["u", 4] : ["U", 8];
      out += `\\${p}${cp.toString(16).padStart(w as number, "0")}`;
    } else out += ch;
  }
  return out + q;
}

/** Python's `repr` of a dict of strings to ints, which is how the unpriced models are named. */
const pyDictRepr = (d: Record<string, number>): string =>
  `{${Object.entries(d)
    .map(([k, v]) => `${pyStrRepr(k)}: ${v}`)
    .join(", ")}}`;

/** Python `int()` on an argument: surrounding whitespace, a sign, underscores between digits. */
function intArg(v: string, flag: string): number {
  const n = int(v);
  if (n === null) throw new UsageError(`--${flag} wants a whole number, got '${v}'`);
  return n;
}

/** The transcripts asked for: the paths given, then those under --dir whose head holds --match. */
export function pick(
  paths: string[],
  opts: { dir?: string; match?: string; head?: number },
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const out = paths.map((p) => expandHome(p, env));
  if (opts.dir) {
    // Transcripts are JSON lines, so a quote in the text is stored as \".
    const needles = matchNeedles(opts.match ?? "").map((b) => b.toString("utf8"));
    for (const p of transcriptsIn(expandHome(opts.dir, env))) {
      const head = readText(p, opts.head ?? 200_000);
      if (needles.some((n) => head.includes(n))) out.push(p);
    }
  }
  if (out.length === 0) throw new Error("no transcripts given or matched");
  return out;
}

/** The rate `k` of a model's rates, which a rates file that prices the model must have. */
function rate(r: Record<string, number>, k: string, model: string): number {
  if (typeof r[k] !== "number") throw new Error(`the rates for ${model} have no "${k}"`);
  return r[k];
}

/** A usage count, as Python's `u.get(k, 0)` reads it. */
const count = (u: Record<string, unknown>, k: string): number =>
  k in u ? ((u[k] as number | null) ?? 0) : 0;

/** Extract a readable session id from Claude, Codex or Antigravity transcript paths. */
function sessionId(path: string): string {
  const agy = /[/\\]([^/\\]+)[/\\]\.system_generated[/\\]logs[/\\]transcript\.jsonl$/.exec(path);
  if (agy) return agy[1]!;
  return cut(
    basename(path)
      .replace(/\.zst$/, "")
      .replace(/^rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-/, ""),
    -".jsonl".length,
  );
}

/**
 * Tokens and dollars for every transcript in `paths`, at `rates`: the report --json prints,
 * and the dollars before rounding, which the text prints.
 */
export function price(
  paths: string[],
  rates: Rates,
): { report: CostReport; dollars: ByKind; total: number } {
  const tokens: ByKind = { input: 0, write: 0, read: 0, output: 0 };
  const dollars: ByKind = { input: 0, write: 0, read: 0, output: 0 };
  const sessions: SessionCost[] = [];
  const unpriced: Record<string, number> = {};
  let noTtl = 0;

  for (const path of paths) {
    const { start, responses } = usageOf(path);
    let cost = 0;
    let toks = 0;
    const models: Record<string, number> = {};
    for (const { model, usage: u } of responses) {
      const cc = isDict(u.cache_creation) ? u.cache_creation : {};
      let w5 = (cc.ephemeral_5m_input_tokens as number | null | undefined) ?? null;
      let w1 = (cc.ephemeral_1h_input_tokens as number | null | undefined) ?? null;
      if (w5 === null && w1 === null) {
        // No TTL split recorded: price as the 1-hour write, the dearer one.
        w5 = 0;
        w1 = count(u, "cache_creation_input_tokens");
        noTtl++;
      }
      const n: ByKind = {
        input: count(u, "input_tokens"),
        write: (w5 || 0) + (w1 || 0),
        read: count(u, "cache_read_input_tokens"),
        output: count(u, "output_tokens"),
      };
      const all = n.input + n.write + n.read + n.output;
      for (const k of KINDS) tokens[k] += n[k];
      toks += all;
      models[model] = (models[model] ?? 0) + 1;
      const r = rates[model];
      if (r === undefined || r === null) {
        unpriced[model] = (unpriced[model] ?? 0) + all;
        continue;
      }
      const d: ByKind = {
        input: n.input * rate(r, "input", model),
        write:
          (w5 ? w5 * rate(r, "write_5m", model) : 0) + (w1 ? w1 * rate(r, "write_1h", model) : 0),
        read: n.read * rate(r, "read", model),
        output: n.output * rate(r, "output", model),
      };
      for (const k of KINDS) {
        dollars[k] += d[k] / 1e6;
        cost += d[k] / 1e6;
      }
    }
    sessions.push({
      session: sessionId(path),
      start,
      tokens: toks,
      cost: roundHalfEven(cost, 2),
      responses: models,
    });
  }

  sessions.sort((a, b) => byCodePoint(a.start || "", b.start || ""));
  const costs = sessions.map((s) => s.cost);
  const total = sum(KINDS.map((k) => dollars[k]));
  const report: CostReport = {
    sessions,
    tokens,
    dollars: Object.fromEntries(KINDS.map((k) => [k, roundHalfEven(dollars[k], 2)])) as ByKind,
    total_tokens: KINDS.reduce((a, k) => a + tokens[k], 0),
    total_cost: roundHalfEven(total, 2),
    per_session: {
      mean: roundHalfEven(total / sessions.length, 2),
      median: roundHalfEven(median(costs), 2),
      min: Math.min(...costs),
      max: Math.max(...costs),
    },
    unpriced_tokens: unpriced,
    responses_without_ttl_split: noTtl,
  };
  return { report, dollars, total };
}

/** One line per session, then the totals, whose dollars are printed from before rounding. */
export function textLines(r: CostReport, rawDollars: ByKind, total: number): string[] {
  const p = r.per_session;
  return [
    ...r.sessions.map((s) => {
      const mix = Object.entries(s.responses)
        .sort((a, b) => byCodePoint(a[0], b[0]))
        .map(([m, c]) => `${m} ${c}`)
        .join(", ");
      const when = cut(s.start || "?", 10);
      return `${when}  ${cut(s.session, 8)}  ${fixed(s.tokens / 1e6, 1).padStart(7)}M tok  $${fixed(s.cost, 2).padStart(8)}  ${mix}`;
    }),
    "",
    `${r.sessions.length} sessions, ${fixed(r.total_tokens / 1e6, 1)}M tokens, $${fixed(total, 2)} at the given rates`,
    `tokens  ${KINDS.map((k) => `${k} ${fixed(r.tokens[k] / 1e6, 1)}M`).join("  ")}`,
    `dollars ${KINDS.map((k) => `${k} $${fixed(rawDollars[k], 2)}`).join("  ")}`,
    `per session: mean $${repr(p.mean)}, median $${repr(p.median)}, min $${repr(p.min)}, max $${repr(p.max)}`,
  ];
}

export function run(argv: string[], env: NodeJS.ProcessEnv = process.env): number {
  const { pos, opts } = parseArgs(argv, spec);
  const ratesFile = opts.rates as string | undefined;
  if (ratesFile === undefined) throw new UsageError("--rates FILE is required");
  const head = opts.head === undefined ? 200_000 : intArg(opts.head as string, "head");
  const dir = opts.dir as string | undefined;
  const match = (opts.match as string | undefined) ?? "";
  if (dir && !match) throw new Error("--dir needs --match, or every session in the project counts");
  const rates = JSON.parse(readFileSync(expandHome(ratesFile, env), "utf8")) as Rates;
  const { report, dollars, total } = price(pick(pos, { dir, match, head }, env), rates);
  if (opts.json === true) {
    answer(true, report, () => []);
    return 0;
  }
  answer(false, report, (r) => textLines(r, dollars, total));
  const unpriced = report.unpriced_tokens;
  if (Object.keys(unpriced).length > 0) warn(`NOT PRICED (no rate given): ${pyDictRepr(unpriced)}`);
  const noTtl = report.responses_without_ttl_split;
  if (noTtl) warn(`${noTtl} responses had no cache TTL split; priced as 1-hour writes`);
  return 0;
}
