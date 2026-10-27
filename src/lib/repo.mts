// repo.mts: what a verb asks git about the repository it was pointed at.
//
//   import { commonDir, git, repoName } from "../lib/repo.mts";
//   const name = repoName(commonDir(root, env));
//
// `git(args, cwd, env)` is one git command's stdout, stripped, or a throw carrying git's
// own words. `commonDir` is the git common directory of a path, absolute, so a worktree
// names the repository it belongs to and not its own `.git` file. `repoName` is the name
// a repository goes by on this machine: the directory that holds the common directory
// when that is `.git` or `.bare`, else the common directory itself, with a `.git` suffix
// dropped, so a bare container and a plain clone of one repository share a name. `eval`
// names its state directory with it and `loc` its area map; each had its own copy before.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { basename, dirname } from "node:path";
import { runSync } from "./proc.mts";
import { strip } from "./text.mts";

/** One git command's stdout, stripped, or a throw with what git said. */
export function git(args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  const r = runSync("git", args, { cwd, env, maxBuffer: Infinity });
  if (r.status === null) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  if (r.status !== 0)
    throw new Error(`git ${args.join(" ")} exited ${r.status}: ${strip(r.stderr)}`);
  return strip(r.stdout);
}

/** The absolute git common directory of the repository `path` is in. */
export const commonDir = (path: string, env: NodeJS.ProcessEnv = process.env): string =>
  git(["rev-parse", "--path-format=absolute", "--git-common-dir"], path, env);

/** The name a repository goes by, from its common directory. */
export function repoName(common: string): string {
  const named = basename([".git", ".bare"].includes(basename(common)) ? dirname(common) : common);
  return named.endsWith(".git") ? named.slice(0, -4) : named;
}
