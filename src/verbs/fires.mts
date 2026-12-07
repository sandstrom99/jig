// jig fires — how often each skill fired when it should and when it should not.
//
//   jig fires <result> [--baseline RESULT] [--name N] [--json]
//   jig fires <result> --rows [--name N]
//
// A skill reached by what a person says is reached through its description and nothing
// else, so a change to the description is a change to when it fires. This reads what
// `claude plugin eval` wrote about a plugin's fire cases, the `aggregate-result.json` of a
// run or the directory holding it, and counts per skill.
//
// A fire case is a phrase a person might type and one grader on the Skill tool: a
// `tool_used` grader that asks for the call says the phrase should reach the skill, and
// one with `max: 0` says it should not. The skill is the directory the case sits in,
// `evals/fires/<skill>/<case>/`. A case with no such grader, or with more than one, is not
// a fire case and is left out, counted on stderr. A run counts once its grader answered:
// one the API failed has no verdict and is in neither count.
//
// The answer is a line per skill: its phrases, the runs that called it out of those that
// should and out of those that should not, and what its runs cost at list price. Under
// it comes every phrase that did not do what its case says. A rate is read over the
// phrases of a skill, never from one run.
//
// --baseline pairs the result with another by phrase, same name and same text, and prints
// per skill the mean difference in the share of runs that fired, with its 95% interval
// over the phrases, Student's t on the differences phrase by phrase, the way the agent
// eval's score does. A drop is an interval wholly below zero; one that holds zero is
// noise. Two shares differ by 1 at most, so no end is printed past it, and one phrase
// shows no spread and gets no interval. Under the block, each difference the interval
// does not tell gets a line: the phrases it was read over and about how many would tell
// one that size, six at the least (`jig compare --help`). A phrase only one result has,
// or whose text changed, is left out and counted on stderr. Two results from different
// models differ by the model as well.
//
// --rows prints one row per skill as a TSV under its header, which the log verb's import
// takes, so the record a retro reads is a run log like any other. --name is what the
// result is called there and in the answer, and defaults to the directory it is in. A run
// the runner cut short is counted in the answer and refused as rows.
//
// It exists because the runner prints a score per phrase and no rate per skill, and that
// tally was about to be written as a throwaway script a second time. It runs nothing: the
// runner is Claude Code's, and the model, the runs per phrase and the cost ceiling are
// flags of that command.

import { readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { type ArgSpec, allow, parseArgs, text } from "../lib/args.mts";
import { UsageError, answer, say, warn } from "../lib/cli.mts";
import { fixed, roundHalfEven, sum } from "../lib/format.mts";
import { PAIRS_FLOOR, type Verdict, comparePaired } from "../lib/stats.mts";

export const name = "fires";
export const summary = "how often each skill fired when it should and when it should not";
export const spec: ArgSpec = { bool: ["json", "rows"], value: ["baseline", "name"] };

const USAGE = "jig fires <result> [--baseline RESULT] [--name N] [--rows] [--json]";
const RESULT_FILE = "aggregate-result.json";
/** The header of the rows, which is the header of the log they are imported into. */
export const COLUMNS = [
  "date",
  "name",
  "plugin",
  "version",
  "model",
  "claude",
  "skill",
  "phrases",
  "should",
  "fired",
  "should_not",
  "misfired",
  "ungraded",
  "cost",
];

type GraderDef = {
  name?: string;
  type?: string;
  config?: { tool?: string; min?: number; max?: number };
};
type RunResult = { costUsd?: number; graders?: { name?: string; passed?: boolean }[] };
type CaseResult = {
  name?: string;
  dir?: string;
  promptMarkdown?: string;
  graders?: GraderDef[];
  arms?: { with?: RunResult[] };
};
/** What this verb reads of the runner's result document; every other field is ignored. */
export type Result = {
  claudeVersion?: string;
  startedAt?: string;
  partial?: boolean;
  suite?: { modelOverride?: string; plugins?: { name?: string; version?: string }[] };
  cases?: CaseResult[];
};

export type Phrase = {
  skill: string;
  name: string;
  expect: "fire" | "quiet";
  text: string;
  runs: number;
  fired: number;
  ungraded: number;
  cost: number;
};
export type SkillRow = {
  skill: string;
  phrases: number;
  should: number;
  fired: number;
  should_not: number;
  misfired: number;
  ungraded: number;
  cost: number;
};
export type Tally = {
  name: string;
  date: string;
  plugin: string;
  version: string;
  model: string;
  claude: string;
  partial: boolean;
  left_out: number;
  runs: number;
  cost: number;
  skills: SkillRow[];
  phrases: Phrase[];
};
/**
 * One side of a comparison: the phrases paired, their mean share fired in each result, the
 * difference, and the comparator's word for it with the phrases that would tell one that size.
 */
export type Diff = {
  pairs: number;
  base: number;
  now: number;
  diff: number;
  /** Null for one phrase, which shows no spread. */
  low: number | null;
  high: number | null;
  verdict: Verdict;
  need: number | null;
};
export type Compared = {
  baseline: string;
  unpaired: number;
  skills: { skill: string; should: Diff | null; should_not: Diff | null }[];
};

/** A case as a fire case, or null when it is not one. */
export function phraseOf(c: CaseResult): Phrase | null {
  const onSkill = (c.graders ?? []).filter(
    (g) => g.type === "tool_used" && g.config?.tool === "Skill",
  );
  if (onSkill.length !== 1) return null;
  const grader = onSkill[0]!;
  const quiet = grader.config?.max === 0;
  // A grader that passes whether or not the skill was called says nothing about firing.
  if (!quiet && (grader.config?.min ?? 1) < 1) return null;
  const phrase: Phrase = {
    skill: c.dir ? basename(dirname(c.dir)) : "",
    name: c.name ?? "",
    expect: quiet ? "quiet" : "fire",
    text: c.promptMarkdown ?? "",
    runs: 0,
    fired: 0,
    ungraded: 0,
    cost: 0,
  };
  for (const run of c.arms?.with ?? []) {
    phrase.cost += run.costUsd ?? 0;
    const verdict = (run.graders ?? []).find((g) => g.name === grader.name)?.passed;
    if (verdict === undefined) {
      phrase.ungraded++;
      continue;
    }
    phrase.runs++;
    // A quiet grader passes when the skill was not called, so its failure is the call.
    if (verdict !== quiet) phrase.fired++;
  }
  return phrase;
}

/** The fire cases of a result, counted per phrase and per skill, skills in name order. */
export function tally(res: Result, named: string): Tally {
  const cases = res.cases ?? [];
  const phrases = cases.map(phraseOf).filter((p): p is Phrase => p !== null);
  const skills = [...new Set(phrases.map((p) => p.skill))].sort().map((skill): SkillRow => {
    const own = phrases.filter((p) => p.skill === skill);
    const of = (expect: Phrase["expect"], key: "runs" | "fired"): number =>
      sum(own.filter((p) => p.expect === expect).map((p) => p[key]));
    return {
      skill,
      phrases: own.length,
      should: of("fire", "runs"),
      fired: of("fire", "fired"),
      should_not: of("quiet", "runs"),
      misfired: of("quiet", "fired"),
      ungraded: sum(own.map((p) => p.ungraded)),
      cost: sum(own.map((p) => p.cost)),
    };
  });
  const plugin = res.suite?.plugins?.[0];
  return {
    name: named,
    date: (res.startedAt ?? "").slice(0, 10),
    plugin: plugin?.name ?? "",
    version: plugin?.version ?? "",
    model: res.suite?.modelOverride ?? "",
    claude: res.claudeVersion ?? "",
    partial: res.partial === true,
    left_out: cases.length - phrases.length,
    runs: sum(phrases.map((p) => p.runs)),
    cost: sum(phrases.map((p) => p.cost)),
    skills,
    phrases,
  };
}

const share = (p: Phrase): number => p.fired / p.runs;

/** `now` against `base`, phrase by phrase: per skill and side, the mean difference and its interval. */
export function compare(now: Tally, base: Tally): Compared {
  const partner = new Map(base.phrases.map((p) => [p.name, p]));
  const pairs = now.phrases.flatMap((p): [Phrase, Phrase][] => {
    const b = partner.get(p.name);
    const same = b !== undefined && b.expect === p.expect && b.text === p.text;
    return same && p.runs > 0 && b.runs > 0 ? [[p, b]] : [];
  });
  const side = (skill: string, expect: Phrase["expect"]): Diff | null => {
    const own = pairs.filter(([p]) => p.skill === skill && p.expect === expect);
    if (own.length === 0) return null;
    const c = comparePaired(
      own.map(([, b]) => share(b)),
      own.map(([p]) => share(p)),
    );
    return {
      pairs: own.length,
      base: c.mean[0],
      now: c.mean[1],
      diff: c.diff,
      // Two shares differ by 1 at most, so no end of the interval is printed past it.
      low: c.low === null ? null : Math.max(-1, c.low),
      high: c.high === null ? null : Math.min(1, c.high),
      verdict: c.verdict,
      need: c.need && c.need[0],
    };
  };
  // The baseline's phrases for skills this result did not run are not missing, only not asked.
  const asked = new Set(now.skills.map((s) => s.skill));
  const mine = base.phrases.filter((p) => asked.has(p.skill)).length;
  return {
    baseline: base.name,
    unpaired: now.phrases.length + mine - 2 * pairs.length,
    skills: now.skills.map(({ skill }) => ({
      skill,
      should: side(skill, "fire"),
      should_not: side(skill, "quiet"),
    })),
  };
}

const percent = (part: number, whole: number): string =>
  whole === 0 ? "-" : `${fixed((100 * part) / whole, 0)}%`;
const signed = (x: number): string => {
  const s = fixed(x, 2);
  return s.startsWith("-") && s !== "-0.00" ? s : `+${s.replace("-", "")}`;
};
const dollars = (x: number): string => `$${fixed(x, 2)}`;

/** Rows of cells as lines, each column as wide as its widest cell, the first left-aligned. */
function columns(rows: string[][]): string[] {
  if (rows.length === 0) return [];
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows.map((r) =>
    r
      .map((cell, i) => (i === 0 ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!)))
      .join("  ")
      .trimEnd(),
  );
}

/** A phrase that did not do what its case says: one that should fire and missed a run, or a quiet one that fired. */
const off = (p: Phrase): boolean =>
  p.runs > 0 && (p.expect === "fire" ? p.fired < p.runs : p.fired > 0);

/** The answer as text: the heading, a line per skill, then the phrases that went the other way. */
export function report(t: Tally): string[] {
  const heading = [
    [t.plugin, t.version].filter(Boolean).join(" "),
    t.model,
    t.date,
    `${t.runs} runs`,
    dollars(t.cost),
  ].filter(Boolean);
  const total = (key: "should" | "fired" | "should_not" | "misfired"): number =>
    sum(t.skills.map((s) => s[key]));
  const all: SkillRow = {
    skill: "all",
    phrases: t.phrases.length,
    should: total("should"),
    fired: total("fired"),
    should_not: total("should_not"),
    misfired: total("misfired"),
    ungraded: 0,
    cost: t.cost,
  };
  const listed = t.skills.length > 1 ? [...t.skills, all] : t.skills;
  // A count and its share are one cell, the count padded so the shares line up.
  const counts = (part: (s: SkillRow) => number, whole: (s: SkillRow) => number): string[] => {
    const width = Math.max(...listed.map((s) => `${part(s)}/${whole(s)}`.length));
    return listed.map(
      (s) =>
        `${`${part(s)}/${whole(s)}`.padStart(width)} ${percent(part(s), whole(s)).padStart(4)}`,
    );
  };
  const should = counts(
    (s) => s.fired,
    (s) => s.should,
  );
  const shouldNot = counts(
    (s) => s.misfired,
    (s) => s.should_not,
  );
  const wrong = t.phrases.filter(off);
  return [
    `${t.name}: ${heading.join(" · ")}`,
    "",
    ...columns([
      ["skill", "phrases", "fired when it should", "fired when it should not", "cost"],
      ...listed.map((s, i) => [
        s.skill,
        String(s.phrases),
        should[i]!,
        shouldNot[i]!,
        dollars(s.cost),
      ]),
    ]),
    ...(wrong.length > 0 ? ["", "not as its case says:"] : []),
    ...columns(
      wrong.map((p) => [
        `  ${p.name}`,
        p.expect === "fire" ? "should fire," : "should stay quiet,",
        `fired ${p.fired}/${p.runs}`,
      ]),
    ),
  ];
}

/** The `--baseline` block: per side, each skill's pairs, its share before and now, and the difference. */
export function comparison(c: Compared): string[] {
  const block = (title: string, pick: (s: Compared["skills"][number]) => Diff | null): string[] => {
    const lines = c.skills.flatMap((s) => {
      const d = pick(s);
      if (d === null) return [];
      return [
        [
          `  ${s.skill}`,
          `${d.pairs} phrases`,
          `${percent(d.base, 1).padStart(4)} → ${percent(d.now, 1).padStart(4)}`,
          d.low === null || d.high === null
            ? signed(d.diff)
            : `${signed(d.diff)} [${signed(d.low)},${signed(d.high)}]`,
        ],
      ];
    });
    // A difference with no interval stays under the differences, not at the brackets' end.
    const wide = Math.max(0, ...lines.map((l) => l[3]!.length));
    const rows = lines.map((l) => [l[0]!, l[1]!, l[2]!, l[3]!.padEnd(wide)]);
    return rows.length > 0 ? [title, ...columns(rows)] : [];
  };
  const sides: [string, (s: Compared["skills"][number]) => Diff | null][] = [
    ["fired when it should", (s) => s.should],
    ["fired when it should not", (s) => s.should_not],
  ];
  // The third answer, for a difference the interval does not tell: the phrases that would.
  const open = c.skills.flatMap((s) =>
    sides.flatMap(([title, pick]) => {
      const d = pick(s);
      if (d === null || d.verdict === "moved" || d.diff === 0) return [];
      if (d.pairs === 1)
        return [
          `  ${s.skill}, ${title}: 1 phrase shows no spread to size by, and ${PAIRS_FLOOR} are the least that tell anything`,
        ];
      return d.need === null
        ? []
        : [
            `  ${s.skill}, ${title}: ${d.pairs} phrases, about ${d.need} would tell a difference this size`,
          ];
    }),
  );
  return [
    "",
    `paired against ${c.baseline} by phrase: the share of runs that fired, before → now,`,
    "and the mean difference [95% interval]",
    ...sides.flatMap(([title, pick]) => block(title, pick)),
    ...(open.length > 0 ? ["not told from noise", ...open] : []),
  ];
}

/** One row per skill under COLUMNS, tab-separated, as `jig log <name> import` reads a file. */
export function rows(t: Tally): string[] {
  const cell = (v: string | number): string => String(v).replace(/[\t\r\n]/g, " ");
  const shared = [t.date, t.name, t.plugin, t.version, t.model, t.claude];
  return [
    COLUMNS.join("\t"),
    ...t.skills.map((s) =>
      [
        ...shared,
        s.skill,
        s.phrases,
        s.should,
        s.fired,
        s.should_not,
        s.misfired,
        s.ungraded,
        fixed(s.cost, 4),
      ]
        .map(cell)
        .join("\t"),
    ),
  ];
}

/** The result document at `path`, a file or the directory the runner wrote it to. */
export function load(path: string): { res: Result; named: string } {
  const isDir = statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
  const file = isDir ? join(path, RESULT_FILE) : path;
  let res: unknown;
  try {
    res = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new UsageError(`cannot read ${file}: ${(e as Error).message}`);
  }
  if (res === null || typeof res !== "object" || !Array.isArray((res as Result).cases))
    throw new Error(`${file} is not a result of claude plugin eval: it lists no cases`);
  return { res: res as Result, named: basename(dirname(resolve(file))) };
}

/** A tally with its money and its intervals rounded, for --json. */
const rounded = (t: Tally, c: Compared | null): unknown => {
  const r4 = (x: number): number => roundHalfEven(x, 4);
  const diff = (d: Diff | null): Diff | null =>
    d && {
      ...d,
      base: r4(d.base),
      now: r4(d.now),
      diff: r4(d.diff),
      low: d.low === null ? null : r4(d.low),
      high: d.high === null ? null : r4(d.high),
    };
  return {
    ...t,
    cost: r4(t.cost),
    skills: t.skills.map((s) => ({ ...s, cost: r4(s.cost) })),
    phrases: t.phrases.map((p) => ({ ...p, cost: r4(p.cost) })),
    ...(c && {
      compared: {
        ...c,
        skills: c.skills.map((s) => ({
          ...s,
          should: diff(s.should),
          should_not: diff(s.should_not),
        })),
      },
    }),
  };
};

export function run(argv: string[]): number {
  const { pos, opts } = parseArgs(argv, spec);
  if (pos.length !== 1) throw new UsageError(USAGE);
  if (opts.rows === true) allow(opts, ["rows", "name"], "jig fires <result> --rows [--name N]");
  const found = load(pos[0]!);
  const t = tally(found.res, text(opts, "name") ?? found.named);
  if (t.phrases.length === 0)
    throw new Error(`${pos[0]} holds no fire case: none has one tool_used grader on Skill`);
  if (t.left_out > 0) say(`${t.left_out} cases are not fire cases and are left out`);
  const ungraded = sum(t.phrases.map((p) => p.ungraded));
  if (ungraded > 0) warn(`${ungraded} runs have no verdict and are in neither count`);
  if (t.partial) warn("the run stopped early, so the counts cover the runs that started");
  if (opts.rows === true) {
    if (t.partial) throw new Error("a run that stopped early is not a record; run it again");
    for (const line of rows(t)) console.log(line);
    return 0;
  }
  let compared: Compared | null = null;
  const baseline = text(opts, "baseline");
  if (baseline !== undefined) {
    const other = load(baseline);
    const base = tally(other.res, other.named);
    compared = compare(t, base);
    if (compared.unpaired > 0)
      say(`${compared.unpaired} phrases have no pair in the other result and are left out`);
    if (base.model !== t.model)
      warn(
        `the baseline ran on ${base.model || "an unnamed model"} and this on ${t.model || "an unnamed model"}`,
      );
  }
  answer(opts.json === true, rounded(t, compared), () => [
    ...report(t),
    ...(compared ? comparison(compared) : []),
  ]);
  return 0;
}
