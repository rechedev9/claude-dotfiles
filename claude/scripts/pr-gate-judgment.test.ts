import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evaluate, fixCause, fixSummary, parseClassification, parseConfig, parseMergedPrs } from "./pr-gate-lib.ts";
import { type TempRepo, gateWith, git, tempRepo } from "./pr-gate-test-repo.ts";

const BODY = "## Summary\n\nAdds the pkg package.\n\n## Merge Danger\n\n**Door:** two-way\n";
const CAUSE = "**Regression from:** #12\n**Should have caught it:** tests\n";

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

const record = (work: string) => join(work, ".git", "pr-gate.json");
const lines = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").trim().split(/\r?\n/).length : 0);

// A repo whose one check counts its runs, and a stand-in classifier that counts its calls and prints answer.json.
function judged(config: object = {}, files?: Record<string, string>) {
  const made = tempRepo(null, files);
  const count = join(made.root, "checks.txt");
  made.write(".claude/risk.md", "# The product\n\nA test product.\n");
  made.write(
    ".claude/pr-gate.json",
    JSON.stringify({
      version: 1,
      checks: [{ name: "count", run: `echo x>>"${count}"` }],
      review: [],
      classifier: { prompt: ".claude/risk.md" },
      ...config,
    }),
  );
  made.commit("opt in");
  const stand = join(made.root, "stand.ts");
  const answer = join(made.root, "answer.json");
  const calls = join(made.root, "calls.txt");
  writeFileSync(
    stand,
    `import { appendFileSync, readFileSync } from "node:fs";
const seen = JSON.parse(await Bun.stdin.text());
appendFileSync(${JSON.stringify(calls)}, JSON.stringify(seen.system.includes("A test product") && seen.input.includes("## Diff")) + "\\n");
console.log(readFileSync(${JSON.stringify(answer)}, "utf8"));
`,
  );
  const env = { PR_GATE_CLASSIFIER: `"${process.execPath}" "${stand}"` };
  return {
    repo: made,
    answer: (verdict: string, reason: string) => writeFileSync(answer, JSON.stringify({ verdict, reason })),
    gate: () => gateWith(env, made.work, "--body-file", made.body),
    checks: () => lines(count),
    calls: () => lines(calls),
    sawPrompt: () => readFileSync(calls, "utf8").trim().split(/\r?\n/).every((line) => line === "true"),
  };
}

describe("classifier", () => {
  test("an ok answer leaves the PR without owner review", () => {
    const made = judged();
    repo = made.repo;
    writeFileSync(repo.body, BODY);
    made.answer("ok", "A revert undoes it.");
    const result = made.gate();
    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("pr-gate: classifier: ok: A revert undoes it.");
    expect(result.stdout).toContain("pr-gate: PASS. Owner review: not needed");
    expect(made.sawPrompt()).toBe(true);
    expect(JSON.parse(readFileSync(record(repo.work), "utf8")).classifier).toEqual({ verdict: "ok", reason: "A revert undoes it." });
  });

  test("an owner answer becomes the owner's reason", () => {
    const made = judged();
    repo = made.repo;
    writeFileSync(repo.body, BODY);
    made.answer("owner", "It drops the users' stored translations.");
    const result = made.gate();
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("pr-gate: PASS. Owner review: NEEDED\n- It drops the users' stored translations.\n");
    expect(readFileSync(repo.body, "utf8")).toStartWith("## Owner review\n\n**Needed:** yes\n\n- It drops the users' stored translations.\n");
  });

  test("a verify answer sends the agent back twice, without running the checks again, then reaches the owner", () => {
    const made = judged();
    repo = made.repo;
    writeFileSync(repo.body, BODY);
    writeFileSync(record(repo.work), "{}");
    made.answer("verify", "Render a real Short with the new HUD.");

    const first = made.gate();
    expect(first.code).toBe(1);
    expect(first.stderr).toContain("verify this before the PR opens (round 1 of 2):\nRender a real Short with the new HUD.");
    expect(first.stderr).toContain("## Not verified");
    expect(readFileSync(repo.body, "utf8")).toBe(BODY);
    expect(existsSync(record(repo.work))).toBe(false);

    const second = made.gate();
    expect(second.code).toBe(1);
    expect(second.stderr).toContain("(round 2 of 2)");
    expect(second.stdout).toContain("the checks already passed on");

    const third = made.gate();
    expect(third.code).toBe(0);
    expect(third.stdout).toContain("- Still unverified: Render a real Short with the new HUD.");
    expect(made.checks()).toBe(1);
    expect(made.calls()).toBe(3);

    made.answer("ok", "Covered now.");
    repo.write("pkg/b.go", "package pkg\n");
    repo.commit("more");
    expect(made.gate().code).toBe(0);
    expect(made.checks()).toBe(2);
    made.answer("verify", "Check the other edition.");
    expect(made.gate().stderr).toContain("(round 1 of 2)");
  });

  test("a change that only touches skipped paths is not sent to the classifier", () => {
    const made = judged({ classifier: { prompt: ".claude/risk.md", skip: ["**/*.md", ".claude/**"] } }, { "docs/a.md": "text\n" });
    repo = made.repo;
    writeFileSync(repo.body, BODY);
    const result = made.gate();
    expect(result.code).toBe(0);
    expect(made.calls()).toBe(0);
    expect(result.stdout).toContain("Owner review: not needed");
  });

  test("an answer that is not one of the three verdicts blocks", () => {
    const made = judged();
    repo = made.repo;
    writeFileSync(repo.body, BODY);
    made.answer("maybe", "Unsure.");
    const result = made.gate();
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("the classifier did not answer");
    expect(existsSync(record(repo.work))).toBe(false);
  });

  test("parseClassification keeps a one-line reason and refuses an empty one", () => {
    expect(parseClassification({ verdict: "owner", reason: " two\nlines " })).toEqual({ verdict: "owner", reason: "two lines" });
    expect(() => parseClassification({ verdict: "owner", reason: " " })).toThrow();
    expect(() => parseClassification(null)).toThrow();
  });

  test("evaluate ignores an ok answer and a config without size limits", () => {
    const config = parseConfig({ version: 1, checks: [], review: [] });
    const facts = { files: [{ path: "a.ts", added: 90_000, deleted: 0 }], body: BODY, attachments: [] };
    expect(evaluate({ ...facts, classification: { verdict: "ok", reason: "fine" } }, config)).toEqual({ needed: false, reasons: [] });
  });
});

describe("fix cause", () => {
  test("a fix branch without its cause is blocked before any check runs", () => {
    const made = judged({ fixCause: true });
    repo = made.repo;
    repo.write("pkg/a.go", "package pkg\n\nvar fixed = true\n");
    repo.commit("fix(pkg): stop the crash");
    writeFileSync(repo.body, BODY);
    made.answer("ok", "Fine.");
    const result = made.gate();
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("this branch has a fix commit and the body has no **Regression from:** line");
    expect(result.stderr).toContain("**Should have caught it:** tests | review | verification | gate | nothing");
    expect(made.checks()).toBe(0);

    writeFileSync(repo.body, BODY + CAUSE);
    expect(made.gate().code).toBe(0);
    expect(made.checks()).toBe(1);
  });

  test("a branch with no fix commit needs no cause", () => {
    const made = judged({ fixCause: true });
    repo = made.repo;
    writeFileSync(repo.body, BODY);
    made.answer("ok", "Fine.");
    expect(made.gate().code).toBe(0);
  });

  test("fixCause reads the PRs and the layer, and names what is wrong", () => {
    expect(fixCause(`${BODY}- **Regression from:** #690 and #504\n- **Should have caught it:** Verification.\n`)).toEqual({ prs: [690, 504], layer: "verification" });
    expect(fixCause(`${BODY}**Regression from:** none, CS2 changed its demo format\n**Should have caught it:** nothing\n`)).toEqual({ prs: [], layer: "nothing" });
    expect(fixCause(BODY)).toContain("no **Regression from:** line");
    expect(fixCause(`${BODY}**Regression from:** the last release\n**Should have caught it:** tests\n`)).toContain("must name a PR");
    expect(fixCause(`${BODY}**Regression from:** #1\n**Should have caught it:** luck\n`)).toContain("must be one of");
    expect(fixCause(`${BODY}**Regression from:** #1\n`)).toContain("no **Should have caught it:** line");
  });

  test("fixSummary counts the fixes that blame a PR", () => {
    const pr = (number: number, title: string, body: string) => ({ number, title, body, files: [], additions: 0, deletions: 0, changedFiles: 0 });
    const prs = parseMergedPrs([
      pr(1, "feat: a", BODY),
      pr(2, "fix(a): b", `${BODY}**Regression from:** #1\n**Should have caught it:** tests\n`),
      pr(3, "fix: c", `${BODY}**Regression from:** none\n**Should have caught it:** nothing\n`),
      pr(4, "fix!: d", BODY),
      pr(5, "fix(a): e", `${BODY}**Regression from:** #1, #9\n**Should have caught it:** tests\n`),
    ]);
    expect(fixSummary(prs)).toEqual({ fixes: 4, declared: 3, fromPr: 2, causes: [1, 9], byLayer: { tests: 2, nothing: 1 } });
  });
});

test("the state survives in the checkout's own git directory", () => {
  const made = judged();
  repo = made.repo;
  writeFileSync(repo.body, BODY);
  made.answer("ok", "Fine.");
  expect(made.gate().code).toBe(0);
  const state = JSON.parse(readFileSync(join(repo.work, ".git", "pr-gate-state.json"), "utf8"));
  expect(state).toEqual({ checksHead: git(repo.work, "rev-parse", "HEAD"), verifyBlocks: 0 });
});
