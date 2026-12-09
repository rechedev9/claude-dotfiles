import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  BODY_FILE_REQUIRED,
  RECORD_NAME,
  fileSha256,
  findConfig,
  gatedPrCalls,
  readRecord,
  recordDenial,
} from "../scripts/pr-gate-lib.ts";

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

// A cheap filter so other commands spawn nothing; gatedPrCalls then reads each gh call's own flags.
const PR_GATE = [
  command(String.raw`gh\s+pr\s+create\b`),
  command(String.raw`gh\s+pr\s+edit\b.*\s(--body|--body-file|-b|-F)\b`),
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

let denied = false;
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
  denied = true;
  break;
}

function gitLines(cwd: string, ...args: string[]): string[] {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (!result.success) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim().split(/\r?\n/);
}

function gitRepo(dir: string): { top: string; record: string } | null {
  try {
    const [top, record] = gitLines(dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-path", RECORD_NAME);
    return { top, record };
  } catch {
    return null;
  }
}

function origin(dir: string): string {
  try {
    return gitLines(dir, "remote", "get-url", "origin")[0];
  } catch {
    return "";
  }
}

function prGateDenial(): string | null {
  for (const call of gatedPrCalls(shellCommand, text(input, "cwd"))) {
    const repo = gitRepo(call.dir);
    if (!repo) continue;
    try {
      // The repo's own config, or the global one when its scope covers this repo.
      if (!findConfig(repo.top, origin(call.dir))) continue;
      const denial = call.body
        ? recordDenial(readRecord(repo.record), gitLines(call.dir, "rev-parse", "HEAD")[0], fileSha256(call.body.path), call.body.arg)
        : BODY_FILE_REQUIRED;
      if (denial) return denial;
    } catch (error) {
      return `pr-gate: the check failed, so the command is blocked: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  return null;
}

if (!denied && PR_GATE.some((pattern) => pattern.test(shellCommand))) {
  const reason = prGateDenial();
  if (reason) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: reason,
        },
      }),
    );
  }
}
