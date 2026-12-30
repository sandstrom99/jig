// antigravity-eval.mts: Antigravity Markdown role detection, `agy` stream-json CLI arguments,
// staged agent rendering, and event translation for `jig eval`.

import { strip } from "./text.mts";

type Dict = Record<string, unknown>;
const object = (v: unknown): v is Dict => v !== null && typeof v === "object" && !Array.isArray(v);
const unquoted = (s: string): string => s.replace(/^(["'])(.*)\1$/, "$2");

const AGY_KEYS = new Set(["subagent", "mainAgent", "commandExecutionPolicy"]);
const AGY_TOOLS = new Set([
  "read_file",
  "run_command",
  "edit_file",
  "write_file",
  "send_message",
  "manage_task",
]);

export const AGY_CARRIED = [
  "name",
  "description",
  "model",
  "effort",
  "tools",
  "subagent",
  "mainAgent",
  "commandExecutionPolicy",
];

export type AgyAgent = {
  harness: "antigravity";
  description: string;
  prompt: string;
  tools?: string[];
  model?: string;
  effort?: string;
  subagent?: boolean;
  mainAgent?: boolean;
  commandExecutionPolicy?: string;
};

export function parseTools(raw: string | undefined): string[] {
  return (raw ?? "")
    .replace(/^\[(.*)\]$/, "$1")
    .split(",")
    .map((t) => unquoted(strip(t)))
    .filter(Boolean);
}

/** True when a Markdown agent uses Antigravity-specific frontmatter keys or native tool names. */
export function isAntigravityFrontmatter(meta: Map<string, string>): boolean {
  for (const k of AGY_KEYS) if (meta.has(k)) return true;
  return parseTools(meta.get("tools")).some((t) => AGY_TOOLS.has(t));
}

function parseBool(raw: string | undefined, key: string, path: string): boolean | undefined {
  if (raw === undefined) return undefined;
  const v = unquoted(raw).toLowerCase();
  if (v === "true") return true;
  if (v === "false") return false;
  throw new Error(`${path}: ${key} is "${raw}", expected true or false`);
}

export function agyRole(
  meta: Map<string, string>,
  body: string,
  name: string,
  path: string,
): AgyAgent {
  const agent: AgyAgent = {
    harness: "antigravity",
    description: unquoted(meta.get("description") ?? name),
    prompt: strip(body),
  };
  const tools = parseTools(meta.get("tools"));
  if (tools.length > 0) agent.tools = tools;
  const model = meta.get("model");
  const effort = meta.get("effort");
  const policy = meta.get("commandExecutionPolicy");
  const subagent = parseBool(meta.get("subagent"), "subagent", path);
  const mainAgent = parseBool(meta.get("mainAgent"), "mainAgent", path);
  if (model !== undefined) agent.model = unquoted(model);
  if (effort !== undefined) agent.effort = unquoted(effort);
  if (subagent !== undefined) agent.subagent = subagent;
  if (mainAgent !== undefined) agent.mainAgent = mainAgent;
  if (policy !== undefined) agent.commandExecutionPolicy = unquoted(policy);
  return agent;
}

/** Render a staged `.agents/agents/<variant>.md` forcing mainAgent: true so --agent activates it. */
export function agyAgentMarkdown(variant: string, agent: AgyAgent): string {
  const lines = [
    "---",
    `name: ${variant}`,
    `description: ${JSON.stringify(agent.description)}`,
    "mainAgent: true",
  ];
  if (agent.subagent !== undefined) lines.push(`subagent: ${String(agent.subagent)}`);
  if (agent.model !== undefined && agent.model !== "inherit")
    lines.push(`model: ${JSON.stringify(agent.model)}`);
  if (agent.effort !== undefined) lines.push(`effort: ${JSON.stringify(agent.effort)}`);
  if (agent.commandExecutionPolicy !== undefined)
    lines.push(`commandExecutionPolicy: ${JSON.stringify(agent.commandExecutionPolicy)}`);
  if (agent.tools && agent.tools.length > 0) lines.push(`tools: [${agent.tools.join(", ")}]`);
  lines.push("---", "", agent.prompt, "");
  return lines.join("\n");
}

const WHERE_SETTINGS = {
  toolPermission: "proceed-in-sandbox",
  permissions: {
    allow: [
      "read_file",
      "command(rg)",
      "command(git log)",
      "command(git show)",
      "command(git grep)",
      "command(ls)",
      "command(wc)",
      "command(find)",
      "command(grep)",
      "command(head)",
      "command(cat)",
      "command(sed)",
    ],
    deny: ["write_file", "edit_file"],
  },
};

const REVIEW_SETTINGS = {
  toolPermission: "proceed-in-sandbox",
};

const JUDGE_SCHEMA = {
  type: "object",
  properties: { match: { type: "integer" } },
  required: ["match"],
};

const JUDGE_SETTINGS = {
  toolPermission: "strict",
  permissions: {
    deny: ["run_command", "read_file", "write_file", "edit_file", "search_web"],
  },
};

/** One user-turn NDJSON message for `agy --input-format stream-json`. */
export const agyInput = (prompt: string): string =>
  `${JSON.stringify({ event: "user", message: { content: prompt } })}\n`;

export function agyArgs(
  ...[job, arg, variant, addDir]:
    | ["where" | "review", { model?: string; effort?: string }, string, string?]
    | ["judge", string]
): string[] {
  const args = ["--input-format", "stream-json", "--output-format", "stream-json"];
  if (job === "judge") {
    return [
      ...args,
      "--model",
      arg,
      "--json-schema",
      JSON.stringify(JUDGE_SCHEMA),
      "--settings",
      JSON.stringify(JUDGE_SETTINGS),
    ];
  }
  args.push(
    "--agent",
    variant,
    "--sandbox",
    "--mode",
    job === "review" ? "accept-edits" : "default",
    "--settings",
    JSON.stringify(job === "review" ? REVIEW_SETTINGS : WHERE_SETTINGS),
  );
  if (addDir) args.push("--add-dir", addDir);
  if (arg.model && arg.model !== "inherit") args.push("--model", arg.model);
  if (arg.effort) args.push("--effort", arg.effort);
  return args;
}

function stepUsage(su: Dict, ev: Dict): Record<string, number> | undefined {
  const source = object(su.usage)
    ? su.usage
    : object(su.token_usage)
      ? su.token_usage
      : object(ev.usage)
        ? ev.usage
        : su;
  const input = typeof source.input_tokens === "number" ? source.input_tokens : undefined;
  const read =
    typeof source.cache_read_tokens === "number"
      ? source.cache_read_tokens
      : typeof source.cache_read_input_tokens === "number"
        ? source.cache_read_input_tokens
        : undefined;
  if (input === undefined && read === undefined) return undefined;
  return { input_tokens: input ?? 0, cache_read_input_tokens: read ?? 0 };
}

/** Extract the structured match answer from an `agy --output-format stream-json` judge stream. */
export function agyJudgeMatch(stdout: string): unknown {
  let last: Dict | undefined;
  for (const line of stdout.split("\n")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (object(parsed) && parsed.event === "result")
      last = object(parsed.result) ? parsed.result : parsed;
  }
  if (!last) return undefined;
  if (object(last.structured_output) && "match" in last.structured_output)
    return last.structured_output.match;
  if (typeof last.response === "string") {
    try {
      const parsed: unknown = JSON.parse(last.response);
      if (object(parsed)) return parsed.match;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Keep the raw `agy` stream-json as evidence. Translate only for the two eval scorers. */
export function agyEvents(stream: Dict[]) {
  const events: {
    type: string;
    harness?: "antigravity";
    subtype?: string;
    result?: string;
    num_turns?: number | null;
    message?: {
      content?: { type: string; name: string; input: Dict }[];
      usage?: Record<string, number>;
    };
  }[] = [];
  const seenSteps = new Set<number>();

  for (const ev of stream) {
    if (ev.event === "step_update" && object(ev.step_update)) {
      const su = ev.step_update;
      if (su.state !== "DONE") continue;
      if (typeof su.step_index === "number") {
        if (seenSteps.has(su.step_index)) continue;
        seenSteps.add(su.step_index);
      }
      const content: { type: string; name: string; input: Dict }[] = [];
      if (su.step_type === "tool") {
        const info = object(su.tool_info) ? su.tool_info : undefined;
        const toolName = String(su.tool_name ?? info?.name ?? su.name ?? "?");
        const params = object(info?.parameters)
          ? info.parameters
          : object(su.parameters)
            ? su.parameters
            : {};
        if (toolName === "run_command") {
          content.push({
            type: "tool_use",
            name: "Bash",
            input: { command: params.CommandLine ?? params.command },
          });
        } else if (toolName === "edit_file" || toolName === "write_file") {
          content.push({
            type: "tool_use",
            name: "Edit",
            input: { file_path: params.Path ?? params.path ?? params.file_path },
          });
        } else {
          content.push({ type: "tool_use", name: toolName, input: params });
        }
      }
      const subInfo = object(su.subagent_info) ? su.subagent_info : undefined;
      if (subInfo && Array.isArray(subInfo.subagents)) {
        for (const s of subInfo.subagents) {
          if (!object(s)) continue;
          content.push({
            type: "tool_use",
            name: "Agent",
            input: { subagent_type: String(s.type_name ?? s.name ?? "self") },
          });
        }
      }
      const usage = stepUsage(su, ev);
      if (content.length > 0 || usage !== undefined) {
        events.push({
          type: "assistant",
          message: { content, ...(usage ? { usage } : {}) },
        });
      }
      continue;
    }

    if (ev.event === "result") {
      const r = object(ev.result) ? ev.result : ev;
      const response = typeof r.response === "string" ? r.response : "";
      const numTurns = typeof r.num_turns === "number" ? r.num_turns : null;
      events.push({
        type: "result",
        harness: "antigravity",
        subtype: r.status === "SUCCESS" && response ? "success" : "failed",
        result: response,
        num_turns: numTurns,
      });
    }
  }
  return events;
}
