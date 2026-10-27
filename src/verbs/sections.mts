// jig sections — words per section of a Markdown file, as bars input.
//
//   jig sections <file> [--level N] [--json]
//
// A leading YAML frontmatter block is skipped. Sections start at headings of --level
// (default 2, so `## `); the text before the first is `(intro)`, listed only when it has
// words. A heading inside a fenced code block is text, not a heading. A section is named
// by its heading, without its closing punctuation and cut to 30 characters.
//
// It exists to set what a skill or an agent file spends against what its runs exercise:
// the answer is `WORDS BY SECTION` and one `<section> <words>` line each, the panel
// `jig draw bars` draws, and the total goes to stderr. Words are counted the way Python's
// `str.split()` counts them, so the numbers match the script this verb replaced.

import { readFileSync } from "node:fs";
import { type ArgSpec, parseArgs } from "../lib/args.mts";
import { UsageError } from "../lib/cli.mts";
import { int, rstrip, splitLines, strip, words } from "../lib/text.mts";

export const name = "sections";
export const summary = "words per section of a Markdown file, as bars input";
export const spec: ArgSpec = { bool: ["json"], value: ["level"] };

const USAGE = "jig sections <file> [--level N] [--json]";
const INTRO = "(intro)";
const LABEL_MAX = 30;

export type Section = { section: string; words: number };

/** The lines of `text` past a leading frontmatter block; all of them when it never closes. */
export function bodyLines(text: string): string[] {
  const lines = splitLines(text);
  if (lines.length > 0 && strip(lines[0]!) === "---") {
    const end = lines.findIndex((l, i) => i > 0 && strip(l) === "---");
    if (end > 0) return lines.slice(end + 1);
  }
  return lines;
}

/** A heading as a section name. The cut counts code points, as Python's slice does. */
export function labelOf(heading: string): string {
  const label = strip(strip(heading).replace(/[.:;,!?]+$/, ""));
  return rstrip([...label].slice(0, LABEL_MAX).join("")) || "(untitled)";
}

/** Words per section, in file order; a section with no words is listed, an empty intro not. */
export function split(lines: string[], level: number): Section[] {
  const marker = `${"#".repeat(level)} `;
  const sections: Section[] = [];
  let section = INTRO;
  let count = 0;
  let fence: string | null = null;
  for (const line of lines) {
    // The script lstripped here; what strip also takes from the end never decides a fence.
    const stripped = strip(line);
    if (fence !== null) {
      if (stripped.startsWith(fence)) fence = null;
    } else if (stripped.startsWith("```") || stripped.startsWith("~~~")) {
      fence = stripped.slice(0, 3);
    } else if (line.startsWith(marker)) {
      if (count > 0 || section !== INTRO) sections.push({ section, words: count });
      section = labelOf(line.slice(marker.length));
      count = 0;
      continue;
    }
    count += words(line).length;
  }
  if (count > 0 || section !== INTRO) sections.push({ section, words: count });
  return sections;
}

/** `--level` as Python's `int()` reads it, held to a heading level. */
function levelOf(raw: string): number {
  const level = int(raw);
  if (level === null) throw new UsageError(`--level is a whole number, not ${raw}`);
  if (level < 1 || level > 6) throw new UsageError("--level is 1 to 6");
  return level;
}

export function run(argv: string[]): number {
  const { pos, opts } = parseArgs(argv, spec);
  if (pos.length !== 1) throw new UsageError(USAGE);
  const file = pos[0]!;
  const level = typeof opts.level === "string" ? levelOf(opts.level) : 2;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    throw new UsageError(`cannot read ${file}: ${(e as Error).message}`);
  }
  const sections = split(bodyLines(text), level);
  const total = sections.reduce((sum, s) => sum + s.words, 0);
  // First, because the script's stdout waited in a pipe's buffer while its stderr did not,
  // so `2>&1` showed the total above the answer, and a caller merging the two expects that.
  console.error(`total ${total} words, ${sections.length} sections`);
  if (opts.json === true) console.log(JSON.stringify(sections, null, 1));
  else
    for (const line of ["WORDS BY SECTION", ...sections.map((s) => `${s.section} ${s.words}`)])
      console.log(line);
  return 0;
}
