// antigravity.mts: adapt local Antigravity transcripts to the messages and usage buckets
// jig already tallies. One transcript at a time. Never follow directory links or count
// harness-injected instructions or delegated-task notifications as something the person said.

import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const expandHome = (p: string, env: NodeJS.ProcessEnv = process.env): string => {
  if (p !== "~" && !p.startsWith("~/")) return p;
  const home = (env.HOME || homedir()).replace(/\/+$/, "");
  return home + p.slice(1) || "/";
};

type Dict = Record<string, unknown>;
const object = (v: unknown): v is Dict => v !== null && typeof v === "object" && !Array.isArray(v);

function parse(line: string): Dict {
  try {
    const value: unknown = JSON.parse(line);
    if (object(value)) return value;
  } catch {
    // The writer may still be appending the last line.
  }
  return {};
}

const isRealDir = (p: string): boolean => {
  try {
    return lstatSync(p).isDirectory();
  } catch {
    return false;
  }
};

const isRealFile = (p: string): boolean => {
  try {
    return lstatSync(p).isFile();
  } catch {
    return false;
  }
};

function childDirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/** Default Antigravity brain directories on this machine: CLI, app, T3 Code and AGY_DATA_DIR. */
export function antigravityRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const roots: string[] = [];
  const add = (p: string): void => {
    if (!roots.includes(p)) roots.push(p);
  };
  if (env.AGY_DATA_DIR) {
    const base = expandHome(env.AGY_DATA_DIR, env);
    const brain = join(base, "brain");
    add(isRealDir(brain) ? brain : base);
  }
  add(expandHome("~/.gemini/antigravity/brain", env));
  add(expandHome("~/.gemini/antigravity-cli/brain", env));
  const t3 = expandHome("~/.t3/userdata/providers/antigravity", env);
  for (const child of childDirs(t3)) {
    const brain = join(t3, child, "antigravity-acp", "brain");
    if (isRealDir(brain)) add(brain);
  }
  return roots;
}

type Summary = { project: string; child: boolean };

function workspaceProject(raw: unknown): string {
  if (typeof raw !== "string" || !raw) return "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return "";
  }
  if (!Array.isArray(parsed)) return "";
  const first = parsed.find((u): u is string => typeof u === "string" && u.length > 0);
  if (!first) return "";
  if (first.startsWith("file://")) {
    try {
      return fileURLToPath(first);
    } catch {
      return first.slice("file://".length);
    }
  }
  return first;
}

/** Read sibling conversation_summaries.db when present; missing or locked DB falls back cleanly. */
function summariesFor(brainDir: string): Map<string, Summary> {
  const map = new Map<string, Summary>();
  const dbPath = join(dirname(brainDir), "conversation_summaries.db");
  if (!isRealFile(dbPath)) return map;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db
      .prepare(
        "SELECT conversation_id, workspace_uris, parent_conversation_id, non_top_level, spawner_conversation_id FROM conversation_summaries",
      )
      .all();
    for (const row of rows) {
      if (!object(row) || typeof row.conversation_id !== "string") continue;
      const nonTop = Number(row.non_top_level) === 1 || row.non_top_level === "true";
      const hasParent =
        typeof row.parent_conversation_id === "string" && row.parent_conversation_id.trim() !== "";
      const hasSpawner =
        typeof row.spawner_conversation_id === "string" &&
        row.spawner_conversation_id.trim() !== "";
      map.set(row.conversation_id, {
        project: workspaceProject(row.workspace_uris),
        child: nonTop || hasParent || hasSpawner,
      });
    }
  } catch {
    // Unreadable or different schema: fall back to transcript inspection.
  } finally {
    db?.close();
  }
  return map;
}

function hasUserInput(raw: Buffer): boolean {
  const text = raw.toString("utf8");
  for (const line of text.split("\n")) {
    if (!line.includes("USER_INPUT") && !line.includes("USER_EXPLICIT")) continue;
    const r = parse(line);
    if (r.type === "USER_INPUT" || r.source === "USER_EXPLICIT") return true;
  }
  return false;
}

function* brainDirsOf(dir: string): Generator<string> {
  const sub = join(dir, "brain");
  if (isRealDir(sub)) yield sub;
  if (isRealDir(dir)) yield dir;
}

export type AntigravityCandidate = {
  path: string;
  raw: Buffer;
  project: string;
  antigravityId: string;
};

/** Top-level Antigravity transcripts under `dirs`, filtered by workspace path substrings. */
export function* antigravityTranscripts(
  dirs: string[],
  projects: string[],
): Generator<AntigravityCandidate> {
  const seen = new Set<string>();
  for (const dir of dirs) {
    for (const brain of brainDirsOf(dir)) {
      const summaries = summariesFor(brain);
      for (const convId of childDirs(brain)) {
        const sys = join(brain, convId, ".system_generated");
        const logs = join(sys, "logs");
        const path = join(logs, "transcript.jsonl");
        if (seen.has(path) || !isRealDir(sys) || !isRealDir(logs) || !isRealFile(path)) continue;
        seen.add(path);
        const info = summaries.get(convId);
        if (info?.child) continue;
        const project = info?.project ?? "";
        if (projects.length > 0 && !projects.some((p) => project.includes(p))) continue;
        const raw = readFileSync(path);
        if (info === undefined && !hasUserInput(raw)) continue;
        yield { path, raw, project, antigravityId: convId };
      }
    }
  }
}

/** True when a transcript's first JSON line has Antigravity's step header shape. */
export function isAntigravityHeader(firstLine: string): boolean {
  const r = parse(firstLine);
  return (
    typeof r.step_index === "number" &&
    Number.isInteger(r.step_index) &&
    typeof r.created_at === "string"
  );
}

/** Antigravity serializes each tool_calls[].args value as a JSON string; unwrap cleanly. */
function unwrapArg(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

function unwrapArgs(args: unknown): Dict {
  if (!object(args)) return {};
  const out: Dict = {};
  for (const [k, v] of Object.entries(args)) out[k] = unwrapArg(v);
  return out;
}

const DELEGATED_NOTICE = /^Delegated task "[^"]*" \[(?:completed|failed|cancell?ed)\]/;
const SKILL_PATH = /(?:^|\/)skills\/([^/]+)\/SKILL\.md$/;

function cleanUserInput(raw: string): string {
  const inner = /<user_request>([\s\S]*?)<\/user_request>/.exec(raw);
  if (inner) return inner[1]!.trim();
  return raw
    .replace(/<t3_code_instructions>[\s\S]*?<\/t3_code_instructions>/g, "")
    .replace(/<runtime_info>[\s\S]*?<\/runtime_info>/g, "")
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, "")
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, "")
    .replace(/^\s*<USER_REQUEST>\s*/, "")
    .replace(/\s*<\/USER_REQUEST>\s*$/, "")
    .trim();
}

// Map native Antigravity tools to the shared names so --mark, --count, --agent and --skill work across harnesses.
function mapToolCall(name: string, args: Dict, id: unknown): Dict[] {
  const use = (toolName: string, input: Dict, toolId: unknown = id): Dict => ({
    type: "tool_use",
    id: toolId,
    name: toolName,
    input,
  });
  switch (name) {
    case "run_command":
      return [use("Bash", { command: args.CommandLine ?? args.command })];
    case "invoke_subagent":
      return [
        use("Agent", {
          ...args,
          subagent_type:
            typeof args.TypeName === "string" && args.TypeName ? args.TypeName : "self",
        }),
      ];
    case "mcp_t3-code_delegate_task":
      return [
        use("Agent", {
          ...args,
          subagent_type: typeof args.role === "string" && args.role ? args.role : "delegate",
        }),
      ];
    case "send_message":
      return [use("SendMessage", args)];
    case "read_file": {
      const path =
        typeof args.Path === "string" ? args.Path : typeof args.path === "string" ? args.path : "";
      const skill = SKILL_PATH.exec(path);
      return skill
        ? [use("read_file", args), use("Skill", { skill: skill[1]! }, `${String(id)}:skill`)]
        : [use("read_file", args)];
    }
    default:
      return [use(name, args)];
  }
}

export function* antigravityMessages(text: string): Generator<Dict> {
  for (const line of text.split("\n")) {
    const r = parse(line);
    const timestamp = r.created_at;
    if (typeof timestamp !== "string" || !timestamp) continue;
    const turn = (type: string, content: unknown): Dict => ({
      timestamp,
      type,
      message: { content },
    });

    if (r.type === "USER_INPUT" || r.source === "USER_EXPLICIT") {
      const cleaned = cleanUserInput(typeof r.content === "string" ? r.content : "");
      if (!cleaned) continue;
      if (DELEGATED_NOTICE.test(cleaned)) {
        // Preserve timestamp for active duration without inflating user prompts or grep/match hits.
        yield turn("user", [{ type: "tool_result", content: cleaned }]);
      } else {
        yield turn("user", cleaned);
      }
      continue;
    }

    if (r.type === "PLANNER_RESPONSE") {
      const blocks: Dict[] = [];
      if (typeof r.content === "string" && r.content !== "")
        blocks.push({ type: "text", text: r.content });
      if (Array.isArray(r.tool_calls)) {
        for (const [i, tc] of r.tool_calls.entries()) {
          if (!object(tc) || typeof tc.name !== "string") continue;
          const id = tc.id ?? `${String(r.step_index ?? "")}:${i}`;
          blocks.push(...mapToolCall(tc.name, unwrapArgs(tc.args), id));
        }
      }
      yield turn("assistant", blocks);
      continue;
    }

    if (r.type === "GENERIC") {
      const failed = r.status === "ERROR" || (typeof r.exit_code === "number" && r.exit_code !== 0);
      if (failed) {
        const msg =
          typeof r.error === "string" && r.error !== ""
            ? r.error
            : typeof r.content === "string"
              ? r.content
              : "";
        yield turn("user", [{ type: "tool_result", is_error: true, content: msg }]);
      } else {
        yield turn("user", [{ type: "tool_result", content: "" }]);
      }
    }
  }
}

/**
 * Antigravity reports input_tokens already excluding cache_read_tokens, so the cost verb's
 * buckets are already disjoint. No separate cache-write TTL split is recorded.
 */
export function antigravityUsage(text: string): {
  start: string | null;
  responses: { model: string; usage: Dict }[];
} {
  let start: string | null = null;
  const responses: { model: string; usage: Dict }[] = [];
  for (const line of text.split("\n")) {
    const r = parse(line);
    if (start === null && typeof r.created_at === "string" && r.created_at) start = r.created_at;
    if (r.type !== "PLANNER_RESPONSE") continue;
    const hasCounts =
      typeof r.input_tokens === "number" ||
      typeof r.cache_read_tokens === "number" ||
      typeof r.output_tokens === "number";
    if (!hasCounts) continue;
    responses.push({
      model: typeof r.model === "string" && r.model ? r.model : "?",
      usage: {
        input_tokens: Number(r.input_tokens ?? 0),
        cache_read_input_tokens: Number(r.cache_read_tokens ?? 0),
        cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
        output_tokens: Number(r.output_tokens ?? 0),
      },
    });
  }
  return { start, responses };
}
