// jig draw — the agent's text UI: a kind of drawing from what stdin hands it.
//
//   jig draw bars [--width N] [--per UNITS]
//   jig draw tree [--diff]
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
// `tree` draws a call tree, a file tree or a component tree from indented lines: any
// consistent indent in, two spaces per level out, and the comment after a run of two or
// more spaces aligned in one column. Under --diff the first column of every line is a
// diff marker, a space, `+` or `-`, kept in place so the tree pastes into a `diff` block:
//
//      submitForm
//        createSession
//     +    expandSkillMention   new
//          launchAgent
//
// A blank line starts a new tree. Run its output through it again and nothing changes.
//
// A kind is a few dozen lines in this file, chosen by the first positional: a table or a
// list joins bars and tree here rather than becoming a verb of its own. Any tool whose
// output reads better drawn may pipe into a kind, and none is required to.

import { readFileSync } from "node:fs";
import { type ArgSpec, type ParsedArgs, allow, onlyFlags, parseArgs } from "../lib/args.mts";
import { UsageError } from "../lib/cli.mts";
import { general } from "../lib/format.mts";
import { float, int, rstrip, splitLines, strip } from "../lib/text.mts";

export const name = "draw";
export const summary = "the agent's text UI: bars or a tree from what stdin hands it";
export const spec: ArgSpec = { bool: ["diff"], value: ["width", "per"] };

const USAGE = {
  bars: "jig draw bars [--width N] [--per UNITS]",
  tree: "jig draw tree [--diff]",
};
const KINDS = Object.keys(USAGE);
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
      const value = float(raw.replace(/^~+/, ""));
      if (value === null || !Number.isFinite(value))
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
    const v = float(opts.per);
    if (v === null || Number.isNaN(v)) throw new UsageError(`--per is a number, not ${opts.per}`);
    per = v;
  }
  const panels = parse(stdin());
  if (panels.length === 0) throw new Error("no panels on stdin");
  const { lines, scales } = draw(panels, { width: w, per });
  for (const s of scales) console.error(s);
  console.log(lines.join("\n"));
  return 0;
}

export type Node = { mark: string; depth: number; entry: string; note: string };

/** The comment is what follows the first run of two or more spaces after the entry. */
const NOTE = /^(.*?\S) {2,}(\S.*)$/;

/** The trees in `text`, a node per line and null for the blank line between two trees. */
export function parseTree(text: string, diff: boolean): (Node | null)[] {
  const nodes: (Node | null)[] = [];
  let levels: number[] = [];
  for (const raw of splitLines(text).map(rstrip)) {
    if (strip(raw) === "") {
      if (nodes.length > 0 && nodes.at(-1) !== null) nodes.push(null);
      levels = [];
      continue;
    }
    const mark = diff ? raw[0]! : "";
    if (diff && !" +-".includes(mark))
      throw new Error(`under --diff a line opens with a space, + or -: ${repr(raw)}`);
    const line = diff ? raw.slice(1) : raw;
    const indent = /^ */.exec(line)![0].length;
    if (line[indent] === "\t") throw new Error(`indent with spaces, not tabs: ${repr(raw)}`);
    if (levels.length === 0 || indent > levels.at(-1)!) levels.push(indent);
    else while (levels.length > 0 && indent < levels.at(-1)!) levels.pop();
    if (levels.at(-1) !== indent) throw new Error(`indent matches no level above: ${repr(raw)}`);
    const content = line.slice(indent);
    const [, entry, note] = NOTE.exec(content) ?? [content, content, ""];
    nodes.push({ mark, depth: levels.length - 1, entry: entry!, note: note! });
  }
  if (nodes.at(-1) === null) nodes.pop();
  return nodes;
}

/** The trees drawn, the comments of all of them in one column two past the longest entry. */
export function drawTree(nodes: (Node | null)[]): string[] {
  const lead = (n: Node): string => n.mark + "  ".repeat(n.depth) + n.entry;
  const noted = nodes.filter((n): n is Node => n !== null && n.note !== "");
  const col = noted.reduce((w, n) => Math.max(w, width(lead(n))), 0) + 2;
  return nodes.map((n) => (n === null ? "" : n.note ? ljust(lead(n), col) + n.note : lead(n)));
}

/** The `tree` kind: the trees on stdin, drawn to stdout. */
function tree(opts: ParsedArgs["opts"], stdin: () => string): number {
  const nodes = parseTree(stdin(), opts.diff === true);
  if (nodes.length === 0) throw new Error("no tree on stdin");
  console.log(drawTree(nodes).join("\n"));
  return 0;
}

export function run(argv: string[], stdin = (): string => readFileSync(0, "utf8")): number {
  const { pos, opts } = parseArgs(argv, spec);
  const [kind, ...rest] = pos;
  if (kind === undefined) throw new UsageError(`jig draw <kind>; kinds: ${KINDS.join(", ")}`);
  if (kind !== "bars" && kind !== "tree")
    throw new UsageError(`unknown kind "${kind}"; kinds: ${KINDS.join(", ")}`);
  onlyFlags(rest, USAGE[kind]);
  if (kind === "tree") {
    allow(opts, ["diff"], USAGE.tree);
    return tree(opts, stdin);
  }
  allow(opts, ["width", "per"], USAGE.bars);
  return bars(opts, stdin);
}
