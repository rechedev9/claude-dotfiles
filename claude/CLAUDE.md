# Global instructions

My name is Luis.

## Workflow in my repositories (rechedev9/*, not forks)

A repository's own rules win over this section.

1. Before each commit, run `/verify`: the repo's checks, and the change itself when its behavior changes.
2. After opening a PR, start a new subagent, never a fork, with only the PR number and the path of a
   checkout of the PR's branch. It runs `/code-review high <PR number>` there and returns the findings.
   Add `/security-review`, in that same checkout, when the diff touches sign-in, secrets, payments or
   deploys.
3. Fix each finding or answer it on the PR, in one round. The same subagent then checks the fixes that
   change behavior. In a public repo, tell me security findings here and never write them on the PR.
4. Merge only after the review came back, when the branch contains the latest version of its base branch
   and the repo's checks pass locally on the last commit: its `check` script, or the lint, type check and
   tests it has. A PR with no hosted checks has not passed. If the repo has none to run, ask me.

Ask me before you merge a PR that:

- deploys to production, or changes or deletes stored data;
- touches payments, sign-in, permissions or workflow files;
- leaves something important not verified;
- loosens these rules.

Ask me too before any release or tag. In repositories that are not mine, never merge.

## Git safety in every repository

- Do not run `git stash`, `git checkout -- .`, `git restore .`, `git reset --hard` or `git clean -fd`:
  they discard or hide work that is not committed.
- Do not force push unless I approve that push.
