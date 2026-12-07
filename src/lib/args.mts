// args.mts: the one argument parser every verb uses.
//
//   import { allow, list, named, onlyFlags, parseArgs, text } from "../lib/args.mts";
//   const { pos, opts } = parseArgs(argv, { bool: ["json"], value: ["session"], list: ["paths"] });
//
// A bool flag is `--x`; `--x=no|false|0|off` turns it off. A value flag is `--x y` or
// `--x=y`, and the last one wins. A list flag swallows every following positional
// (`--paths a b`) or takes `--x=y`, and accumulates across repeats. A multi flag takes
// exactly one value, `--x y` or `--x=y`, and accumulates across repeats, as argparse's
// `action="append"` does, so `a.md --name base b.md` leaves `b.md` a positional. An
// optional flag is true when bare and its `=` value when given (`--long`, `--long=1200`).
// `--` ends the flags. An unknown flag, or a value flag with no value, throws UsageError, which
// `main()` in cli.mts turns into exit 2. It replaced a parser per tool, and those
// disagreed on `--x=y`. `named` compiles the `NAME=REGEX` values of a flag that counts or
// marks by pattern; it moved here from `jig sessions` when `jig eval` took the same shape.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { UsageError } from "./cli.mts";

const OFF = ["no", "false", "0", "off"];

/** Which names take which shape. A name absent from all five is an unknown option. */
export type ArgSpec = {
  bool?: string[];
  value?: string[];
  list?: string[];
  multi?: string[];
  optional?: string[];
};

/** A bool is true/false, a value a string, a list or a multi an array, an optional true or its `=` value. */
export type ArgValue = boolean | string | string[];

export type ParsedArgs = { pos: string[]; opts: Record<string, ArgValue> };

export function parseArgs(
  argv: string[],
  { bool = [], value = [], list = [], multi = [], optional = [] }: ArgSpec = {},
): ParsedArgs {
  const pos: string[] = [];
  const opts: Record<string, ArgValue> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (!a.startsWith("--")) {
      pos.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = a.slice(2, eq < 0 ? undefined : eq);
    const given = eq >= 0 ? a.slice(eq + 1) : undefined;
    if (list.includes(name)) {
      const acc = (opts[name] ??= []) as string[];
      if (given !== undefined) acc.push(given);
      else while (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) acc.push(argv[++i]);
      continue;
    }
    if (multi.includes(name)) {
      ((opts[name] ??= []) as string[]).push(valueOf(name, given, argv, i));
      if (given === undefined) i++;
      continue;
    }
    if (bool.includes(name)) {
      opts[name] = given === undefined ? true : !OFF.includes(given.toLowerCase());
      continue;
    }
    if (optional.includes(name)) {
      opts[name] = given === undefined ? true : given;
      continue;
    }
    if (!value.includes(name)) throw new UsageError(`unknown option ${a}`);
    opts[name] = valueOf(name, given, argv, i);
    if (given === undefined) i++;
  }
  return { pos, opts };
}

/** The one value of `--name`: its `=` part, else the next argument when that is not a flag. */
function valueOf(name: string, given: string | undefined, argv: string[], i: number): string {
  const v = given ?? argv[i + 1];
  if (v === undefined || (given === undefined && v.startsWith("--")))
    throw new UsageError(`--${name} takes a value`);
  return v;
}

/**
 * A verb that takes flags only: a positional is a flag the caller forgot to name, and it
 * is refused rather than run past.
 */
export function onlyFlags(pos: string[], usage: string): void {
  if (pos.length > 0) throw new UsageError(`takes no positional, only flags: ${usage}`);
}

/** Refuses a flag outside `allowed` with a UsageError naming the usage, rather than ignoring it. */
export function allow(opts: ParsedArgs["opts"], allowed: string[], usage: string): void {
  const extra = Object.keys(opts).find((k) => !allowed.includes(k));
  if (extra !== undefined) throw new UsageError(`--${extra} does not apply here: ${usage}`);
}

/** The string value of a flag, or undefined when it was not given or is not a value flag. */
export const text = (opts: ParsedArgs["opts"], key: string): string | undefined => {
  const v = opts[key];
  return typeof v === "string" ? v : undefined;
};

/** The `NAME=REGEX` values of one flag, compiled, in the order given. */
export type Named = { name: string; rx: RegExp }[];

/** `NAME=REGEX` values, compiled; a missing name or a pattern that does not compile is a UsageError. */
export function named(values: string[], what: string): Named {
  return values.map((v) => {
    const eq = v.indexOf("=");
    if (eq <= 0) throw new UsageError(`--${what} wants NAME=REGEX, got '${v}'`);
    const name = v.slice(0, eq);
    try {
      return { name, rx: new RegExp(v.slice(eq + 1)) };
    } catch (e) {
      throw new UsageError(`--${what} ${name}: ${(e as Error).message}`);
    }
  });
}

/** A list or multi flag's values, or `[]` when it was not given. */
export const list = (opts: ParsedArgs["opts"], key: string): string[] => {
  const v = opts[key];
  return Array.isArray(v) ? v : [];
};
