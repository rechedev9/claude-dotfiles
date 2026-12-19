# Global instructions

My name is Luis.

## Workflow in my repositories (rechedev9/*, not forks)

A repository's own rules win over this section.

1. Before each commit, run `/verify`: the repo's checks, and the change itself when its behavior changes.
2. After opening a PR, start a new subagent, never a fork, with only the PR number. It runs
   `/code-review high <PR number>` and returns the findings. Add `/security-review` when the diff touches
   sign-in, secrets, payments or deploys.
3. Fix each finding or answer it on the PR, in one round. In a public repo, tell me security findings
   here and never write them on the PR.
4. Merge when the checks pass on the last commit and the branch contains the latest `main`.

Ask me first when the merge deploys to production, changes or deletes stored data, or loosens these
rules, and before any release or tag. In repositories that are not mine, never merge.
