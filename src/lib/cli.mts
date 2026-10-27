// cli.mts: the shell every verb runs in, written once.
//
//   import { UsageError, answer, isMain, main, say, warn, usageFromHeader } from "../lib/cli.mts";
//
//   if (isMain(import.meta.url)) void main(async (argv) => { … });
//
// `main(fn)` runs the CLI body with `process.argv.slice(2)` and owns the two exit arms:
// a UsageError prints `✗ usage: …` and exits 2, any other error prints `✗ …` and exits
// 1, and a number returned by `fn` is the exit code. It sets `process.exitCode` and never
// calls `process.exit()`: a pipe takes a large write asynchronously, and an exit right
// after it cuts the output at 64 KB.
//
// `answer(json, data, lines)` is a read verb's answer on stdout: the data as JSON under
// --json, else its lines, and nothing at all when there are none. `say` and `warn` write
// one line to stderr with the `·` and `!` prefixes; stdout stays for the answer, so
// `jig … --json` always pipes clean. `usageFromHeader(import.meta.url)` is the leading
// `//` comment block of a file, the way every verb documents itself.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Wrong arguments: exit 2 at the top of a CLI. */
export class UsageError extends Error {}

export const say = (msg: string): void => console.error(`· ${msg}`);
export const warn = (msg: string): void => console.error(`! ${msg}`);

/**
 * A read verb's answer, on stdout. Under --json the data as it is, so `[]` is printed and
 * a pipe always reads valid JSON; otherwise one line per entry of `lines(data)`, and
 * nothing when there are none, so an empty answer is a silent exit 0.
 */
export function answer<T>(json: boolean, data: T, lines: (data: T) => string[]): void {
  if (json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  for (const line of lines(data)) console.log(line);
}

/** True when the module at `importMetaUrl` is the script node was started with. */
export const isMain = (importMetaUrl: string): boolean =>
  Boolean(process.argv[1]) && pathToFileURL(process.argv[1]).href === importMetaUrl;

/** The leading `//` comment block of a file, past a shebang, as the usage text. */
export function usageFromHeader(importMetaUrl: string): string {
  const lines = readFileSync(fileURLToPath(importMetaUrl), "utf8").split("\n");
  const doc: string[] = [];
  for (const l of lines[0]?.startsWith("#!") ? lines.slice(1) : lines) {
    if (!l.startsWith("//")) break;
    doc.push(l.replace(/^\/\/ ?/, ""));
  }
  return doc.join("\n");
}

/** What a CLI body may answer: a number is the exit code, anything else is exit 0. */
export type CliBody = (argv: string[]) => unknown;

/**
 * Runs `fn(argv)` as the CLI body. A UsageError is exit 2, any other error exit 1, a
 * number returned is the exit code, anything else exit 0. Via `process.exitCode`, so
 * pending writes finish.
 */
export async function main(
  fn: CliBody,
  { argv = process.argv.slice(2) }: { argv?: string[] } = {},
): Promise<void> {
  try {
    const code = await fn(argv);
    if (typeof code === "number") process.exitCode = code;
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(`✗ usage: ${e.message}`);
      process.exitCode = 2;
      return;
    }
    console.error(`✗ ${(e as Error)?.message ?? e}`);
    process.exitCode = 1;
  }
}
