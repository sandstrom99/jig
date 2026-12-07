// verbs/index.mts: the registry main.mts dispatches on. One file per verb; add it here.
//
// A verb exports `name`, `summary` (one line for `jig --help`), `spec` (the flags it
// takes, as it hands them to parseArgs) and `run(argv)`, which is a CLI body in the sense
// of lib/cli.mts: it may return an exit code or throw a UsageError. A verb's name is its
// file, `verbs/<name>.mts`, and that file's own leading comment is its `--help` text:
// `header(name)` reads it, for main.mts and for the test that holds the spec, the header
// and the docs to one another (contract.test.mts).

import type { ArgSpec } from "../lib/args.mts";
import { type CliBody, usageFromHeader } from "../lib/cli.mts";
import * as compare from "./compare.mts";
import * as cost from "./cost.mts";
import * as doctor from "./doctor.mts";
import * as draw from "./draw.mts";
// `eval` is a reserved word, so the module is `eval_`; the verb is still named "eval".
import * as eval_ from "./eval.mts";
import * as fires from "./fires.mts";
import * as loc from "./loc.mts";
import * as log from "./log.mts";
import * as sections from "./sections.mts";
import * as sessions from "./sessions.mts";

export type Verb = { name: string; summary: string; spec: ArgSpec; run: CliBody };

/** The `--help` text of the verb called `name`: the leading comment of `verbs/<name>.mts`. */
export const header = (name: string): string =>
  usageFromHeader(new URL(`./${name}.mts`, import.meta.url).href);

/** In the order design §4 lists them. */
export const VERBS: Verb[] = [
  doctor,
  log,
  sessions,
  cost,
  sections,
  draw,
  eval_,
  loc,
  fires,
  compare,
];
