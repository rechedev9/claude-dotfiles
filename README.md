# claude-dotfiles

My Claude Code configuration, the same on every PC. One script copies it between this repo and `~/.claude`.

## A new PC

1. Install Git, [Bun](https://bun.sh), Node 22.18 or later, pnpm, `jq` and Claude Code. On Windows, Git for Windows gives the Bash that the status line needs.
2. Clone and apply:

   ```bash
   git clone https://github.com/rechedev9/claude-dotfiles.git
   cd claude-dotfiles
   bun sync.ts apply
   ```

3. Install the dependencies of the scripts:

   ```bash
   cd ~/.claude/scripts && pnpm install
   ```

4. Sign in to Claude Code. No credential is in this repo.

## Keeping the PCs the same

After a change on one PC:

```bash
bun sync.ts capture
git add -A && git commit -m "chore: update the configuration" && git push
```

On the others:

```bash
git pull
bun sync.ts apply
```

`bun sync.ts status` shows what differs between the repo and the machine, and changes nothing.

## What the script does

| Command   | Direction       | Notes                                                                                                         |
| --------- | --------------- | ------------------------------------------------------------------------------------------------------------- |
| `status`  | none            | Lists the files that differ.                                                                                  |
| `apply`   | repo to machine | A file it replaces is copied first to `~/.claude-dotfiles-backup/<time>/`. It never deletes a file on the PC. |
| `capture` | machine to repo | Mirrors the machine: a file that is gone from the machine is removed from the repo.                           |

## What is here

| Path                   | What it is                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| `claude/CLAUDE.md`     | The global instructions for every project.                                                           |
| `claude/settings.json` | Settings: output style, language, effort per model, the status line, the marketplace and the plugin. |
| `claude/statusline.sh` | The status line. Needs Bash, `git` and `jq`.                                                         |
| `claude/hooks/`        | `skill-gates.ts`, the PR hook below, and the SessionStart hook that herdr installs.                  |
| `claude/skills/`       | My skills, plus `humanizer` and `scroll-page`, which are MIT forks with their `LICENSE`.             |
| `claude/skills/gentle/` | A mod for the Desktop Code tab: dark pink theme, petal backdrop and the RSN pane (Status, Changes, TODO). `/gentle` opens the pane. |
| `claude/scripts/`      | `pr-gate`, `trash` and `browser-tools`, with their `.cmd` and Bash launchers.                        |
| `claude/pr-gate.json`  | The global rules of the PR gate below, with `claude/pr-gate-risk.md`.                                |
| `sync.ts`              | The script above. No dependencies.                                                                   |

`settings.json` sets `permissions.defaultMode` to `bypassPermissions`. `apply` carries that to the PC where it runs. Its hook commands use the absolute path `C:\Users\reche\.claude\hooks`, so on another user or OS, edit them after `apply`.

## The PR gate

Every pull request in my repos passes a local gate before it opens, because the PRs get no hosted CI and I merge without reading the code. The gate says whether a PR needs my own review, and why.

`pr-gate --body-file <file>` runs on the final commit:

1. It runs the repo's `check` script with the repo's package manager (`go vet ./...` in a Go repo without one), and `go test` on the Go packages the change touches. A failure blocks.
2. A fix PR must say which PR caused the bug and which layer should have caught it. Without that, the gate blocks.
3. A classifier (Claude Opus 5.5 through `claude -p`, with no tools) reads the diff, the PR body, `pr-gate-risk.md` and the repo's own `AGENTS.md`, `CLAUDE.md` or `README.md`. It answers `ok`, `verify` (the agent must produce the missing evidence and run the gate again, two rounds at most) or `owner`.
4. It writes `## Owner review` at the top of the body with `**Needed:** yes` or `no` and each reason. The fixed reasons are a non-empty "Not verified" section, a one-way door, a repo with no `check` script, and the path rules in `pr-gate.json` (workflows and release, deploy and infrastructure, data migrations, the gate itself).

`hooks/skill-gates.ts` runs before every Bash or PowerShell call. It blocks `gh pr create`, `gh pr edit --body` and `gh api` writes to `/pulls` until the `mattpocock-skills:pr` skill has loaded in the session. In a repo the gate covers, it also blocks `gh pr create` and a `gh pr edit` of the body until the gate has passed for that commit and that body file.

| File                             | What it is                                                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `claude/pr-gate.json`            | The global rules. `scope` names the GitHub owners the gate covers and the forks it leaves alone.            |
| `claude/pr-gate-risk.md`         | What the classifier is told about my repos: where a mistake is expensive and what past bad merges looked like. |
| `claude/scripts/pr-gate.ts`      | The CLI. `pr-gate replay --repo <owner/name>` measures a config against the merged PRs of a repo.           |
| `claude/scripts/pr-gate-lib.ts`  | The logic, shared with the hook.                                                                            |

A repo's own `.claude/pr-gate.json` replaces the global rules for that repo. To cover another owner or a fork, edit `scope` in `claude/pr-gate.json`.

The gate needs Bun, `gh`, the `claude` CLI and `~/.claude/scripts` on the `PATH`. Its tests run with `cd ~/.claude && bun test hooks scripts`.

## What is not here

- Credentials, history, sessions and caches.
- `settings.local.json`, which is per machine.
- The memory of each project, which is tied to the paths of one machine.
- `skills/synced/` and the plugin cache, which the app downloads by itself.
- The skills that other tools install and update. `sync.ts` skips every skill in the lock of the `skills` CLI (`~/.agents/.skill-lock.json`), such as the HyperFrames family, and `reverse-engineer-anything`.

## Checked on

Windows 11. The script uses only `node:fs`, `node:os` and `node:path`, but it has not run on macOS yet.

The earlier content of this repo (shell hooks, the old `install.sh` and the `workflow` folder) is in the git history before the commit that added `sync.ts`.
