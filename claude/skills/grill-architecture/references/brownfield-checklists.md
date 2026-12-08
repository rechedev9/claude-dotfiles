# Brownfield / Enterprise Feature Grilling — Checklists & Arena Protocol

Reference material for `grill-architecture` (**Track B: Brownfield / Enterprise
Feature** and the spine of **Track H: Hybrid**). Uses the **Canonical
5-Criterion Selection Rubric**, **Evidence Ladder (`L1`–`L5`)**, and **Probe
Safety Boundary** defined in [SKILL.md](../SKILL.md).

---

## Brownfield Scope Tiers & Grilling Calibration

Set this at the end of Stage B1 to right-size ceremony:

| Scope Tier | Typical Profile | Grilling Rhythm & RFC Scope | Primary Risk Focus |
| :--- | :--- | :--- | :--- |
| **Tier L: Local Module** | 1 package/service, 1 team, no external wire/DB breaking changes | **Fast Track (3 gates):** `L1 (B1+B2)`, `L2 (B3)`, `L3 (B4+B5)`. Lean RFC: Sections `1, 2, 3, 5, 7 (brief), 10`. If no genuinely hard seam exists, offer to step down to lightweight issue-level grilling. | State ownership, reader load, avoiding bolt-on conditionals, clean boundaries |
| **Tier M: Cross-Subsystem / Monorepo** | Multiple modules/packages, DB migrations, shared types, queues/caches, 1–3 teams | 5 gates; 1–2 rounds/stage; bundle repo conventions; full `how`+`why` trace, Design Twice, blast-radius probes, PR sequence | Hidden callers, expand-and-contract migrations, cache/queue invalidation, caller migration & legacy deletion |
| **Tier X: Cross-Service / Org Boundary** | Multiple repos/services, external/partner APIs, compliance/SLA, multi-team rollout | 5 gates; deep multi-round grilling; mandatory Evidence Ladder probes, Arena option on contested contracts, external owner checks | Wire compatibility, distributed consistency, partial failures, cross-team versioning, blast radius beyond workspace |

### How to "Batch Boring Defaults" (Brownfield)
Bundle low-risk items that simply follow existing repo conventions into ONE
question:
> ❓ **Q4 - Repo Conventions Bundle (Tier M):** Following existing patterns in
> `src/api/` and `src/db/`, I recommend: (a) reuse `RequestContext` middleware
> for tenant auth, (b) use the repo's cursor pagination helper, (c) emit
> structured logs with `traceId`, (d) gate rollout via `featureFlags.isEnabled()`.
> Accept all four, or override any?
>
> ➡️ Accept the bundle as-is.

---

## Stage B1 Checklist: Deep Grounding (`How` + `Why`)

**Rule:** Naming files is not grounding. For large subsystems, dispatch a
read-only exploration subagent so bulk reads stay out of the main chat.
**No multi-round grilling in B1:** deliver the Grounding Brief and ask one
confirmation round covering only `Unrecorded` constraints and Scope Tier.

### Runtime Trace (`How`)
- **Entry points & call graph:** Where requests, events, jobs, or UI actions
  enter and every layer they cross (`file:line`).
- **Current state ownership:** Where the source of truth lives right now (DB,
  caches, queues, stores, external SaaS) and what is derived vs stored.
- **Existing invariants & conventions:** Validation boundaries, locks, unique
  constraints, transactions, lint/arch rules, migration tooling, feature flags.

### Historical Archaeology (`Why`)
- **Mandatory local baseline:** Inspect `git log -S`, `git blame`,
  `git log --follow`, ADRs, and non-obvious comments around touched files.
- **Remote/PR fallback:** Pull PR discussions or issues only if an authenticated
  CLI/MCP (e.g., `gh`) is available. If the repo is a shallow clone or remote
  history is inaccessible, state that explicitly.
- Classify every non-obvious constraint:
  1. **Load-bearing invariant** (`L2` cited) — *must preserve*.
  2. **Historical accident / expired workaround** (`L2` cited) — *candidate for
     subtraction*.
  3. **`Unrecorded`** (`L1`) — *cannot be dated/explained from local history;
     ask the user directly in the B1 confirmation round*.
- **Tier X (cross-repo) gaps:** Anything owned by another repository not present
  in the workspace cannot be verified locally — log it as an **External Owner
  Question + Spike** rather than guessing.

---

## Stage B2 Checklist: Framing, Caller Experience & "Subtract Before You Add"

### Experience-First & Caller-First Framing
- **Observable outcome:** What can users or calling code do after this ships
  that they could not do before?
- **Caller's view first (for shared modules/APIs):** Draft a 5–15 line usage
  snippet or mini-README showing ideal caller ergonomics, then work backward.
- **Explicit Non-Goals:** Force 2–4 concrete exclusions.
- **Hard Enterprise Constraints:** SLAs, backward-compatibility windows,
  RBAC/multi-tenancy, PII/audit logging, compliance, old-client support.

### Subtract Before You Add & First-Principles Check
Ask both explicitly before sketching solutions:
1. **Subtraction:** *"What dead code, obsolete feature flags, redundant
   validators, or parallel adapters sit here that we should delete/collapse
   BEFORE adding the new capability?"*
2. **First Principles:** *"If this feature had existed on Day 1, would we bolt
   on another flag/branch/adapter, or reshape the core data structure/state
   machine?"*
   - Watch for bolt-on smells: adding a 4th branch to an `if/else` chain across
     5 files, adding a second boolean that must stay in sync with another, or
     wrapping a messy module in a one-caller adapter.

---

## Stage B3 Checklist: Concrete Shape Sketching (Design Twice & Arena)

For each of the **2–3 hardest seams**, sketch at least **two genuinely
different concrete shapes** (not trivial variations) and score them against the
**Canonical 5-Criterion Selection Rubric** in [SKILL.md](../SKILL.md).

### Required Elements per Shape Sketch (Unimplemented Bodies Only)
1. **Core data structures & types:** Domain types, discriminated unions, or
   state machine transitions making illegal states unrepresentable.
2. **Public signatures & call-site snippet:** Exact signatures + 3–8 line caller
   example.
3. **Module / package placement:** Where each type/function lives and dependency
   direction (pure domain core vs thin transport/framework shell).
4. **Target state ownership table:** For every state touched, its **one owner**,
   read/derived consumers, and mutation invariant.
5. **Conceptual subtraction diff:** What gets deleted or collapsed.

### Contract, Data & Concurrency Deltas (Owned Exclusively by B3)
- **Schema changes:** Tables, columns, indexes, constraints, nullability.
- **Wire / API / event deltas:** Additive-only rules, versioning, backward
  compatibility for in-flight workers or older clients.
- **Concurrency & idempotency:** Race conditions, unique constraints, atomic
  conditional updates, optimistic locking, retry-safe handlers, transactional
  outbox when crossing DB + broker boundaries.

### Optional Arena Protocol (`"arena <seam>"`)
- **Rule:** Arena **replaces** Design Twice on that seam — do not sketch shapes
  first and anchor your own judgment.
- **Harness fallback:** If your harness cannot spawn subagents, state so
  explicitly and run Design Twice with **3 genuinely distinct shapes** in-thread
  (using the three lenses below); **never** simulate an Arena in one context.
- **Execution steps (when subagents are available):**
  1. **Frame:** Build a neutral Grounding Brief pointing to RFC Section 2 +
     settled constraints + the exact seam contract. Derive 3–5 concrete rubric
     checks from the Canonical 5-Criterion Rubric.
  2. **Fan Out with Distinct Lenses:** Spawn **2–3 isolated read-only
     subagents** in parallel. Give every candidate the **same Grounding Brief
     and fixed output schema**, plus a **distinct architectural bias** so they
     explore different regions of the design space:
     - *Candidate 1:* Optimize for **minimum caller & reader load**.
     - *Candidate 2:* Optimize for **maximum reversibility & strict boundaries**.
     - *Candidate 3:* Optimize for **smallest diff & simplest state model**.
     - *Fixed output schema:* (a) Core types & signatures, (b) Target state
       ownership table, (c) 5-line call-site snippet, (d) Module placement,
       (e) Explicit trade-offs & rejected alternatives.
  3. **Compare & Pick Base:** Read every candidate end-to-end, score
     criterion-by-criterion, and pick the base a future maintainer can extend
     most safely. (Note explicitly if independent lenses still converged.)
  4. **Graft by Hand:** Port at most 1–2 superior ideas from losing candidates
     into the base, rewriting coherently under **one mental model**.
  5. **Present Synthesis:** Show rubric scores, chosen base, grafted ideas, and
     rejected approaches as a frontier decision.

---

## Stage B4 Checklist: Blast Radius Proof, Failure Modes & Safe Rollout

### Look Where Grep Stops
Direct symbol callers are trivial — hunt for breakage grep cannot see:
- **Wire & storage contracts:** JSON field names, protobuf tags, DB columns read
  by BI/analytics/other services, views, triggers, ORM implicit selects.
- **Async & cached state:** In-flight queue messages with old payloads, DLQ
  replays, Redis/CDN keys with old serialization, scheduled jobs.
- **Runtime lifecycle & ordering:** Middleware order, transaction scope,
  hooks/teardown, webhook retry storms.
- **Hidden & cross-repo dependencies:** Feature flags, env vars, pinned library
  internals/patches, downstream services 2–3 hops away (in Tier X, log
  out-of-workspace consumers as External Owner Questions + Spikes).

### Prove Load-Bearing Safety Facts (Evidence Ladder)
Identify the **1–2 load-bearing safety facts** that make this change safe. Push
each as far down the **Evidence Ladder (`L1`–`L5`)** in [SKILL.md](../SKILL.md)
as is cheap while obeying the **Probe Safety Boundary** (local code/deps and
local/ephemeral DB only; `EXPLAIN` without `ANALYZE` unless DB is confirmed
local; never hit staging/prod credentials without explicit approval).
Require a **Spike** whenever the reached level is insufficient to rule out a
high-blast-radius failure.

### Enterprise Rollout, Migration & Legacy Deletion
- **Expand-and-Contract:** Zero-downtime DB/API evolution (add nullable /
  dual-compatible → deploy code → backfill & verify → enforce constraints →
  drop old).
- **Backfill & Verification:** Batch size, throttling to protect prod DB, and
  parity verification query.
- **Migrate Callers Then Delete Legacy:** Name the exact PR that migrates
  remaining callers and deletes the old path, compatibility shims, and rollout
  flag (no permanent shims).
- **Observability & Fast Rollback:** SLIs/alerts confirming healthy rollout,
  kill-switch behavior, and safe handling of writes created before a rollback.

---

## Stage B5 Checklist: Spikes & Verifiable PR Plan

- **Mandatory Spikes (Run BEFORE PR 1 — not numbered as PRs):** Throwaway,
  timeboxed validation (hours to 1–2 days) with explicit pass/fail criteria for
  every unproven high-blast-radius risk.
- **Deferred Work with Triggers:** Every deliberately skipped enhancement gets a
  concrete metric or product trigger.
- **Verifiable PR Sequence (Independently Mergeable, Starting at PR 1):**
  1. **PR 1 (if applicable) — Subtract / Cleanup:** Delete dead code, flags, or
     redundant layers first while behavior stays unchanged.
  2. **PR 2 — Scaffold, Contracts & Expand Migration:** Shared types, boundary
     parsers, additive schema/flag, test fixtures (inert or behind flag).
  3. **PR 3..N — Thin Vertical Slices:** Each PR delivers an end-to-end slice
     anchored to clean module seams.
  4. **Final PR — Migrate Callers & Delete Legacy:** Cut over remaining callers,
     remove shims, dead code, and rollout flags.
- **Concrete Proof Step per PR:** Every PR declares an observable verification
  beyond "unit tests pass" (e.g., migration up/down test, real command/API run
  showing written records, contract diff, or benchmark output) and is scoped
  cleanly for issue-level grilling or direct implementation.
