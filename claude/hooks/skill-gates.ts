import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

type Gate = {
  skill: string;
  commands: RegExp[];
};

// A command counts only at the start of the shell line or of a chained command, so text inside sed or echo does not.
const START = String.raw`(?:^|[;&|({\n]|\$\()\s*(?:\w+=\S*\s+)*`;
const command = (body: string): RegExp => new RegExp(START + body, "s");

const GATES: Gate[] = [
  {
    skill: "mattpocock-skills:pr",
    commands: [
      command(String.raw`gh\s+pr\s+create\b`),
      command(String.raw`gh\s+pr\s+edit\b.*\s(--body|--body-file|-b|-F|--title|-t)\b`),
      command(
        String.raw`gh\s+api\b(?=.*\/pulls(\/\d+)?\b(?!\/))(?=.*(-X\s*(POST|PATCH)|--method\s+(POST|PATCH)|\s-[fF]\s|--field|--raw-field|--input))`,
      ),
    ],
  },
];

function get(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

function text(value: unknown, key: string): string {
  const found = get(value, key);
  return typeof found === "string" ? found : "";
}

function contentItems(entry: unknown): unknown[] {
  const content = get(get(entry, "message"), "content");
  return Array.isArray(content) ? content : [];
}

function entries(path: string): unknown[] {
  if (!path || !existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

function loadsSkill(entry: unknown, skill: string): boolean {
  const slash = `<command-name>/${skill}</command-name>`;
  const raw = get(get(entry, "message"), "content");
  if (typeof raw === "string") return raw.includes(slash);
  return contentItems(entry).some(
    (item) =>
      (get(item, "type") === "text" && text(item, "text").includes(slash)) ||
      (get(item, "type") === "tool_use" && get(item, "name") === "Skill" && text(get(item, "input"), "skill") === skill),
  );
}

const input: unknown = JSON.parse(await Bun.stdin.text());
const shellCommand = text(get(input, "tool_input"), "command");
const transcript = text(input, "transcript_path");
const agentId = text(input, "agent_id");
// Subagents log to <session>/subagents/agent-<id>.jsonl next to the main transcript.
const transcripts = agentId
  ? [join(dirname(transcript), text(input, "session_id"), "subagents", `agent-${agentId}.jsonl`), transcript]
  : [transcript];

for (const gate of GATES) {
  if (!gate.commands.some((pattern) => pattern.test(shellCommand))) continue;
  if (transcripts.some((path) => entries(path).some((entry) => loadsSkill(entry, gate.skill)))) continue;
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `Missing: ${gate.skill}. Run it with the Skill tool first.`,
      },
    }),
  );
  break;
}
