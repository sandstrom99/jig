// The portable subset emitted for standalone Codex roles. Reject settings
// we cannot reproduce in exec instead of measuring a different agent.
export function codexRole(text: string, path: string) {
  const values = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (/^\s*(#|$)/.test(line)) continue;
    const match =
      /^\s*(name|description|developer_instructions|model|model_reasoning_effort)\s*=\s*(".*")\s*$/.exec(
        line,
      );
    if (!match || values.has(match[1]!))
      throw new Error(`${path}: expected one double-quoted string per Codex role field`);
    values.set(match[1]!, JSON.parse(match[2]!) as string);
  }
  const description = values.get("description");
  const prompt = values.get("developer_instructions");
  if (!values.get("name") || !description || !prompt)
    throw new Error(`${path}: missing name, description or developer_instructions`);
  return {
    harness: "codex" as const,
    description,
    prompt,
    model: values.get("model"),
    effort: values.get("model_reasoning_effort"),
  };
}

export function execArgs(
  ...[job, agent]:
    | ["where" | "review", { prompt: string; model?: string; effort?: string }]
    | ["judge", string]
) {
  const args = [
    "exec",
    "--ephemeral",
    "--ignore-user-config",
    "--sandbox",
    job === "review" ? "workspace-write" : "read-only",
    "-c",
    "features.hooks=false",
    "-c",
    "agents.enabled=false",
  ];
  if (job !== "judge") {
    args.push("--json", "-c", `developer_instructions=${JSON.stringify(agent.prompt)}`);
    if (agent.model) args.push("--model", agent.model);
    if (agent.effort) args.push("-c", `model_reasoning_effort=${JSON.stringify(agent.effort)}`);
  } else args.push("--model", agent, "--skip-git-repo-check", "-c", "features.shell_tool=false");
  return [...args, "-"];
}

type Item = { type?: string; command?: string; text?: string; changes?: { path: string }[] };
type RecordLine = { type?: string; item?: Item };

/** Keep the original JSONL as evidence. Translate only for the two scorers. */
export function execEvents(stream: RecordLine[]) {
  const events = [];
  let text = "";
  for (const event of stream) {
    const it = event.item;
    if (event.type === "item.completed" && it) {
      if (it.type === "agent_message" && it.text) text = it.text;
      if (it.type === "command_execution")
        events.push({
          type: "assistant",
          message: {
            content: [{ type: "tool_use", name: "Bash", input: { command: it.command } }],
          },
        });
      if (it.type === "file_change")
        for (const change of it.changes ?? [])
          events.push({
            type: "assistant",
            message: {
              content: [{ type: "tool_use", name: "Edit", input: { file_path: change.path } }],
            },
          });
    }
    if (event.type === "turn.completed" || event.type === "turn.failed")
      events.push({
        type: "result",
        harness: "codex" as const,
        subtype: event.type === "turn.completed" && text ? "success" : "failed",
        result: text,
      });
  }
  return events;
}
