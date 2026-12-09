import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ChangedFile,
  type Facts,
  type Verdict,
  ConfigError,
  applyVerdict,
  evaluate,
  formatReplay,
  goPackages,
  parseConfig,
  parseMergedPrs,
  parseNumstat,
  replay,
} from "./pr-gate-lib.ts";
import { git } from "./pr-gate-test-repo.ts";

const temps: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "pr-gate-lib-"));
  temps.push(dir);
  return dir;
};
afterAll(() => temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const RAW_CONFIG = {
  version: 1,
  checks: [{ name: "test", run: "bun test" }],
  size: { maxLines: 100, maxFiles: 5, ignore: ["**/*.lock"] },
  review: [
    { id: "schema", reason: "Changes the database schema", paths: ["db/**"], except: ["db/seeds/**"] },
    { id: "ui", reason: "Changes the UI", paths: ["web/**"], unless: { attach: true } },
    { id: "deps", reason: "Needs a dependency note", paths: ["package.json"], unless: { body: "dependency note" } },
    { id: "go", reason: "Changes Go code", paths: ["**/*.go"] },
  ],
};
const CONFIG = parseConfig(RAW_CONFIG);

const SAFE_BODY = "## Summary\n\nFixes the parser.\n\n## Merge Danger\n\n**Door:** two-way\n";
const file = (path: string, added = 1, deleted = 0): ChangedFile => ({ path, added, deleted });
const facts = (over: Partial<Facts> = {}): Facts => ({ files: [file("src/a.ts")], body: SAFE_BODY, attachments: [], ...over });
const verdict = (over: Partial<Facts> = {}): Verdict => evaluate(facts(over), CONFIG);
const keys = (over: Partial<Facts> = {}): string[] => verdict(over).reasons.map((reason) => reason.key);
const textOf = (over: Partial<Facts>, key: string): string => verdict(over).reasons.find((reason) => reason.key === key)?.text ?? "";

describe("evaluate", () => {
  test("a small two-way change with nothing unverified needs no review", () => {
    expect(verdict()).toEqual({ needed: false, reasons: [] });
  });

  test("not-verified fires on a section with content, at level 2 or 3", () => {
    expect(keys({ body: `${SAFE_BODY}\n## Not verified\n\n- Windows paths\n` })).toEqual(["not-verified"]);
    expect(keys({ body: `${SAFE_BODY}\n### not VERIFIED\nThe migration on prod data.\n` })).toEqual(["not-verified"]);
    expect(textOf({ body: `${SAFE_BODY}\n## Not verified\n\n- Windows paths\n` }, "not-verified")).toContain("Windows paths");
  });

  test("not-verified stays off for an empty section or a lone none", () => {
    for (const section of ["", "None.", "- none", "nothing", "- N/A.", "-", "\n\n- n/a\n\n"]) {
      expect(keys({ body: `${SAFE_BODY}\n## Not verified\n\n${section}\n` })).toEqual([]);
    }
    expect(keys({ body: `## Not verified\n\nNone.\n\n## Notes\n\nSomething else.\n\n**Door:** two-way\n` })).toEqual([]);
  });

  test("door fires when missing, one-way, or not two-way, and says which", () => {
    const body = (door: string) => `## Summary\n\nFix.\n\n${door}\n`;
    expect(keys({ body: body("") })).toEqual(["door"]);
    expect(textOf({ body: body("") }, "door")).toContain("No **Door:** line");
    expect(keys({ body: body("**Door:** one-way for data, two-way for code") })).toEqual(["door"]);
    expect(textOf({ body: body("**Door:** one-way for data, two-way for code") }, "door")).toContain("one-way");
    expect(textOf({ body: body("**Door:** probably fine") }, "door")).toContain("does not say two-way");
    expect(keys({ body: body("**Door:** Two-Way, revert the commit") })).toEqual([]);
  });

  test("size fires over either limit, skips ignored files, and prefers totals", () => {
    expect(keys({ files: [file("src/a.ts", 60, 40)] })).toEqual([]);
    expect(keys({ files: [file("src/a.ts", 60, 41)] })).toEqual(["size"]);
    expect(keys({ files: ["a", "b", "c", "d", "e", "f"].map((name) => file(`src/${name}.ts`)) })).toEqual(["size"]);
    expect(keys({ files: [file("src/a.ts"), file("bun.lock", 5000, 4000)] })).toEqual([]);
    expect(keys({ files: [file("src/a.ts")], totals: { lines: 900, files: 3 } })).toEqual(["size"]);
    const text = textOf({ files: [file("src/a.ts", 150, 0)] }, "size");
    expect(text).toContain("150 lines");
    expect(text).toContain("100 lines");
    expect(text).toContain("5 files");
  });

  test("a rule fires on matched files and names the count and the first path", () => {
    const over = { files: [file("db/migrations/001.sql"), file("db/migrations/002.sql")] };
    expect(keys(over)).toEqual(["rule:schema"]);
    expect(textOf(over, "rule:schema")).toBe("Changes the database schema (2 files, first db/migrations/001.sql)");
  });

  test("except removes files from a rule", () => {
    expect(keys({ files: [file("db/seeds/users.sql")] })).toEqual([]);
  });

  test("unless attach is met by any attachment", () => {
    expect(keys({ files: [file("web/app.tsx")] })).toEqual(["rule:ui"]);
    expect(keys({ files: [file("web/app.tsx")], attachments: ["shot.png"] })).toEqual([]);
  });

  test("unless body is met by a case-insensitive regex match", () => {
    expect(keys({ files: [file("package.json")] })).toEqual(["rule:deps"]);
    expect(keys({ files: [file("package.json")], body: `${SAFE_BODY}\nDependency Note: adds zod.\n` })).toEqual([]);
  });

  test("**/*.go matches files at the root and in nested directories", () => {
    expect(keys({ files: [file("main.go")] })).toEqual(["rule:go"]);
    expect(keys({ files: [file("a/b/c.go")] })).toEqual(["rule:go"]);
  });

  test("reasons come in a fixed order", () => {
    const over = {
      body: "## Not verified\n\nThe rollback.\n",
      files: [file("package.json", 200), file("db/x.sql")],
    };
    expect(keys(over)).toEqual(["not-verified", "door", "size", "rule:schema", "rule:deps"]);
  });
});

describe("applyVerdict", () => {
  const yes: Verdict = { needed: true, reasons: [{ key: "door", text: "No **Door:** line in the body." }, { key: "size", text: "Big." }] };
  const no: Verdict = { needed: false, reasons: [] };
  const YES_SECTION = "## Owner review\n\n**Needed:** yes\n\n- No **Door:** line in the body.\n- Big.\n";

  test("puts the section first and keeps the body bytes after one blank line", () => {
    expect(applyVerdict(SAFE_BODY, yes)).toBe(`${YES_SECTION}\n${SAFE_BODY}`);
    expect(applyVerdict(SAFE_BODY, no)).toBe(`## Owner review\n\n**Needed:** no\n\n${SAFE_BODY}`);
    expect(applyVerdict("\n\n\nText", no)).toBe("## Owner review\n\n**Needed:** no\n\nText");
    expect(applyVerdict("", no)).toBe("## Owner review\n\n**Needed:** no\n");
  });

  test("is idempotent, also when text without a heading or a list follows the section", () => {
    for (const body of [SAFE_BODY, "Intro line.\n\n## Why\n\nBecause.\n", "- first point\n- second point\n", ""]) {
      for (const v of [yes, no]) {
        const once = applyVerdict(body, v);
        expect(applyVerdict(once, v)).toBe(once);
      }
    }
  });

  test("replaces an earlier section", () => {
    for (const body of [SAFE_BODY, "- first point\n"]) {
      expect(applyVerdict(applyVerdict(body, yes), no)).toBe(applyVerdict(body, no));
      expect(applyVerdict(applyVerdict(body, no), yes)).toBe(applyVerdict(body, yes));
    }
    const moved = `## Why\n\nBecause.\n\n${YES_SECTION}\n## How\n\nLike this.\n`;
    expect(applyVerdict(moved, no)).toBe("## Owner review\n\n**Needed:** no\n\n## Why\n\nBecause.\n\n## How\n\nLike this.\n");
  });

  test("keeps CRLF line endings and a byte order mark", () => {
    const body = "﻿## Summary\r\n\r\nFix.\r\n";
    expect(applyVerdict(body, no)).toBe("﻿## Owner review\r\n\r\n**Needed:** no\r\n\r\n## Summary\r\n\r\nFix.\r\n");
  });

  test("its own text never triggers evaluate", () => {
    const body = "## Summary\n\nBump.\n\n**Door:** one-way\n";
    const over = { body, files: [file("package.json")] };
    const first = verdict(over);
    expect(first.reasons.map((reason) => reason.key)).toEqual(["door", "rule:deps"]);
    const applied = applyVerdict(body, first);
    expect(applied).toContain("- Needs a dependency note");
    expect(applied).toContain("- **Door:** says one-way");
    expect(keys({ ...over, body: applied })).toEqual(["door", "rule:deps"]);
    expect(keys({ ...over, body: applied.replace("**Door:** one-way\n", "**Door:** two-way\n") })).toEqual(["rule:deps"]);
  });
});

describe("parseConfig", () => {
  const errorOf = (raw: unknown): Error => {
    try {
      parseConfig(raw);
    } catch (error) {
      return error as Error;
    }
    throw new Error("expected a ConfigError");
  };
  const expectError = (raw: unknown, key: string) => {
    const error = errorOf(raw);
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message.startsWith(`${key}:`)).toBe(true);
  };
  const review = (rules: unknown[]) => ({ ...RAW_CONFIG, review: rules });

  test("accepts a valid config", () => {
    expect(parseConfig({ ...RAW_CONFIG, base: "origin/dev" }).base).toBe("origin/dev");
  });

  test("names an unknown key", () => {
    expectError({ ...RAW_CONFIG, extra: true }, "extra");
    expectError({ ...RAW_CONFIG, size: { maxLines: 1, maxFiles: 1, maxlines: 2 } }, "size.maxlines");
  });

  test("names a key with the wrong type", () => {
    expectError({ ...RAW_CONFIG, size: { maxLines: "100", maxFiles: 5 } }, "size.maxLines");
    expectError({ ...RAW_CONFIG, checks: { name: "x" } }, "checks");
    expectError(review([{ id: "a", reason: "r", paths: "db/**" }]), "review[0].paths");
  });

  test("requires version 1", () => {
    const { version: _, ...noVersion } = RAW_CONFIG;
    expectError(noVersion, "version");
    expectError({ ...RAW_CONFIG, version: 2 }, "version");
  });

  test("rejects a duplicate rule id", () => {
    expectError(review([{ id: "a", reason: "r", paths: ["x"] }, { id: "a", reason: "s", paths: ["y"] }]), "review[1].id");
  });

  test("rejects an invalid unless.body regex", () => {
    expectError(review([{ id: "a", reason: "r", paths: ["x"], unless: { body: "(" } }]), "review[0].unless.body");
  });

  test("rejects an unless with both keys or neither", () => {
    expectError(review([{ id: "a", reason: "r", paths: ["x"], unless: { attach: true, body: "x" } }]), "review[0].unless");
    expectError(review([{ id: "a", reason: "r", paths: ["x"], unless: {} }]), "review[0].unless");
  });
});

describe("parseNumstat", () => {
  test("reads a rename, a binary file and a path with a space from real git output", () => {
    const repo = tempDir();
    git(repo, "init", "-q", "-b", "main");
    const write = (path: string, content: string | Uint8Array) => writeFileSync(join(repo, path), content);
    const commit = () => {
      git(repo, "add", "-A");
      git(repo, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-q", "-m", "x");
    };
    write("old name.txt", "one\ntwo\nthree\nfour\nfive\n");
    write("image.bin", new Uint8Array([0, 1, 2, 3]));
    commit();
    rmSync(join(repo, "old name.txt"));
    write("new name.txt", "one\ntwo\nthree\nfour\nfive\nsix\n");
    write("image.bin", new Uint8Array([0, 9, 9, 9, 9]));
    write("with space.md", "a\nb\n");
    commit();
    const files = parseNumstat(git(repo, "diff", "--numstat", "-M", "-z", "HEAD~1", "HEAD"));
    expect(files.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: "image.bin", added: 0, deleted: 0 },
      { path: "new name.txt", added: 1, deleted: 0 },
      { path: "with space.md", added: 2, deleted: 0 },
    ]);
  });
});

describe("goPackages", () => {
  test("keeps directories that still hold a .go file, sorted and unique", () => {
    const top = tempDir();
    mkdirSync(join(top, "a"));
    mkdirSync(join(top, "c"));
    writeFileSync(join(top, "a", "x.go"), "package a\n");
    writeFileSync(join(top, "c", "notes.md"), "no go here\n");
    writeFileSync(join(top, "main.go"), "package main\n");
    const changed = ["a/x.go", "a/y.go", "b/gone.go", "c/old.go", "main.go", "a/README.md"].map((path) => file(path));
    expect(goPackages(top, changed)).toEqual([".", "./a"]);
  });
});

describe("replay", () => {
  const FIXTURE = [
    { number: 1, title: "Small fix", body: SAFE_BODY, files: [{ path: "src/a.ts", additions: 3, deletions: 1 }], additions: 3, deletions: 1, changedFiles: 1 },
    { number: 2, title: "Huge refactor", body: SAFE_BODY, files: [{ path: "src/b.ts", additions: 1, deletions: 0 }], additions: 900, deletions: 100, changedFiles: 140 },
    { number: 3, title: "UI with image", body: `${SAFE_BODY}\n![after](https://github.com/user-attachments/assets/1)\n`, files: [{ path: "web/a.tsx", additions: 2, deletions: 2 }], additions: 2, deletions: 2, changedFiles: 1 },
    { number: 4, title: "UI with img tag", body: `${SAFE_BODY}\n<img src="x.png">\n`, files: [{ path: "web/b.tsx", additions: 2, deletions: 2 }], additions: 2, deletions: 2, changedFiles: 1 },
    { number: 5, title: "UI without image", body: null, files: [{ path: "web/c.tsx", additions: 2, deletions: 2 }], additions: 2, deletions: 2, changedFiles: 1 },
  ];

  test("uses totals for a truncated file list and detects inline images", () => {
    const result = replay(parseMergedPrs(FIXTURE), CONFIG);
    expect(result.prs.map((row) => [row.number, row.needed, row.keys])).toEqual([
      [1, false, []],
      [2, true, ["size"]],
      [3, false, []],
      [4, false, []],
      [5, true, ["door", "rule:ui"]],
    ]);
    expect(result.summary).toEqual({ prs: 5, needed: 2, percent: 40, byKey: { door: 1, "rule:ui": 1, size: 1 }, fixes: { fixes: 0, declared: 0, fromPr: 0, causes: [], byLayer: {} } });
    const text = formatReplay(result);
    expect(text).toContain("#2  needed  size  Huge refactor");
    expect(text).toContain("#1  ok      -  Small fix");
    expect(text).toContain("Need review: 2 (40%)");
  });
});
