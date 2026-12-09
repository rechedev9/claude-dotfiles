import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const CLI = join(import.meta.dir, "pr-gate.ts");

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  PR_GATE_HOME: join(tmpdir(), "pr-gate-no-such-home"),
};

export type Run = { code: number | null; stdout: string; stderr: string };

export function run(cmd: string[], cwd: string, stdin?: string, env: Record<string, string> = {}): Run {
  const result = Bun.spawnSync({
    cmd,
    cwd,
    env: { ...ENV, ...env },
    stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

export function git(cwd: string, ...args: string[]): string {
  const result = run(["git", ...args], cwd);
  if (result.code !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

export const gate = (cwd: string, ...args: string[]): Run => run([process.execPath, CLI, ...args], cwd);

export function gateWith(env: Record<string, string>, cwd: string, ...args: string[]): Run {
  const result = Bun.spawnSync({ cmd: [process.execPath, CLI, ...args], cwd, env: { ...ENV, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  return { code: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

export type TempRepo = {
  root: string;
  work: string;
  body: string;
  write: (path: string, content: string) => void;
  commit: (message: string) => void;
  cleanup: () => void;
};

// A bare `origin` whose HEAD is `main`, and a checkout on `feature` one commit ahead with `files`.
export function tempRepo(config: object | null, files: Record<string, string> = { "pkg/a.go": "package pkg\n" }): TempRepo {
  const root = mkdtempSync(join(tmpdir(), "pr-gate-"));
  const work = join(root, "work");
  git(root, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(root, "init", "-q", "-b", "main", "work");
  git(work, "config", "core.autocrlf", "false");
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), content);
  };
  const commit = (message: string) => {
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", message);
  };
  write("README.md", "hello\n");
  if (config) write(".claude/pr-gate.json", JSON.stringify(config, null, 2));
  commit("base");
  git(work, "remote", "add", "origin", join(root, "origin.git"));
  git(work, "push", "-q", "origin", "main");
  git(work, "remote", "set-head", "origin", "main");
  git(work, "checkout", "-q", "-b", "feature");
  for (const [path, content] of Object.entries(files)) write(path, content);
  commit("feature");
  return { root, work, body: join(root, "body.md"), write, commit, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
