import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ParseArgsOptionsConfig, parseArgs } from "node:util";
import {
  type Classification,
  type ClassifierConfig,
  type Config,
  type GateRecord,
  CLASSIFIER_ANSWER,
  CLASSIFIER_SCHEMA,
  CONFIG_PATH,
  ConfigError,
  FIX_CAUSE_HELP,
  RECORD_NAME,
  applyVerdict,
  classifierApplies,
  classifierInput,
  detectCheck,
  evaluate,
  findConfig,
  fixCause,
  formatReplay,
  goPackages,
  NO_CHECK_SCRIPT,
  isFix,
  parseClassification,
  repoDescription,
  parseConfigText,
  parseMergedPrs,
  parseNumstat,
  planChecks,
  replay,
  sha256,
} from "./pr-gate-lib.ts";

const USAGE = [
  "usage: pr-gate --body-file <path> [--base <ref>] [--attach <file>]...",
  "       pr-gate replay --repo <owner/name> [--limit N] [--config <path>] [--json]",
].join("\n");

const NOT_OPTED_IN = 2;

// An expected failure: its message goes to stderr and the process exits with its code.
class Failure extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (!result.success) throw new Failure(1, `pr-gate: git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
  return result.stdout.toString();
}

const repoTop = (cwd: string): string => git(cwd, "rev-parse", "--show-toplevel").trim();

function readConfig(path: string): Config | null {
  if (!existsSync(path)) return null;
  try {
    return parseConfigText(readFileSync(path, "utf8"));
  } catch (error) {
    if (error instanceof ConfigError) throw new Failure(1, `pr-gate: ${path}: ${error.message}`);
    throw error;
  }
}

function locateConfig(top: string) {
  const origin = Bun.spawnSync(["git", "remote", "get-url", "origin"], { cwd: top, stdout: "pipe", stderr: "pipe" });
  try {
    return findConfig(top, origin.success ? origin.stdout.toString().trim() : "");
  } catch (error) {
    if (error instanceof ConfigError) throw new Failure(1, `pr-gate: ${error.message}`);
    throw error;
  }
}

function parse<const T extends ParseArgsOptionsConfig>(args: string[], options: T) {
  try {
    return parseArgs({ args, options, strict: true, allowPositionals: false }).values;
  } catch (error) {
    throw new Failure(1, `pr-gate: ${(error as Error).message}\n${USAGE}`);
  }
}

function runShell(command: string, cwd: string): number | string {
  const cmd = process.platform === "win32" ? ["cmd", "/d", "/s", "/c", `"${command}"`] : ["sh", "-c", command];
  const result = Bun.spawnSync({ cmd, cwd, stdio: ["inherit", "inherit", "inherit"], windowsVerbatimArguments: true });
  return result.exitCode ?? result.signalCode ?? "unknown";
}

const STATE_NAME = "pr-gate-state.json";
const VERIFY_ROUNDS = 2;
const CLASSIFIER_TIMEOUT_MS = 300_000;

// What survives between runs in one checkout: the commit whose checks passed, and how often the classifier sent the agent back.
type GateState = { checksHead?: string; verifyBlocks?: number };

function readState(path: string): GateState {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as GateState;
  } catch {
    return {};
  }
}

// PR_GATE_CLASSIFIER replaces the model with a command that reads {system, input} on stdin: the tests use it.
function classify(setup: ClassifierConfig, system: string, input: string, cwd: string): Classification {
  const stand = process.env.PR_GATE_CLASSIFIER;
  const cmd = stand
    ? process.platform === "win32"
      ? ["cmd", "/d", "/s", "/c", `"${stand}"`]
      : ["sh", "-c", stand]
    : [
        "claude",
        "-p",
        "--model",
        setup.model ?? "claude-opus-5-5",
        "--tools",
        "",
        "--system-prompt",
        system,
        "--output-format",
        "json",
        "--json-schema",
        JSON.stringify(CLASSIFIER_SCHEMA),
        "--no-session-persistence",
        "--setting-sources",
        "",
        "--strict-mcp-config",
      ];
  const result = Bun.spawnSync({
    cmd,
    cwd,
    stdin: Buffer.from(stand ? JSON.stringify({ system, input }) : input),
    stdout: "pipe",
    stderr: "pipe",
    timeout: CLASSIFIER_TIMEOUT_MS,
    windowsVerbatimArguments: Boolean(stand),
  });
  const failed = (why: string) => new Failure(1, `pr-gate: BLOCKED, the classifier did not answer (${why}). Run pr-gate again.`);
  if (!result.success) throw failed(result.stderr.toString().trim().slice(0, 300) || `exit ${result.exitCode}`);
  try {
    const raw: unknown = JSON.parse(result.stdout.toString());
    const envelope = raw as { structured_output?: unknown; result?: string };
    const answer = stand ? raw : (envelope.structured_output ?? JSON.parse(envelope.result ?? ""));
    return parseClassification(answer);
  } catch (error) {
    throw failed((error as Error).message);
  }
}

function gate(args: string[]): number {
  const options = parse(args, {
    "body-file": { type: "string" },
    base: { type: "string" },
    attach: { type: "string", multiple: true },
  });
  const bodyArg = options["body-file"];
  if (!bodyArg) throw new Failure(1, `pr-gate: --body-file is required\n${USAGE}`);

  const top = repoTop(process.cwd());
  const found = locateConfig(top);
  if (!found) throw new Failure(NOT_OPTED_IN, `pr-gate: this repo has not opted in. To opt in, add ${join(top, CONFIG_PATH)}.`);
  const config = found.config;
  if (found.source === "global") console.log(`pr-gate: using the global rules in ${found.path}`);

  const dirty = git(top, "status", "--porcelain", "--untracked-files=no").split("\n").filter(Boolean);
  if (dirty.length) throw new Failure(1, ["pr-gate: commit first. These tracked files have changes:", ...dirty].join("\n"));
  const untracked = git(top, "ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
  if (untracked.length) {
    const more = untracked.length > 10 ? [`  ...and ${untracked.length - 10} more`] : [];
    console.error(["pr-gate: warning, untracked files are not part of the PR:", ...untracked.slice(0, 10).map((p) => `  ${p}`), ...more].join("\n"));
  }

  const base = options.base ?? config.base ?? "origin/HEAD";
  const mergeBase = git(top, "merge-base", base, "HEAD").trim();
  const head = git(top, "rev-parse", "HEAD").trim();
  const files = parseNumstat(git(top, "diff", "--numstat", "-M", "-z", "--no-ext-diff", mergeBase, head));

  const attachments = options.attach ?? [];
  for (const attachment of attachments) {
    if (!existsSync(resolve(attachment))) throw new Failure(1, `pr-gate: attachment not found: ${attachment}`);
  }
  const bodyPath = resolve(bodyArg);
  if (!existsSync(bodyPath)) throw new Failure(1, `pr-gate: body file not found: ${bodyArg}`);
  const body = readFileSync(bodyPath, "utf8");

  const recordPath = git(top, "rev-parse", "--path-format=absolute", "--git-path", RECORD_NAME).trim();
  const statePath = git(top, "rev-parse", "--path-format=absolute", "--git-path", STATE_NAME).trim();
  const state = readState(statePath);
  const saveState = () => writeFileSync(statePath, `${JSON.stringify(state)}\n`);
  const blocked = (message: string): Failure => {
    rmSync(recordPath, { force: true });
    return new Failure(1, message);
  };

  const subjects = git(top, "log", "--format=%s", `${mergeBase}..${head}`).split("\n").filter(Boolean);
  if (config.fixCause && isFix(subjects)) {
    const cause = fixCause(body);
    if (typeof cause === "string") {
      throw blocked(`pr-gate: BLOCKED, this branch has a fix commit and ${cause}.\n${FIX_CAUSE_HELP}`);
    }
  }

  const checks = planChecks(config.checks, files, goPackages(top, files), detectCheck(top));
  const alreadyPassed = state.checksHead === head;
  if (alreadyPassed) console.log(`pr-gate: the checks already passed on ${head.slice(0, 7)}, not run again`);
  for (const check of alreadyPassed ? [] : checks) {
    if (check.skip) {
      console.log(`pr-gate: skip "${check.name}": ${check.skip}`);
      continue;
    }
    console.log(`pr-gate: check "${check.name}": ${check.command}`);
    const exit = runShell(check.command, top);
    if (exit !== 0) {
      delete state.checksHead;
      saveState();
      throw blocked(`pr-gate: BLOCKED, check "${check.name}" failed (exit ${exit})`);
    }
  }
  state.checksHead = head;
  saveState();

  let classification: Classification | undefined;
  if (config.classifier && classifierApplies(files, config.classifier.skip)) {
    const promptPath = join(found.base, config.classifier.prompt);
    if (!existsSync(promptPath)) throw new Failure(1, `pr-gate: classifier prompt not found: ${promptPath}`);
    const about = config.classifier.describeRepo ? repoDescription(top) : "";
    const system = [readFileSync(promptPath, "utf8").trimEnd(), ...(about ? [about.trimEnd()] : []), CLASSIFIER_ANSWER].join("\n\n") + "\n";
    const diff = git(top, "diff", "--no-ext-diff", "-M", mergeBase, head);
    classification = classify(config.classifier, system, classifierInput({ subjects, body, files, diff, attachments }), top);
    console.log(`pr-gate: classifier: ${classification.verdict}: ${classification.reason}`);
    const round = (state.verifyBlocks ?? 0) + 1;
    if (classification.verdict === "verify" && round <= VERIFY_ROUNDS) {
      state.verifyBlocks = round;
      saveState();
      throw blocked(
        [
          `pr-gate: BLOCKED, verify this before the PR opens (round ${round} of ${VERIFY_ROUNDS}):`,
          classification.reason,
          `Do it, write what you saw under ## Evidence in ${bodyArg}, and run pr-gate again.`,
          "If it cannot be verified from this PC, list it under ## Not verified instead, so the owner sees it.",
        ].join("\n"),
      );
    }
  }

  const noCheck = checks.some((check) => check.skip === NO_CHECK_SCRIPT);
  const verdict = evaluate({ files, body, attachments, noCheck, ...(classification ? { classification } : {}) }, config);
  const bytes = Buffer.from(applyVerdict(body, verdict), "utf8");
  writeFileSync(bodyPath, bytes);
  const record: GateRecord = {
    version: 1,
    head,
    bodySha256: sha256(bytes),
    verdict,
    checks: checks.map((check) => ({ name: check.name, command: check.command, skipped: check.skip !== null })),
    ...(classification ? { classifier: classification } : {}),
    at: new Date().toISOString(),
  };
  writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  state.verifyBlocks = 0;
  saveState();

  const ran = checks.filter((check) => !check.skip).map((check) => check.name);
  const skipped = checks.filter((check) => check.skip).map((check) => `${check.name} (${check.skip})`);
  if (!alreadyPassed) {
    console.log(`pr-gate: ran: ${ran.join(", ") || "none"}`);
    console.log(`pr-gate: skipped: ${skipped.join(", ") || "none"}`);
  }
  if (verdict.needed) {
    console.log("pr-gate: PASS. Owner review: NEEDED");
    for (const reason of verdict.reasons) console.log(`- ${reason.text}`);
  } else {
    console.log("pr-gate: PASS. Owner review: not needed");
  }
  console.log("Report this verdict to the user in your final reply.");
  return 0;
}

function ghMergedPrs(repo: string, limit: number): unknown {
  const fields = "number,title,body,files,additions,deletions,changedFiles";
  const result = Bun.spawnSync(
    ["gh", "pr", "list", "-R", repo, "--state", "merged", "--limit", String(limit), "--json", fields],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (!result.success) throw new Failure(1, `pr-gate replay: gh pr list failed: ${result.stderr.toString().trim()}`);
  return JSON.parse(result.stdout.toString());
}

function replayCommand(args: string[]): number {
  const options = parse(args, {
    repo: { type: "string" },
    limit: { type: "string" },
    config: { type: "string" },
    json: { type: "boolean" },
  });
  const repo = options.repo;
  if (!repo) throw new Failure(1, `pr-gate replay: --repo <owner/name> is required\n${USAGE}`);
  const limit = Number(options.limit ?? 100);
  if (!Number.isInteger(limit) || limit < 1) throw new Failure(1, "pr-gate replay: --limit must be a whole number of 1 or more");
  const config = options.config ? readConfig(resolve(options.config)) : (locateConfig(repoTop(process.cwd()))?.config ?? null);
  if (!config) throw new Failure(1, "pr-gate replay: no config. Pass --config <path>, or run it in a repo the gate covers.");
  const result = replay(parseMergedPrs(ghMergedPrs(repo, limit)), config);
  console.log(options.json ? JSON.stringify(result, null, 2) : formatReplay(result));
  return 0;
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  try {
    process.exitCode = args[0] === "replay" ? replayCommand(args.slice(1)) : gate(args);
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    console.error(error.message);
    process.exitCode = error.code;
  }
}
