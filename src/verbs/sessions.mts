// jig sessions — the Claude Code, Codex and Antigravity sessions that used a skill or an agent, each tallied.
//
//   jig sessions [--match TEXT… | --agent NAME… | --skill NAME…] [--harness claude|codex|antigravity|all] [--dir DIR]… [--project TEXT]… [--since D] [--until D] [--idle MIN] [--mark NAME=REGEX]… [--grep NAME=REGEX]… [--count NAME=REGEX]… [--paths | --bars | --json]
//
// With no pick it is the first look, before any tool of your own has a marker: every
// session tallied into one summary, with no row per session, and under it the skills
// called and the slash commands typed, each with the sessions it appears in. Those are
// the names to pick by next.
//
//   jig sessions
//   jig sessions --since 2026-10-01
//
// Picks sessions by text in a user turn, by the subagent type they spawned, or by the
// skill they called, which is how a skill reached by what the person said is found,
// since only one typed as a slash command leaves text in a user turn. A skill goes by
// the whole name the first look prints, a plugin's with its plugin first. The examples
// pick by what any account has, a command and an agent kind of the harness's own and a
// skill of this plugin's, so each runs as written:
//
//   jig sessions --match '<command-name>/compact</command-name>'
//   jig sessions --skill jig:retro
//   jig sessions --agent general-purpose --since 2026-10-01
//   jig sessions --agent general-purpose --since 2026-10-13 --until 2026-10-19
//   jig sessions --skill jig:retro --mark measure='^Bash .*jig sessions ' --mark record='^Bash .*jig log edits append' --bars
//   jig sessions --skill jig:retro --since 2026-10-24 --grep held='Held since last time' --count log='^Bash .*jig log ' --count cost='^Bash .*jig cost'
//
// Each session is one row: its date, wall and active minutes (a gap longer than --idle,
// 15 by default, is idle), prompts, tool calls, agents spawned, messages sent to them,
// tool errors, the tokens its subagents reported and the cost the harness recorded.
// Claude projects, Codex sessions and Antigravity transcripts are read by default.
// --harness selects one. --dir replaces the default roots. --project matches a project slug or working path.
// --since and --until are YYYY-MM-DD, held to the UTC date of a session's first timestamp.
//
// A --mark is tested against "<tool name> <compact JSON of its input>" for every tool
// call, and its first match starts a phase. A --grep counts hits in the text of user and
// assistant turns, never in tool results or the loaded skill text. A --count is tested
// against the same string as a --mark and adds one for every tool call that matches,
// where a mark keeps only its first, so how often a command or a flag was run is read
// from the transcripts with nothing written. --paths prints only the matched transcript
// paths, for `jig cost`; --bars prints the panels `jig draw bars` draws; --json prints
// every session and the summary.

import { type ArgSpec, type Named, named, onlyFlags, parseArgs } from "../lib/args.mts";
import { UsageError, answer, say, warn } from "../lib/cli.mts";
import { fixed, general, median, repr, roundHalfEven, sum } from "../lib/format.mts";
import { float, lstrip, rstrip } from "../lib/text.mts";
import {
  type Candidate,
  antigravityRoots,
  antigravityTranscripts,
  codexTranscripts,
  NOT_PROMPTS,
  SKILL_BODY,
  byCodePoint,
  candidates,
  commandOf,
  expandHome,
  isDict,
  matchNeedles,
  records,
  sessionsDir,
  parseTs,
  projectsDir,
  resultText,
  textBlocks,
  transcripts,
  userText,
} from "../lib/transcripts.mts";

export const name = "sessions";
export const summary = "the sessions that used a skill or an agent, tallied";
export const spec: ArgSpec = {
  bool: ["paths", "bars", "json"],
  value: ["harness", "since", "until", "idle"],
  list: ["dir", "project", "match", "agent", "skill", "mark", "grep", "count"],
};

const USAGE =
  "jig sessions [--match TEXT… | --agent NAME… | --skill NAME…] [--since D] [--until D] …";

/** Python's `len` and `ljust`, which count code points. */
// Only a surrogate pair is two code units and one code point.
const width = (s: string): number => (/[\ud800-\udfff]/.test(s) ? Array.from(s).length : s.length);
const ljust = (s: string, w: number): string => s + " ".repeat(Math.max(0, w - width(s)));

/** Python's truth test on a JSON value: null, false, 0, "", [] and {} are false. */
const truthy = (v: unknown): boolean =>
  Array.isArray(v) ? v.length > 0 : isDict(v) ? Object.keys(v).length > 0 : Boolean(v);

/** A Counter: insertion order, as Python's dict keeps it. */
type Counter = Map<string, number>;
const bump = (c: Counter, k: string, n = 1): void => void c.set(k, (c.get(k) ?? 0) + n);

/** `Counter.most_common`: by count, descending, ties kept in first-seen order. */
const mostCommon = (c: Counter, n?: number): [string, number][] =>
  [...c].sort((a, b) => b[1] - a[1]).slice(0, n);

/** Hits of `rx` in `t`, counted as Python's `findall` counts them. */
const hits = (rx: RegExp, t: string): number => t.match(rx)?.length ?? 0;

export type CostState = {
  usd: number | null;
  duration_ms: unknown;
  models: string[];
  started_ms: unknown;
};

export type Session = {
  path: string;
  id: string;
  project: string;
  prompts: number;
  tools: number;
  tool_names: Counter;
  agents: Counter;
  skills: Counter;
  commands: Counter;
  messages: number;
  errors: number;
  error_texts: Counter;
  grep: Record<string, number>;
  count: Record<string, number>;
  cost: CostState | null;
  start: Date;
  date: string;
  wall: number;
  active: number;
  cost_partial: boolean;
  phases: number[];
  mark_minute: Record<string, number | null>;
  agent_tok: number | null;
  agent_tok_by_type: Counter;
};

export type Picks = { match: string[]; agent: string[]; skill: string[]; idle: number };

/** True when nothing picks: then every session is one the person asked for. */
const picksNone = (p: Picks): boolean =>
  p.match.length === 0 && p.agent.length === 0 && p.skill.length === 0;

/**
 * One transcript's tally, or null when it was not picked: no user turn matched, and it
 * neither spawned an agent nor called a skill that was asked for.
 */
export function tally(
  c: Candidate,
  picks: Picks,
  marks: Named,
  greps: Named,
  counts: Named,
): Session | null {
  const counting = greps.map((g) => ({ name: g.name, rx: new RegExp(g.rx.source, "g") }));
  const grep: Record<string, number> = {};
  for (const g of greps) grep[g.name] = 0;
  const count: Record<string, number> = {};
  for (const k of counts) count[k.name] = 0;
  const tool_names: Counter = new Map();
  const agents: Counter = new Map();
  const skills: Counter = new Map();
  const commands: Counter = new Map();
  const error_texts: Counter = new Map();
  let matched = picksNone(picks);
  let [prompts, tools, messages, errors] = [0, 0, 0, 0];
  let cost: CostState | null = null;
  const times: Date[] = [];
  const markAt = new Map<string, Date>();
  // Keyed by tool_use id, which a record may lack; Python keys that as None, and so null here.
  const spawnType = new Map<unknown, string>();
  const toolName = new Map<unknown, string>();
  const taskTool = new Map<unknown, unknown>();
  const notes = new Map<string, { tool: string | null; tokens: number }>();
  const grepHits = (t: string): void => {
    for (const g of counting) grep[g.name]! += hits(g.rx, t);
  };

  for (const { message: d, notes: completed } of records(c)) {
    for (const n of completed) {
      // A resumed agent notifies again, and the later count includes the earlier one,
      // so the largest is the agent's total.
      const had = notes.get(n.task);
      if (had === undefined || n.tokens > had.tokens)
        notes.set(n.task, { tool: n.tool, tokens: n.tokens });
    }
    if (!isDict(d)) continue;
    const kind = d.type;
    if (kind === "cost-state") {
      const usage = isDict(d.modelUsage) ? d.modelUsage : {};
      cost = {
        usd: typeof d.totalCostUSD === "number" ? d.totalCostUSD : null,
        duration_ms: d.totalDuration ?? null,
        models: Object.keys(usage).sort(byCodePoint),
        started_ms: d.startTime ?? null,
      };
      continue;
    }
    if ((kind !== "user" && kind !== "assistant") || typeof d.timestamp !== "string") continue;
    const ts = d.timestamp === "" ? null : parseTs(d.timestamp);
    if (ts === null) continue;
    times.push(ts);
    const content = isDict(d.message) ? d.message.content : undefined;

    if (kind === "user") {
      const text = userText(content);
      if (text !== null) {
        const lead = lstrip(text);
        // A loaded skill body is not the person's text, and a skill's own quotes the markers.
        if (!lead.startsWith(SKILL_BODY) && picks.match.some((m) => text.includes(m)))
          matched = true;
        if (!NOT_PROMPTS.some((p) => lead.startsWith(p))) prompts++;
        const typed = commandOf(lead);
        if (typed !== null) bump(commands, typed);
      }
      // The loaded skill text would hit every session once.
      for (const t of textBlocks(content)) if (!lstrip(t).startsWith(SKILL_BODY)) grepHits(t);
      if (Array.isArray(content)) {
        const result = d.toolUseResult;
        for (const b of content) {
          if (!isDict(b) || b.type !== "tool_result") continue;
          if (truthy(b.is_error)) {
            errors++;
            bump(error_texts, resultText(b));
          }
          // SendMessage results carry the agentId too; only a spawn names the type.
          const use = b.tool_use_id ?? null;
          if (isDict(result) && truthy(result.agentId) && spawnType.has(use))
            taskTool.set(result.agentId, use);
        }
      }
      continue;
    }

    for (const t of textBlocks(content)) grepHits(t);
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (!isDict(b) || b.type !== "tool_use") continue;
      const tool = b.name === undefined ? "?" : String(b.name);
      const input = truthy(b.input) ? (b.input as Record<string, unknown>) : {};
      const id = b.id ?? null;
      tools++;
      bump(tool_names, tool);
      toolName.set(id, tool);
      if (tool === "Agent") {
        const type = truthy(input.subagent_type) ? String(input.subagent_type) : "general-purpose";
        bump(agents, type);
        spawnType.set(id, type);
        if (picks.agent.includes(type)) matched = true;
      } else if (tool === "SendMessage") messages++;
      else if (tool === "Skill" && truthy(input.skill)) {
        const skill = String(input.skill);
        bump(skills, skill);
        if (picks.skill.includes(skill)) matched = true;
      }
      if (marks.length > 0 || counts.length > 0) {
        const probe = `${tool} ${JSON.stringify(input)}`;
        for (const m of marks) if (!markAt.has(m.name) && m.rx.test(probe)) markAt.set(m.name, ts);
        for (const k of counts) if (k.rx.test(probe)) count[k.name]!++;
      }
    }
  }

  if (!matched || times.length === 0) return null;
  times.sort((a, b) => a.getTime() - b.getTime());
  const start = times[0]!;
  const idle = picks.idle * 60;
  const gaps = times
    .slice(1)
    .map((b, i) => ({ at: times[i]!, g: (b.getTime() - times[i]!.getTime()) / 1000 }))
    .filter((x) => x.g <= idle);

  // The cost-state is written by the process that ran the session, so after a resume it
  // covers only the last process and would understate the cost.
  let cost_partial = false;
  const started = cost?.started_ms;
  if (typeof started === "number" && started / 1000 - start.getTime() / 1000 > 5 * 60) {
    cost = null;
    cost_partial = true;
  }

  // Each phase runs from its mark to the next one found. A mark found earlier than the one
  // before it is held at that one, so no phase is negative.
  const bounds: (Date | null)[] = [];
  let last = start;
  for (const m of marks) {
    const t = markAt.get(m.name);
    if (t !== undefined && t > last) last = t;
    bounds.push(t === undefined ? null : last);
  }
  const phases: number[] = Array.from({ length: marks.length + 1 }, () => 0);
  for (const { at, g } of gaps) {
    let seg = 0;
    bounds.forEach((b, i) => {
      if (b !== null && at >= b) seg = i + 1;
    });
    phases[seg]! += g / 60;
  }
  const mark_minute: Record<string, number | null> = {};
  for (const m of marks) {
    const t = markAt.get(m.name);
    mark_minute[m.name] =
      t === undefined ? null : sum(gaps.filter((x) => x.at < t).map((x) => x.g)) / 60;
  }

  const agent_tok_by_type: Counter = new Map();
  for (const [task, n] of notes) {
    const tool = (taskTool.get(task) as string | null | undefined) || n.tool;
    const spawned = spawnType.get(tool);
    if (spawned !== undefined) bump(agent_tok_by_type, spawned, n.tokens);
    // Agents a Workflow ran have no Agent call to name their type.
    else
      bump(
        agent_tok_by_type,
        toolName.has(tool) ? `(${toolName.get(tool)!.toLowerCase()})` : "(unlinked)",
        n.tokens,
      );
  }

  return {
    path: c.path,
    id: Array.from(c.codexId || c.antigravityId || c.path.slice(c.path.lastIndexOf("/") + 1))
      .slice(0, 8)
      .join(""),
    project: c.project,
    prompts,
    tools,
    tool_names,
    agents,
    skills,
    commands,
    messages,
    errors,
    error_texts,
    grep,
    count,
    cost,
    start,
    date: start.toISOString().slice(0, 10),
    wall: (times.at(-1)!.getTime() - start.getTime()) / 1000 / 60,
    active: sum(gaps.map((x) => x.g)) / 60,
    cost_partial,
    phases,
    mark_minute,
    agent_tok: notes.size > 0 ? [...notes.values()].reduce((a, n) => a + n.tokens, 0) : null,
    agent_tok_by_type,
  };
}

const phaseNames = (marks: Named): string[] => ["(start)", ...marks.map((m) => m.name)];

export type Aggregate = {
  sessions: number;
  period: [string, string] | null;
  active_minutes: { sum: number; median: number | null; max: number | null };
  prompts_median: number | null;
  tools_median: number | null;
  agents: Record<string, number>;
  messages: { total: number; sessions: number };
  agent_tokens: {
    sum: number;
    median: number | null;
    sessions: number;
    by_type: Record<string, number>;
  };
  errors: { total: number; top: [string, number][] };
  cost: { usd: number; priced: number; resumed: number; unpriced: number };
  phases: { phase: string; minutes: number; percent: number }[];
  grep: Record<string, { sessions: number; hits: number }>;
  count: Record<string, { sessions: number; calls: number }>;
  tools: Record<string, number>;
  /** The sessions each skill was called in, and each slash command typed in: what the first look lists. */
  skills: Record<string, number>;
  commands: Record<string, number>;
};

/** The summary under the table, and the document --json prints beside the sessions. */
export function aggregate(
  sessions: Session[],
  marks: Named,
  greps: Named,
  counts: Named,
): Aggregate {
  const act = sessions.map((s) => s.active);
  const [agents, tools, errors, tokType]: Counter[] = [new Map(), new Map(), new Map(), new Map()];
  for (const s of sessions) {
    for (const [k, v] of s.agents) bump(agents, k, v);
    for (const [k, v] of s.tool_names) bump(tools, k, v);
    for (const [k, v] of s.error_texts) bump(errors, k, v);
    for (const [k, v] of s.agent_tok_by_type) bump(tokType, k, v);
  }
  // By sessions and not by calls, so a name's number is the sessions a pick by it returns.
  const sessionsWith = (of: (s: Session) => Counter): Record<string, number> => {
    const seen: Counter = new Map();
    for (const s of sessions) for (const k of of(s).keys()) bump(seen, k);
    return Object.fromEntries(mostCommon(seen));
  };
  const toks = sessions.flatMap((s) => (s.agent_tok === null ? [] : [s.agent_tok]));
  const priced = sessions.flatMap((s) => (s.cost?.usd != null ? [s.cost.usd] : []));
  const phases = phaseNames(marks).map((_, i) => sum(sessions.map((s) => s.phases[i]!)));
  const total = sum(phases);
  const n = sessions.length;
  const grep: Aggregate["grep"] = {};
  for (const g of greps)
    grep[g.name] = {
      sessions: sessions.filter((s) => s.grep[g.name]).length,
      hits: sessions.reduce((a, s) => a + s.grep[g.name]!, 0),
    };
  const count: Aggregate["count"] = {};
  for (const k of counts)
    count[k.name] = {
      sessions: sessions.filter((s) => s.count[k.name]).length,
      calls: sessions.reduce((a, s) => a + s.count[k.name]!, 0),
    };
  return {
    sessions: n,
    period: n > 0 ? [sessions[0]!.date, sessions[n - 1]!.date] : null,
    active_minutes: {
      sum: roundHalfEven(sum(act), 1),
      median: n > 0 ? roundHalfEven(median(act), 1) : null,
      max: n > 0 ? roundHalfEven(Math.max(...act), 1) : null,
    },
    prompts_median: n > 0 ? median(sessions.map((s) => s.prompts)) : null,
    tools_median: n > 0 ? median(sessions.map((s) => s.tools)) : null,
    agents: Object.fromEntries(mostCommon(agents)),
    messages: {
      total: sessions.reduce((a, s) => a + s.messages, 0),
      sessions: sessions.filter((s) => s.messages).length,
    },
    agent_tokens: {
      sum: toks.reduce((a, t) => a + t, 0),
      median: toks.length > 0 ? median(toks) : null,
      sessions: toks.length,
      by_type: Object.fromEntries(mostCommon(tokType)),
    },
    errors: { total: sessions.reduce((a, s) => a + s.errors, 0), top: mostCommon(errors, 5) },
    cost: {
      usd: roundHalfEven(sum(priced), 2),
      priced: priced.length,
      resumed: sessions.filter((s) => s.cost_partial).length,
      unpriced: n - priced.length,
    },
    phases:
      marks.length > 0
        ? phaseNames(marks).map((phase, i) => ({
            phase,
            minutes: roundHalfEven(phases[i]!, 1),
            percent: total ? roundHalfEven((100 * phases[i]!) / total) : 0,
          }))
        : [],
    grep,
    count,
    tools: Object.fromEntries(mostCommon(tools, 10)),
    skills: sessionsWith((s) => s.skills),
    commands: sessionsWith((s) => s.commands),
  };
}

const num = (v: number | null, digits: number): string => (v === null ? "-" : fixed(v, digits));
const pairs = (o: Record<string, number>): string =>
  Object.entries(o)
    .map(([k, v]) => `${k}:${v}`)
    .join(" ");

/** The table, one row per session, then the summary. */
export function textLines(
  sessions: Session[],
  a: Aggregate,
  marks: Named,
  greps: Named,
  counts: Named,
): string[] {
  const head = [
    "date",
    "id",
    "project",
    "wall",
    "active",
    "prompts",
    "tools",
    "agents",
    "messages",
    "errors",
    "agent_tok",
    "cost$",
    ...marks.map((m) => m.name),
  ];
  const rows = [head];
  for (const s of sessions)
    rows.push([
      s.date,
      s.id,
      s.project.split("-").slice(-2).join("-"),
      fixed(s.wall, 0),
      fixed(s.active, 1),
      String(s.prompts),
      String(s.tools),
      mostCommon(s.agents)
        .map(([k, v]) => `${k}:${v}`)
        .join(" ") || "-",
      String(s.messages),
      String(s.errors),
      s.agent_tok === null ? "-" : String(s.agent_tok),
      num(s.cost?.usd ?? null, 2),
      ...marks.map((m) => num(s.mark_minute[m.name]!, 0)),
    ]);
  const widths = head.map((_, i) => Math.max(...rows.map((r) => width(r[i]!))));
  const out = rows.map((r) => rstrip(r.map((c, i) => ljust(c, widths[i]!)).join("  ")));
  if (sessions.length === 0) return out;
  return [...out, "", ...summaryLines(a, greps, counts)];
}

/** The summary of at least one session: what the table ends with, and all the first look prints of them. */
function summaryLines(a: Aggregate, greps: Named, counts: Named): string[] {
  const m = a.active_minutes;
  const t = a.agent_tokens;
  const c = a.cost;
  const out = [
    `sessions ${a.sessions}  period ${a.period![0]}..${a.period![1]}`,
    `active minutes  sum ${fixed(m.sum, 0)} / median ${repr(m.median!)} / max ${repr(m.max!)}`,
    `prompts median ${general(a.prompts_median!)}  tools median ${general(a.tools_median!)}`,
    `agents spawned  ${pairs(a.agents) || "-"}`,
    `messages  ${a.messages.total} in ${a.messages.sessions} sessions`,
    `agent tokens  sum ${t.sum}  median ${fixed(t.median || 0, 0)} per session  (${t.sessions} sessions reported)`,
  ];
  if (Object.keys(t.by_type).length > 0) out.push(`agent tokens by type  ${pairs(t.by_type)}`);
  out.push(`errors  ${a.errors.total}`);
  for (const [text, n] of a.errors.top) out.push(`  ${String(n).padStart(4)}  ${text}`);
  let line = `cost  $${fixed(c.usd, 2)}  priced by Claude Code: ${c.priced} of ${a.sessions}`;
  if (c.resumed) line += `, ${c.resumed} resumed and left unpriced`;
  if (c.unpriced) line += "; price the rest with jig cost over --paths";
  out.push(line);
  if (a.phases.length > 0) {
    out.push("phases (active minutes)");
    const w = Math.max(...a.phases.map((p) => width(p.phase)));
    for (const p of a.phases)
      out.push(
        `  ${ljust(p.phase, w)}  ${fixed(p.minutes, 1).padStart(7)}  ${String(p.percent).padStart(3)}%`,
      );
  }
  // In the order given: an object puts a name like `404` before the others.
  for (const n of new Set(greps.map((g) => g.name))) {
    const g = a.grep[n]!;
    out.push(`grep ${n}  ${g.sessions} sessions, ${g.hits} hits`);
  }
  for (const n of new Set(counts.map((k) => k.name))) {
    const k = a.count[n]!;
    out.push(`count ${n}  ${k.sessions} sessions, ${k.calls} calls`);
  }
  out.push(`top tools  ${pairs(a.tools)}`);
  return out;
}

/** How many names the first look prints of each kind; --json holds every one. */
const LOOK_NAMES = 10;

/**
 * The first look: the summary alone, then the skills called and the slash commands typed,
 * most sessions first. Nothing when there is no session.
 */
export function lookLines(a: Aggregate, greps: Named, counts: Named): string[] {
  if (a.sessions === 0) return [];
  const first = (o: Record<string, number>): string =>
    pairs(Object.fromEntries(Object.entries(o).slice(0, LOOK_NAMES))) || "-";
  return [
    ...summaryLines(a, greps, counts),
    `skills, by sessions  ${first(a.skills)}`,
    `commands, by sessions  ${first(a.commands)}`,
  ];
}

/** The panels `jig draw bars` draws: phase minutes, agents spawned, tool calls counted. */
export function barsText(a: Aggregate, marks: Named, counts: Named): string {
  const blocks: string[] = [];
  if (marks.length > 0)
    blocks.push(
      ["ACTIVE MINUTES", ...a.phases.map((p) => `${p.phase} ${fixed(p.minutes, 0)}`)].join("\n"),
    );
  if (Object.keys(a.agents).length > 0)
    blocks.push(
      ["AGENTS SPAWNED", ...Object.entries(a.agents).map(([k, v]) => `${k} ${v}`)].join("\n"),
    );
  if (counts.length > 0)
    blocks.push(
      [
        "TOOL CALLS",
        ...[...new Set(counts.map((k) => k.name))].map((n) => `${n} ${a.count[n]!.calls}`),
      ].join("\n"),
    );
  return blocks.join("\n\n");
}

/** One session as --json prints it. */
function sessionJson(s: Session, marks: Named): Record<string, unknown> {
  const names = phaseNames(marks);
  return {
    date: s.date,
    id: s.id,
    project: s.project,
    path: s.path,
    wall: roundHalfEven(s.wall, 1),
    active: roundHalfEven(s.active, 1),
    prompts: s.prompts,
    tools: s.tools,
    agents: Object.fromEntries(s.agents),
    skills: Object.fromEntries(s.skills),
    commands: Object.fromEntries(s.commands),
    messages: s.messages,
    errors: s.errors,
    agent_tok: s.agent_tok,
    agent_tok_by_type: Object.fromEntries(s.agent_tok_by_type),
    cost: s.cost?.usd == null ? null : roundHalfEven(s.cost.usd, 2),
    cost_partial: s.cost_partial,
    duration_ms: s.cost ? s.cost.duration_ms : null,
    models: s.cost ? s.cost.models : [],
    marks: Object.fromEntries(
      Object.entries(s.mark_minute).map(([k, v]) => [k, v === null ? null : roundHalfEven(v, 1)]),
    ),
    phases:
      marks.length > 0
        ? Object.fromEntries(s.phases.map((p, i) => [names[i]!, roundHalfEven(p, 1)]))
        : {},
    grep: s.grep,
    count: s.count,
  };
}

/** A `YYYY-MM-DD` that is a real day, or a UsageError naming the flag. */
function day(v: string | undefined, flag: string): string | null {
  if (v === undefined) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const t = m ? new Date(0) : null;
  t?.setUTCFullYear(Number(m![1]), Number(m![2]) - 1, Number(m![3]));
  if (!t || Number(m![1]) < 1 || t.toISOString().slice(0, 10) !== v)
    throw new UsageError(`--${flag} wants YYYY-MM-DD, got '${v}'`);
  return v;
}

/** `--idle` as Python's float() reads it, in minutes. */
function minutes(v: string | undefined): number {
  if (v === undefined) return 15;
  const n = float(v);
  if (n === null) throw new UsageError(`--idle wants a number of minutes, got '${v}'`);
  return n;
}

export function run(argv: string[], env: NodeJS.ProcessEnv = process.env): number {
  const { pos, opts } = parseArgs(argv, spec);
  onlyFlags(pos, USAGE);
  const list = (k: string): string[] => (opts[k] as string[] | undefined) ?? [];
  const idle = minutes(opts.idle as string | undefined);
  const picks: Picks = { match: list("match"), agent: list("agent"), skill: list("skill"), idle };
  const look = picksNone(picks);
  const since = day(opts.since as string | undefined, "since");
  const until = day(opts.until as string | undefined, "until");
  const marks = named(list("mark"), "mark");
  const greps = named(list("grep"), "grep");
  const counts = named(list("count"), "count");

  const harness = opts.harness ?? "all";
  if (!["claude", "codex", "antigravity", "all"].includes(String(harness)))
    throw new UsageError("--harness takes claude, codex, antigravity or all");
  const roots = list("dir").map((d) => expandHome(d, env));
  const claude =
    harness === "claude" || harness === "all" ? (roots.length ? roots : [projectsDir(env)]) : [];
  const codex =
    harness === "codex" || harness === "all" ? (roots.length ? roots : [sessionsDir(env)]) : [];
  const antigravity =
    harness === "antigravity" || harness === "all"
      ? roots.length
        ? roots
        : antigravityRoots(env)
      : [];
  const dirs = [...new Set([...claude, ...codex, ...antigravity])];
  const bytes = (names: string[]): Buffer[] => names.map((n) => Buffer.from(n, "utf8"));
  const read = look
    ? transcripts(claude, list("project"))
    : candidates(
        claude,
        list("project"),
        picks.match.flatMap(matchNeedles),
        bytes(picks.agent),
        bytes(picks.skill),
      );
  const sessions: Session[] = [];
  for (const source of [
    read,
    codexTranscripts(codex, list("project")),
    antigravityTranscripts(antigravity, list("project")),
  ])
    for (const c of source) {
      const s = tally(c, picks, marks, greps, counts);
      if (s && (since === null || s.date >= since) && (until === null || s.date <= until))
        sessions.push(s);
    }
  sessions.sort((a, b) => a.start.getTime() - b.start.getTime());
  // A look that a date or a project emptied found sessions there, so it does not say none.
  const narrowed = since !== null || until !== null || list("project").length > 0;
  if (sessions.length === 0)
    warn(look && !narrowed ? `no session under ${dirs.join(", ")}` : "no session matched");

  if (opts.paths === true) {
    answer(false, sessions, (ss) => ss.map((s) => s.path));
    return 0;
  }
  const agg = aggregate(sessions, marks, greps, counts);
  if (opts.bars === true) {
    answer(false, agg, (a) => [barsText(a, marks, counts)]);
    return 0;
  }
  if (opts.json === true) {
    // One space of indent, as the script this replaced printed, which readers already parse.
    const doc = { sessions: sessions.map((s) => sessionJson(s, marks)), aggregate: agg };
    console.log(JSON.stringify(doc, null, 1));
    return 0;
  }
  if (look) {
    answer(false, agg, (a) => lookLines(a, greps, counts));
    if (sessions.length > 0)
      say(
        "this is every session; next: pick a name above and run jig sessions --skill NAME, --agent NAME or --match TEXT",
      );
    return 0;
  }
  answer(false, agg, (a) => textLines(sessions, a, marks, greps, counts));
  return 0;
}
