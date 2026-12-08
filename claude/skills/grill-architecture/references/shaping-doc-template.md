# Project Shaping Document Template (Living Document — Track A: Greenfield)

Create this document at **Gate A1** (default path:
`docs/shaping/<project-slug>.md`) and update it progressively at **Gates A2, A3,
A4, and A5**. Always re-read the file from disk before editing in case the user
made manual edits.

- **Per-round persistence:** Update `## Session State` after every round once
  the file exists so pauses/compactions never lose decisions or open frontier.
- **Section hygiene:** Omit sections that genuinely do not apply (note briefly
  why); upcoming-gate sections keep their `*(Populated at Gate ...)*` marker
  until that gate is reached. Write in the user's language.

*(For Brownfield / Enterprise Features or Hybrid initiatives, use
[feature-rfc-template.md](./feature-rfc-template.md) instead.)*

---

```markdown
# <Project Name> — Architecture & Project Shaping Document

| Field | Value |
| :--- | :--- |
| **Status** | `In Progress (Gate A1)` / `Shaped — Ready for Slicing` |
| **Track** | `Greenfield (Track A)` |
| **Date** | YYYY-MM-DD |
| **Scale Tier & Appetite** | <e.g., Tier 1 MVP / Tier 2 Growth — 6-week v1> |
| **Team & Ops Budget** | <e.g., 2 engineers, managed cloud services preferred> |
| **Primary Stack / Cloud** | <Populated at Gate A2 — e.g., TypeScript, PostgreSQL, Redis, AWS> |

## Session State

> Updated after every round. Delete or collapse into a 1-line archive note once Status becomes `Shaped — Ready for Slicing`.

- **Current Stage & Round:** <e.g., Stage A2 — Round 1>
- **Decisions Locked Since Last Gate:** <Bullet list of settled answers not yet merged into body sections>
- **Open Frontier:** <Remaining unanswered decisions for the current stage>

---

## 1. Executive Summary & Problem Statement

- **Problem** *(Gate A1)*: <What problem are we solving and for whom?>
- **Key Architectural Priorities** *(Gate A1)*: <Top 3 qualities this design optimizes for.>
- **Top 2–3 Architectural Risk Seams** *(Provisional at Gate A1; reconfirmed at Gate A2)*: <The hardest / most load-bearing parts of this system driving Design Twice.>
- **Proposed Solution** *(Gate A2)*: <2–4 sentence summary of the settled system shape and core architectural philosophy.>

---

## 2. Scope & Non-Goals

### In Scope (v1)
- <Core capability 1>
- <Core capability 2>

### Explicitly Out of Scope (Non-Goals)
- <Explicit exclusion 1 — and why it is deferred>
- <Explicit exclusion 2>

---

## 3. Functional Requirements

### Actors
- **<Actor 1>:** <Role and primary goal>
- **<Actor 2>:** <Role and primary goal>

### Core User Journeys
1. **<Journey Name>:** As a `<actor>`, I want to `<action>`, so that `<outcome>`.
2. ...

---

## 4. Non-Functional Requirements (NFRs), SLOs & Constraints

| Dimension | Target (Day 1) | Target (12-Month) | Rationale / Notes |
| :--- | :--- | :--- | :--- |
| **Users (DAU / MAU)** | | | |
| **Throughput (Avg / Peak QPS)** | | | |
| **Read : Write Ratio** | | | |
| **Latency (p95 / p99)** | | | |
| **Availability / SLA** | | | |
| **Consistency Model** | | | <Strong vs eventual per subsystem> |
| **Durability (RPO / RTO)** | | | |
| **Security & Compliance** | | | |
| **Cost / FinOps Guardrails** | | | <Dominant cost drivers & hard limits> |

---

## 5. Capacity Planning & Back-of-the-Envelope Estimates

> State all input assumptions explicitly; cite current provider docs (`L2`) or tag unverified quotas/pricing as `[L1 Assumption]`.

- **Traffic & QPS:** <Avg/peak read & write QPS calculation>
- **Structured Storage:** <Record sizes × volume × 2–3x overhead (replicas/indexes/backups) for Year 1 & Year 3>
- **Blob / Media Storage (if applicable):** <Object sizes × volume × replication/versioning>
- **Bandwidth & Egress:** <Inbound + outbound throughput & monthly egress>
- **Cache Memory:** <Hot working set estimate (80/20 rule)>
- **Unit Economics / Dominant Cost Drivers:** <Key variable cost per user/action + quota/budget ceiling>

---

## 6. Domain Glossary

> Canonical domain language only (zero implementation details). Updated inline whenever terms crystallize.

- **<Term 1>:** <Precise definition and boundary vs related terms>
- **<Term 2>:** <Precise definition>

---

## 7. High-Level Architecture & Data Flows

*(Populated at Gate A2)*

### System Architecture Diagram

```mermaid
flowchart LR
    Client["Web / Mobile Client"] --> Edge["CDN / Edge"]
    Client --> GW["API Gateway / Load Balancer"]
    GW --> App["Core Application / Modules"]
    App --> Cache["Cache (Redis)"]
    App --> DB[("Primary Database")]
    App --> Queue["Message Queue / Broker"]
    Queue --> Worker["Async Workers"]
```

*(Replace with the actual settled topology.)*

### Runtime, Language & Platform Stack
- **Language / Framework / Runtime:** <Choice + justification tied to Stage A1 requirements, team fluency, and ops budget>
- **Cloud / Hosting & Deployment Posture:** <Managed services / PaaS / cloud choice + trade-offs>

### Component Boundaries, Seams & Build-vs-Buy
- **<Component / Module>:** <Responsibility, build vs buy choice, scaling unit, and external seam/interface>

### Critical Read & Write Data Flows

#### Write Flow: <Core Write Operation>
```mermaid
sequenceDiagram
    participant C as Client
    participant API as API Service
    participant DB as Primary DB
    participant Q as Queue
    C->>API: Request (Idempotency-Key)
    API->>DB: Validate & Persist (Transaction)
    API->>Q: Enqueue async work (Outbox)
    API-->>C: 201 Created
```

#### Read Flow: <Core Read Operation>
1. <Step-by-step trace including cache hit/miss path>

### Caching & Consistency Boundaries
- **Caching Strategy:** <What is cached, where, TTL, eviction, and invalidation mechanism>
- **CAP / Consistency Map:**
  - **Strong Consistency (CP):** <Subsystems/flows>
  - **Eventual Consistency (AP):** <Subsystems/flows and acceptable staleness window>

---

## 8. Data Model, Storage & Concurrency

*(Populated at Gate A3)*

### Core Entities & Relationships

```mermaid
erDiagram
    ENTITY_A ||--o{ ENTITY_B : "has"
```

| Entity | Primary Key | Key Attributes & Est. Size | Critical Indexes / Access Patterns |
| :--- | :--- | :--- | :--- |
| | | | |

### Storage Choices & Justification
- **Primary Store (`<Engine>`):** <Why chosen over alternatives given NFRs & access patterns>
- **Secondary / Search / Blob Stores (if any):** <Purpose and sync mechanism, e.g., Outbox/CDC>

### Concurrency, Locking & Idempotency
- **Idempotency Strategy:** <Keys, dedup window, unique constraints>
- **Race Conditions & Invariants:** <Specific contention points and how isolation/locking/atomic updates protect them>

---

## 9. API & Event Contracts

*(Populated at Gate A3)*

- **Protocol & Style:** <REST / GraphQL / gRPC / WebSockets / Async Events + why>
- **AuthN / AuthZ & Rate Limiting:** <Token model, tenant isolation, quotas>
- **Pagination, Errors & Versioning:** <Cursor pagination, error envelope, versioning rule>

### Key Endpoints / Channels

| Operation | Method / Topic | Request Shape | Response / Side Effects | Consistency / Idempotency |
| :--- | :--- | :--- | :--- | :--- |
| | | | | |

### Concrete Seam Sketches (Design Twice — Top 2–3 Risk Seams)

> For each load-bearing seam, document the chosen concrete shape vs the rejected alternative scored on the Canonical 5-Criterion Selection Rubric (single state owner, single way, reader/caller load, boundary discipline & type safety, reversibility).

- **Seam 1 (`<Name>`):**
  - **Chosen Shape A:** <Core types/signatures snippet + single state owner + caller ergonomics>
  - **Rejected Shape B:** <Genuine alternative considered and why Shape A won on the 5-criterion rubric>
  - *(Optional)* **Arena Synthesis Note:** <If `"arena"` replaced Design Twice: lenses used, base chosen, grafted ideas, rejected parts>

---

## 10. Bottlenecks, Reliability, Pre-Mortem & Operations

*(Populated at Gate A4)*

### Bottlenecks & Scaling Strategy
- **First bottleneck at 2x–10x:** <What saturates first and how we mitigate it>
- **Redundancy & HA:** <Multi-AZ, replicas, stateless scaling, connection pooling>

### Failure Mode & Degradation Matrix

| Failure Scenario | User / System Impact | Detection | Mitigation & Graceful Degradation |
| :--- | :--- | :--- | :--- |
| Primary DB degradation / failover | | | |
| Cache outage / cold start | | | |
| Queue / broker outage | | | |
| External third-party timeout | | | |

### Pre-Mortem: Top Failure Risks (6 Months Out)
1. **<Risk 1 (Tech / Cost / Ops)>:** <How it could happen + guardrail built into v1>
2. **<Risk 2>:** <Guardrail>

### Security & Data Lifecycle
- **Security Controls:** <Encryption in transit/at rest, secrets, tenant isolation, abuse prevention>
- **Retention & Cleanup:** <TTLs, archival, deletion jobs>

### Observability & Safe Rollout
- **Key SLIs & Alerts:** <p95/p99 latency, error rate, queue lag, saturation + thresholds>
- **Rollout Strategy:** <Zero-downtime migrations, feature flags, canary, rollback plan>

---

## 11. Architecture Decision Records (ADRs) & Trade-offs

*(Populated progressively whenever a real, hard-to-reverse trade-off settles)*

### ADR-001: <Decision Title>
- **Context:** <Forces and requirements driving this decision>
- **Options Considered:**
  1. <Option A — pros/cons>
  2. <Option B — pros/cons>
- **Decision:** <Chosen option and rationale>
- **Trade-offs / What We Sacrificed:** <Explicit downsides accepted>

---

## 12. Future Extensions & Scaling Triggers (Deliberately Deferred)

*(Populated at Gate A5)*

| Deferred Capability / Optimization | Why Deferred in v1 | Trigger Metric to Adopt |
| :--- | :--- | :--- |
| <e.g., Read replicas> | <Current read QPS fits single primary> | <Sustained DB CPU > 65% or p95 > 150ms> |
| <e.g., Dedicated search engine> | <Postgres FTS covers v1 volume> | <Catalog > 500k records or fuzzy latency > 200ms> |

---

## 13. Technical Spikes & Rabbit Holes (Validate Before Full Build)

*(Populated at Gate A5 — omit if zero unverified high-risk assumptions remain)*

| Spike / Assumption to Prove | Blast Radius if Wrong | Timebox | Success Criteria |
| :--- | :--- | :--- | :--- |
| <e.g., Third-party webhook burst handling> | <High — requires ingestion redesign> | <1 day> | <Sustains 200 req/s with 0 dropped events> |

---

## 14. Implementation Roadmap — Vertical Slices & Issue-Level Handoff

*(Populated at Gate A5)*

> Each slice delivers thin, testable end-to-end value and can feed directly into
> issue-level grilling → spec → implementation.

1. **Slice 1 — <Walking Skeleton & Core Invariant>**
   - **Scope:** <Thin end-to-end flow>
   - **Primary Seams & Test Strategy:** <High-level interface to test through; real DB vs fake external adapters>
   - **Concrete Proof Step:** <Observable verification beyond "tests pass" (e.g., real end-to-end run showing written records / latency / failure handling)>
   - **Definition of Done:** <Observable verifiable outcome>
2. **Slice 2 — <Next Core Journey>**
   - **Scope:** ...
   - **Primary Seams & Test Strategy:** ...
   - **Concrete Proof Step:** ...
   - **Definition of Done:** ...
```
