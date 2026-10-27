// loc.test.mts: `jig loc` on a repository the test makes, counted by a fake `cloc` on PATH
// that takes a file's non-blank lines as its code, so nothing here depends on the machine
// having cloc or on cloc's own counting. The golden tests hold the JSON to what loc.py, the
// script this verb replaced, printed for the same fixture: run once with python3 behind the
// same fake, pasted in as it was, less the commit hash and the map path, which vary.

import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import { ROOT } from "../lib/paths.mts";
import { runSync, which } from "../lib/proc.mts";
import { type Report, loadMap, markedGenerated, pct, run } from "./loc.mts";

const MAIN = join(ROOT, "src", "main.mts");
const TMP = realpathSync(mkdtempSync(join(tmpdir(), "jig-loc-")));
after(() => rmSync(TMP, { recursive: true, force: true }));

// The fixture commits in a repository of its own. Run from a git hook, git's location
// variables would aim that at the repository being pushed; proc.mts drops them, and this
// holds that it did before anything is written.
before(() => {
  const outside = runSync("git", ["-C", TMP, "rev-parse", "--absolute-git-dir"]);
  assert.notEqual(outside.status, 0, `git sees ${outside.stdout.trim()} from ${TMP}`);
});

/** git with an identity and no signing, whatever the machine's config says. */
function git(cwd: string, ...args: string[]): string {
  const r = runSync(
    "git",
    [
      "-c",
      "user.name=jig",
      "-c",
      "user.email=jig@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd },
  );
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

const lines = (tag: string, n: number): string =>
  Array.from({ length: n }, (_, i) => `${tag} ${i + 1}\n`).join("");

/**
 * The fixture: an app with a generated file and a test, a backend with a test, tooling, a
 * header-marked file the map rescues and one it does not, a lock file, a vendored library,
 * two files no area matches, and a symlink, which is skipped.
 */
const FILES: [string, string][] = [
  ["README.md", lines("r", 7)],
  ["app/lib/a.dart", lines("a", 10)],
  ["app/lib/b.g.dart", lines("g", 3)],
  ["app/lib/c.dart", "x\n\ny\n\nz\n"],
  ["app/test/a_test.dart", lines("t", 4)],
  ["backend/convex/f.ts", lines("f", 6)],
  ["backend/convex/f.test.ts", lines("ft", 3)],
  ["bin/run.sh", lines("s", 3)],
  ["docs/gen.md", "<!-- DO NOT EDIT: generated from source -->\ngen 2\n"],
  ["notes/plan.md", lines("p", 4)],
  ["package-lock.json", lines("l", 5)],
  ["tools/kb/x.ts", lines("x", 6)],
  ["tools/README.md", "<!-- This file is generated -->\ntools 2\n"],
  ["vendor/lib.js", lines("v", 20)],
];

const MAP = {
  generated: ["^gen/"],
  notGenerated: ["^tools/README\\.md$"],
  areas: [
    {
      name: "App",
      match: ["^app/"],
      areas: [
        { name: "Lib", match: ["^app/lib/"] },
        { name: "Tests", match: ["^app/test/"] },
        { name: "Config", match: ["."] },
      ],
    },
    { name: "Backend", match: ["^backend/"] },
    { name: "Tooling", match: ["^tools/", "^bin/", "^package-lock"] },
  ],
};

function buildRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  for (const [path, text] of FILES) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  symlinkSync("app/lib/a.dart", join(dir, "link.dart"));
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "init");
}

/** A `cloc` that counts non-blank lines, names a language by extension and logs its argv. */
function fakeCloc(bin: string): void {
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "cloc"),
    `#!${process.execPath}
const fs = require("node:fs");
if (process.env.FAKE_CLOC_LOG) fs.appendFileSync(process.env.FAKE_CLOC_LOG, process.argv.slice(2).join(" ") + "\\n");
if (process.env.FAKE_CLOC_FAIL) { process.stderr.write("boom\\n"); process.exit(3); }
const LANG = { dart: "Dart", ts: "TypeScript", js: "JavaScript", json: "JSON", md: "Markdown", sh: "Bourne Shell" };
const out = { header: { cloc_version: "fake" } };
for (const path of fs.readFileSync(0, "utf8").split("\\n").filter(Boolean)) {
  const lang = LANG[path.split(".").pop()];
  if (!lang) continue;
  let text;
  try { text = fs.readFileSync(path, "utf8"); } catch { continue; }
  const lines = text.split("\\n");
  if (lines.at(-1) === "") lines.pop();
  const code = lines.filter((l) => l.trim() !== "").length;
  out[path] = { blank: lines.length - code, comment: 0, code, language: lang };
}
out.SUM = { blank: 0, comment: 0, code: 0, nFiles: Object.keys(out).length - 1 };
process.stdout.write(JSON.stringify(out, null, 1) + "\\n");
`,
  );
  chmodSync(join(bin, "cloc"), 0o755);
}

const REPO = join(TMP, "fixture");
const BIN = join(TMP, "bin");
const CONFIG = join(TMP, "config");
const MAP_FILE = join(TMP, "map.json");
const CLOC_LOG = join(TMP, "cloc.log");
buildRepo(REPO);
fakeCloc(BIN);
writeFileSync(MAP_FILE, JSON.stringify(MAP));

/** An environment with the fake cloc first on PATH and jig's config under TMP. */
const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  ...process.env,
  PATH: `${BIN}${delimiter}${process.env.PATH}`,
  XDG_CONFIG_HOME: CONFIG,
  FAKE_CLOC_LOG: CLOC_LOG,
  ...extra,
});

/** `run` with stdout and stderr captured line by line. */
function loc(argv: string[], e = env()): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(...l.split("\n"));
  console.error = (l: string) => err.push(l);
  try {
    return { code: run(["--repo", REPO, ...argv], e), out, err };
  } finally {
    console.log = log;
    console.error = error;
  }
}

/** The report `jig loc … --json` printed, less what varies between runs. */
function report(argv: string[], e = env()): Omit<Report, "head" | "map"> {
  const { code, out } = loc([...argv, "--json"], e);
  assert.equal(code, 0);
  const { head, map, ...rest } = JSON.parse(out.join("\n")) as Report;
  assert.match(head, /^[0-9a-f]{7,}$/);
  assert.ok(map === null || typeof map === "string");
  return rest;
}

const GOLDEN = {
  repo: "fixture",
  branch: "main",
  scope: "fixture",
  total: 48,
  files: 10,
  tests: 7,
  areas: [
    { name: "App", code: 17, files: 3, tests: 4, languages: { Dart: 17 } },
    {
      name: "Tooling",
      code: 11,
      files: 3,
      tests: 0,
      languages: { TypeScript: 6, Shell: 3, Markdown: 2 },
    },
    { name: "Backend", code: 9, files: 2, tests: 3, languages: { TypeScript: 9 } },
    { name: "Other", code: 11, files: 2, tests: 0, languages: { Markdown: 11 } },
  ],
  languages: [
    { name: "Dart", code: 17, files: 3 },
    { name: "TypeScript", code: 15, files: 3 },
    { name: "Markdown", code: 13, files: 3 },
    { name: "Shell", code: 3, files: 1 },
  ],
  vendored: { code: 20, roots: { vendor: 20 } },
  generated: { code: 10, files: 3 },
  unmatched: ["README.md", "notes/plan.md"],
};

test("golden: jig loc --json agrees with loc.py --json on the fixture", () => {
  // python3 -I loc.py --map map.json --json, in the fixture, behind the same fake cloc.
  assert.deepEqual(report(["--map", MAP_FILE]), GOLDEN);
});

test("the panels are bars input: areas largest first with Other last, tested areas, languages", () => {
  const { code, out } = loc(["--map", MAP_FILE]);
  assert.equal(code, 0);
  assert.deepEqual(out, [
    "BY AREA",
    "App 17",
    "Tooling 11",
    "Backend 9",
    "Other 11",
    "",
    "TESTS BY AREA",
    "App 4",
    "Backend 3",
    "",
    "BY LANGUAGE",
    "Dart 17",
    "TypeScript 15",
    "Markdown 13",
    "Shell 3",
  ]);
});

test("the header, the totals, what was not counted and the map go to stderr; unmatched files warn", () => {
  const { err } = loc(["--map", MAP_FILE]);
  assert.match(err[0]!, /^· fixture @ [0-9a-f]{7,} \(main\)$/);
  assert.deepEqual(err.slice(1), [
    "· 48 lines of code in 10 files · 15% of it tests",
    "· not counted: vendored 20 (vendor 20) · generated 10 in 3 files",
    `· areas from ${MAP_FILE}`,
    "! unmatched: 2 files in Other, e.g. README.md, notes/plan.md",
  ]);
});

test("cloc is asked by file, as JSON, over the list on stdin, for every file but the symlink", () => {
  rmSync(CLOC_LOG, { force: true });
  loc(["--map", MAP_FILE]);
  assert.equal(
    runSync("cat", [CLOC_LOG]).stdout,
    "--list-file=- --by-file --json --quiet --skip-uniqueness\n",
  );
  // Fourteen tracked files and a symlink; the symlink is a kept Dart file to cloc, so its
  // absence from the count is what shows it was never handed over.
  assert.equal(GOLDEN.files + GOLDEN.generated.files + 1, FILES.length);
});

test("golden: --area drills into the map, and the sub-areas are what loc.py printed", () => {
  // python3 -I loc.py --map map.json --area App --json
  assert.deepEqual(report(["--map", MAP_FILE, "--area", "app"]), {
    ...GOLDEN,
    scope: "fixture › App",
    total: 17,
    files: 3,
    tests: 4,
    areas: [
      { name: "Lib", code: 13, files: 2, tests: 0, languages: { Dart: 13 } },
      { name: "Tests", code: 4, files: 1, tests: 4, languages: { Dart: 4 } },
    ],
    languages: [{ name: "Dart", code: 17, files: 3 }],
    vendored: { code: 0, roots: {} },
    generated: { code: 3, files: 1 },
    unmatched: [],
  });
});

test("golden: --path with no map groups by the prefix's children, as loc.py did", () => {
  // python3 -I loc.py --path backend --json
  assert.deepEqual(report(["--path", "backend"]), {
    ...GOLDEN,
    scope: "fixture › backend",
    total: 9,
    files: 2,
    tests: 3,
    areas: [{ name: "convex/", code: 9, files: 2, tests: 3, languages: { TypeScript: 9 } }],
    languages: [{ name: "TypeScript", code: 9, files: 2 }],
    vendored: { code: 0, roots: {} },
    generated: { code: 0, files: 0 },
    unmatched: [],
  });
});

test("with no map, each top-level directory is an area and the root's files are one", () => {
  // Without the map's notGenerated, the header-marked tools/README.md is generated too.
  const { out, err } = loc([]);
  assert.deepEqual(out.slice(0, 7), [
    "BY AREA",
    "app/ 17",
    "backend/ 9",
    "(top-level files) 7",
    "tools/ 6",
    "notes/ 4",
    "bin/ 3",
  ]);
  assert.ok(err.includes("· areas from top-level directories (no map yet)"), err.join("\n"));
});

test("the default map is <config>/jig/loc/<repo>.json, and --map wins over it", () => {
  const dir = join(CONFIG, "jig", "loc");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "fixture.json"),
    JSON.stringify({ areas: [{ name: "All", match: ["."] }] }),
  );
  try {
    const { out, err } = loc([]);
    assert.deepEqual(out.slice(0, 2), ["BY AREA", "All 46"]);
    assert.ok(err.includes(`· areas from ${join(dir, "fixture.json")}`));
    assert.deepEqual(report(["--map", MAP_FILE]), GOLDEN);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--files lists one area's files, largest first, as one panel; --json as rows", () => {
  const { out } = loc(["--map", MAP_FILE, "--files", "tooling"]);
  assert.deepEqual(out, [
    "FILES IN Tooling",
    "tools/kb/x.ts 6",
    "bin/run.sh 3",
    "tools/README.md 2",
  ]);
  const { out: json } = loc(["--map", MAP_FILE, "--files", "Other", "--json"]);
  assert.deepEqual(JSON.parse(json.join("\n")), [
    { path: "README.md", code: 7 },
    { path: "notes/plan.md", code: 4 },
  ]);
  const empty = loc(["--map", MAP_FILE, "--files", "Nowhere"]);
  assert.deepEqual(empty.out, []);
  assert.ok(empty.err.includes("! no files landed in Nowhere"));
});

test("an area the map lacks is a usage error naming the areas at that level", () => {
  assert.throws(() => loc(["--map", MAP_FILE, "--area", "Web"]), {
    message: 'no area "Web" here; areas are: App, Backend, Tooling',
  });
  assert.throws(() => loc(["--map", MAP_FILE, "--area", "App/Web"]), {
    message: 'no area "Web" here; areas are: Lib, Tests, Config',
  });
  assert.throws(() => loc(["--area", "App"]), {
    message: 'no area "App" here; areas are: none',
  });
  assert.throws(() => loc(["extra"]), UsageError);
});

test("a directory that is no repository is a usage error", () => {
  assert.throws(() => run(["--repo", join(TMP, "bin")], env()), UsageError);
});

test("without cloc on PATH the run fails and says so", () => {
  const gitDir = dirname(which("git")!);
  const e = env({ PATH: gitDir });
  assert.equal(which("cloc", e), null, `this test needs a PATH without cloc: ${gitDir}`);
  assert.throws(() => loc([], e), { message: "cloc is not on PATH; jig loc counts with it" });
});

test("a cloc that fails is reported with its own words", () => {
  assert.throws(() => loc([], env({ FAKE_CLOC_FAIL: "1" })), { message: "cloc failed: boom" });
});

test("a map that is not JSON, not an object or holds a nameless area is refused", () => {
  const bad = (name: string, text: string): string => {
    const p = join(TMP, name);
    writeFileSync(p, text);
    return p;
  };
  assert.throws(() => loadMap(bad("a.json", "{")), /cannot read map .*a\.json/);
  assert.throws(() => loadMap(bad("b.json", "[]")), /a map is a JSON object/);
  assert.throws(
    () => loadMap(bad("c.json", '{"areas": [{"match": ["."]}]}')),
    /an area has a name/,
  );
  assert.throws(
    () => loadMap(bad("d.json", '{"generated": "x"}')),
    /generated is a list of regexes/,
  );
  assert.throws(() => loadMap(join(TMP, "missing.json")), /cannot read map/);
  assert.deepEqual(loadMap(MAP_FILE), MAP);
});

test("a header marks a file generated; a binary file and a missing one never do", () => {
  assert.equal(markedGenerated(join(REPO, "docs", "gen.md")), true);
  assert.equal(markedGenerated(join(REPO, "tools", "README.md")), true);
  assert.equal(markedGenerated(join(REPO, "README.md")), false);
  const bin = join(TMP, "blob");
  writeFileSync(bin, Buffer.from([0x40, 0x67, 0x65, 0x6e, 0x00, 0x01]));
  assert.equal(markedGenerated(bin), false);
  assert.equal(markedGenerated(join(TMP, "nothing")), false);
});

test("pct rounds to a whole percent, half to even, and never rounds a share away", () => {
  assert.equal(pct(7, 48), "15%");
  assert.equal(pct(1, 8), "12%");
  assert.equal(pct(1, 300), "<1%");
  assert.equal(pct(0, 300), "0%");
  assert.equal(pct(0, 0), "–");
});

test("the CLI keeps stdout clean under --json, and exits 2 outside a repository", () => {
  const r = runSync(process.execPath, [MAIN, "loc", "--repo", REPO, "--map", MAP_FILE, "--json"], {
    env: env(),
  });
  assert.equal(r.status, 0, r.stderr);
  const parsed = JSON.parse(r.stdout) as Report;
  assert.equal(parsed.total, 48);
  assert.match(r.stderr, /^· fixture @ /);
  const bad = runSync(process.execPath, [MAIN, "loc", "--repo", TMP], { env: env() });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /^✗ usage: not a git repository/);
});
