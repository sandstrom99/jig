// text.mts: text split the way Python splits it, so a ported verb counts and cuts what the script it replaces did.
//
//   import { DIGITS, int, rstrip, splitLines, strip, words } from "../lib/text.mts";
//   words("a\tb\x1fc")   // ["a", "b", "c"], as "a\tb\x1fc".split()
//
// The verbs that follow port Python scripts, and a port is proved by a byte-for-byte diff
// of their output. JavaScript's `\s`, `trim` and `split("\n")` disagree with Python's
// whitespace and line breaks: Python counts U+001C to U+001F and U+0085 as whitespace and
// U+FEFF as text, and breaks lines at \v, \f, \r and more. `Number` reads `""` as 0 and
// `0x10` as 16 where `int()` refuses both, and refuses the `1_000` it takes. It replaced a
// copy of these helpers in each verb that needed them.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

/** The characters Python's `str.isspace()` holds true for, as a regex class. */
const SPACE =
  "[\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const LEADING = new RegExp(`^${SPACE}+`);
const TRAILING = new RegExp(`${SPACE}+$`);
const RUN = new RegExp(`${SPACE}+`);
/** Every line terminator Python's `str.splitlines()` recognises, \r\n as one. */
const BREAKS = "\\r\\n|[\\n\\v\\f\\r\\x1c-\\x1e\\x85\\u2028\\u2029]";
const BREAK = new RegExp(BREAKS);

/** Python `str.rstrip()` with no argument. */
export const rstrip = (s: string): string => s.replace(TRAILING, "");

/** Python `str.strip()` with no argument. */
export const strip = (s: string): string => rstrip(s.replace(LEADING, ""));

/** Python `str.splitlines()`: every line terminator Python recognises, no trailing empty line. */
export function splitLines(text: string): string[] {
  const lines = text.split(BREAK);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Python `str.split()` with no argument: runs of whitespace, empty for a blank line. */
export function words(line: string): string[] {
  const s = strip(line);
  return s === "" ? [] : s.split(RUN);
}

/** Regex source for ASCII digits with single `_` between, as `int()` and `float()` read them. */
export const DIGITS = String.raw`\d(?:_?\d)*`;
const INT = new RegExp(`^[+-]?${DIGITS}$`);

/**
 * Python `int(s)` for a decimal string: a sign, `_` between digits, whitespace around; null
 * where Python raises. A digit outside ASCII is null too, though Python reads it.
 */
export function int(s: string): number | null {
  const t = strip(s);
  if (!INT.test(t)) return null;
  const n = Number(t.replace(/_/g, ""));
  // Python's ints have no negative zero.
  return n === 0 ? 0 : n;
}
