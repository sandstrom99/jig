// contract.test.mts: the verb contract of design §9, held in one place. A verb's flags are
// declared once, in the `spec` it hands parseArgs, and every place that teaches the verb
// has to agree with it:
//
//   - its header, which is its --help: the synopsis names every flag the spec declares and
//     no other, so a flag added without its line in the header fails here;
//   - the README's verb table: one row per verb, and no row for a verb that does not exist;
//   - design §4's table: a row per verb, and no flag a verb lacks, though a row may name
//     a verb still planned;
//   - the plugin's Markdown and the README: a code span or a fenced line that opens with
//     `jig <word>` names a verb, and every flag after it is one that verb takes.
//
// The docs are prose, so nothing else fails when a verb is renamed or a flag written down
// before it is built, and an agent told to run it gets `unknown option` with no way to
// tell a typo from a missing feature.

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { ArgSpec } from "./lib/args.mts";
import { ROOT } from "./lib/paths.mts";
import { VERBS, header } from "./verbs/index.mts";

const read = (...path: string[]): string => readFileSync(join(ROOT, ...path), "utf8");

const names = new Set(VERBS.map((v) => v.name));
const flagsOf = (spec: ArgSpec): string[] => [
  ...(spec.bool ?? []),
  ...(spec.value ?? []),
  ...(spec.list ?? []),
  ...(spec.multi ?? []),
  ...(spec.optional ?? []),
];
const specs = new Map(VERBS.map((v) => [v.name, new Set(flagsOf(v.spec))]));
const sorted = (list: Iterable<string>): string[] => [...new Set(list)].sort();

/**
 * Every `--flag` in a text, by name, `--x=y` as `x`. A placeholder's brackets go and its
 * flags stay, so `[--json]` is `json`. `--help` is the shell's, answered before any verb.
 */
const flags = (text: string): string[] =>
  [...text.replace(/[<>[\]]/g, " ").matchAll(/--([a-z][a-z-]*)/g)]
    .map((m) => m[1]!)
    .filter((f) => f !== "help");

/** The verb a piece of code invokes, when it opens with `jig <word>`. */
const invokes = (code: string): string | undefined => /^jig ([a-z][a-z-]*)/.exec(code)?.[1];

/** The flags `code` names that `verb` does not take. */
const unknownFlags = (verb: string, code: string): string[] =>
  flags(code).filter((f) => !specs.get(verb)!.has(f));

/** The text from `heading` to the next `## ` heading. */
function section(text: string, heading: string, where: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  assert.ok(start >= 0, `${where} has no "${heading}"`);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end < 0 ? undefined : end);
}

/** A table's body rows, as the verb its first cell opens with and that cell. */
function tableRows(text: string, where: string): { verb: string; cell: string }[] {
  const rows = text.split("\n").filter((l) => l.startsWith("|"));
  assert.ok(rows.length > 2, `${where} has a table with rows`);
  return rows.slice(2).map((row) => {
    // `\|` is a pipe inside a cell, as in `jig eval <agent> cases \| run`.
    const cell = row.split(/(?<!\\)\|/)[1]!.trim();
    const m = /^`jig ([a-z][a-z-]*)(?: |`)/.exec(cell);
    assert.ok(m, `${where}: a row opens with a code span \`jig <verb>\`: ${cell}`);
    return { verb: m[1]!, cell };
  });
}

/** Each piece of code in a Markdown text: every line of a fenced block, then every inline span. */
function codeOf(text: string): string[] {
  const code: string[] = [];
  const prose = text.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, block: string) => {
    for (const line of block.split("\n")) code.push(line.trim());
    return " ";
  });
  for (const m of prose.matchAll(/`([^`\n]+)`/g)) code.push(m[1]!.trim());
  return code;
}

describe("a verb's header restates its spec", () => {
  for (const verb of VERBS) {
    test(`jig ${verb.name}`, () => {
      const lines = header(verb.name).split("\n");
      assert.match(lines[0]!, new RegExp(`^jig ${verb.name} — `));
      const synopsis = lines.slice(1).filter((l) => l.trim().startsWith(`jig ${verb.name}`));
      assert.ok(synopsis.length > 0, `jig ${verb.name} has a synopsis line`);
      assert.deepEqual(sorted(flags(synopsis.join("\n"))), sorted(flagsOf(verb.spec)));
    });
  }
});

describe("the README's verb table", () => {
  const rows = tableRows(section(read("README.md"), "## Verbs", "README.md"), "README.md");

  test("has exactly one row per verb", () => {
    for (const verb of names)
      assert.equal(rows.filter((r) => r.verb === verb).length, 1, `rows for jig ${verb}`);
  });

  test("names only verbs that exist, with flags they take", () => {
    for (const { verb, cell } of rows) {
      assert.ok(names.has(verb), `README.md names jig ${verb}, which is not a verb`);
      assert.deepEqual(unknownFlags(verb, cell), [], `README.md: ${cell}`);
    }
  });
});

describe("design §4's verb table", () => {
  const rows = tableRows(
    section(read("docs", "design.md"), "## 4. The verbs", "docs/design.md"),
    "design §4",
  );

  test("has a row for every verb", () => {
    for (const verb of names)
      assert.ok(
        rows.some((r) => r.verb === verb),
        `design §4 has no row for jig ${verb}`,
      );
  });

  test("names only flags an existing verb takes", () => {
    for (const { verb, cell } of rows)
      if (names.has(verb)) assert.deepEqual(unknownFlags(verb, cell), [], `design §4: ${cell}`);
  });
});

/** Every Markdown file under plugins/jig/, relative to ROOT; none before the plugin exists. */
function pluginDocs(): string[] {
  const dir = join(ROOT, "plugins", "jig");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".md"))
    .map((f) => join("plugins", "jig", f));
}

describe("the docs name verbs and flags that exist", () => {
  for (const doc of ["README.md", ...pluginDocs()]) {
    test(doc, () => {
      for (const code of codeOf(read(doc))) {
        const verb = invokes(code);
        if (verb === undefined) continue;
        assert.ok(names.has(verb), `${doc}: ${code} names jig ${verb}, which is not a verb`);
        assert.deepEqual(unknownFlags(verb, code), [], `${doc}: ${code}`);
      }
    });
  }
});
