// jig draw — the agent's text UI: a kind of drawing from what stdin hands it.
//
//   jig draw bars [--width N] [--per UNITS]
//
// `bars` draws text bar panels, aligned and narrow enough for a phone. Input on stdin, one panel per block, blocks separated by a blank line. A block's first
// line is its title; every other line is `label value`, where the value may carry a
// leading `~` for an estimate:
//
//     UPDATES MERGED
//     staging 35
//     production 21
//
//     PER MONTH
//     before 12
//     now ~45
//
// Each panel is scaled so its longest bar is --width blocks (default 24), unless --per
// fixes one scale for every panel. A bar rounds half up, and a positive value never
// vanishes: it gets one block at least. The scale used goes to stderr, never into the
// panel, so the panel pastes into a report as it is.
//
// A kind is a few dozen lines in this file, chosen by the first positional: a table, a
// tree or a list joins bars here rather than becoming a verb of its own. Any tool whose
// output reads better drawn may pipe into a kind, and none is required to.

import { readFileSync } from "node:fs";
import { type ArgSpec, type ParsedArgs, onlyFlags, parseArgs } from "../lib/args.mts";
import { UsageError } from "../lib/cli.mts";
import { general } from "../lib/format.mts";
import { DIGITS, int, rstrip, splitLines, strip } from "../lib/text.mts";

export const name = "draw";
export const summary = "the agent's text UI: bars from panels on stdin, more kinds to come";
export const spec: ArgSpec = { value: ["width", "per"] };

const USAGE = "jig draw bars [--width N] [--per UNITS]";
const KINDS = ["bars"];
const BLOCK = "█";

export type Row = { label: string; raw: string; value: number };
export type Panel = { title: string; rows: Row[] };

/** Python's `len`, `ljust` and `rjust` count code points, so an emoji is one column. */
const width = (s: string): number => [...s].length;
const ljust = (s: string, w: number): string => s + " ".repeat(Math.max(0, w - width(s)));
const rjust = (s: string, w: number): string => " ".repeat(Math.max(0, w - width(s))) + s;

/** Python `repr(s)` for the text a line can hold, which the error messages quote. */
function repr(s: string): string {
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  let body = "";
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (ch === "\\" || ch === quote) body += `\\${ch}`;
    else if (ch === "\t") body += "\\t";
    // Python escapes what `str.isprintable()` refuses: categories C and Z, bar the space.
    else if (ch !== " " && /[\p{C}\p{Z}]/u.test(ch)) {
      const [tag, digits] = code < 0x100 ? ["x", 2] : code < 0x10000 ? ["u", 4] : ["U", 8];
      body += `\\${tag}${code.toString(16).padStart(digits, "0")}`;
    } else body += ch;
  }
  return quote + body + quote;
}

const DECIMAL = new RegExp(
  String.raw`^[+-]?(?:${DIGITS}(?:\.(?:${DIGITS})?)?|\.${DIGITS})(?:[eE][+-]?${DIGITS})?$`,
);

/**
 * Python `float(s)`, and NaN where Python raises. `Number` alone would take `""` as 0 and
 * `0x10` as 16, and refuse the `1_000` and `inf` that Python reads.
 */
export function pyFloat(s: string): number {
  const t = strip(s);
  if (DECIMAL.test(t)) return Number(t.replace(/_/g, ""));
  if (/^[+-]?(?:inf|infinity)$/i.test(t)) return t.startsWith("-") ? -Infinity : Infinity;
  return NaN;
}

/**
 * The panels in `text`. A value that is not a finite number is refused here: Python reads
 * `inf` and `nan` and then fails drawing them, so either way the run exits 1.
 */
export function parse(text: string): Panel[] {
  const panels: Panel[] = [];
  for (const chunk of strip(text).split("\n\n")) {
    const lines = splitLines(strip(chunk))
      .filter((l) => strip(l) !== "")
      .map(rstrip);
    if (lines.length === 0) continue;
    const rows = lines.slice(1).map((line): Row => {
      const at = line.lastIndexOf(" ");
      const label = at < 0 ? "" : line.slice(0, at);
      if (label === "") throw new Error(`no value on line ${repr(line)}`);
      const raw = line.slice(at + 1);
      const value = pyFloat(raw.replace(/^~+/, ""));
      if (!Number.isFinite(value))
        throw new Error(`${repr(raw)} is not a number on line ${repr(line)}`);
      return { label: strip(label), raw, value };
    });
    panels.push({ title: lines[0]!, rows });
  }
  return panels;
}

/** `--width` as Python's `int()` reads it; under 1 it would divide by zero or draw nothing. */
function widthOf(raw: string): number {
  const n = int(raw);
  if (n === null || n < 1) throw new UsageError(`--width is a whole number from 1, not ${raw}`);
  return n;
}

/** The panels drawn, and one scale line per panel for stderr. */
export function draw(
  panels: Panel[],
  opts: { width: number; per?: number },
): { lines: string[]; scales: string[] } {
  const rows = panels.flatMap((p) => p.rows);
  // Python's max() of nothing raised here, so input of titles alone is still a failure.
  if (rows.length === 0) throw new Error("no rows in any panel");
  const titleW = panels.reduce((w, p) => Math.max(w, width(p.title)), 0) + 3;
  const labelW = rows.reduce((w, r) => Math.max(w, width(r.label)), 0) + 2;
  const valueW = rows.reduce((w, r) => Math.max(w, width(r.raw)), 0);
  const lines: string[] = [];
  const scales: string[] = [];
  panels.forEach((panel, i) => {
    const top =
      panel.rows.length > 0 ? panel.rows.reduce((m, r) => Math.max(m, r.value), -Infinity) : 0;
    const per = opts.per || (top ? top / opts.width : 1);
    scales.push(`${panel.title}: 1 block = ${general(per)}`);
    if (i > 0) lines.push("");
    panel.rows.forEach((r, j) => {
      let n = Math.floor(r.value / per + 0.5);
      if (r.value > 0) n = Math.max(n, 1);
      const head = ljust(j === 0 ? panel.title : "", titleW);
      const bar = BLOCK.repeat(Math.max(0, n));
      lines.push(rstrip(`${head}${ljust(r.label, labelW)}${rjust(r.raw, valueW)}  ${bar}`));
    });
  });
  return { lines, scales };
}

/** The `bars` kind: the panels on stdin, drawn to stdout, their scales to stderr. */
function bars(opts: ParsedArgs["opts"], stdin: () => string): number {
  const w = typeof opts.width === "string" ? widthOf(opts.width) : 24;
  let per: number | undefined;
  if (typeof opts.per === "string") {
    per = pyFloat(opts.per);
    if (Number.isNaN(per)) throw new UsageError(`--per is a number, not ${opts.per}`);
  }
  const panels = parse(stdin());
  if (panels.length === 0) throw new Error("no panels on stdin");
  const { lines, scales } = draw(panels, { width: w, per });
  for (const s of scales) console.error(s);
  console.log(lines.join("\n"));
  return 0;
}

export function run(argv: string[], stdin = (): string => readFileSync(0, "utf8")): number {
  const { pos, opts } = parseArgs(argv, spec);
  const [kind, ...rest] = pos;
  if (kind === undefined) throw new UsageError(`jig draw <kind>; kinds: ${KINDS.join(", ")}`);
  if (kind !== "bars") throw new UsageError(`unknown kind "${kind}"; kinds: ${KINDS.join(", ")}`);
  onlyFlags(rest, USAGE);
  return bars(opts, stdin);
}
