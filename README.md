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
| `claude/CLAUDE.md`     | The global instructions for every project, with the review workflow below.                           |
| `claude/settings.json` | Settings: output style, language, effort per model, the status line, the marketplace and the plugin. |
| `claude/statusline.sh` | The status line. Needs Bash, `git` and `jq`.                                                         |
| `claude/hooks/`        | `skill-gates.ts`, the PR hook below, and the SessionStart hook that herdr installs.                  |
| `claude/skills/`       | My skills, plus `humanizer` and `scroll-page`, which are MIT forks with their `LICENSE`.             |
| `claude/skills/gentle/` | A mod for the Desktop Code tab: dark pink theme, petal backdrop and the RSN pane (Status, Changes, TODO). `/gentle` opens the pane. |
| `claude/scripts/`      | `trash` and `browser-tools`, with their `.cmd` and Bash launchers.                                   |
| `sync.ts`              | The script above. No dependencies.                                                                   |

`settings.json` sets `permissions.defaultMode` to `bypassPermissions`. `apply` carries that to the PC where it runs. Its hook commands use the absolute path `C:\Users\reche\.claude\hooks`, so on another user or OS, edit them after `apply`.

## The review workflow

`claude/CLAUDE.md` holds it. In my own repos, Claude runs `/verify` before each commit, has a new subagent run `/code-review` on each PR, fixes or answers the findings, and merges. It asks me first when a merge deploys to production, touches stored data or loosens these rules. A repo's own rules win.

No hook enforces it. `hooks/skill-gates.ts` runs before every Bash or PowerShell call and blocks only `gh pr create`, `gh pr edit` of the title or body and `gh api` writes to `/pulls`, until the `mattpocock-skills:pr` skill has loaded in the session. Its tests run with `cd ~/.claude && bun test hooks`.

`apply` never deletes, so a PC that had the old PR gate keeps `pr-gate.json`, `pr-gate-risk.md` and `scripts/pr-gate*` in `~/.claude`. Nothing uses them: delete them by hand before the next `capture`, which would bring `scripts/pr-gate*` back.

## What is not here

- Credentials, history, sessions and caches.
- `settings.local.json`, which is per machine.
- The memory of each project, which is tied to the paths of one machine.
- `skills/synced/` and the plugin cache, which the app downloads by itself.
- The skills that other tools install and update. `sync.ts` skips every skill in the lock of the `skills` CLI (`~/.agents/.skill-lock.json`), such as the HyperFrames family, and `reverse-engineer-anything`.

## Checked on

Windows 11. The script uses only `node:fs`, `node:os` and `node:path`, but it has not run on macOS yet.

The earlier content of this repo (shell hooks, the old `install.sh` and the `workflow` folder) is in the git history before the commit that added `sync.ts`.
