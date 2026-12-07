// jig compare — whether a number moved between two sets, by how much, and how many more runs would tell.
//
//   jig compare --before N… --after N… [--paired] [--json]
//   jig compare <before> <after> [--paired] [--json]
//
// Two sets of numbers from any measure: the runs of one arm of a trial and of another, a
// product's checks before a change and after it, a count per session on each side of a
// date. A set is typed after its flag, or is a file with a number ending each line, `-`
// for stdin. Three answers come back:
//
//   jig compare --before 41 38 44 40 39 43 --after 31 35 29 33 30 34
//
//   before   n 6   mean 40.8
//   after    n 6   mean 32.0
//   moved    -8.8 [-12.3,-5.4]
//
// How much it moved is the second set's mean less the first's. Whether that is a move or
// noise is its 95% interval: `moved` when the interval leaves zero, `noise` when it holds
// it. How many more runs it would take is said under anything but `moved`: the size at
// which a difference this size, on the spread these numbers show, would read `moved` 4
// times in 5.
//
//   jig compare --before 8 5 --after 8 11
//
//   before   n 2   mean 6.5
//   after    n 2   mean 9.5
//   too few  +3.0 [-24.0,+30.0]; about 10 a side would tell a difference this size, 8 more each
//
// That size answers for the difference seen. In a handful of runs that read `noise` the
// difference seen is mostly noise itself, so the true one is likely smaller and takes more.
//
// `too few` is a verdict of its own. Two sets that could be dealt between their sides in
// fewer than 40 ways (2 and 2, 3 and 3, 2 and 7) cannot put the one deal seen below 1 in
// 20, so no difference between them can be told from chance, whatever they read. Four a
// side is the least that can, and under --paired six pairs. One number a side shows no
// spread to size by, so there the third answer names that least and no size of its own.
//
// Run the same version again first. Two sets from one version, compared, show what the
// measure does on its own: the interval they give is the noise a real change has to
// clear, and a `moved` between them means the measure drifts and no comparison on it
// holds yet. For a record, the same check is a split at a date where nothing changed.
// And a difference picked as the best of several tries reads larger than it is, so the
// one kept is measured again on runs that did not pick it.
//
// Two loose sets are read with Student's t at the smaller side's count less one degrees
// of freedom, so two runs that agree lend ten others no certainty. Two sets of nothing
// but 0 and 1 are shares, a yes or a no a run, and are read as shares, where four yeses
// of four are not a certainty either. Both err toward `noise`: on simulated bell-shaped
// sets and yes-or-no sets with no difference between them, neither read `moved` more than
// 1 time in 20. Numbers with a long tail, as costs have, did at some sizes: 7 times in
// 100 at 50 against 10.
//
// --paired says each number has a partner in the other set, the same case measured twice:
// lines that open with a label, `<label> <number>`, pair by label, a label's numbers
// averaged first and a label only one set has left out and counted on stderr; bare
// numbers pair by position. Pairs are read with Student's t on their differences, at
// pairs less one degrees of freedom, the interval `jig eval` and `jig fires` print. On
// simulated bell-shaped pairs with no difference it read `moved` 5 times in 100 at every
// number of pairs from six to fifty, and on shares of three runs fewer. Differences that
// take two values only, every pair +1 or -1, are the worst it meets: 12 times in 100 at
// seven pairs. One pair shows no spread, so it gets no interval and no size.
//
// It exists because two verbs compared with an interval and everything else, a log split
// by date, the arms of a trial counted by hand, the verdict of a recorded edit, was two
// numbers read side by side.

import { readFileSync } from "node:fs";
import { type ArgSpec, list, parseArgs } from "../lib/args.mts";
import { UsageError, answer, say } from "../lib/cli.mts";
import { fixed } from "../lib/format.mts";
import {
  type Compared,
  compare,
  comparePaired,
  interval,
  more,
  places,
  still,
} from "../lib/stats.mts";
import { float, splitLines, words } from "../lib/text.mts";

export const name = "compare";
export const summary =
  "whether a number moved between two sets, by how much, and how many more runs would tell";
export const spec: ArgSpec = { bool: ["paired", "json"], list: ["before", "after"] };

const USAGE =
  "jig compare --before N… --after N… [--paired] [--json], or jig compare <before> <after> with a file each";

/** One number of a set, with the label its line opened with, if any. */
export type Entry = { label: string; value: number };

/** A finite number, or a UsageError that says where the text that is not one stands. */
function numberOf(raw: string, where: string): number {
  const value = float(raw);
  if (value === null || !Number.isFinite(value))
    throw new UsageError(`${where}: "${raw}" is not a number`);
  return value;
}

/** The numbers typed after a flag: each argument one number, or several between commas or spaces. */
export function typed(values: string[], flag: string): Entry[] {
  return values
    .flatMap((v) => v.split(/[,\s]+/))
    .filter((v) => v !== "")
    .map((v) => ({ label: "", value: numberOf(v, `--${flag}`) }));
}

/** The numbers of a file: the last word of each line, and what stands before it as its label. */
export function parse(text: string, where: string): Entry[] {
  return splitLines(text).flatMap((line, i): Entry[] => {
    const parts = words(line);
    if (parts.length === 0) return [];
    return [
      {
        label: parts.slice(0, -1).join(" "),
        value: numberOf(parts.at(-1)!, `${where}:${i + 1}`),
      },
    ];
  });
}

/** Whether every line of a set opens with a label; a set with some and not others is refused. */
function labelled(set: Entry[], where: string): boolean {
  const withLabel = set.filter((e) => e.label !== "").length;
  if (withLabel !== 0 && withLabel !== set.length)
    throw new UsageError(`${where} has lines with a label and lines without`);
  return withLabel > 0;
}

/**
 * The two sets as pairs: by label when both carry labels, a label's numbers averaged
 * first, else by position. `lone` is the labels only one set has.
 */
export function pairs(
  before: Entry[],
  after: Entry[],
): { before: number[]; after: number[]; lone: number } {
  const [named1, named2] = [labelled(before, "the first set"), labelled(after, "the second set")];
  if (named1 !== named2)
    throw new UsageError("--paired wants a label on every line of both sets, or on none");
  if (!named1) {
    if (before.length !== after.length)
      throw new UsageError(
        `--paired by position wants two sets of one size, not ${before.length} and ${after.length}`,
      );
    return { before: before.map((e) => e.value), after: after.map((e) => e.value), lone: 0 };
  }
  const byLabel = (set: Entry[]): Map<string, number[]> => {
    const groups = new Map<string, number[]>();
    for (const e of set) groups.set(e.label, [...(groups.get(e.label) ?? []), e.value]);
    return groups;
  };
  const average = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  const [one, two] = [byLabel(before), byLabel(after)];
  const both = [...one.keys()].filter((label) => two.has(label));
  return {
    before: both.map((label) => average(one.get(label)!)),
    after: both.map((label) => average(two.get(label)!)),
    lone: one.size + two.size - 2 * both.length,
  };
}

/** The answer as text: a line a side, then the verdict with the difference and what it would take. */
export function report(c: Compared): string[] {
  const digits = places(c);
  const count = c.paired ? "pairs" : "n";
  const width = Math.max(...c.n.map((n) => String(n).length));
  const means = c.mean.map((m) => fixed(m, digits));
  const wide = Math.max(...means.map((m) => m.length));
  const what = c.share ? "share" : "mean";
  const side = (label: string, i: 0 | 1): string =>
    `${label.padEnd(7)}  ${count} ${String(c.n[i]).padStart(width)}   ${what} ${means[i]!.padStart(wide)}`;
  return [
    side("before", 0),
    side("after", 1),
    `${c.verdict.padEnd(7)}  ${interval(c, digits)}${still(c)}`,
  ];
}

export function run(argv: string[], stdin = (): string => readFileSync(0, "utf8")): number {
  const { pos, opts } = parseArgs(argv, spec);
  const flagged = "before" in opts || "after" in opts;
  let sets: [Entry[], Entry[]];
  if (flagged) {
    if (pos.length > 0 || !("before" in opts) || !("after" in opts)) throw new UsageError(USAGE);
    sets = [typed(list(opts, "before"), "before"), typed(list(opts, "after"), "after")];
  } else {
    if (pos.length !== 2) throw new UsageError(USAGE);
    if (pos[0] === "-" && pos[1] === "-") throw new UsageError("only one set can be stdin");
    const read = (path: string): Entry[] => {
      if (path === "-") return parse(stdin(), "stdin");
      let text: string;
      try {
        text = readFileSync(path, "utf8");
      } catch (e) {
        throw new UsageError(`cannot read ${path}: ${(e as Error).message}`);
      }
      return parse(text, path);
    };
    sets = [read(pos[0]!), read(pos[1]!)];
  }
  const [before, after] = sets;
  if (before.length === 0 || after.length === 0)
    throw new UsageError(`the ${before.length === 0 ? "first" : "second"} set holds no number`);
  let c: Compared;
  if (opts.paired === true) {
    const p = pairs(before, after);
    if (p.lone > 0)
      say(
        p.lone === 1
          ? "1 label has no pair in the other set and is left out"
          : `${p.lone} labels have no pair in the other set and are left out`,
      );
    if (p.before.length === 0) throw new Error("no label is in both sets, so there is no pair");
    c = comparePaired(p.before, p.after);
  } else {
    c = compare(
      before.map((e) => e.value),
      after.map((e) => e.value),
    );
  }
  answer(opts.json === true, { ...c, more: more(c) }, () => report(c));
  return 0;
}
