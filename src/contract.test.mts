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
//     `jig <word>` names a verb, and every flag after it is one that verb takes;
//   - a log the plugin declares: every `jig log <name> schema --columns` for it, and
//     design §5, name the same columns, and a COL= handed to its `append` is one of them.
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
    // `\|` is a pipe inside a cell, as in `jig eval where \| review cases \| run`.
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

/** A text with each line a backslash ends joined to the next, so a wrapped command reads whole. */
const unwrapped = (text: string): string => text.replace(/\\\n\s*/g, "");

// Two skills write one log, and nothing but its header says which columns it has: a skill
// that declares another list fails on the machine where the other skill ran first, and a
// column a skill fills before the header has it is refused by `append`, mid-report.
describe("a log the plugin declares has one header", () => {
  const declared = new Map<string, { doc: string; columns: string[] }[]>();
  const appends: { doc: string; log: string; code: string }[] = [];
  for (const doc of pluginDocs())
    for (const code of codeOf(unwrapped(read(doc)))) {
      const declare = /^jig log ([a-z][a-z0-9-]*) schema --columns[ =]([a-z0-9_,]+)/.exec(code);
      if (declare)
        declared.set(declare[1]!, [
          ...(declared.get(declare[1]!) ?? []),
          { doc, columns: declare[2]!.split(",") },
        ]);
      const append = /^jig log ([a-z][a-z0-9-]*) append /.exec(code);
      if (append) appends.push({ doc, log: append[1]!, code });
    }

  test("the plugin declares a log, so the tests below read something", () => {
    assert.ok(declared.size > 0, "no `jig log <name> schema --columns` under plugins/jig/");
  });

  test("every declaration of a log names the same columns", () => {
    for (const [log, all] of declared)
      for (const { doc, columns } of all)
        assert.deepEqual(columns, all[0]!.columns, `${doc} and ${all[0]!.doc} declare ${log}`);
  });

  test("an append to a declared log fills only its columns", () => {
    for (const { doc, log, code } of appends) {
      const columns = declared.get(log)?.[0]?.columns;
      if (columns === undefined) continue;
      const given = [...code.matchAll(/ ([a-z][a-z0-9_]*)=/g)].map((m) => m[1]!);
      assert.ok(given.length > 0, `${doc}: ${code} fills no column`);
      assert.deepEqual(
        given.filter((c) => !columns.includes(c)),
        [],
        `${doc}: ${code}`,
      );
    }
  });

  test("design §5 lists a declared log's columns in the same order", () => {
    const records = section(read("docs", "design.md"), "## 5. Records", "docs/design.md");
    for (const [log, all] of declared) {
      const listed = new RegExp(
        `The \`${log}\` log holds[^.]*\\.\\s+Its columns, in order:\\s*((?:\`[a-z0-9_]+\`,?\\s*)+)`,
      ).exec(records);
      assert.ok(listed, `design §5 has no "The \`${log}\` log holds … Its columns, in order: …"`);
      assert.deepEqual(
        [...listed[1]!.matchAll(/`([a-z0-9_]+)`/g)].map((m) => m[1]!),
        all[0]!.columns,
        `design §5 and ${all[0]!.doc} on the columns of ${log}`,
      );
    }
  });
});
