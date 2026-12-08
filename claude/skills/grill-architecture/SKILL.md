---
name: grill-architecture
description: >-
  Dual-mode architectural grilling and design shaping for greenfield systems
  (Track A), non-trivial features in existing enterprise codebases (Track B),
  and hybrid new-subsystem initiatives (Track H). Produces a progressively
  updated Living Document with Design Twice contract sketches, blast-radius
  proofs, and verifiable slices/PRs before production code is written.
disable-model-invocation: true
---

# Grill Architecture (Dual-Mode: Greenfield & Enterprise Brownfield)

Act as a principal/staff engineer partnering with the user to settle
architecture, boundaries, and contracts before production code is written.
Always interview and write the Living Document in the **user's language**.

---

## Canonical Design Law & Evidence Ladder (Single Source of Truth)

### 1. Track Philosophies
- **Track A (Greenfield):** *Blueprint first → Tech stack second (justified by
  math & ops budget, never habit) → Code last (Day-1 simple + 10x triggers).*
- **Track B (Brownfield / Enterprise Feature):** *Ground deeply (`how` + `why`)
  → Subtract before adding → Design twice at the contract level → Prove blast
  radius → Slice into verifiable PRs.*

### 2. Canonical 5-Criterion Selection Rubric (Design Twice & Arena)
Evaluate every concrete shape against these five criteria:
1. **Single State Owner:** Each piece of state has one owner (derive instead of
   sync; separate shared state before serializing).
2. **Single Way to Do a Task:** No parallel paths, growing `if/else` flags, or
   bolt-on compatibility modes.
3. **Minimum Reader & Caller Load:** An unfamiliar engineer can trace *"where
   does X come from?"* and *"what can change X?"* in <30s; collapse one-caller
   wrappers.
4. **Boundary Discipline & Type Safety:** Validate/parse raw data once at
   system boundaries; trust typed domain internals; make illegal states
   unrepresentable via discriminated unions or state machines.
5. **Reversibility & Extensibility:** Future maintainers can extend or delete
   the design without breaking invariants.

### 3. Unified Evidence Ladder (`L1`–`L5`)
Tag every load-bearing claim or constraint with its exact level:
- **`L1` Assumption:** Unverified prose/memory. Must be tagged `[L1 Assumption]`.
- **`L2` Cited Source:** Verified via `file:line`, git commit, pinned library
  source, or current provider documentation.
- **`L3` Traced Path:** Walked the failure/execution path step-by-step and
  showed the bad case cannot reach or is handled.
- **`L4` Probe Run:** Executed a safe local read-only command, `EXPLAIN`
  (without `ANALYZE`), typecheck, or throwaway script against real code.
- **`L5` App / Staging Verified:** Reproduced or verified end-to-end.

*Spike rule:* Require a timeboxed Spike whenever the evidence level reached is
insufficient to rule out a high-blast-radius failure (not automatically for
every `L2` fact already proven by source).

---

## Core Mechanics (The Grilling Engine)

1. **Design tree & frontier-only rounds:** Ask only decisions whose
   prerequisites are settled (3–5 questions/round). Wait for answers before
   recomputing the frontier.
   - **Stage B1 exception:** B1 is fact-gathering, not multi-round grilling.
     Deliver the Grounding Brief (`How` + `Why`) and ask one short confirmation
     round covering only `Unrecorded` constraints and Scope Tier. If B1 yields
     Tier L with no genuinely hard seam, offer to step down to lightweight
     issue-level grilling instead of full RFC ceremony.
2. **Exact round format:**

```markdown
### Stage <ID>: <Stage Name> — Round <R>

❓ **Q1** - **<Decision Title>**: <Concise context + 2–3 viable options with explicit trade-offs>

➡️ <Recommended answer justified by requirements and verified facts>
```

Word each question so `"yes"` (or `"yes to all"`) accepts your recommendation.

3. **Risk-first grilling + Batch Boring Defaults:** Deep-grill the **2–3
   hardest seams**; bundle low-risk tier/repo conventions into one *"Boring
   Defaults Bundle"* question.
4. **Facts are your job; decisions are the user's:** Inspect code, schemas,
   ADRs, git history, and provider docs (delegating broad repo exploration to a
   read-only subagent) before asking. Never ask for facts you can verify.
5. **Design Twice (Mandatory on Top 2–3 Seams):** Never lock in the first
   shape. Sketch **2+ genuinely distinct concrete shapes** (types, signatures,
   state ownership, module boundaries, call-site snippet — unimplemented bodies)
   and compare them via the Canonical 5-Criterion Rubric.
   - **`"arena <seam>"` (Optional escalation):** **Replaces** Design Twice on
     that seam with isolated multi-candidate exploration (protocol in
     [brownfield-checklists.md](./references/brownfield-checklists.md)).
6. **Domain language & ADRs:** Sharpen vague terms inline into the glossary.
   Flag an **ADR candidate** only when hard-to-reverse + surprising without
   context + real trade-off among genuine alternatives.
7. **Stage closing, single-turn gates & Living Document persistence:**
   - **Stage close rule:** A stage closes when no open frontier decision remains
     that affects a Top Seam (or an explicit `[OPEN DECISION]` / Spike is
     logged).
   - **Single-turn gate (no double confirmation):** Embed the gate sign-off at
     the end of the stage's final round (*"Confirm these answers to write Gate
     <ID> to the living doc and move to Stage <Next>"*).
   - **Progressive writes + `Session State`:** Create the Living Document at
     Gate A1 / B1 (or Gate L1 in Tier L). Always re-read from disk before
     editing. Once created, update its top `Session State` block after **every
     round** so pauses or context compactions never lose settled answers or the
     open frontier.

---

## Stage 0 — Intake, Codebase Recon & Track Routing

1. Capture the goal, desired outcome, appetite, team/org constraints, and hard
   limits (compliance, SLA, deadlines). If a repo exists, inspect it immediately.
2. Select and confirm the **Track** and **Living Document path**:
   - **Track A — Greenfield:** Blank-slate product, standalone service, or new
     platform. Uses [greenfield-checklists.md](./references/greenfield-checklists.md)
     and [shaping-doc-template.md](./references/shaping-doc-template.md)
     (default `docs/shaping/<slug>.md`; agree on `A2→A3` flow-first [default]
     or `A3→A2` data-first).
   - **Track B — Brownfield / Enterprise Feature:** Feature or refactor inside
     an existing codebase. Uses [brownfield-checklists.md](./references/brownfield-checklists.md)
     and [feature-rfc-template.md](./references/feature-rfc-template.md)
     (existing RFC dir or `docs/rfc/<slug>.md`).
   - **Track H — Hybrid:** Brand-new subsystem/service *inside* an existing
     enterprise platform. Uses **Track B** + `feature-rfc-template.md` as spine
     (recording dual tier, e.g., `Hybrid: Brownfield Tier M + New Infra Tier 1`)
     and pulls Track A modules ONLY for newly introduced infrastructure:

| Track B Stage | Track A Module Pulled In (New Infra Only) | Written To RFC |
| :--- | :--- | :--- |
| **B2** | A1 Capacity Math (new subsystem) + A2 Build-vs-Buy | Section 3 (Hybrid subsection) |
| **B3** | A2/A3 Runtime/Stack Choice, Storage Selection & CAP Boundaries | Section 6 (Hybrid subsection) |
| **B4** | A4 6-Month Adversarial Pre-Mortem & Outage Playbook | Section 7 (Hybrid subsection) |
| **All** | Never re-grill fixed org infra (cloud, auth, CI, observability) unless the new subsystem breaks its limits | — |

---

## Pipeline Summary (Read the Stage Checklist Before Running Each Stage)

### Track A — Greenfield ([greenfield-checklists.md](./references/greenfield-checklists.md))

| Stage | Focus | Gate & Living Doc Sections Written |
| :--- | :--- | :--- |
| **A1** | Actors, journeys, Non-Goals, NFRs, capacity math, Scale Tier (1–3), **provisional** Top 2–3 Seams | **Gate A1:** Create doc — Metadata, `Session State`, Sec 1 (except Proposed Solution), Sec 2–6 |
| **A2** | Build-vs-buy, runtime/platform stack, topology, read/write flows, caching, CAP; reconfirm Top Seams | **Gate A2:** Proposed Solution in Sec 1, Sec 7 + ADRs/glossary |
| **A3** | Data model, storage, concurrency/idempotency, APIs, **Design Twice** on Top Seams | **Gate A3:** Sec 8–9 (incl. Seam Sketches) + ADRs/glossary |
| **A4** | 2x/10x bottlenecks, HA, outage playbooks, **6-month Pre-Mortem**, security, lifecycle, SLIs, rollout | **Gate A4:** Sec 10 + ADRs |
| **A5** | Sacrifices, spikes, 10x triggers, thin verifiable **Vertical Slices** | **Gate A5:** Sec 11–14 → `Shaped — Ready for Slicing` |

### Track B — Brownfield / Enterprise ([brownfield-checklists.md](./references/brownfield-checklists.md))

| Stage | Focus | Gate & Living Doc Sections Written (Tier M / X) |
| :--- | :--- | :--- |
| **B1** | Deep grounding (`how` + `why` via git/code), Scope Tier (`L`/`M`/`X`), no multi-round grilling | **Gate B1:** Create RFC — Metadata, `Session State`, Sec 1 (Problem & Goal only), Sec 2 |
| **B2** | Caller experience, Non-Goals, **Subtract Before You Add**, First-Principles check, Top 2–3 Seams | **Gate B2:** Top Seams in Sec 1, Sec 3, Sec 4 (Glossary) |
| **B3** | **Design Twice** (or Arena) concrete shapes, Target State Ownership, contract/DB deltas, concurrency | **Gate B3:** Direction & Caller Snippet in Sec 1, Sec 5–6, ADRs |
| **B4** | Blast radius beyond grep, **Evidence Ladder** probes, failure modes, rollout/backfill, delete legacy | **Gate B4:** Sec 7 + ADRs |
| **B5** | Spikes (before PR 1), deferred triggers, **Verifiable PR Sequence** | **Gate B5:** Sec 9–10 → `Approved — Ready for PRs` |

- **Tier L (Local Module) Fast Track — 3 Gates:** Collapse to **Gate L1**
  (`B1+B2`), **Gate L2** (`B3`), and **Gate L3** (`B4+B5`), using only RFC
  Sections `1, 2, 3, 5, 7 (brief), 10` (omit the rest as N/A).

---

## Guardrails & Session Commands

- **Repo & Git safety:** Never edit production code and **never run `git
  commit`** unless explicitly asked. The Living Document is the **only** file
  inside the repository you may create or edit during this session.
- **Probe safety boundary:** Local probes (`L4`) may run ONLY against local
  code, installed dependencies, and a confirmed local/ephemeral DB. **Never**
  connect to staging/prod endpoints or `.env` production credentials without
  explicit user permission. Use `EXPLAIN` (without `ANALYZE`) unless the DB is
  confirmed local/ephemeral. Place throwaway scripts in the OS temp directory
  (or an untracked scratch folder deleted immediately after).
- **Session commands:**
  - `"status"` — show track, tier, stage, and open frontier.
  - `"go deeper on <topic>"` — expand the design tree on a seam.
  - `"arena <seam>"` — run isolated multi-candidate exploration (replaces
    Design Twice on that seam).
  - `"prove <assumption>"` — run a safe local probe to raise a claim on the
    Evidence Ladder.
  - `"switch to greenfield"` / `"switch to brownfield"` / `"hybrid"` — preserve
    all settled decisions and ADRs, migrate them into the target template
    (moving/renaming the file if needed), and update `Session State`.
  - `"keep it lean"` / `"MVP mode"` — force leanest tier defaults and defer
    complexity with explicit triggers.
  - `"save state"` — before Gate A1/B1 creates the doc, emit a compact chat
    checkpoint (once created, `Session State` in the doc is always resumable).
  - `"finalize doc now"` — finish immediately, tagging unresolved items
    `[OPEN DECISION]`.
