import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { detectCheck, scopeCovers } from "./pr-gate-lib.ts";
import { type TempRepo, gateWith, git, run, tempRepo } from "./pr-gate-test-repo.ts";

const BODY = "## Summary\n\nAdds the pkg package.\n\n## Merge Danger\n\n**Door:** two-way\n";
const HOOK = join(import.meta.dir, "..", "hooks", "skill-gates.ts");
const GLOBAL = {
  version: 1,
  scope: { owners: ["me"], exclude: ["a-fork"] },
  checks: [{ name: "check", run: "{check}" }],
  review: [],
};

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

// A repo with no config of its own, whose origin is `url`, and a home that holds the global config.
function covered(url: string, files?: Record<string, string>, config: object = GLOBAL) {
  const made = tempRepo(null, files);
  git(made.work, "remote", "set-url", "origin", url);
  const home = join(made.root, "home");
  mkdirSync(home);
  writeFileSync(join(home, "pr-gate.json"), JSON.stringify(config));
  writeFileSync(made.body, BODY);
  const env = { PR_GATE_HOME: home };
  return { repo: made, home, env, gate: (extra: Record<string, string> = {}) => gateWith({ ...env, ...extra }, made.work, "--body-file", made.body) };
}

const PACKAGE = (script: string) => JSON.stringify({ scripts: { check: script } });

describe("scope", () => {
  test("covers the owner's repos on any URL form, and nothing else", () => {
    const scope = { owners: ["Me"], exclude: ["a-fork", "me/other"] };
    expect(scopeCovers(scope, "https://github.com/me/thing.git")).toBe(true);
    expect(scopeCovers(scope, "git@github.com:me/thing.git")).toBe(true);
    expect(scopeCovers(scope, "https://github.com/me/thing")).toBe(true);
    expect(scopeCovers(scope, "https://github.com/someone/thing.git")).toBe(false);
    expect(scopeCovers(scope, "https://github.com/me/a-fork.git")).toBe(false);
    expect(scopeCovers(scope, "git@github.com:me/Other.git")).toBe(false);
    expect(scopeCovers(scope, "C:/repos/me/thing.git")).toBe(false);
    expect(scopeCovers(scope, "")).toBe(false);
  });
});

describe("the repo's check command", () => {
  test("is the check script, run with the package manager of the lockfile", () => {
    const made = tempRepo(null, { "package.json": PACKAGE("echo ok"), "pnpm-lock.yaml": "" });
    repo = made;
    expect(detectCheck(made.work)).toBe("pnpm run check");
    made.write("bun.lock", "");
    made.write("pnpm-lock.yaml", "");
    expect(detectCheck(made.work)).toBe("pnpm run check");
  });

  test("falls back to npm, then to go vet, then to nothing", () => {
    const made = tempRepo(null, { "package.json": PACKAGE("echo ok") });
    repo = made;
    expect(detectCheck(made.work)).toBe("npm run check");
    made.write("package.json", JSON.stringify({ scripts: { test: "echo" } }));
    expect(detectCheck(made.work)).toBe(null);
    made.write("go.mod", "module x\n");
    expect(detectCheck(made.work)).toBe("go vet ./...");
  });
});

describe("the global config", () => {
  test("gates a covered repo with the repo's own check script", () => {
    const made = covered("https://github.com/me/thing.git", { "package.json": PACKAGE("echo checked"), "bun.lock": "" });
    repo = made.repo;
    const result = made.gate();
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("using the global rules");
    expect(result.stdout).toContain("bun run check");
    expect(result.stdout).toContain("pr-gate: PASS. Owner review: not needed");
    expect(readFileSync(made.repo.body, "utf8")).toStartWith("## Owner review\n\n**Needed:** no");
  });

  test("blocks when the repo's check script fails", () => {
    const made = covered("https://github.com/me/thing.git", { "package.json": PACKAGE("exit 3"), "bun.lock": "" });
    repo = made.repo;
    const result = made.gate();
    expect(result.code).toBe(1);
    expect(readFileSync(made.repo.body, "utf8")).toBe(BODY);
  });

  test("asks for the owner when the repo has no check script", () => {
    const made = covered("https://github.com/me/thing.git", { "notes.txt": "x\n" });
    repo = made.repo;
    const result = made.gate();
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("pr-gate: PASS. Owner review: NEEDED");
    expect(readFileSync(made.repo.body, "utf8")).toContain("No check script ran");
  });

  test("leaves a fork and someone else's repo alone", () => {
    for (const url of ["https://github.com/me/a-fork.git", "https://github.com/someone/thing.git"]) {
      const made = covered(url);
      repo = made.repo;
      const result = made.gate();
      expect(result.code).toBe(2);
      expect(readFileSync(made.repo.body, "utf8")).toBe(BODY);
      made.repo.cleanup();
    }
  });

  test("gives way to the repo's own config", () => {
    const made = covered("https://github.com/me/thing.git", { ".claude/pr-gate.json": JSON.stringify({ version: 1, checks: [{ name: "own", run: "echo own" }], review: [] }) }, {
      ...GLOBAL,
      checks: [{ name: "global", run: "exit 1" }],
    });
    repo = made.repo;
    const result = made.gate();
    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain("using the global rules");
  });

  test("shows the classifier the global description and the repo's own", () => {
    const made = covered("https://github.com/me/thing.git", { "package.json": PACKAGE("echo ok"), "AGENTS.md": "# Thing\n\nThing bills customers.\n" }, {
      ...GLOBAL,
      classifier: { prompt: "risk.md", describeRepo: true },
    });
    repo = made.repo;
    writeFileSync(join(made.home, "risk.md"), "# Any repo of mine\n");
    const stand = join(made.repo.root, "stand.ts");
    const seen = join(made.repo.root, "seen.txt");
    writeFileSync(
      stand,
      `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(seen)}, JSON.parse(await Bun.stdin.text()).system);
console.log(JSON.stringify({ verdict: "ok", reason: "Fine." }));
`,
    );
    const result = made.gate({ PR_GATE_CLASSIFIER: `"${process.execPath}" "${stand}"` });
    expect(result.code).toBe(0);
    const system = readFileSync(seen, "utf8");
    expect(system).toContain("# Any repo of mine");
    expect(system).toContain("## This repository (from its AGENTS.md)");
    expect(system).toContain("Thing bills customers.");
  });
});

describe("the hook under the global config", () => {
  const CREATE = "gh pr create --title t --body-file ../body.md";
  const LOADED = { message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "mattpocock-skills:pr" } }] } };

  function hook(made: ReturnType<typeof covered>): string {
    const transcript = join(made.repo.root, "transcript.jsonl");
    writeFileSync(transcript, `${JSON.stringify(LOADED)}\n`);
    const input = { session_id: "s", transcript_path: transcript, cwd: made.repo.work, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: CREATE } };
    const result = run([process.execPath, HOOK], made.repo.work, JSON.stringify(input), made.env);
    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
    return result.stdout.trim();
  }

  test("denies an ungated PR in a covered repo, and allows it once the gate passed", () => {
    const made = covered("https://github.com/me/thing.git", { "package.json": PACKAGE("echo ok") });
    repo = made.repo;
    expect(JSON.parse(hook(made)).hookSpecificOutput.permissionDecisionReason).toContain("Run pr-gate --body-file ../body.md first");
    expect(made.gate().code).toBe(0);
    expect(hook(made)).toBe("");
  });

  test("allows a PR in a fork", () => {
    const made = covered("https://github.com/me/a-fork.git");
    repo = made.repo;
    expect(hook(made)).toBe("");
  });
});
