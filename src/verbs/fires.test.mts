// fires.test.mts: `jig fires` on result documents written to a temporary directory in the
// shape `claude plugin eval` writes them, cut to the fields the verb reads. No runner and
// no model: a case's runs are given as whether the skill was called in each.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import { COLUMNS, type Result, compare, phraseOf, run, tally } from "./fires.mts";
import { run as log } from "./log.mts";

const dir = mkdtempSync(join(tmpdir(), "jig-fires-"));
after(() => rmSync(dir, { recursive: true, force: true }));

type Case = NonNullable<Result["cases"]>[number];

/**
 * A fire case as the runner reports it. `called` is one entry per run: whether the skill
 * was called, or null for a run that ended with no verdict.
 */
function fireCase(
  skill: string,
  slug: string,
  expect: "fire" | "quiet",
  called: (boolean | null)[],
  prompt = `the phrase of ${skill}-${slug}`,
): Case {
  const quiet = expect === "quiet";
  return {
    name: `${skill}-${slug}`,
    dir: `evals/fires/${skill}/${slug}`,
    promptMarkdown: prompt,
    graders: [
      {
        name: quiet ? "quiet" : "fires",
        type: "tool_used",
        config: { tool: "Skill", ...(quiet ? { min: 0, max: 0 } : {}) },
      },
    ],
    arms: {
      with: called.map((c) => ({
        costUsd: 0.01,
        graders: c === null ? [] : [{ name: quiet ? "quiet" : "fires", passed: c !== quiet }],
      })),
    },
  };
}

const result = (cases: Case[], model = "sonnet"): Result => ({
  claudeVersion: "2.1.327",
  startedAt: "2026-12-07T11:44:09.860Z",
  partial: false,
  suite: { modelOverride: model, plugins: [{ name: "demo", version: "0.1.0" }] },
  cases,
});

/** `res` written as the runner writes it, under a directory called `named`; the directory. */
function saved(named: string, res: unknown): string {
  const at = join(dir, named);
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, "aggregate-result.json"), JSON.stringify(res));
  return at;
}

/** `run` with stdout and stderr captured, each console call a line. */
function fires(argv: string[]): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(...l.split("\n"));
  console.error = (l: string) => err.push(l);
  try {
    return { code: run(argv), out, err };
  } finally {
    console.log = log;
    console.error = error;
  }
}

const BASE = result([
  fireCase("audit", "built-right", "fire", [true, true, true]),
  fireCase("audit", "take-a-look", "fire", [true, true, false]),
  fireCase("audit", "not-npm-audit", "quiet", [false, false, false]),
  fireCase("retro", "where-stuck", "fire", [true, true, true]),
  fireCase("retro", "not-sprint", "quiet", [false, true, false]),
]);

describe("a case as a fire case", () => {
  test("one grader on Skill that asks for the call should fire, one capped at 0 should not", () => {
    assert.equal(phraseOf(fireCase("a", "x", "fire", []))?.expect, "fire");
    assert.equal(phraseOf(fireCase("a", "x", "quiet", []))?.expect, "quiet");
  });

  test("the skill is the directory the case sits in", () => {
    assert.equal(
      phraseOf(fireCase("impact-recap", "fun-stats", "fire", []))?.skill,
      "impact-recap",
    );
  });

  test("a quiet grader that failed is a call, and a run with no verdict is neither", () => {
    const p = phraseOf(fireCase("a", "x", "quiet", [true, false, null]))!;
    assert.deepEqual([p.runs, p.fired, p.ungraded], [2, 1, 1]);
    assert.ok(Math.abs(p.cost - 0.03) < 1e-9);
  });

  test("no grader on Skill, two of them, or one that passes either way is not a fire case", () => {
    const skill = { name: "fires", type: "tool_used", config: { tool: "Skill" } };
    assert.equal(phraseOf({ name: "x", graders: [{ name: "g", type: "llm" }] }), null);
    assert.equal(phraseOf({ name: "x", graders: [skill, { ...skill, name: "again" }] }), null);
    assert.equal(
      phraseOf({ name: "x", graders: [{ ...skill, config: { tool: "Skill", min: 0 } }] }),
      null,
    );
    assert.equal(
      phraseOf({
        name: "x",
        graders: [{ name: "g", type: "tool_used", config: { tool: "Bash" } }],
      }),
      null,
    );
  });
});

describe("the tally", () => {
  test("counts runs per skill, when it should and when it should not", () => {
    const t = tally(BASE, "main");
    assert.deepEqual(
      t.skills.map((s) => [s.skill, s.phrases, s.should, s.fired, s.should_not, s.misfired]),
      [
        ["audit", 3, 6, 5, 3, 0],
        ["retro", 2, 3, 3, 3, 1],
      ],
    );
    assert.equal(t.runs, 15);
    assert.deepEqual(
      [t.plugin, t.version, t.model, t.claude],
      ["demo", "0.1.0", "sonnet", "2.1.327"],
    );
    assert.equal(t.date, "2026-12-07");
  });

  test("the answer is a line per skill, then the phrases that went the other way", () => {
    const { code, out, err } = fires([saved("main", BASE)]);
    assert.equal(code, 0);
    assert.deepEqual(err, []);
    assert.deepEqual(out, [
      "main: demo 0.1.0 · sonnet · 2026-12-07 · 15 runs · $0.15",
      "",
      "skill  phrases  fired when it should  fired when it should not   cost",
      "audit        3              5/6  83%                  0/3   0%  $0.09",
      "retro        2              3/3 100%                  1/3  33%  $0.06",
      "all          5              8/9  89%                  1/6  17%  $0.15",
      "",
      "not as its case says:",
      "  audit-take-a-look        should fire,  fired 2/3",
      "  retro-not-sprint   should stay quiet,  fired 1/3",
    ]);
  });

  test("one skill gets no line for all, and nothing is listed when every phrase held", () => {
    const { out } = fires([saved("one", result([fireCase("draw", "bars", "fire", [true])]))]);
    assert.deepEqual(out.slice(2), [
      "skill  phrases  fired when it should  fired when it should not   cost",
      "draw         1              1/1 100%                  0/0    -  $0.01",
    ]);
  });

  test("cases that are not fire cases, runs with no verdict and a run cut short go to stderr", () => {
    const res = {
      ...result([
        fireCase("audit", "built-right", "fire", [true, null]),
        { name: "quality", dir: "evals/quality", graders: [{ name: "criteria", type: "llm" }] },
      ]),
      partial: true,
    };
    const { out, err } = fires([saved("mixed", res)]);
    assert.deepEqual(err, [
      "· 1 cases are not fire cases and are left out",
      "! 1 runs have no verdict and are in neither count",
      "! the run stopped early, so the counts cover the runs that started",
    ]);
    assert.match(out[3]!, /^audit +1 +1\/1 100%/);
  });

  test("--json is the tally with its phrases, money rounded", () => {
    const { out } = fires([saved("main", BASE), "--json", "--name", "kept"]);
    const got = JSON.parse(out.join("\n"));
    assert.equal(got.name, "kept");
    assert.equal(got.cost, 0.15);
    assert.deepEqual(got.skills[1], {
      skill: "retro",
      phrases: 2,
      should: 3,
      fired: 3,
      should_not: 3,
      misfired: 1,
      ungraded: 0,
      cost: 0.06,
    });
    assert.equal(got.phrases.length, 5);
    assert.equal(got.compared, undefined);
  });

  test("the result is named after its directory, a file or the directory given", () => {
    const at = saved("2026-12-07T11-44-09-860Z", BASE);
    assert.match(fires([at]).out[0]!, /^2026-12-07T11-44-09-860Z: /);
    assert.match(fires([join(at, "aggregate-result.json")]).out[0]!, /^2026-12-07T11-44-09-860Z: /);
  });
});

describe("--rows", () => {
  test("prints a row per skill under the header, every row as wide as it", () => {
    const { out, err } = fires([saved("main", BASE), "--rows", "--name", "main\t8664d54"]);
    assert.deepEqual(err, []);
    assert.equal(out[0], COLUMNS.join("\t"));
    assert.deepEqual(out.slice(1), [
      "2026-12-07\tmain 8664d54\tdemo\t0.1.0\tsonnet\t2.1.327\taudit\t3\t6\t5\t3\t0\t0\t0.0900",
      "2026-12-07\tmain 8664d54\tdemo\t0.1.0\tsonnet\t2.1.327\tretro\t2\t3\t3\t3\t1\t0\t0.0600",
    ]);
  });

  test("the rows are a file the log verb imports and tallies", () => {
    const env = { ...process.env, XDG_STATE_HOME: join(dir, "state") };
    const file = join(dir, "rows.tsv");
    writeFileSync(file, `${fires([saved("main", BASE), "--rows"]).out.join("\n")}\n`);
    const quiet = <T,>(fn: () => T): T => {
      const error = console.error;
      console.error = () => {};
      try {
        return fn();
      } finally {
        console.error = error;
      }
    };
    assert.equal(
      quiet(() => log(["fires", "import", file], env)),
      0,
    );
    assert.equal(
      quiet(() => log(["fires", "import", file], env)),
      0,
    );
    const kept = readFileSync(join(dir, "state", "jig", "log", "fires.tsv"), "utf8");
    assert.equal(kept.split("\n").filter(Boolean).length, 5);
    assert.equal(kept.split("\n")[0], COLUMNS.join("\t"));
  });

  test("a run that stopped early is not printed as rows", () => {
    const cut = saved("cut", { ...BASE, partial: true });
    assert.throws(() => fires([cut, "--rows"]), /stopped early is not a record/);
  });

  test("takes --name and nothing else", () => {
    const at = saved("main", BASE);
    assert.throws(() => fires([at, "--rows", "--json"]), UsageError);
    assert.throws(() => fires([at, "--rows", "--baseline", at]), UsageError);
  });
});

describe("--baseline", () => {
  const worse = result([
    fireCase("audit", "built-right", "fire", [false, false, false]),
    fireCase("audit", "take-a-look", "fire", [false, false, false]),
    fireCase("audit", "not-npm-audit", "quiet", [false, false, false]),
    fireCase("retro", "where-stuck", "fire", [true, true, true]),
    fireCase("retro", "not-sprint", "quiet", [false, true, false]),
  ]);

  test("pairs by phrase and prints each side's share before and now with the difference", () => {
    const { out, err } = fires([saved("worse", worse), "--baseline", saved("main", BASE)]);
    assert.deepEqual(err, []);
    assert.deepEqual(out.slice(out.findIndex((l) => l.startsWith("paired against"))), [
      "paired against main by phrase: the share of runs that fired, before → now,",
      "and the mean difference [95% interval]",
      "fired when it should",
      "  audit  2 phrases   83% →   0%  -0.83 [-1.00,+1.00]",
      "  retro  1 phrases  100% → 100%  +0.00",
      "fired when it should not",
      "  audit  1 phrases    0% →   0%  +0.00",
      "  retro  1 phrases   33% →  33%  +0.00",
      "not told from noise",
      "  audit, fired when it should: 2 phrases, about 6 would tell a difference this size",
    ]);
  });

  test("a difference that is told, or none at all, adds no line under the block", () => {
    const six = (called: boolean): ReturnType<typeof fireCase>[] =>
      ["a", "b", "c", "d", "e", "f"].map((slug) => fireCase("audit", slug, "fire", [called]));
    const { out } = fires([
      saved("silent", result(six(false))),
      "--baseline",
      saved("loud", result(six(true))),
    ]);
    assert.deepEqual(out.slice(out.indexOf("fired when it should")), [
      "fired when it should",
      "  audit  6 phrases  100% →   0%  -1.00 [-1.00,-1.00]",
    ]);
    const same = fires([
      saved("loud", result(six(true))),
      "--baseline",
      saved("loud", result(six(true))),
    ]);
    assert.ok(!same.out.includes("not told from noise"));
  });

  test("two phrases that differ span all a share can move, and one phrase has no interval", () => {
    const c = compare(tally(worse, "worse"), tally(BASE, "main"));
    const audit = c.skills.find((s) => s.skill === "audit")!;
    // Down by 1 and by 2/3: t at one degree of freedom reaches past both ends of a share.
    assert.deepEqual([audit.should!.low, audit.should!.high], [-1, 1]);
    assert.deepEqual([audit.should_not!.low, audit.should_not!.high], [null, null]);
    assert.equal(c.unpaired, 0);
  });

  test("a phrase whose text changed, or that one result lacks, is left out and counted", () => {
    const now = result([
      fireCase("audit", "built-right", "fire", [true], "a reworded phrase"),
      fireCase("audit", "take-a-look", "fire", [false]),
      fireCase("audit", "new-phrase", "fire", [true]),
    ]);
    const c = compare(tally(now, "now"), tally(BASE, "main"));
    // take-a-look pairs. built-right and new-phrase here do not, nor do the baseline's
    // built-right and not-npm-audit; its retro phrases were not asked for and do not count.
    assert.equal(c.unpaired, 4);
    assert.equal(c.skills[0]!.should!.pairs, 1);
    assert.equal(c.skills[0]!.should_not, null);
    const { out, err } = fires([saved("now", now), "--baseline", saved("main", BASE)]);
    assert.deepEqual(err, ["· 4 phrases have no pair in the other result and are left out"]);
    // One phrase shows no spread: its difference stands alone and no size is named from it.
    assert.deepEqual(out.slice(out.indexOf("fired when it should")), [
      "fired when it should",
      "  audit  1 phrases   67% →   0%  -0.67",
      "not told from noise",
      "  audit, fired when it should: 1 phrase shows no spread to size by, and 6 are the least that tell anything",
    ]);
  });

  test("one skill run against a whole baseline pairs all of its phrases and misses none", () => {
    const audit = result(BASE.cases!.filter((c) => c.name!.startsWith("audit-")));
    const c = compare(tally(audit, "audit-only"), tally(BASE, "main"));
    assert.equal(c.unpaired, 0);
    assert.deepEqual(
      c.skills.map((s) => s.skill),
      ["audit"],
    );
  });

  test("two models are named, since the difference is then the model's too", () => {
    const { err } = fires([
      saved("haiku", result(BASE.cases!, "haiku")),
      "--baseline",
      saved("main", BASE),
    ]);
    assert.deepEqual(err, ["! the baseline ran on sonnet and this on haiku"]);
  });

  test("--json carries the comparison beside the tally", () => {
    const { out } = fires([saved("worse", worse), "--baseline", saved("main", BASE), "--json"]);
    const got = JSON.parse(out.join("\n"));
    assert.equal(got.compared.baseline, "main");
    assert.deepEqual(got.compared.skills[0].should, {
      pairs: 2,
      base: 0.8333,
      now: 0,
      diff: -0.8333,
      low: -1,
      high: 1,
      verdict: "too few",
      need: 6,
    });
  });
});

describe("what it refuses", () => {
  test("no result, or two, is a usage error", () => {
    assert.throws(() => fires([]), UsageError);
    assert.throws(() => fires(["a", "b"]), UsageError);
  });

  test("a file it cannot read is a usage error naming it", () => {
    assert.throws(() => fires([join(dir, "nowhere")]), /cannot read .*nowhere/);
    assert.throws(
      () => fires([saved("empty-dir", BASE), "--baseline", join(dir, "nowhere")]),
      UsageError,
    );
  });

  test("a document that is not the runner's, or holds no fire case, is a failure", () => {
    assert.throws(
      () => fires([saved("other", { hello: 1 })]),
      /not a result of claude plugin eval/,
    );
    assert.throws(
      () => fires([saved("none", result([{ name: "q", graders: [{ name: "g", type: "llm" }] }]))]),
      /holds no fire case/,
    );
  });
});
