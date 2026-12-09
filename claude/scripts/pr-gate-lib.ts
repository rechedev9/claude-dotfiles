import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix, resolve } from "node:path";

export type ChangedFile = { path: string; added: number; deleted: number };
export type Verification = "ok" | "verify" | "owner";
export type Classification = { verdict: Verification; reason: string };
export type Facts = {
  files: ChangedFile[];
  body: string;
  attachments: string[];
  totals?: { lines: number; files: number };
  classification?: Classification;
  noCheck?: boolean;
};
export type Rule = { id: string; reason: string; paths: string[]; except?: string[]; unless?: { attach: true } | { body: string } };
export type Check = { name: string; run: string; paths?: string[] };
export type Config = {
  version: 1;
  base?: string;
  checks: Check[];
  size?: { maxLines: number; maxFiles: number; ignore?: string[] };
  review: Rule[];
  classifier?: ClassifierConfig;
  fixCause?: boolean;
  scope?: Scope;
};
// Which repos a global config covers: those whose origin belongs to an owner, minus the excluded names.
export type Scope = { owners: string[]; exclude?: string[] };
export type ClassifierConfig = { prompt: string; model?: string; skip?: string[]; describeRepo?: boolean };
export type ReasonKey = "no-check" | "not-verified" | "door" | "size" | "classifier" | `rule:${string}`;
export type Reason = { key: ReasonKey; text: string };
export type Verdict = { needed: boolean; reasons: Reason[] };
export type RecordedCheck = { name: string; command: string; skipped: boolean };
export type GateRecord = {
  version: 1;
  head: string;
  bodySha256: string;
  verdict: Verdict;
  checks: RecordedCheck[];
  classifier?: Classification;
  at: string;
};

export const CONFIG_PATH = ".claude/pr-gate.json";
export const RECORD_NAME = "pr-gate.json";
export const GO_PACKAGES = "{go-packages}";
export const CHECK = "{check}";
export const GLOBAL_CONFIG = "pr-gate.json";
export const NO_CHECK_SCRIPT = "this repo has no check script";

export class ConfigError extends Error {}

type Fields = Record<string, unknown>;

const at = (parent: string, key: string | number): string =>
  typeof key === "number" ? `${parent}[${key}]` : parent ? `${parent}.${key}` : key;

function fields(value: unknown, path: string, required: string[], optional: string[] = []): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ConfigError(`${path || "config"}: expected an object`);
  }
  const known = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) {
    if (!known.has(key)) throw new ConfigError(`${at(path, key)}: unknown key`);
  }
  for (const key of required) {
    if (!(key in value)) throw new ConfigError(`${at(path, key)}: missing`);
  }
  return value as Fields;
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string" || value === "") throw new ConfigError(`${path}: expected a non-empty string`);
  return value;
}

function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new ConfigError(`${path}: expected a whole number of 0 or more`);
  }
  return value;
}

function list<T>(value: unknown, path: string, item: (value: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) throw new ConfigError(`${path}: expected an array`);
  return value.map((entry, index) => item(entry, at(path, index)));
}

function unless(value: unknown, path: string): NonNullable<Rule["unless"]> {
  const raw = fields(value, path, [], ["attach", "body"]);
  if (Object.keys(raw).length !== 1) throw new ConfigError(`${path}: needs exactly one of attach, body`);
  if ("attach" in raw) {
    if (raw.attach !== true) throw new ConfigError(`${at(path, "attach")}: expected true`);
    return { attach: true };
  }
  const body = string(raw.body, at(path, "body"));
  try {
    new RegExp(body, "i");
  } catch (error) {
    throw new ConfigError(`${at(path, "body")}: invalid regex: ${(error as Error).message}`);
  }
  return { body };
}

function rule(value: unknown, path: string): Rule {
  const raw = fields(value, path, ["id", "reason", "paths"], ["except", "unless"]);
  return {
    id: string(raw.id, at(path, "id")),
    reason: string(raw.reason, at(path, "reason")),
    paths: list(raw.paths, at(path, "paths"), string),
    ...(raw.except === undefined ? {} : { except: list(raw.except, at(path, "except"), string) }),
    ...(raw.unless === undefined ? {} : { unless: unless(raw.unless, at(path, "unless")) }),
  };
}

function check(value: unknown, path: string): Check {
  const raw = fields(value, path, ["name", "run"], ["paths"]);
  return {
    name: string(raw.name, at(path, "name")),
    run: string(raw.run, at(path, "run")),
    ...(raw.paths === undefined ? {} : { paths: list(raw.paths, at(path, "paths"), string) }),
  };
}

function sizeLimits(value: unknown): NonNullable<Config["size"]> {
  const size = fields(value, "size", ["maxLines", "maxFiles"], ["ignore"]);
  return {
    maxLines: count(size.maxLines, "size.maxLines"),
    maxFiles: count(size.maxFiles, "size.maxFiles"),
    ...(size.ignore === undefined ? {} : { ignore: list(size.ignore, "size.ignore", string) }),
  };
}

function classifier(value: unknown): ClassifierConfig {
  const raw = fields(value, "classifier", ["prompt"], ["model", "skip", "describeRepo"]);
  if (raw.describeRepo !== undefined && typeof raw.describeRepo !== "boolean") {
    throw new ConfigError("classifier.describeRepo: expected true or false");
  }
  return {
    ...(raw.describeRepo === undefined ? {} : { describeRepo: raw.describeRepo }),
    prompt: string(raw.prompt, "classifier.prompt"),
    ...(raw.model === undefined ? {} : { model: string(raw.model, "classifier.model") }),
    ...(raw.skip === undefined ? {} : { skip: list(raw.skip, "classifier.skip", string) }),
  };
}

function scope(value: unknown): Scope {
  const raw = fields(value, "scope", ["owners"], ["exclude"]);
  return {
    owners: list(raw.owners, "scope.owners", string),
    ...(raw.exclude === undefined ? {} : { exclude: list(raw.exclude, "scope.exclude", string) }),
  };
}

export function parseConfig(value: unknown): Config {
  const raw = fields(value, "", ["version", "checks", "review"], ["base", "size", "classifier", "fixCause", "scope"]);
  if (raw.version !== 1) throw new ConfigError("version: expected 1");
  if (raw.fixCause !== undefined && typeof raw.fixCause !== "boolean") throw new ConfigError("fixCause: expected true or false");
  const review = list(raw.review, "review", rule);
  const ids = new Set<string>();
  review.forEach((entry, index) => {
    if (ids.has(entry.id)) throw new ConfigError(`review[${index}].id: duplicate id "${entry.id}"`);
    ids.add(entry.id);
  });
  return {
    version: 1,
    ...(raw.base === undefined ? {} : { base: string(raw.base, "base") }),
    checks: list(raw.checks, "checks", check),
    ...(raw.size === undefined ? {} : { size: sizeLimits(raw.size) }),
    review,
    ...(raw.classifier === undefined ? {} : { classifier: classifier(raw.classifier) }),
    ...(raw.fixCause === undefined ? {} : { fixCause: raw.fixCause }),
    ...(raw.scope === undefined ? {} : { scope: scope(raw.scope) }),
  };
}

export function parseConfigText(text: string): Config {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`invalid JSON: ${(error as Error).message}`);
  }
  return parseConfig(value);
}

// Body lines keep their own line endings so a rewrite leaves every other byte alone.

const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const bare = (line: string): string => line.replace(/\r?\n$/, "");
const isBlank = (line: string): boolean => bare(line).trim() === "";

function skipBlank(lines: string[], from: number): number {
  let index = from;
  while (index < lines.length && isBlank(lines[index])) index++;
  return index;
}

const OWNER_HEADING = /^## Owner review[ \t]*$/i;
const NEEDED_LINE = /^\*\*Needed:\*\*[ \t]*(yes|no)[ \t]*$/i;
const LIST_ITEM = /^- /;

// The old section is bounded by its own shape, not by the next heading, so body text without a heading after it survives a rerun.
function ownerSectionEnd(lines: string[], heading: number): number {
  let end = heading + 1;
  const neededAt = skipBlank(lines, end);
  const needed = neededAt < lines.length ? NEEDED_LINE.exec(bare(lines[neededAt])) : null;
  if (needed) {
    end = neededAt + 1;
    const firstItem = skipBlank(lines, end);
    if (needed[1].toLowerCase() === "yes" && firstItem < lines.length && LIST_ITEM.test(lines[firstItem])) {
      end = firstItem;
      while (end < lines.length && LIST_ITEM.test(lines[end])) end++;
    }
  }
  return skipBlank(lines, end);
}

function withoutOwnerReview(lines: string[]): string[] {
  const kept: string[] = [];
  let index = 0;
  while (index < lines.length) {
    if (OWNER_HEADING.test(bare(lines[index]))) {
      index = ownerSectionEnd(lines, index);
    } else {
      kept.push(lines[index]);
      index++;
    }
  }
  return kept;
}

const oneLine = (text: string): string => text.replace(/\s*\r?\n\s*/g, " ");

export function ownerReviewSection(verdict: Verdict): string[] {
  const reasons = verdict.reasons.map((reason) => `- ${oneLine(reason.text)}`);
  return ["## Owner review", "", `**Needed:** ${verdict.needed ? "yes" : "no"}`, ...(reasons.length ? ["", ...reasons] : [])];
}

export function applyVerdict(body: string, verdict: Verdict): string {
  const bom = body.startsWith("﻿") ? "﻿" : "";
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const rest = withoutOwnerReview(linesOf(body.slice(bom.length)));
  const tail = rest.slice(skipBlank(rest, 0)).join("");
  const section = ownerReviewSection(verdict).join(eol) + eol;
  return bom + section + (tail ? eol + tail : "");
}

const matchesAny = (path: string, patterns: readonly string[]): boolean =>
  patterns.some((pattern) => new Bun.Glob(pattern).match(path));

const clip = (text: string): string => (text.length > 100 ? `${text.slice(0, 97)}...` : text);
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

const NOT_VERIFIED_HEADING = /^(#{2,3})[ \t]+not verified[ \t]*#*[ \t]*$/i;
const ANY_HEADING = /^(#{1,6})(?:[ \t]|$)/;
const EMPTY_ENTRY = /^[ \t]*(?:[-*][ \t]+)?(?:none|nothing|n\/a|-)\.?[ \t]*$/i;

function notVerified(lines: string[]): string | null {
  for (let index = 0; index < lines.length; index++) {
    const heading = NOT_VERIFIED_HEADING.exec(bare(lines[index]));
    if (!heading) continue;
    for (let next = index + 1; next < lines.length; next++) {
      const line = bare(lines[next]);
      const sub = ANY_HEADING.exec(line);
      if (sub && sub[1].length <= heading[1].length) break;
      if (line.trim() !== "" && !EMPTY_ENTRY.test(line)) return line.trim().replace(/^[-*][ \t]+/, "");
    }
  }
  return null;
}

const DOOR_LINE = /^[ \t]*(?:[-*][ \t]+)?\*\*Door:\*\*(.*)$/i;

function door(lines: string[]): string | null {
  const line = lines.map(bare).find((candidate) => DOOR_LINE.test(candidate));
  if (line === undefined) return "No **Door:** line in the body.";
  const value = DOOR_LINE.exec(line)![1].trim();
  if (/one-way/i.test(value)) return `**Door:** says one-way ("${clip(value)}").`;
  if (!/two-way/i.test(value)) return `**Door:** does not say two-way ("${clip(value)}").`;
  return null;
}

function size(facts: Facts, limits: Config["size"]): string | null {
  if (!limits) return null;
  const counted = facts.files.filter((file) => !matchesAny(file.path, limits.ignore ?? []));
  const { lines, files } = facts.totals ?? {
    lines: counted.reduce((sum, file) => sum + file.added + file.deleted, 0),
    files: counted.length,
  };
  if (lines <= limits.maxLines && files <= limits.maxFiles) return null;
  return `Large change: ${plural(lines, "line")} in ${plural(files, "file")}, limits ${limits.maxLines} lines and ${limits.maxFiles} files.`;
}

function unlessMet(condition: Rule["unless"], facts: Facts, body: string): boolean {
  if (!condition) return false;
  if ("attach" in condition) return facts.attachments.length > 0;
  return new RegExp(condition.body, "i").test(body);
}

export function evaluate(facts: Facts, config: Config): Verdict {
  const lines = withoutOwnerReview(linesOf(facts.body));
  const body = lines.join("");
  const reasons: Reason[] = [];
  if (facts.noCheck) reasons.push({ key: "no-check", text: "No check script ran, because this repo has none. Add a `check` script." });
  const unverified = notVerified(lines);
  if (unverified) reasons.push({ key: "not-verified", text: `The "Not verified" section is not empty: ${clip(unverified)}` });
  const doorReason = door(lines);
  if (doorReason) reasons.push({ key: "door", text: doorReason });
  const sizeReason = size(facts, config.size);
  if (sizeReason) reasons.push({ key: "size", text: sizeReason });
  for (const entry of config.review) {
    const matched = facts.files.filter(
      (file) => matchesAny(file.path, entry.paths) && !matchesAny(file.path, entry.except ?? []),
    );
    if (matched.length === 0 || unlessMet(entry.unless, facts, body)) continue;
    reasons.push({ key: `rule:${entry.id}`, text: `${entry.reason} (${plural(matched.length, "file")}, first ${matched[0].path})` });
  }
  const judged = facts.classification;
  if (judged && judged.verdict !== "ok") {
    reasons.push({ key: "classifier", text: judged.verdict === "owner" ? judged.reason : `Still unverified: ${judged.reason}` });
  }
  return { needed: reasons.length > 0, reasons };
}

export const CLASSIFIER_SCHEMA = {
  type: "object",
  properties: { verdict: { type: "string", enum: ["ok", "verify", "owner"] }, reason: { type: "string" } },
  required: ["verdict", "reason"],
  additionalProperties: false,
} as const;

// Appended to the repo's own description, so every repo gets the same three answers.
export const CLASSIFIER_ANSWER = [
  "## Your answer",
  "",
  "The pull request has passed its automated checks. Decide what it still needs before it merges:",
  "",
  "- `ok`: nothing. The evidence in the pull request covers what could go wrong, or a wrong version is cheap and a revert undoes it.",
  "- `verify`: an expensive risk is not covered by the evidence, and an agent with this repository and this PC could produce that evidence before the pull request opens: run the real flow, render a real output, start the built app, check the other edition, run a test against real data. Say exactly what to verify.",
  "- `owner`: only the owner can settle it: a product decision the owner has not made, a change users cannot undo, or a risk no evidence from this PC would rule out.",
  "",
  'Items the body lists under "Not verified" are already shown to the owner. Do not answer `verify` for them.',
  "A change that is merely big, or merely touches an important folder, is `ok`.",
  "Give the reason in one sentence that names the concrete risk in this change.",
].join("\n");

const DIFF_LIMIT = 90_000;

export function classifierInput(change: { subjects: string[]; body: string; files: ChangedFile[]; diff: string; attachments: string[] }): string {
  const body = withoutOwnerReview(linesOf(change.body)).join("");
  const cut = change.diff.length > DIFF_LIMIT ? ` (first ${DIFF_LIMIT} of ${change.diff.length} characters)` : "";
  return [
    "## Commits",
    ...change.subjects,
    "",
    "## Pull request body",
    body,
    "",
    `## Attached files: ${change.attachments.length ? change.attachments.join(", ") : "none"}`,
    "",
    "## Files (added, deleted, path)",
    ...change.files.map((file) => `${file.added}\t${file.deleted}\t${file.path}`),
    "",
    `## Diff${cut}`,
    change.diff.slice(0, DIFF_LIMIT),
  ].join("\n");
}

export function parseClassification(value: unknown): Classification {
  const raw = value as Partial<Classification> | null;
  const verdicts: readonly unknown[] = CLASSIFIER_SCHEMA.properties.verdict.enum;
  if (!raw || !verdicts.includes(raw.verdict) || typeof raw.reason !== "string" || raw.reason.trim() === "") {
    throw new Error(`unexpected classifier answer: ${JSON.stringify(value)?.slice(0, 200)}`);
  }
  return { verdict: raw.verdict as Verification, reason: oneLine(raw.reason.trim()) };
}

export const classifierApplies = (files: ChangedFile[], skip: readonly string[] = []): boolean =>
  files.some((file) => !matchesAny(file.path, skip));

export const LAYERS = ["tests", "review", "verification", "gate", "nothing"] as const;
export type Layer = (typeof LAYERS)[number];
export type FixCause = { prs: number[]; layer: Layer };

const FIX_SUBJECT = /^fix(?:\(|:|!)/i;
const CAUSE_LINE = /^[ \t]*(?:[-*][ \t]+)?\*\*Regression from:\*\*(.*)$/im;
const LAYER_LINE = /^[ \t]*(?:[-*][ \t]+)?\*\*Should have caught it:\*\*(.*)$/im;

export const isFix = (subjects: readonly string[]): boolean => subjects.some((subject) => FIX_SUBJECT.test(subject));

export const FIX_CAUSE_HELP = [
  "Add these two lines to the body (under Merge Danger is fine):",
  "**Regression from:** #<the PR that introduced the bug>, or none",
  `**Should have caught it:** ${LAYERS.join(" | ")}`,
  "Find the PR with git log -S or git blame on the lines the fix changes.",
  '"none" means no PR in this repo introduced it (an outside change, or a bug older than the history). "nothing" means no layer here could have caught it.',
].join("\n");

// The cause a fix declares, or the reason the declaration is unusable.
export function fixCause(body: string): FixCause | string {
  const cause = CAUSE_LINE.exec(body)?.[1].trim();
  const layer = LAYER_LINE.exec(body)?.[1].trim().toLowerCase().replace(/[.\s].*$/, "");
  if (cause === undefined) return "the body has no **Regression from:** line";
  if (layer === undefined) return "the body has no **Should have caught it:** line";
  const prs = [...cause.matchAll(/#(\d+)/g)].map((match) => Number(match[1]));
  if (prs.length === 0 && !/^none\b/i.test(cause)) return `**Regression from:** must name a PR like #123, or say none (got "${clip(cause)}")`;
  if (!LAYERS.includes(layer as Layer)) return `**Should have caught it:** must be one of ${LAYERS.join(", ")} (got "${clip(layer)}")`;
  return { prs, layer: layer as Layer };
}

// Parses `git diff --numstat -M -z`: "a\td\tpath\0", or "a\td\t\0old\0new\0" for a rename; binary counts are "-".
export function parseNumstat(output: string): ChangedFile[] {
  const parts = output.split("\0");
  const files: ChangedFile[] = [];
  for (let index = 0; index < parts.length; index++) {
    if (parts[index] === "" && index === parts.length - 1) break;
    const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(parts[index]);
    if (!match) throw new Error(`unexpected numstat entry: ${JSON.stringify(parts[index])}`);
    let path = match[3];
    if (path === "") {
      path = parts[index + 2];
      index += 2;
    }
    if (!path) throw new Error("numstat rename entry without a new path");
    files.push({ path, added: match[1] === "-" ? 0 : Number(match[1]), deleted: match[2] === "-" ? 0 : Number(match[2]) });
  }
  return files;
}

function holdsGoFile(dir: string): boolean {
  try {
    return readdirSync(dir, { withFileTypes: true }).some((entry) => entry.isFile() && entry.name.endsWith(".go"));
  } catch {
    return false;
  }
}

export function goPackages(top: string, files: ChangedFile[]): string[] {
  const dirs = new Set(files.filter((file) => file.path.endsWith(".go")).map((file) => posix.dirname(file.path)));
  return [...dirs]
    .filter((dir) => holdsGoFile(join(top, dir)))
    .map((dir) => (dir === "." ? "." : `./${dir}`))
    .sort();
}

export type PlannedCheck = { name: string; command: string; skip: string | null };

export function planChecks(checks: Check[], files: ChangedFile[], packages: string[], checkCommand: string | null = null): PlannedCheck[] {
  return checks.map((entry) => {
    const usesPackages = entry.run.includes(GO_PACKAGES);
    const command = entry.run.replaceAll(GO_PACKAGES, packages.join(" ")).replaceAll(CHECK, checkCommand ?? CHECK);
    const skip =
      entry.paths && !files.some((file) => matchesAny(file.path, entry.paths!))
        ? "no changed file matches its paths"
        : entry.run.includes(CHECK) && checkCommand === null
          ? NO_CHECK_SCRIPT
          : usesPackages && packages.length === 0
          ? "no changed Go package"
          : null;
    return { name: entry.name, command, skip };
  });
}

export function sha256(bytes: Uint8Array | string): string {
  return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

export function readRecord(path: string): GateRecord | null {
  if (!existsSync(path)) return null;
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  const record = raw as Partial<GateRecord> | null;
  if (record?.version !== 1 || typeof record.head !== "string" || typeof record.bodySha256 !== "string") {
    throw new Error(`malformed pr-gate record at ${path}`);
  }
  return record as GateRecord;
}

export function fileSha256(path: string): string | null {
  return existsSync(path) ? sha256(readFileSync(path)) : null;
}

export type PrCall = { dir: string; body: { arg: string; path: string } | null };

// Splits a Bash or PowerShell line into simple commands of unquoted words. Backslash is not an escape, so Windows paths survive.
function simpleCommands(line: string): string[][] {
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  let inWord = false;
  let quote: string | null = null;
  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length) commands.push(words);
    words = [];
  };
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null;
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      inWord = true;
    } else if (char === "\n" || ";&|(){}".includes(char)) {
      endCommand();
    } else if (/\s/.test(char)) {
      endWord();
    } else {
      word += char;
      inWord = true;
    }
  }
  endCommand();
  return commands;
}

export function shellPath(base: string, path: string): string {
  if (path === "~" || /^~[\\/]/.test(path)) return join(homedir(), path.slice(1));
  const drive = process.platform === "win32" ? /^\/([a-zA-Z])(?=\/|$)/.exec(path) : null;
  if (drive) return resolve(`${drive[1].toUpperCase()}:/${path.slice(2)}`);
  return resolve(base, path);
}

function bodyFlags(args: string[]): { file: string | null; inline: boolean } {
  let file: string | null = null;
  let inline = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--body-file" || arg === "-F") file = args[++index] ?? "";
    else if (arg.startsWith("--body-file=")) file = arg.slice("--body-file=".length);
    else if (arg.startsWith("-F")) file = arg.slice(arg[2] === "=" ? 3 : 2);
    else if (arg === "--body" || arg.startsWith("--body=") || /^-b/.test(arg)) inline = true;
  }
  return { file, inline };
}

// Each `gh pr create`, and each `gh pr edit` that sets the body, with the directory it runs in after any `cd` before it.
export function gatedPrCalls(line: string, cwd: string): PrCall[] {
  let dir = cwd || process.cwd();
  const calls: PrCall[] = [];
  for (const words of simpleCommands(line)) {
    const args = words.slice(words.findIndex((word) => !/^\w+=/.test(word)));
    if (args[0] === "cd" && args[1] !== undefined) {
      dir = shellPath(dir, args[1]);
      continue;
    }
    if (args[0] !== "gh" || args[1] !== "pr" || (args[2] !== "create" && args[2] !== "edit")) continue;
    const { file, inline } = bodyFlags(args.slice(3));
    if (args[2] === "edit" && file === null && !inline) continue;
    const usable = file !== null && file !== "" && file !== "-" && !inline;
    calls.push({ dir, body: usable ? { arg: file, path: shellPath(dir, file) } : null });
  }
  return calls;
}

const quoteArg = (arg: string): string => (/\s/.test(arg) ? `"${arg}"` : arg);

export const BODY_FILE_REQUIRED =
  "pr-gate: this repo is opted in, so the PR body must come from a file. Run pr-gate --body-file <file>, then pass --body-file <file> to gh.";

export function recordDenial(record: GateRecord | null, head: string, bodySha256: string | null, bodyArg: string): string | null {
  const rerun = `pr-gate --body-file ${quoteArg(bodyArg)}`;
  if (bodySha256 === null) return `pr-gate: body file ${bodyArg} not found. Write it, then run ${rerun}.`;
  if (!record) return `pr-gate: no passing run for this checkout. Run ${rerun} first.`;
  if (record.head !== head) {
    return `pr-gate: the last pass was for ${record.head.slice(0, 7)}, but HEAD is ${head.slice(0, 7)}. Run ${rerun} again.`;
  }
  if (record.bodySha256 !== bodySha256) return `pr-gate: ${bodyArg} changed after the last pass. Run ${rerun} again.`;
  return null;
}

export type MergedPr = {
  number: number;
  title: string;
  body: string;
  files: ChangedFile[];
  additions: number;
  deletions: number;
  changedFiles: number;
};

function ghNumber(value: unknown, path: string): number {
  if (typeof value !== "number") throw new Error(`gh output: ${path} is not a number`);
  return value;
}

export function parseMergedPrs(raw: unknown): MergedPr[] {
  if (!Array.isArray(raw)) throw new Error("gh output: expected an array of pull requests");
  return raw.map((pr: Record<string, unknown>, index) => {
    const files = pr.files ?? [];
    if (!Array.isArray(files)) throw new Error(`gh output: [${index}].files is not an array`);
    return {
      number: ghNumber(pr.number, `[${index}].number`),
      title: typeof pr.title === "string" ? pr.title : "",
      body: typeof pr.body === "string" ? pr.body : "",
      files: files.map((file: Record<string, unknown>, at) => ({
        path: String(file.path),
        added: ghNumber(file.additions, `[${index}].files[${at}].additions`),
        deleted: ghNumber(file.deletions, `[${index}].files[${at}].deletions`),
      })),
      additions: ghNumber(pr.additions, `[${index}].additions`),
      deletions: ghNumber(pr.deletions, `[${index}].deletions`),
      changedFiles: ghNumber(pr.changedFiles, `[${index}].changedFiles`),
    };
  });
}

const INLINE_ATTACHMENT = /!\[|<img|user-attachments\//i;

export function prFacts(pr: MergedPr): Facts {
  return {
    files: pr.files,
    body: pr.body,
    attachments: INLINE_ATTACHMENT.test(pr.body) ? ["(image in body)"] : [],
    ...(pr.changedFiles > pr.files.length ? { totals: { lines: pr.additions + pr.deletions, files: pr.changedFiles } } : {}),
  };
}

export type ReplayRow = { number: number; title: string; needed: boolean; keys: ReasonKey[] };
export type FixSummary = { fixes: number; declared: number; fromPr: number; causes: number[]; byLayer: Record<string, number> };
export type ReplayResult = {
  prs: ReplayRow[];
  summary: { prs: number; needed: number; percent: number; byKey: Record<string, number>; fixes: FixSummary };
};

// How many fixes say where their bug came from, which PRs they blame, and which layer they say missed it.
export function fixSummary(prs: MergedPr[]): FixSummary {
  const fixes = prs.filter((pr) => isFix([pr.title]));
  const declared = fixes.map((pr) => fixCause(pr.body)).filter((cause): cause is FixCause => typeof cause !== "string");
  const byLayer: Record<string, number> = {};
  for (const cause of declared) byLayer[cause.layer] = (byLayer[cause.layer] ?? 0) + 1;
  return {
    fixes: fixes.length,
    declared: declared.length,
    fromPr: declared.filter((cause) => cause.prs.length > 0).length,
    causes: [...new Set(declared.flatMap((cause) => cause.prs))].sort((a, b) => a - b),
    byLayer,
  };
}

export function replay(prs: MergedPr[], config: Config): ReplayResult {
  const rows = prs.map((pr): ReplayRow => {
    const verdict = evaluate(prFacts(pr), config);
    return { number: pr.number, title: pr.title, needed: verdict.needed, keys: verdict.reasons.map((reason) => reason.key) };
  });
  const tally = new Map<string, number>();
  for (const key of rows.flatMap((row) => row.keys)) tally.set(key, (tally.get(key) ?? 0) + 1);
  const byKey = Object.fromEntries([...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  const needed = rows.filter((row) => row.needed).length;
  return {
    prs: rows,
    summary: { prs: rows.length, needed, percent: rows.length ? Math.round((needed * 100) / rows.length) : 0, byKey, fixes: fixSummary(prs) },
  };
}

export function formatReplay(result: ReplayResult): string {
  const rows = result.prs.map(
    (row) => `#${row.number}  ${row.needed ? "needed" : "ok    "}  ${row.keys.join(",") || "-"}  ${row.title}`,
  );
  const { prs, needed, percent, byKey, fixes } = result.summary;
  const keys = Object.entries(byKey).map(([key, n]) => `  ${key}: ${n}`);
  const layers = Object.entries(fixes.byLayer).map(([layer, n]) => `  should have caught it, ${layer}: ${n}`);
  return [
    ...rows,
    "",
    `PRs: ${prs}`,
    `Need review: ${needed} (${percent}%)`,
    ...keys,
    `Fixes: ${fixes.fixes}, ${fixes.declared} say where the bug came from, ${fixes.fromPr} blame a PR`,
    ...(fixes.causes.length ? [`  PRs blamed: ${fixes.causes.map((n) => `#${n}`).join(" ")}`] : []),
    ...layers,
  ].join("\n");
}

// The command that {check} stands for: the repo's own check script, whatever its package manager.
export function detectCheck(top: string): string | null {
  const has = (name: string): boolean => existsSync(join(top, name));
  if (has("package.json")) {
    let scripts: unknown;
    try {
      scripts = (JSON.parse(readFileSync(join(top, "package.json"), "utf8")) as { scripts?: unknown }).scripts;
    } catch {
      scripts = undefined;
    }
    if (typeof scripts === "object" && scripts !== null && typeof (scripts as Record<string, unknown>).check === "string") {
      const manager = has("pnpm-lock.yaml") ? "pnpm" : has("bun.lock") || has("bun.lockb") ? "bun" : has("yarn.lock") ? "yarn" : "npm";
      return `${manager} run check`;
    }
  }
  if (has("Makefile") && /^check:/m.test(readFileSync(join(top, "Makefile"), "utf8")) && Bun.which("make")) return "make check";
  if (has("go.mod")) return "go vet ./...";
  return null;
}

export const gateHome = (): string => process.env.PR_GATE_HOME ?? join(homedir(), ".claude");

export function originRepo(url: string): { owner: string; name: string } | null {
  const match = /[/:]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim());
  return match && /^(?:https?:\/\/|ssh:\/\/|git@)/.test(url.trim()) ? { owner: match[1], name: match[2] } : null;
}

export function scopeCovers(covered: Scope, originUrl: string): boolean {
  const repo = originRepo(originUrl);
  if (!repo) return false;
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  const excluded = (covered.exclude ?? []).some((entry) => same(entry, repo.name) || same(entry, `${repo.owner}/${repo.name}`));
  return covered.owners.some((owner) => same(owner, repo.owner)) && !excluded;
}

export type FoundConfig = { config: Config; path: string; base: string; source: "repo" | "global" };

// The repo's own config wins whole. Without one, the global config applies to the repos its scope covers.
export function findConfig(top: string, originUrl: string, home: string = gateHome()): FoundConfig | null {
  const read = (path: string): Config => {
    try {
      return parseConfigText(readFileSync(path, "utf8"));
    } catch (error) {
      throw new ConfigError(`${path}: ${(error as Error).message}`);
    }
  };
  const own = join(top, CONFIG_PATH);
  if (existsSync(own)) return { config: read(own), path: own, base: top, source: "repo" };
  const shared = join(home, GLOBAL_CONFIG);
  if (!existsSync(shared)) return null;
  const config = read(shared);
  return config.scope && scopeCovers(config.scope, originUrl) ? { config, path: shared, base: home, source: "global" } : null;
}

const REPO_DOCS = ["AGENTS.md", "CLAUDE.md", "README.md"];
const REPO_DOC_LIMIT = 6000;

// What a global description cannot know: the repo's own account of itself, for the classifier.
export function repoDescription(top: string): string {
  const doc = REPO_DOCS.find((name) => existsSync(join(top, name)));
  if (!doc) return "";
  return `## This repository (from its ${doc})\n\n${readFileSync(join(top, doc), "utf8").slice(0, REPO_DOC_LIMIT).trimEnd()}\n`;
}
