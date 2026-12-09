import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TempRepo, gate, run, tempRepo } from "../scripts/pr-gate-test-repo.ts";

const HOOK = join(import.meta.dir, "skill-gates.ts");
const CONFIG = { version: 1, checks: [{ name: "unit", run: "echo ok" }], size: { maxLines: 1000, maxFiles: 50 }, review: [] };
const BODY = "## Summary\n\nFix.\n\n**Door:** two-way\n";
const SKILL_LOADED = { message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "mattpocock-skills:pr" } }] } };
const CREATE = "gh pr create --title t --body-file ../body.md";

function hook(command: string, cwd: string, transcript: string): string {
  const input = {
    session_id: "s",
    transcript_path: transcript,
    cwd,
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command },
  };
  const result = run([process.execPath, HOOK], cwd, JSON.stringify(input));
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  return result.stdout.trim();
}

function denial(output: string): string {
  expect(output.split("\n")).toHaveLength(1);
  const decision = JSON.parse(output).hookSpecificOutput;
  expect(decision.permissionDecision).toBe("deny");
  return decision.permissionDecisionReason;
}

function withTranscript(repo: TempRepo, loaded = true): string {
  const path = join(repo.root, loaded ? "transcript.jsonl" : "empty.jsonl");
  writeFileSync(path, loaded ? `${JSON.stringify(SKILL_LOADED)}\n` : "");
  writeFileSync(repo.body, BODY);
  return path;
}

describe("pr-gate in the skill-gates hook", () => {
  let optedIn: TempRepo;
  let optedOut: TempRepo;
  beforeAll(() => {
    optedIn = tempRepo(CONFIG);
    optedOut = tempRepo(null);
  });
  afterAll(() => {
    optedIn.cleanup();
    optedOut.cleanup();
  });

  test("an opted-out repo allows gh pr create as before, even with an inline body", () => {
    const transcript = withTranscript(optedOut);
    expect(hook(CREATE, optedOut.work, transcript)).toBe("");
    expect(hook('gh pr create --title t --body "inline"', optedOut.work, transcript)).toBe("");
  });

  test("a command that is not a gated gh call prints nothing", () => {
    const transcript = withTranscript(optedIn);
    expect(hook("git status && echo gh pr create", optedIn.work, transcript)).toBe("");
    expect(hook("gh pr edit 3 --title new", optedIn.work, transcript)).toBe("");
    expect(hook("gh pr view 3", optedIn.work, transcript)).toBe("");
  });

  test("the skill gate still denies first, with a single decision", () => {
    const transcript = withTranscript(optedIn, false);
    expect(denial(hook(CREATE, optedIn.work, transcript))).toBe("Missing: mattpocock-skills:pr. Run it with the Skill tool first.");
  });

  test("an inline body or no body file is denied in an opted-in repo", () => {
    const transcript = withTranscript(optedIn);
    expect(denial(hook('gh pr create --title t --body "inline"', optedIn.work, transcript))).toContain("--body-file");
    expect(denial(hook("gh pr create --fill", optedIn.work, transcript))).toContain("--body-file");
    expect(denial(hook("gh pr edit 3 -b text", optedIn.work, transcript))).toContain("--body-file");
  });

  test("cd before the gh call resolves the repo from another cwd", () => {
    const transcript = withTranscript(optedIn);
    expect(hook(CREATE, optedIn.root, transcript)).toBe("");
    const reason = denial(hook(`cd "${optedIn.work}" && ${CREATE}`, optedIn.root, transcript));
    expect(reason).toContain("pr-gate --body-file ../body.md");
  });
});

describe("pr-gate record lifecycle in the hook", () => {
  let repo: TempRepo;
  beforeAll(() => {
    repo = tempRepo(CONFIG);
  });
  afterAll(() => repo.cleanup());

  test("allows only while the record matches HEAD and the body file", () => {
    const transcript = withTranscript(repo);
    expect(denial(hook(CREATE, repo.work, transcript))).toContain("Run pr-gate --body-file ../body.md first");

    expect(gate(repo.work, "--body-file", "../body.md").code).toBe(0);
    expect(hook(CREATE, repo.work, transcript)).toBe("");
    expect(hook("gh pr edit 3 --body-file ../body.md", repo.work, transcript)).toBe("");

    repo.write("pkg/b.go", "package pkg\n");
    repo.commit("more");
    expect(denial(hook(CREATE, repo.work, transcript))).toContain("but HEAD is");

    expect(gate(repo.work, "--body-file", "../body.md").code).toBe(0);
    expect(hook(CREATE, repo.work, transcript)).toBe("");

    appendFileSync(repo.body, "\nOne more line.\n");
    expect(denial(hook(CREATE, repo.work, transcript))).toContain("../body.md changed after the last pass");
  }, 30_000);
});
