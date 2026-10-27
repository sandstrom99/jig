// args.mts: the one argument parser every verb uses.
//
//   import { onlyFlags, parseArgs } from "../lib/args.mts";
//   const { pos, opts } = parseArgs(argv, { bool: ["json"], value: ["session"], list: ["paths"] });
//
// A bool flag is `--x`; `--x=no|false|0|off` turns it off. A value flag is `--x y` or
// `--x=y`, and the last one wins. A list flag swallows every following positional
// (`--paths a b`) or takes `--x=y`, and accumulates across repeats. An optional flag is
// true when bare and its `=` value when given (`--long`, `--long=1200`). `--` ends the
// flags. An unknown flag, or a value flag with no value, throws UsageError, which
// `main()` in cli.mts turns into exit 2. It replaced a parser per tool, and those
// disagreed on `--x=y`.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { UsageError } from "./cli.mts";

const OFF = ["no", "false", "0", "off"];

/** Which names take which shape. A name absent from all four is an unknown option. */
export type ArgSpec = {
  bool?: string[];
  value?: string[];
  list?: string[];
  optional?: string[];
};

/** A bool is true/false, a value a string, a list an array, an optional true or its `=` value. */
export type ArgValue = boolean | string | string[];

export type ParsedArgs = { pos: string[]; opts: Record<string, ArgValue> };

export function parseArgs(
  argv: string[],
  { bool = [], value = [], list = [], optional = [] }: ArgSpec = {},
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
    if (bool.includes(name)) {
      opts[name] = given === undefined ? true : !OFF.includes(given.toLowerCase());
      continue;
    }
    if (optional.includes(name)) {
      opts[name] = given === undefined ? true : given;
      continue;
    }
    if (!value.includes(name)) throw new UsageError(`unknown option ${a}`);
    const v = given ?? argv[++i];
    if (v === undefined || (given === undefined && v.startsWith("--")))
      throw new UsageError(`--${name} takes a value`);
    opts[name] = v;
  }
  return { pos, opts };
}

/**
 * A verb that takes flags only: a positional is a flag the caller forgot to name, and it
 * is refused rather than run past.
 */
export function onlyFlags(pos: string[], usage: string): void {
  if (pos.length > 0) throw new UsageError(`takes no positional, only flags: ${usage}`);
}
