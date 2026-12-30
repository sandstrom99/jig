// transcripts.mts: shared session discovery, Claude Code records and dispatch to the Codex and Antigravity readers.
//
//   import { candidates, matchNeedles, projectsDir, usageOf } from "../lib/transcripts.mts";
//   for (const c of candidates([projectsDir()], [], matchNeedles("<command-name>/compact</command-name>"), [])) …
//   for (const c of transcripts([projectsDir()], [])) …
//
// Both `jig sessions` and `jig cost` use the readers here and in codex.mts.
// The Claude reader replaced the
// readers inside sessions.py and session-cost.py, and reads as they did, so the verbs'
// output diffs clean against theirs: files in Python's glob order, bytes decoded as UTF-8
// with replacement, and a transcript's lines split on "\n" alone, because JSON keeps
// U+2028 and U+0085 raw inside strings; usageOf alone also ends a line at a lone "\r",
// as the text mode session-cost.py read in did. Both walks hand over one transcript at a
// time, since a machine's transcripts together run to gigabytes and a caller keeps only
// what it tallied.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { closeSync, opendirSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname } from "node:path";
import {
  antigravityMessages,
  antigravityRoots,
  antigravityTranscripts,
  antigravityUsage,
  isAntigravityHeader,
} from "./antigravity.mts";
import { codexMessages, codexUsage, rolloutBytes, rolloutInfo, rollouts } from "./codex.mts";
import { int, words } from "./text.mts";

export { antigravityRoots, antigravityTranscripts };

/** A leading `~` or `~/`, as Python's expanduser: HOME without its trailing slashes. */
export const expandHome = (p: string, env: NodeJS.ProcessEnv = process.env): string => {
  if (p !== "~" && !p.startsWith("~/")) return p;
  const home = (env.HOME || homedir()).replace(/\/+$/, "");
  return home + p.slice(1) || "/";
};

/** `~/.claude/projects`, where Claude Code keeps one directory of transcripts per project. */
export const projectsDir = (env: NodeJS.ProcessEnv = process.env): string =>
  env.CLAUDE_CONFIG_DIR
    ? pyJoin(env.CLAUDE_CONFIG_DIR, "projects")
    : expandHome("~/.claude/projects", env);

export const sessionsDir = (env: NodeJS.ProcessEnv = process.env): string =>
  pyJoin(env.CODEX_HOME || expandHome("~/.codex", env), "sessions");

/** How a loaded skill's text opens; it is the skill's, not the person's. */
export const SKILL_BODY = "Base directory for this skill:";

/** What a user turn opens with when the harness wrote it rather than the person. */
export const NOT_PROMPTS: readonly string[] = [
  "<task-notification>",
  "<system-reminder>",
  "<agent-message",
  "[SYSTEM NOTIFICATION",
  SKILL_BODY,
];

const NOTE_START = "<task-notification>";
/** How a task notification closes; a line without it carries none. */
export const NOTE_END = "</task-notification>";
const tag = (k: string): RegExp => new RegExp(`<${k}>([^<]+)</${k}>`);
const TASK_ID = tag("task-id");
const TOOL_USE_ID = tag("tool-use-id");
const TOKENS = tag("subagent_tokens");

/** A JSON object, which is what Python's `isinstance(v, dict)` asks of a parsed record. */
export const isDict = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Python's `[:n]` on a string, which counts code points. */
const head = (s: string, n: number): string =>
  s.length <= n ? s : Array.from(s).slice(0, n).join("");

/** Python `json.dumps(s)[1:-1]`: ASCII only, so every other code unit is a `\uXXXX`. */
function pyJsonEscape(s: string): string {
  const named: Record<string, string> = {
    '"': '\\"',
    "\\": "\\\\",
    "\n": "\\n",
    "\r": "\\r",
    "\t": "\\t",
    "\b": "\\b",
    "\f": "\\f",
  };
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const code = s.charCodeAt(i);
    if (named[ch] !== undefined) out += named[ch];
    else if (code < 0x20 || code > 0x7e) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return out;
}

/** The spellings `text` takes in a transcript's bytes: as typed, JSON-escaped, and that with `/` as `\/`. */
export function matchNeedles(text: string): Buffer[] {
  const esc = pyJsonEscape(text);
  const spellings = new Set([text, esc, esc.replaceAll("/", "\\/")]);
  return [...spellings].map((s) => Buffer.from(s, "utf8"));
}

/** Python sorts strings by code point, which is the order of their UTF-8 bytes. */
export const byCodePoint = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));

/** A directory's names in the order the file system gives them, as Python's glob lists them; none when it cannot be read. */
function listdir(dir: string): string[] {
  const names: string[] = [];
  try {
    const d = opendirSync(dir === "" ? "." : dir);
    try {
      for (let e = d.readSync(); e !== null; e = d.readSync()) names.push(e.name);
    } finally {
      d.closeSync();
    }
  } catch {
    return [];
  }
  return names;
}

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Python's os.path.join for two parts, which keeps what path.join would normalise away. */
const pyJoin = (a: string, b: string): string =>
  a === "" ? b : a.endsWith("/") ? a + b : `${a}/${b}`;

/**
 * Python `glob(join(dir, "*.jsonl"))`, in the order the directory lists them: hidden names
 * skipped, and `dir` without its trailing slashes, as glob spells the paths.
 */
function globJsonl(dir: string): string[] {
  const base = dir.replace(/\/+$/, "") || dir;
  return listdir(base)
    .filter((n) => !n.startsWith(".") && n.endsWith(".jsonl"))
    .map((n) => pyJoin(base, n));
}

/** Every `*.jsonl` directly in a project directory, as Python's `sorted(glob(...))` lists them. */
export const transcriptsIn = (dir: string): string[] => globJsonl(dir).sort(byCodePoint);

/** Python `glob(join(dir, "*", "*.jsonl"))`, whose middle level drops the trailing slashes of `dir`. */
function globProjects(dir: string): string[] {
  const base = dir.replace(/\/+$/, "") || dir;
  return listdir(base)
    .filter((n) => !n.startsWith(".") && isDir(pyJoin(base, n)))
    .flatMap((n) => globJsonl(pyJoin(base, n)));
}

export type Candidate = {
  path: string;
  raw: Buffer;
  project: string;
  codexId?: string;
  antigravityId?: string;
};

export function* codexTranscripts(dirs: string[], projects: string[]): Generator<Candidate> {
  for (const dir of dirs)
    for (const path of rollouts(dir)) {
      const raw = rolloutBytes(path);
      const meta = rolloutInfo(raw);
      if (!meta || (projects.length && !projects.some((p) => meta.project.includes(p)))) continue;
      yield { path, raw, project: meta.project, codexId: meta.id };
    }
}

/** Yield messages and any agent completion notices, with each harness's
 * raw wire format confined to the readers. */
export function* records(c: Candidate) {
  const text = c.raw.toString("utf8");
  if (c.codexId !== undefined) {
    for (const message of codexMessages(text)) yield { message, notes: [] };
    return;
  }
  if (c.antigravityId !== undefined) {
    for (const message of antigravityMessages(text)) yield { message, notes: [] };
    return;
  }
  for (const line of text.split("\n")) {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      message = null;
    }
    yield { message, notes: line.includes(NOTE_END) ? notifications(line) : [] };
  }
}

/**
 * Every transcript, one at a time: each `<dir>/<project>/*.jsonl`, sorted per directory,
 * in a project whose name contains one of `projects` when any are given.
 */
export function* transcripts(dirs: string[], projects: string[]): Generator<Candidate> {
  for (const d of dirs) {
    for (const path of globProjects(d).sort(byCodePoint)) {
      const project = basename(dirname(path));
      if (projects.length > 0 && !projects.some((s) => project.includes(s))) continue;
      yield { path, raw: readFileSync(path), project };
    }
  }
}

/**
 * The transcripts that could match, judged on raw bytes so only a few get parsed. A file
 * holding an agent needle counts only when it spawned some subagent at all, and one
 * holding a skill needle only when it made some Skill call.
 */
export function* candidates(
  dirs: string[],
  projects: string[],
  needles: Buffer[],
  agentNeedles: Buffer[],
  skillNeedles: Buffer[] = [],
): Generator<Candidate> {
  const subagent = Buffer.from('"subagent_type"');
  const skillCall = Buffer.from('"Skill"');
  for (const c of transcripts(dirs, projects)) {
    const has = (needle: Buffer): boolean => c.raw.includes(needle);
    if (
      needles.some(has) ||
      (agentNeedles.length > 0 && has(subagent) && agentNeedles.some(has)) ||
      (skillNeedles.length > 0 && has(skillCall) && skillNeedles.some(has))
    )
      yield c;
  }
}

const COMMAND_NAME = /<command-name>(\/[^<]+)<\/command-name>/;

/**
 * The slash command a person typed in a user turn, as `/name`, or null. `lead` is the
 * turn's text with its leading whitespace gone: the harness opens such a turn with its
 * command tags, so a turn that only quotes a tag in prose is not a command. A skill the
 * harness loaded by itself records its name in the same tags with no slash, and is not one.
 */
export function commandOf(lead: string): string | null {
  if (!lead.startsWith("<command-name>") && !lead.startsWith("<command-message>")) return null;
  return COMMAND_NAME.exec(lead)?.[1] ?? null;
}

/** The typed text of a user turn, or null when it carries tool results or no text. */
export function userText(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const texts: string[] = [];
  for (const b of content) {
    if (!isDict(b)) continue;
    if (b.type === "tool_result") return null;
    if (b.type === "text") texts.push(typeof b.text === "string" ? b.text : "");
  }
  return texts.length > 0 ? texts.join("\n") : null;
}

/** Every text block of a turn's content; a string content is one. */
export function textBlocks(content: unknown): string[] {
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  return content
    .filter((b) => isDict(b) && b.type === "text")
    .map((b) => ((b as Record<string, unknown>).text as string | undefined) ?? "");
}

/** A tool result's text, whitespace collapsed, its first 80 characters: the key errors are counted under. */
export function resultText(block: Record<string, unknown>): string {
  let c = block.content;
  if (Array.isArray(c))
    c = c
      .filter(isDict)
      .map((b) => (typeof b.text === "string" ? b.text : ""))
      .join(" ");
  const s = typeof c === "string" ? c : c ? JSON.stringify(c) : "";
  return head(words(s).join(" "), 80);
}

/**
 * Each `<task-notification>` span in a raw line that names a task and its subagent's
 * tokens. A span whose tokens are not a number is not one the harness wrote, a session
 * that quoted the tags or worked on this reader, and is passed over: sessions.py raised
 * there, which ends a run over every session on one line of one transcript.
 */
export function notifications(
  line: string,
): { task: string; tool: string | null; tokens: number }[] {
  const out: { task: string; tool: string | null; tokens: number }[] = [];
  for (const piece of line.split(NOTE_END).slice(0, -1)) {
    const i = piece.lastIndexOf(NOTE_START);
    if (i < 0) continue;
    const span = piece.slice(i);
    const task = TASK_ID.exec(span);
    const tokens = int(TOKENS.exec(span)?.[1] ?? "");
    if (task && tokens !== null)
      out.push({ task: task[1]!, tool: TOOL_USE_ID.exec(span)?.[1] ?? null, tokens });
  }
  return out;
}

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const leap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const inRange = (v: number, lo: number, hi: number): boolean => v >= lo && v <= hi;

/**
 * A record's timestamp, as Python's `datetime.fromisoformat` reads it after turning a
 * trailing `Z` into `+00:00`; null where that raises. A Date holds milliseconds, so digits
 * past them are dropped, and a time with no offset is taken as UTC, which is what Claude
 * Code writes.
 */
export function parseTs(s: string): Date | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(s) ?? /^(\d{4})(\d{2})(\d{2})/.exec(s);
  if (!date) return null;
  const [y, mo, d] = [Number(date[1]), Number(date[2]), Number(date[3])];
  if (y < 1 || !inRange(mo, 1, 12) || !inRange(d, 1, mo === 2 && leap(y) ? 29 : DAYS[mo - 1]!))
    return null;
  let rest = s.slice(date[0].length);
  let [h, mi, sec, ms, offset] = [0, 0, 0, 0, 0];
  if (rest !== "") {
    // Any one character separates the date from the time.
    rest = rest.slice(String.fromCodePoint(rest.codePointAt(0)!).length);
    const time =
      /^(\d{2})(?:(:?)(\d{2})(?:\2(\d{2})(?:[.,](\d+))?)?)?(?:(Z)|([+-])(\d{2})(?:(:?)(\d{2})(?:\9(\d{2})(?:\.(\d+))?)?)?)?$/.exec(
        rest,
      );
    if (!time) return null;
    [h, mi, sec] = [Number(time[1]), Number(time[3] ?? 0), Number(time[4] ?? 0)];
    ms = Number((time[5] ?? "").slice(0, 3).padEnd(3, "0"));
    if (!inRange(h, 0, 23) || !inRange(mi, 0, 59) || !inRange(sec, 0, 59)) return null;
    if (time[7]) {
      const [oh, om, os] = [Number(time[8]), Number(time[10] ?? 0), Number(time[11] ?? 0)];
      if (!inRange(oh, 0, 23) || !inRange(om, 0, 59) || !inRange(os, 0, 59)) return null;
      const frac = Number(`0.${time[12] ?? "0"}`);
      offset = (time[7] === "-" ? -1 : 1) * ((oh * 60 + om) * 60 + os + frac) * 1000;
    }
  }
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, d);
  t.setUTCHours(h, mi, sec, ms);
  return new Date(t.getTime() - Math.round(offset));
}

/**
 * A text file as Python's text mode reads it, replacement for bad UTF-8 and `\r\n` and
 * `\r` read as `\n`: all of it, or its first `chars` characters, as `read(chars)` gives.
 */
export function readText(path: string, chars = -1): string {
  const decode = (b: Buffer): string => b.toString("utf8").replace(/\r\n?/g, "\n");
  if (chars < 0) return decode(readFileSync(path));
  // A character is at most four bytes, and \r\n reads as one, so this many always holds enough.
  const want = 4 * chars + 4;
  const buf = Buffer.alloc(want);
  const fd = openSync(path, "r");
  let got = 0;
  try {
    for (let n = 1; n > 0 && got < want; got += n) n = readSync(fd, buf, got, want - got, null);
  } finally {
    closeSync(fd);
  }
  return head(decode(buf.subarray(0, got)), chars);
}

/** The subagent transcripts of the session at `path`, in the order the directory lists them. */
const subagentsOf = (path: string): string[] =>
  globJsonl(pyJoin(path.slice(0, -".jsonl".length), "subagents"));

/**
 * The session's first timestamp and one usage per API response, across the transcript and
 * its subagents' transcripts. A response split over several lines repeats its usage, so
 * one is kept per file and message id (the record's uuid when there is none), the last
 * one read; synthetic responses cost nothing and are skipped.
 */
export function usageOf(path: string): {
  start: string | null;
  responses: { model: string; usage: Record<string, unknown> }[];
} {
  const seen = new Map<string, { model: string; usage: Record<string, unknown> }>();
  let start: string | null = null;
  for (const f of [path, ...subagentsOf(path)]) {
    // Python's text mode splits lines at a lone \r too, so this reader does.
    const text = f.endsWith(".zst") ? rolloutBytes(f).toString() : readText(f);
    if (f === path) {
      const first = text.split("\n", 1)[0] ?? "";
      if (/"type"\s*:\s*"session_meta"/.test(first)) return codexUsage(text);
      if (isAntigravityHeader(first)) return antigravityUsage(text);
    }
    for (const line of text.split("\n")) {
      let d: unknown;
      try {
        d = JSON.parse(line);
      } catch {
        continue;
      }
      if (!isDict(d)) continue;
      if (f === path && start === null && typeof d.timestamp === "string" && d.timestamp)
        start = d.timestamp;
      const m = isDict(d.message) ? d.message : {};
      if (d.type !== "assistant" || !("usage" in m) || m.model === "<synthetic>") continue;
      const id = m.id || (d.uuid ?? null);
      seen.set(`${f}\u0000${JSON.stringify(id)}`, {
        model: typeof m.model === "string" ? m.model : "?",
        usage: isDict(m.usage) ? m.usage : {},
      });
    }
  }
  return { start, responses: [...seen.values()] };
}
