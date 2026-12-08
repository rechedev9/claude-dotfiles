# Enterprise Feature Architecture RFC Template (Living Document)

Create this document at **Gate B1** (or **Gate L1** in Tier L; default path:
repo's existing RFC/design directory, or `docs/rfc/<feature-slug>.md`) and
update it progressively at subsequent gates. Always re-read the file from disk
before editing in case the user made manual edits.

- **Per-round persistence:** Update `## Session State` after every round once
  the file exists so pauses/compactions never lose decisions or open frontier.
- **Section hygiene:** Omit sections that genuinely do not apply (note briefly
  why; in Tier L use only Sections `1, 2, 3, 5, 7 (brief), 10`). Upcoming-gate
  sections keep their `*(Populated at Gate ...)*` marker until that gate is
  reached. Write in the user's language.

---

```markdown
# <Feature / Initiative Name> — Architecture RFC

| Field | Value |
| :--- | :--- |
| **Status** | `In Progress (Gate B1)` / `Approved — Ready for PRs` |
| **Track & Scope Tier** | `Brownfield (Tier L / M / X)` or `Hybrid (Brownfield Tier M/X + New Infra Tier 1/2/3)` |
| **Date** | YYYY-MM-DD |
| **Touched Subsystems / Owners** | <e.g., `packages/billing`, `services/orders` — Team X> |
| **Target Appetite / Rollout** | <e.g., 2 weeks, progressive rollout via flag `feat_x`> |

## Session State

> Updated after every round. Delete or collapse into a 1-line archive note once Status becomes `Approved — Ready for PRs`.

- **Current Stage & Round:** <e.g., Stage B2 — Round 2>
- **Decisions Locked Since Last Gate:** <Bullet list of settled answers not yet merged into body sections>
- **Open Frontier:** <Remaining unanswered decisions for the current stage>

---

## 1. Problem & Executive Summary

- **Problem & Goal** *(Gate B1)*: <What user or engineering problem are we solving in this codebase?>
- **Top 2–3 Architectural Seams** *(Gate B2)*: <Hardest / highest-risk boundaries driving Design Twice.>
- **Proposed Direction** *(Gate B3)*: <2–4 sentences summarizing the chosen shape and why it fits the existing system.>
- **Target Caller / User Experience** *(Gate B3)*: <Short snippet or concrete flow showing how callers/users interact with the result.>

---

## 2. Codebase Grounding (`How` + `Why`)

*(Populated at Gate B1 — cite `file:line`, commits, PRs, or ADRs; tag claims with Evidence Ladder `L1`–`L5`)*

### Current Runtime Flow & State Owners (`How`)
- **Entry points & path:** <Trace of current flow with `file:line` pointers>
- **Current state ownership:** <Which table/store/service owns each relevant piece of state today>
- **Existing invariants & guardrails:** <Transactions, locks, validation boundaries, auth/tenant checks>

### Historical Context (`Why`)
| Existing Pattern / Constraint | Source (`file:line` / commit / PR / ADR) | Evidence & Classification | Implication for This Design |
| :--- | :--- | :--- | :--- |
| <e.g., Dual-write to legacy table> | <commit `a1b2c3` / `billing.ts:88`> | `L2 — Load-bearing` / `L2 — Historical accident` / `L1 — Unrecorded` | <Preserve / Subtract / Ask user or spike> |

---

## 3. Scope, Non-Goals & Subtract-Before-Add

*(Populated at Gate B2)*

### In Scope
- <Concrete observable capability 1>
- <Concrete observable capability 2>

### Explicitly Out of Scope (Non-Goals)
- <Exclusion 1 — and why deferred>
- <Exclusion 2>

### Subtract Before You Add (Cleanup / Simplification First)
- <Dead code, legacy flag, redundant adapter, or duplicated path to delete/collapse BEFORE or AS PART OF this work — or state "None identified" after checking.>

### Hard Enterprise Constraints
- <SLA/latency, backward compatibility, RBAC/multi-tenancy, PII/compliance, older client versions>

### *(Hybrid Mode Only)* New Infrastructure Capacity Math & Build-vs-Buy
- **Capacity estimates (new subsystem only):** <QPS, storage growth, bandwidth, dominant unit-cost drivers; cite docs `L2` or tag `[L1 Assumption]`>
- **Build-vs-Buy:** <Managed vs custom choices for newly introduced components only>

---

## 4. Domain Glossary

*(Populated at Gate B2 — omit in Tier L if no ambiguous domain terms exist)*

- **<Term 1>:** <Precise definition and boundary vs overloaded repo terms>

---

## 5. Concrete Shape, State Ownership & Design-Twice Comparison

*(Populated at Gate B3)*

### Target State Ownership Map
| State / Fact | Single Owner | Consumers (Read/Derive Only) | Mutation Path / Invariant |
| :--- | :--- | :--- | :--- |
| <e.g., Subscription Entitlement> | <`billing_entitlements` via `EntitlementService`> | <API middleware, UI via derived claim> | <Single transition function; idempotent by event ID> |

### Seam 1: <Hardest Seam Name>

#### Competing Shapes Considered
- **Shape A — <Name> (Chosen):**
  - *Core types & signatures:*
    ```ts
    // Conceptual types, state machine, and public signatures (unimplemented bodies)
    ```
  - *Module placement & boundary:* <Where it lives, dependency direction, where validation stops>
  - *Caller snippet:* <3–8 lines showing how a caller invokes it>
- **Shape B — <Name> (Rejected):**
  - *Core types / boundary difference:* <Concise sketch of the genuinely different alternative>
  - *Why rejected:* <Specific failure against the Canonical 5-Criterion Rubric>

#### Canonical 5-Criterion Rubric Comparison
| Criterion | Shape A | Shape B | Notes |
| :--- | :--- | :--- | :--- |
| 1. Single state owner | | | |
| 2. Single way to do a task | | | |
| 3. Minimum reader & caller load (<30s trace) | | | |
| 4. Boundary discipline & type safety | | | |
| 5. Reversibility & extensibility | | | |

*(If `"arena"` replaced Design Twice on this seam, include an **Arena Synthesis Note**: lenses used, base chosen, rubric scores, hand-grafted ideas, and rejected parts.)*

*(Repeat concisely for Seam 2 / Seam 3 if applicable.)*

---

## 6. Data, API, Contract & Concurrency Deltas

*(Populated at Gate B3 — omit in Tier L if no schema/wire/concurrency changes)*

- **Database / Schema Changes:** <Tables, columns, indexes, constraints; expand-and-contract steps>
- **API / Event / Wire Deltas:** <Endpoints, payloads, backward-compatibility rules for in-flight jobs or older clients>
- **Concurrency, Locking & Idempotency:** <Race conditions, isolation/atomic updates, idempotency keys, outbox if crossing boundaries>
- ***(Hybrid Mode Only)* New Runtime Stack, Storage Selection & CAP Boundaries:** <Language/runtime, storage engine justified by access patterns, CP vs AP boundaries for new infra only>

---

## 7. Blast Radius, Evidence Ledger, Failure Modes & Rollout

*(Populated at Gate B4)*

### Load-Bearing Safety Facts (Evidence Ladder `L1`–`L5`)
| Safety Fact | Level | Proof / Citation / Safe Probe Output | Status |
| :--- | :--- | :--- | :--- |
| <e.g., No downstream worker rejects unknown JSON field `tier_v2`> | `L4` | <Local probe command output or `file:line`> | `Proven` / `Spike Required` |

### Where Grep Stops (Checked & Confirmed Risks)
- **Confirmed Risks:** <Wire format, DB column, queue replay, cache key, flag, pinned lib, or cross-repo consumer risk + mitigation / External Owner Question>
- **Checked & Cleared:** <Areas explicitly inspected and ruled safe, with `file:line`>

### Failure Modes & Graceful Degradation
| Failure Scenario | Blast Radius | Detection / Alert | Mitigation & Degradation |
| :--- | :--- | :--- | :--- |
| | | | |

### *(Hybrid Mode Only)* 6-Month Adversarial Pre-Mortem & New-Infra Outage Playbook
- **Top 2–3 failure risks (Tech / FinOps / Ops):** <How new infra could fail in 6 months + v1 guardrail>
- **New-infra outage playbook:** <Degradation if new store/queue/provider fails>

### Rollout, Backfill, Legacy Deletion & Rollback
- **Feature Flag / Progressive Rollout:** <Flag name, cohort ramp, kill switch behavior>
- **Data Backfill & Parity Check (if applicable):** <Batch size, throttling, verification query>
- **Migrate Callers & Delete Legacy:** <Exact PR/wave to remove old path, compat shims, and rollout flag>
- **Rollback Plan:** <Safe revert procedure, including handling of writes created while enabled>
- **Observability (SLIs & Alerts):** <Key metrics, structured log fields, alert thresholds>

---

## 8. Architecture Decision Records (ADRs)

*(Populated progressively only when hard-to-reverse + surprising + real trade-off)*

### ADR-001: <Decision Title>
- **Context:** <Forces, constraints, and evidence>
- **Options Considered:** 1) <Option A>  2) <Option B>
- **Decision:** <Chosen option and rationale>
- **Trade-offs / Sacrifices:** <Explicit downsides accepted>

---

## 9. Spikes & Deliberately Deferred Work

*(Populated at Gate B5)*

### Mandatory Spikes (Run BEFORE PR 1 — omit if none)
| Spike / Unproven Assumption | Blast Radius if Wrong | Timebox | Pass / Fail Criteria |
| :--- | :--- | :--- | :--- |
| | | | |

### Deferred Capabilities & Evolution Triggers
| Deferred Item | Why Deferred Now | Explicit Trigger to Revisit |
| :--- | :--- | :--- |
| | | |

---

## 10. Verifiable PR Sequence & Issue-Level Handoff

*(Populated at Gate B5 — each PR is independently mergeable, starts at PR 1 after any Spikes, ends in concrete proof beyond "tests pass", and can feed directly into issue-level grilling or implementation)*

1. **PR 1 — <Subtract / Cleanup (if applicable)>**
   - **Scope & Files/Modules:** <What gets deleted/simplified>
   - **Concrete Proof Step:** <Observable verification that behavior is unchanged>
2. **PR 2 — <Scaffold, Types & Expand Migration>**
   - **Scope & Files/Modules:** <Shared types, boundary parsers, additive schema/flag>
   - **Concrete Proof Step:** <Migration up/down check, typecheck, contract check>
3. **PR 3 — <Thin Vertical Slice 1: Core Invariant>**
   - **Scope & Files/Modules:** <End-to-end flow behind flag>
   - **Concrete Proof Step:** <Real execution showing written records / observable caller behavior>
4. **PR 4 — <Migrate Callers & Delete Legacy>**
   - **Scope & Files/Modules:** <Cut over remaining callers, remove shim & old path>
   - **Concrete Proof Step:** <Zero references to legacy path + verified staging/local flow>
```
