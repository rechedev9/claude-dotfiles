import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TempRepo, gate, git, tempRepo } from "./pr-gate-test-repo.ts";

const BODY = "## Summary\n\nAdds the pkg package.\n\n## Merge Danger\n\n**Door:** two-way\n";
const CONFIG = {
  version: 1,
  checks: [
    { name: "unit", run: "echo unit-ok" },
    { name: "go", run: "echo {go-packages}" },
    { name: "docs", run: "echo docs", paths: ["docs/**"] },
  ],
  size: { maxLines: 1000, maxFiles: 50 },
  review: [{ id: "go", reason: "Changes Go code", paths: ["**/*.go"] }],
};

let repo: TempRepo | undefined;
afterEach(() => repo?.cleanup());

const record = (work: string) => join(work, ".git", "pr-gate.json");

describe("pr-gate CLI", () => {
  test("PASS writes the owner review section and a record for HEAD and the body", () => {
    repo = tempRepo(CONFIG);
    writeFileSync(repo.body, BODY);
    const result = gate(repo.work, "--body-file", repo.body);
    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("unit-ok");
    expect(result.stdout).toContain("./pkg");
    expect(result.stdout).toContain("pr-gate: ran: unit, go");
    expect(result.stdout).toContain("pr-gate: skipped: docs (no changed file matches its paths)");
    expect(result.stdout).toContain("pr-gate: PASS. Owner review: NEEDED\n- Changes Go code (1 file, first pkg/a.go)\n");
    expect(result.stdout.trimEnd().endsWith("Report this verdict to the user in your final reply.")).toBe(true);

    const written = readFileSync(repo.body);
    expect(written.toString()).toBe(`## Owner review\n\n**Needed:** yes\n\n- Changes Go code (1 file, first pkg/a.go)\n\n${BODY}`);
    const saved = JSON.parse(readFileSync(record(repo.work), "utf8"));
    expect(saved.head).toBe(git(repo.work, "rev-parse", "HEAD"));
    expect(saved.bodySha256).toBe(createHash("sha256").update(written).digest("hex"));
    expect(saved.verdict.needed).toBe(true);
    expect(saved.checks).toEqual([
      { name: "unit", command: "echo unit-ok", skipped: false },
      { name: "go", command: "echo ./pkg", skipped: false },
      { name: "docs", command: "echo docs", skipped: true },
    ]);
  });

  test("a failing check blocks, leaves the body alone and removes the old record", () => {
    repo = tempRepo({
      ...CONFIG,
      checks: [
        { name: "ok", run: "echo fine" },
        { name: "broken", run: "exit 3" },
        { name: "after", run: "echo after-must-not-run" },
      ],
    });
    writeFileSync(repo.body, BODY);
    writeFileSync(record(repo.work), "{}");
    const result = gate(repo.work, "--body-file", repo.body);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('pr-gate: BLOCKED, check "broken" failed (exit 3)');
    expect(result.stdout).not.toContain("after-must-not-run");
    expect(readFileSync(repo.body, "utf8")).toBe(BODY);
    expect(existsSync(record(repo.work))).toBe(false);
  });

  test("a dirty tracked file exits 1 and lists it", () => {
    repo = tempRepo(CONFIG);
    writeFileSync(repo.body, BODY);
    repo.write("README.md", "changed\n");
    const result = gate(repo.work, "--body-file", repo.body);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("commit first");
    expect(result.stderr).toContain("README.md");
    expect(readFileSync(repo.body, "utf8")).toBe(BODY);
  });

  test("a repo without a config exits 2 with one line", () => {
    repo = tempRepo(null);
    writeFileSync(repo.body, BODY);
    const result = gate(repo.work, "--body-file", repo.body);
    expect(result.code).toBe(2);
    expect(result.stderr.trim().split("\n")).toHaveLength(1);
    expect(result.stderr).toContain("has not opted in");
    expect(result.stderr).toContain(join(".claude", "pr-gate.json"));
  });
});
