import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOOK = join(import.meta.dir, "skill-gates.ts");
const SKILL_LOADED = { message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "mattpocock-skills:pr" } }] } };
const CREATE = "gh pr create --title t --body-file ../body.md";
const MISSING = "Missing: mattpocock-skills:pr. Run it with the Skill tool first.";

let dir = "";
let loaded = "";
let empty = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "skill-gates-"));
  loaded = join(dir, "loaded.jsonl");
  empty = join(dir, "empty.jsonl");
  writeFileSync(loaded, `${JSON.stringify(SKILL_LOADED)}\n`);
  writeFileSync(empty, "");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function hook(command: string, transcript: string): string {
  const input = { session_id: "s", transcript_path: transcript, cwd: dir, tool_name: "Bash", tool_input: { command } };
  const result = Bun.spawnSync([process.execPath, HOOK], { stdin: Buffer.from(JSON.stringify(input)), stdout: "pipe", stderr: "pipe" });
  expect(result.stderr.toString()).toBe("");
  expect(result.exitCode).toBe(0);
  return result.stdout.toString().trim();
}

describe("skill-gates hook", () => {
  test("denies PR writes until the pr skill is loaded", () => {
    for (const command of [CREATE, `cd repo && ${CREATE}`, "gh pr edit 3 --body-file b.md"]) {
      const decision = JSON.parse(hook(command, empty)).hookSpecificOutput;
      expect(decision.permissionDecision).toBe("deny");
      expect(decision.permissionDecisionReason).toBe(MISSING);
    }
  });

  test("allows PR writes once the pr skill is loaded", () => {
    expect(hook(CREATE, loaded)).toBe("");
  });

  test("prints nothing for other commands", () => {
    for (const command of ["ls", "gh pr view 3", "git status && echo gh pr create"]) expect(hook(command, empty)).toBe("");
  });
});
