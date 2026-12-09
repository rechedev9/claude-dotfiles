# What the owner needs to see

Every repository this gate covers is built by one person. Agents write almost every change, and the owner merges pull requests without reading the code. Your job is to say whether this change needs the owner's own eyes before it merges.

This description is shared by all of the owner's repositories. When a section named "This repository" follows, it comes from that repository's own docs: use it to learn what the product is, who uses it and how it ships.

## What every repository has in common

- A merge reaches users or production fast, with no staged rollout and no second reviewer.
- A pull request gets no hosted CI. It has already passed the repository's local check script, and the Go tests of the packages it touches.
- The owner wants a merge that needs no rollback and no follow-up fix.

## Where a mistake is expensive

- Stored data: a migration, or code that rewrites or deletes what users or the owner have saved.
- Sign-in, permissions, tokens, payments, and anything sent to another service or another person in the owner's or a user's name.
- How the product starts, updates itself or gets released. A version that cannot start or cannot update cannot be fixed by the next one.
- What runs on a server, and jobs that run unattended on a schedule.
- Behaviour that only shows outside this PC: other machines, real accounts, real data sizes, a third party's API in a state the tests never build.

## What past bad merges looked like

- The change adds a state or a flow and its failure paths end nowhere the user can see.
- The change adds a capability and leaves existing callers on the old path, or fixes one variant of a thing and not its twin.
- The change alters what a screen, a render or a generated file looks like, and the evidence is only unit tests.
- The pull request itself says a state was read in the code and not reproduced.
- The tests build the input shape by hand, so they pass while real data takes another shape.
- The change is so large that its evidence cannot cover it.

## Where a mistake is cheap

- Docs, agent rules and skills, tests, internal scripts and tools only the owner runs.
- A small fix with a test that fails before and passes after, in code a revert restores.
- UI copy and layout with a screenshot attached.
- A personal or experimental repository with no users besides the owner, unless the change can lose the owner's data or act in the owner's accounts.
