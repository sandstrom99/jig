// jig loc — lines of code in a tracked tree, by area and by language, as bars input.
//
//   jig loc [--repo DIR] [--map FILE] [--area NAME[/SUB…]] [--path PREFIX]… [--files AREA] [--json]
//
// Counts the tracked files of a git repository with `cloc`, which has to be on PATH;
// symlinks are skipped. Generated code is left out, vendored code is counted apart, and
// tests are counted inside each area. The built-in rules know lock files, `_generated/`,
// `*.g.dart`, protobuf output, Xcode project files, `dist/` and a header that says
// "generated" or "DO NOT EDIT" in a file's first 600 bytes; `vendor/`, `third_party/` and
// `node_modules/`; `test/`, `__tests__/`, `*_test.*` and `*.spec.*`.
//
// Areas come from a map, `--map FILE` or `~/.config/jig/loc/<repo>.json` when that exists,
// where <repo> is the name of the directory holding the git common directory, so a
// worktree uses its repository's map. With no map each top-level directory is an area.
// A map is JSON: {"generated": [regex…], "vendored": […], "tests": […], "notGenerated": […],
// "areas": [{"name", "match": [regex…], "areas": […]}]}, the regexes against the
// repository-relative path. The first area whose regex matches wins, at every level, and
// a file no area matches lands in `Other`. The map lives on the machine, never in the
// repository measured, because the grouping is the person's reading of the code.
//
// The answer is bars input, the panels `jig draw bars` draws: `BY AREA`, `TESTS BY AREA`
// for the areas that have tests, and `BY LANGUAGE`, each row `label lines`, the largest
// first; a language under half a percent folds into `N others`. `--area`
// narrows to one area of the map and lists its sub-areas, `--path` to a prefix, grouped
// by its subdirectories when there is no map, and `--files AREA` lists the files of one
// area with their lines, the per-file view of a tool's shape. The header, the totals, what
// was not counted and where the areas came from go to stderr; `--json` carries all of it,
// with each area's language mix.
//
// It exists because `cloc` answers by language only, counts lock files and generated code,
// and has no idea which directories are one thing. It is the size signal of the ladder,
// the count an audit reads beside what each file holds. A port of a Python script,
// `loc.py`; the numbers agree, the text view moved from hand-drawn bars to `jig draw`.

import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync } from "node:fs";
import { join } from "node:path";
import { type ArgSpec, list, onlyFlags, parseArgs, text } from "../lib/args.mts";
import { UsageError, answer, say, warn } from "../lib/cli.mts";
import { fixed } from "../lib/format.mts";
import { configDir } from "../lib/paths.mts";
import { runSync, which } from "../lib/proc.mts";
import { commonDir, git, repoName } from "../lib/repo.mts";
import { splitLines, strip } from "../lib/text.mts";

export const name = "loc";
export const summary = "lines of code in a tracked tree, by area and by language, as bars input";
export const spec: ArgSpec = {
  bool: ["json"],
  value: ["repo", "map", "area", "files"],
  multi: ["path"],
};

const USAGE =
  "jig loc [--repo DIR] [--map FILE] [--area NAME[/SUB…]] [--path PREFIX]… [--files AREA] [--json]";

const GENERATED = [
  String.raw`(^|/)(_generated|generated|__generated__)/`,
  String.raw`\.(g|freezed|gr|mocks|config|pb|pbenum|pbjson|pbserver)\.dart$`,
  String.raw`(_pb2(_grpc)?\.py|\.pb\.go|_grpc\.pb\.go|\.pb\.(cc|h)|_generated\.\w+)$`,
  String.raw`(^|/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|pubspec\.lock|` +
    String.raw`Podfile\.lock|Gemfile\.lock|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|composer\.lock|go\.sum|` +
    String.raw`mix\.lock|flake\.lock|Package\.resolved|gradle\.lockfile|deno\.lock)$`,
  String.raw`\.(min\.js|min\.css|map|snap)$`,
  String.raw`(^|/)__snapshots__/`,
  String.raw`\.(pbxproj|xcworkspacedata|xcscheme|xcsettings|storyboard|xib)$|IDEWorkspaceChecks\.plist$`,
  String.raw`\.xcassets/.*Contents\.json$`,
  String.raw`(^|/)GeneratedPluginRegistrant\.\w+$|\.iml$`,
  String.raw`(^|/)(dist|coverage)/`,
];
const VENDORED = [
  String.raw`(^|/)(vendor|vendored|third_party|third-party|external|extern|node_modules)/`,
];
const TESTS = [
  String.raw`(^|/)(tests?|__tests__|spec|specs|testing|e2e|integration_test)/`,
  String.raw`([._]test|\.spec|\.tests|-test)\.[^./]+$|_spec\.rb$`,
  String.raw`(^|/)test_[^/]+\.py$`,
  String.raw`(^|/)[^/]+Tests?\.(swift|kt|java|cs)$`,
];
const GENERATED_MARK = new RegExp(
  "@generated|DO NOT EDIT|GENERATED CODE|Code generated .* DO NOT EDIT|" +
    "auto-?generated (file|code|by)|This file (is|was) (automatically )?generated",
  "i",
);
const HEAD_BYTES = 600;
const LANG_ALIAS: Record<string, string> = {
  "Bourne Shell": "Shell",
  "Bourne Again Shell": "Shell",
  zsh: "Shell",
  "C/C++ Header": "C/C++ header",
};
/** Languages under this share of the total fold into one `N others` row. */
const SHOWN_SHARE = 0.005;
const SHOWN_MAX = 12;
const OTHER = "Other";

export type AreaSpec = { name: string; what?: string; match?: string[]; areas?: AreaSpec[] };
export type AreaMap = {
  generated?: string[];
  vendored?: string[];
  tests?: string[];
  notGenerated?: string[];
  areas?: AreaSpec[];
};
export type Area = { name: string; match: RegExp[]; areas: Area[] };
export type Rules = {
  generated: RegExp[];
  vendored: RegExp[];
  tests: RegExp[];
  notGenerated: RegExp[];
};
/** What cloc said of one file. */
export type Count = { language: string; code: number };
export type Counts = Map<string, Count>;

export type AreaRow = {
  name: string;
  code: number;
  files: number;
  tests: number;
  languages: Record<string, number>;
};
export type LangRow = { name: string; code: number; files: number };
export type Report = {
  repo: string;
  head: string;
  branch: string;
  scope: string;
  map: string | null;
  total: number;
  files: number;
  tests: number;
  areas: AreaRow[];
  languages: LangRow[];
  vendored: { code: number; roots: Record<string, number> };
  generated: { code: number; files: number };
  unmatched: string[];
};
export type FileRow = { path: string; area: string; code: number };

const compile = (patterns: string[]): RegExp[] => patterns.map((p) => new RegExp(p));
const hit = (path: string, res: RegExp[]): boolean => res.some((r) => r.test(path));

const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

/** An area's spec as read from JSON, held to its shape. */
function areaSpec(v: unknown, where: string): AreaSpec {
  if (v === null || typeof v !== "object" || Array.isArray(v))
    throw new Error(`${where}: an area is an object with a name`);
  const a = v as Record<string, unknown>;
  if (typeof a.name !== "string" || a.name === "") throw new Error(`${where}: an area has a name`);
  if (a.match !== undefined && !isStrings(a.match))
    throw new Error(`${where}: match of ${a.name} is a list of regexes`);
  if (a.areas !== undefined && !Array.isArray(a.areas))
    throw new Error(`${where}: areas of ${a.name} is a list`);
  const out: AreaSpec = { name: a.name };
  if (a.match !== undefined) out.match = a.match;
  if (a.areas !== undefined) out.areas = a.areas.map((x) => areaSpec(x, where));
  return out;
}

/** The map in `file`, typed at the read. */
export function loadMap(file: string): AreaMap {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`cannot read map ${file}: ${(e as Error).message}`);
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw new Error(`${file}: a map is a JSON object`);
  const m = raw as Record<string, unknown>;
  const map: AreaMap = {};
  for (const key of ["generated", "vendored", "tests", "notGenerated"] as const) {
    if (m[key] === undefined) continue;
    if (!isStrings(m[key])) throw new Error(`${file}: ${key} is a list of regexes`);
    map[key] = m[key];
  }
  if (m.areas !== undefined) {
    if (!Array.isArray(m.areas)) throw new Error(`${file}: areas is a list`);
    map.areas = m.areas.map((a) => areaSpec(a, file));
  }
  return map;
}

export const compileAreas = (specs: AreaSpec[]): Area[] =>
  specs.map((a) => ({
    name: a.name,
    match: compile(a.match ?? []),
    areas: compileAreas(a.areas ?? []),
  }));

/** The built-in rules, with the map's added. */
export const rulesOf = (map: AreaMap): Rules => ({
  generated: compile([...GENERATED, ...(map.generated ?? [])]),
  vendored: compile([...VENDORED, ...(map.vendored ?? [])]),
  tests: compile([...TESTS, ...(map.tests ?? [])]),
  notGenerated: compile(map.notGenerated ?? []),
});

/** The first area of `areas` whose regex matches `path`. */
export const pick = (areas: Area[], path: string): Area | undefined =>
  areas.find((a) => hit(path, a.match));

/** True when the file's first bytes say it is generated; a binary file never does. */
export function markedGenerated(file: string): boolean {
  let fd: number;
  try {
    fd = openSync(file, "r");
  } catch {
    return false;
  }
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const head = buf.subarray(0, readSync(fd, buf, 0, HEAD_BYTES, 0));
    if (head.includes(0)) return false;
    return GENERATED_MARK.test(head.toString("utf8"));
  } finally {
    closeSync(fd);
  }
}

/** The tracked files of the repository at `root`, symlinks left out. */
export function tracked(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
  return splitLines(git(["ls-files"], root, env)).filter((p) => {
    try {
      return !lstatSync(join(root, p)).isSymbolicLink();
    } catch {
      // Tracked but gone from the tree: cloc will not count it either.
      return true;
    }
  });
}

/** Each path as generated, vendored or kept; `notGenerated` rescues a file the rules or the header scan caught. */
export function classify(
  root: string,
  paths: string[],
  rules: Rules,
  marked: (file: string) => boolean = markedGenerated,
): { generated: string[]; vendored: string[]; kept: string[] } {
  const out = { generated: [] as string[], vendored: [] as string[], kept: [] as string[] };
  for (const p of paths) {
    if (hit(p, rules.notGenerated)) out.kept.push(p);
    else if (hit(p, rules.generated) || marked(join(root, p))) out.generated.push(p);
    else if (hit(p, rules.vendored)) out.vendored.push(p);
    else out.kept.push(p);
  }
  return out;
}

/** cloc over `paths` under `root`, by file: a path to its language and code lines. */
export function cloc(root: string, paths: string[], env: NodeJS.ProcessEnv = process.env): Counts {
  const counts: Counts = new Map();
  if (paths.length === 0) return counts;
  const bin = which("cloc", env);
  if (bin === null) throw new Error("cloc is not on PATH; jig loc counts with it");
  const r = runSync(bin, ["--list-file=-", "--by-file", "--json", "--quiet", "--skip-uniqueness"], {
    cwd: root,
    env,
    input: paths.join("\n"),
    maxBuffer: Infinity,
  });
  if (r.status !== 0 || strip(r.stdout) === "")
    throw new Error(`cloc failed: ${strip(r.stderr) || `exit ${r.status}`}`);
  const data: unknown = JSON.parse(r.stdout);
  if (data === null || typeof data !== "object") throw new Error("cloc printed no object");
  for (const [path, v] of Object.entries(data as Record<string, unknown>)) {
    if (v === null || typeof v !== "object") continue;
    const { language, code } = v as { language?: unknown; code?: unknown };
    if (typeof language !== "string" || typeof code !== "number") continue;
    counts.set(path, { language: LANG_ALIAS[language] ?? language, code });
  }
  return counts;
}

export type Scope = {
  root: string;
  repo: string;
  head: string;
  branch: string;
  map: AreaMap;
  mapPath: string | null;
  /** `--area`, a path of area names down the map. */
  area?: string;
  /** `--path` prefixes. */
  prefixes: string[];
  files: string[];
  count: (root: string, paths: string[]) => Counts;
  marked?: (file: string) => boolean;
};

type Tally = { code: number; files: number; tests: number; languages: Map<string, number> };
const tally = (): Tally => ({ code: 0, files: 0, tests: 0, languages: new Map() });
const bump = (m: Map<string, number>, k: string, by: number): void => {
  m.set(k, (m.get(k) ?? 0) + by);
};
const byCodeDesc = <T extends { code: number }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => b.code - a.code);
const record = (m: Map<string, number>): Record<string, number> =>
  Object.fromEntries(
    byCodeDesc([...m].map(([k, code]) => ({ k, code }))).map((r) => [r.k, r.code]),
  );

/** The report for a scope, and each kept file with the area it landed in. */
export function measure(s: Scope): { report: Report; perFile: FileRow[] } {
  let areas = compileAreas(s.map.areas ?? []);
  let scope = s.repo;
  let files = s.files;
  const prefixes = s.prefixes.map((p) => p.replace(/\/+$/, ""));
  if (prefixes.length > 0) {
    files = files.filter((p) => prefixes.some((x) => p === x || p.startsWith(`${x}/`)));
    scope += ` › ${prefixes.join(", ")}`;
  }
  for (const part of s.area?.split("/") ?? []) {
    const want = part.toLowerCase();
    const chosen = areas.find((a) => a.name.toLowerCase() === want);
    if (chosen === undefined) {
      const names = areas.map((a) => a.name).join(", ") || "none";
      throw new UsageError(`no area "${part}" here; areas are: ${names}`);
    }
    const siblings = areas;
    files = files.filter((p) => pick(siblings, p) === chosen);
    areas = chosen.areas;
    scope += ` › ${chosen.name}`;
  }

  const rules = rulesOf(s.map);
  const { generated, vendored, kept } = classify(s.root, files, rules, s.marked);
  const counts = s.count(s.root, [...generated, ...vendored, ...kept]);
  // With one prefix, the no-map grouping is by that directory's children rather than the top level.
  const depth = prefixes.length === 1 ? prefixes[0]!.split("/").length : 0;
  const areaOf = (p: string): string => {
    if (areas.length > 0) return pick(areas, p)?.name ?? OTHER;
    const parts = p.split("/");
    return parts.length <= depth + 1 ? "(top-level files)" : `${parts[depth]}/`;
  };

  const perArea = new Map<string, Tally>();
  const perLang = new Map<string, { code: number; files: number }>();
  const perFile: FileRow[] = [];
  const unmatched: string[] = [];
  let tests = 0;
  for (const p of kept) {
    const c = counts.get(p);
    if (c === undefined) continue;
    const area = areaOf(p);
    if (area === OTHER) unmatched.push(p);
    const t = perArea.get(area) ?? tally();
    perArea.set(area, t);
    t.code += c.code;
    t.files += 1;
    bump(t.languages, c.language, c.code);
    const l = perLang.get(c.language) ?? { code: 0, files: 0 };
    perLang.set(c.language, l);
    l.code += c.code;
    l.files += 1;
    if (hit(p, rules.tests)) {
      t.tests += c.code;
      tests += c.code;
    }
    perFile.push({ path: p, area, code: c.code });
  }
  const code = (paths: string[]): number =>
    paths.reduce((sum, p) => sum + (counts.get(p)?.code ?? 0), 0);
  const roots = new Map<string, number>();
  for (const p of vendored) {
    const c = counts.get(p);
    if (c === undefined) continue;
    const m = rules.vendored.map((r) => r.exec(p)).find((x) => x !== null)!;
    bump(roots, p.slice(0, m.index + m[0].length).replace(/\/$/, ""), c.code);
  }

  const areaRows = byCodeDesc(
    [...perArea].map(([name, t]) => ({
      name,
      code: t.code,
      files: t.files,
      tests: t.tests,
      languages: record(t.languages),
    })),
  );
  const other = areaRows.findIndex((a) => a.name === OTHER);
  if (other >= 0) areaRows.push(...areaRows.splice(other, 1));
  const report: Report = {
    repo: s.repo,
    head: s.head,
    branch: s.branch,
    scope,
    map: s.mapPath,
    total: areaRows.reduce((sum, a) => sum + a.code, 0),
    files: areaRows.reduce((sum, a) => sum + a.files, 0),
    tests,
    areas: areaRows,
    languages: byCodeDesc([...perLang].map(([name, l]) => ({ name, ...l }))),
    vendored: { code: code(vendored), roots: record(roots) },
    generated: { code: code(generated), files: generated.length },
    unmatched,
  };
  return { report, perFile };
}

/** The panels `jig draw bars` draws; none when nothing was counted. */
export function panels(r: Report): string[] {
  if (r.files === 0) return [];
  const out = ["BY AREA", ...r.areas.map((a) => `${a.name} ${a.code}`)];
  const tested = r.areas.filter((a) => a.tests > 0);
  if (tested.length > 0)
    out.push("", "TESTS BY AREA", ...tested.map((a) => `${a.name} ${a.tests}`));
  const shown = r.languages
    .filter((l) => l.code / Math.max(r.total, 1) >= SHOWN_SHARE)
    .slice(0, SHOWN_MAX);
  const rest = r.languages.filter((l) => !shown.includes(l));
  out.push("", "BY LANGUAGE", ...shown.map((l) => `${l.name} ${l.code}`));
  if (rest.length > 0) {
    const label = `${rest.length} other${rest.length > 1 ? "s" : ""}`;
    out.push(`${label} ${rest.reduce((sum, l) => sum + l.code, 0)}`);
  }
  return out;
}

const n = (x: number): string => x.toLocaleString("en-US");
const plural = (x: number, word: string): string => `${n(x)} ${word}${x === 1 ? "" : "s"}`;

/** `n` of `total` as a whole percent; `<1%` for a share that would round to nothing. */
export function pct(part: number, total: number): string {
  if (total === 0) return "–";
  const p = (100 * part) / total;
  return p >= 1 || part === 0 ? `${fixed(p, 0)}%` : "<1%";
}

/** What goes to stderr beside the panels: the header, the totals, what was not counted, the map. */
export function summaryOf(r: Report): { say: string[]; warn: string[] } {
  const lines = [`${r.scope} @ ${r.head} (${r.branch})`];
  const tested = r.tests > 0 ? `${pct(r.tests, r.total)} of it tests` : "no tests";
  lines.push(`${n(r.total)} lines of code in ${plural(r.files, "file")} · ${tested}`);
  const skipped: string[] = [];
  if (r.vendored.code > 0) {
    const roots = Object.entries(r.vendored.roots)
      .slice(0, 4)
      .map(([k, v]) => `${k} ${n(v)}`)
      .join(", ");
    skipped.push(`vendored ${n(r.vendored.code)} (${roots})`);
  }
  if (r.generated.code > 0)
    skipped.push(`generated ${n(r.generated.code)} in ${plural(r.generated.files, "file")}`);
  if (skipped.length > 0) lines.push(`not counted: ${skipped.join(" · ")}`);
  lines.push(`areas from ${r.map ?? "top-level directories (no map yet)"}`);
  const warns: string[] = [];
  if (r.unmatched.length > 0)
    warns.push(
      `unmatched: ${plural(r.unmatched.length, "file")} in ${OTHER}, e.g. ${r.unmatched.slice(0, 3).join(", ")}`,
    );
  return { say: lines, warn: warns };
}

export function run(argv: string[], env: NodeJS.ProcessEnv = process.env): number {
  const { pos, opts } = parseArgs(argv, spec);
  onlyFlags(pos, USAGE);
  const repo = text(opts, "repo") ?? ".";
  let root: string;
  try {
    root = git(["rev-parse", "--show-toplevel"], repo, env);
  } catch (e) {
    throw new UsageError(`not a git repository: ${repo} (${(e as Error).message})`);
  }
  const name = repoName(commonDir(root, env));
  let head = "no commits";
  try {
    head = git(["rev-parse", "--short", "HEAD"], root, env);
  } catch {
    // A repository with no commit yet has tracked files all the same.
  }
  const branch = git(["branch", "--show-current"], root, env) || "detached";
  const defaultMap = join(configDir(env), "loc", `${name}.json`);
  const mapPath = text(opts, "map") ?? (existsSync(defaultMap) ? defaultMap : null);
  const map = mapPath === null ? {} : loadMap(mapPath);

  const { report, perFile } = measure({
    root,
    repo: name,
    head,
    branch,
    map,
    mapPath,
    area: text(opts, "area"),
    prefixes: list(opts, "path"),
    files: tracked(root, env),
    count: (r, paths) => cloc(r, paths, env),
  });
  const { say: lines, warn: warns } = summaryOf(report);
  for (const l of lines) say(l);
  for (const w of warns) warn(w);
  const json = opts.json === true;

  const area = text(opts, "files");
  if (area !== undefined) {
    const want = area.toLowerCase();
    const rows = byCodeDesc(perFile.filter((f) => f.area.toLowerCase() === want)).map(
      ({ path, code }) => ({ path, code }),
    );
    if (rows.length === 0) warn(`no files landed in ${area}`);
    const title = report.areas.find((a) => a.name.toLowerCase() === want)?.name ?? area;
    answer(json, rows, (list) =>
      list.length === 0 ? [] : [`FILES IN ${title}`, ...list.map((f) => `${f.path} ${f.code}`)],
    );
    return 0;
  }
  if (report.files === 0) warn("nothing counted: no tracked files in this scope");
  answer(json, report, panels);
  return 0;
}
