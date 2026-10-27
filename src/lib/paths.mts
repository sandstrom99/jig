// paths.mts: where this checkout is, and where jig keeps things on this machine.
//
//   import { ROOT, binLink, configDir, installDir, stateDir } from "../lib/paths.mts";
//
// `ROOT` is the repository root, two levels above this file, whichever clone is running.
// `stateDir` is where records live, `configDir` where a machine keeps what it told a verb
// once, such as a repository's area map, `installDir` the clone kept at main that is the
// install, and `binLink` the symlink that puts it on PATH. Each takes `env` and reads it
// at call time, so a test points it at a temporary directory and never at the machine.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** `~`: `HOME` from the env handed in, so a test can move it, else the account's own. */
const home = (env: NodeJS.ProcessEnv): string => env.HOME || homedir();

/** `$XDG_STATE_HOME/jig`, or `~/.local/state/jig`. */
export const stateDir = (env: NodeJS.ProcessEnv = process.env): string =>
  join(env.XDG_STATE_HOME || join(home(env), ".local", "state"), "jig");

/** `$XDG_CONFIG_HOME/jig`, or `~/.config/jig`. */
export const configDir = (env: NodeJS.ProcessEnv = process.env): string =>
  join(env.XDG_CONFIG_HOME || join(home(env), ".config"), "jig");

/** `$XDG_DATA_HOME/jig`, or `~/.local/share/jig`. */
export const installDir = (env: NodeJS.ProcessEnv = process.env): string =>
  join(env.XDG_DATA_HOME || join(home(env), ".local", "share"), "jig");

/** `~/.local/bin/jig`, which no XDG variable moves. */
export const binLink = (env: NodeJS.ProcessEnv = process.env): string =>
  join(home(env), ".local", "bin", "jig");
