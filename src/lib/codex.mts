// codex.mts: adapt local Codex rollouts to the messages and usage buckets jig
// already tallies. One rollout at a time. Never count the developer context,
// tool output or loaded skill body as something the person said.

import { type Dirent, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { zstdDecompressSync } from "node:zlib";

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

const isRollout = (name: string): boolean => /^rollout-.*\.jsonl(?:\.zst)?$/.test(basename(name));

/** The session root, a date directory, or one day's rollouts. Never follow
 * directory links or descend into another application's project tree. */
export function* rollouts(dir: string): Generator<string> {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const files = new Set(entries.filter((e) => e.isFile()).map((e) => e.name));
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const name = entry.name;
    const path = join(dir, name);
    if (entry.isDirectory() && /^(?:\d{4}|\d\d)$/.test(name)) {
      yield* rollouts(path);
    } else if (
      entry.isFile() &&
      isRollout(name) &&
      !(name.endsWith(".zst") && files.has(name.slice(0, -4)))
    ) {
      yield path;
    }
  }
}

export function rolloutBytes(path: string): Buffer {
  const raw = readFileSync(path);
  return path.endsWith(".zst") ? zstdDecompressSync(raw) : raw;
}

export function rolloutInfo(raw: Buffer): { project: string; id: string } | null {
  const end = raw.indexOf(10);
  const first = parse(raw.subarray(0, end < 0 ? raw.length : end).toString());
  const meta = first.payload;
  if (first.type !== "session_meta" || !object(meta)) return null;
  if (object(meta.source) && meta.source.subagent) return null;
  return { project: String(meta.cwd ?? ""), id: String(meta.id ?? meta.session_id ?? "") };
}

function* rows(text: string) {
  for (const line of text.split("\n")) {
    const { timestamp, type, payload } = parse(line);
    if (object(payload)) yield { timestamp, type, p: payload };
  }
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter(object)
    .flatMap((b) => (typeof b.text === "string" ? [b.text] : []))
    .join("\n");
}

// These names keep existing --mark and --count expressions working.
function call(name: string, args: Dict, id: unknown) {
  const tool = (name: string, input: Dict) => ({ type: "tool_use", id, name, input });
  switch (name) {
    case "exec_command":
    case "shell_command":
    case "shell":
      return tool("Bash", { command: args.cmd ?? args.command });
    case "spawn_agent":
      return tool("Agent", {
        ...args,
        subagent_type: args.agent_type ?? args.subagent_type ?? "default",
      });
    case "send_input":
    case "send_message":
      return tool("SendMessage", args);
    default:
      return tool(name, args);
  }
}

/** Rollouts can mirror each turn as both an API item and a UI event.
 * Prefer completed turns, then legacy events, then raw messages. For shell
 * calls use the completed command when the client wraps tools in code. */
export function* codexMessages(text: string): Generator<Dict> {
  const items = new Set<unknown>();
  const events = new Set<unknown>();
  for (const { type, p } of rows(text)) {
    if (type !== "event_msg") continue;
    events.add(p.type);
    if (p.type === "item_completed" && object(p.item)) items.add(p.item.type);
  }
  const commands = items.has("CommandExecution");
  for (const { timestamp, type, p } of rows(text)) {
    const turn = (type: string, content: unknown) => ({ timestamp, type, message: { content } });
    const tool = (name: string, args: Dict, id: unknown) =>
      turn("assistant", [call(name, args, id)]);
    const failure = (content: unknown) =>
      turn("user", [{ type: "tool_result", is_error: true, content }]);
    if (type === "event_msg") {
      const item = p.type === "item_completed" && object(p.item) ? p.item : {};
      if (item.type === "UserMessage") yield turn("user", messageText(item.content));
      if (item.type === "AgentMessage") yield turn("assistant", messageText(item.content));
      if (item.type === "CommandExecution") {
        const cmd = Array.isArray(item.command) ? item.command.at(-1) : item.command;
        yield tool("exec_command", { cmd }, item.id);
        if (
          item.status === "failed" ||
          (typeof item.exit_code === "number" && item.exit_code !== 0)
        )
          yield failure(item.aggregated_output);
      }
      if (p.type === "user_message" && !items.has("UserMessage")) yield turn("user", p.message);
      if (p.type === "agent_message" && !items.has("AgentMessage"))
        yield turn("assistant", p.message);
      continue;
    }
    if (type !== "response_item") continue;
    if (p.type === "message") {
      const body = messageText(p.content);
      if (p.role === "user") {
        const skill = /^\s*<skill>\s*<name>([^<]+)<\/name>/.exec(body);
        if (skill) yield tool("Skill", { skill: skill[1] }, p.id);
        else if (
          !items.has("UserMessage") &&
          !events.has("user_message") &&
          !/^\s*(?:# AGENTS\.md instructions|<(?:environment_context|permissions instructions|user_instructions|skill|subagent_notification)\b)/.test(
            body,
          )
        )
          yield turn("user", body);
      }
      if (p.role === "assistant" && !items.has("AgentMessage") && !events.has("agent_message"))
        yield turn("assistant", body);
    } else if (p.type === "function_call" || p.type === "custom_tool_call") {
      const name = String(p.name);
      if (commands && ["exec", "exec_command", "shell_command", "shell"].includes(name)) continue;
      const args = typeof p.arguments === "string" ? parse(p.arguments) : p.arguments;
      yield tool(name, object(args) ? args : { input: p.input }, p.call_id);
    } else if (p.type === "function_call_output" && !commands && typeof p.output === "string") {
      const out = parse(p.output);
      const exit = object(out.metadata) ? out.metadata.exit_code : out.exit_code;
      if (
        (typeof exit === "number" && exit !== 0) ||
        /^(?:Process exited with code|Exit code:) [1-9]\d*/m.test(p.output)
      )
        yield failure(out.output ?? p.output);
    }
  }
}

// Input includes cache hits, output includes reasoning. The cost verb's
// buckets are disjoint. Codex does not report a separate TTL write charge.
function usage(u: Dict) {
  const read = Number(u.cached_input_tokens ?? 0);
  return {
    input_tokens: Math.max(0, Number(u.input_tokens ?? 0) - read),
    cache_read_input_tokens: read,
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
    output_tokens: Number(u.output_tokens ?? 0),
  };
}

/** The newer response ledger and the old cumulative events can occur together.
 * Prefer the ledger, deduplicated by response id. A rate-limit update can
 * repeat the previous event without consuming another token. */
export function codexUsage(text: string) {
  type Response = { model: string; usage: Dict };
  const ledger = new Map<unknown, Response>();
  const counts: Response[] = [];
  let start: string | null = null;
  let model = "?";
  let previous: Dict = {};
  for (const { timestamp, type, p } of rows(text)) {
    if (start === null && typeof timestamp === "string") start = timestamp;
    if ((type === "turn_context" || type === "session_meta") && typeof p.model === "string")
      model = p.model;
    if (type === "token_usage_record" && object(p.usage)) {
      ledger.set(p.response_id ?? Symbol(), {
        model: String(p.model ?? model),
        usage: usage(p.usage),
      });
    }
    if (type !== "event_msg" || p.type !== "token_count" || !object(p.info)) continue;
    const total = p.info.total_token_usage;
    const last = p.info.last_token_usage;
    if (!object(total)) {
      if (object(last)) counts.push({ model, usage: usage(last) });
      continue;
    }
    const delta: Dict = {};
    for (const k of ["input_tokens", "cached_input_tokens", "output_tokens"])
      delta[k] = Number(total[k] ?? 0) - Number(previous[k] ?? 0);
    previous = total;
    if (Number(delta.input_tokens) > 0 || Number(delta.output_tokens) > 0)
      counts.push({ model, usage: usage(object(last) ? last : delta) });
  }
  return { start, responses: ledger.size ? [...ledger.values()] : counts };
}
