# Greenfield System Design Grilling — Checklists, Capacity Math & Trade-off Catalog

Reference material for `grill-architecture` (**Track A: Greenfield / New
System** and the new-infra blocks of **Track H: Hybrid** mapped in
[SKILL.md](../SKILL.md)). Uses the **Canonical 5-Criterion Selection Rubric**,
**Evidence Ladder (`L1`–`L5`)**, and **Probe Safety Boundary** defined in
[SKILL.md](../SKILL.md).

---

## Scale Tier & Grilling Depth Calibration

Set this at the end of Stage A1 to prevent both under-design and over-engineering:

| Scale Tier | Typical Profile | Grilling Rhythm | Default Sweet Spot | Usually Deferred Until Triggered |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1: MVP / Lean** | <10k DAU, <50 QPS, 1–3 devs | 1–2 short rounds/stage; bundle boring defaults; deep-grill only the 1–2 core domain/risk seams | Modular monolith, single managed Postgres, managed object store, simple background jobs, managed auth/payments | Microservices, DB sharding, Kafka, custom search clusters, multi-region active-active |
| **Tier 2: Growth / Prod** | 10k–500k DAU, 50–2k QPS, 3–15 devs | 2–3 rounds/stage; explicit concurrency, caching, failure modes, and FinOps review | Modular monolith or 2–4 domain services, Postgres + read replicas, Redis, managed queue (SQS/PubSub), CDN, dedicated search if justified | Cross-region active-active, custom sharding, self-hosted streaming brokers |
| **Tier 3: High Scale** | >500k DAU, >2k QPS, global / strict SLA | Deep multi-round grilling across data partitioning, fan-out, multi-region failover, backpressure | Domain services, partitioned/sharded stores, event streaming (Kafka), multi-AZ/multi-region routing, edge compute, strict backpressure | Still require capacity math to justify every distributed component |

### How to "Batch Boring Defaults" (Greenfield)
Bundle low-risk Tier-appropriate decisions into ONE question:
> ❓ **Q4 - Boring Defaults Bundle (Tier 1):** For v1 scale, I recommend: (a)
> cursor pagination with max 100 items, (b) standard JSON error envelope with
> request IDs, (c) URI versioning `/v1`, (d) IP + user rate limits at the
> gateway. Accept all four, or override any specific one?
>
> ➡️ Accept the bundle as-is.

---

## Stage A1 Checklist: Requirements, Scope & Capacity Planning

### Functional Requirements
- Who are all the **actors** (end users, admins, partners, background jobs,
  third-party webhooks)?
- What are the **3–7 core user journeys** that define v1 success?
- Which **platforms/clients** must be supported (web, iOS/Android, CLI, public
  API, webhooks)? Do they need offline mode or multi-device sync?
- What is **explicitly Out of Scope** for v1? (Force 3–5 concrete exclusions.)

### Non-Functional Requirements (NFRs) & Reality Constraints
- **Scale:** Expected Day-1 vs 12-month DAU/MAU, total entities/records, peak
  bursts (launches, seasonality, flash traffic).
- **Traffic profile:** Read-to-write ratio (e.g., 100:1 content/catalog, 10:1
  marketplace, 1:1 chat/telemetry).
- **Latency:** Target p95 / p99 for critical paths (interactive UI <200ms,
  real-time <100ms, async jobs seconds/minutes).
- **Availability & Durability:** Acceptable downtime/year (99.9% ≈ 8.7h/yr,
  99.95% ≈ 4.4h/yr, 99.99% ≈ 52m/yr), RPO and RTO.
- **Consistency:** Where is **strong consistency** mandatory (payments,
  inventory, auth, quotas) vs where is **eventual consistency** fine (feeds,
  analytics, search indexes, counters)?
- **Security, Privacy & Compliance:** PII/PCI/HIPAA/GDPR, data residency,
  multi-tenancy isolation (row-level vs schema vs DB per tenant), audit logs.
- **Operational & FinOps Budget:** Team size & on-call capacity, build-vs-buy
  bias, monthly infra ceiling, and **dominant unit-cost drivers** (LLM tokens,
  egress/CDN, storage, third-party API calls per user action).

### Back-of-the-Envelope Capacity Math & Evidence Verification
Always compute these for the user and surface input assumptions:
- **Average QPS:** `daily_requests / 86,400` (approx `daily_requests / 10^5`).
- **Peak QPS:** `2x to 5x` average QPS (higher for bursty/event-driven domains).
- **Read vs Write QPS:** Split by read:write ratio to expose write bottlenecks.
- **Storage Growth:** `num_records * avg_record_size` (separate **blob/media**
  from **structured metadata**), × **2–3x** for replicas/indexes/backups,
  projected to **Year 1 and Year 3**.
- **Bandwidth & Egress:** `QPS * avg_payload_bytes` (inbound + outbound); flag
  if egress or external API/LLM spend dominates unit economics.
- **Cache Sizing (80/20 rule):** Memory for the hot 20% of daily active set.
- **Provider Quotas & Pricing Check:** Whenever provider limits, throughput
  quotas, or unit pricing drive an architectural decision, verify them against
  current provider documentation (`L2`) or explicitly tag them `[L1 Assumption]`.
- **Provisional Top 2–3 Risk Seams:** Name the provisional hardest seams at Gate
  A1 and reconfirm them at Gate A2 once topology settles.

---

## Stage A2 Checklist: High-Level Architecture, Stack & Data Flows

### Core Building Blocks to Evaluate
- **Runtime, Language & Platform Stack ("Tech Stack Second"):** Explicitly
  settle primary language(s), framework(s), cloud/hosting platform, and CI/IaC
  posture — justified by Stage A1 requirements, team fluency, ecosystem fit,
  and operational budget (never habit).
- **Build vs Buy:** Auth (Clerk/Auth0/Cognito vs custom), Billing (Stripe),
  Search, Queues, Email/Notifications, Observability. Default to **Buy/Managed**
  for non-differentiating plumbing unless compliance, cost, or core IP demands
  building.
- **Client & Edge:** Web/mobile apps, DNS/Geo-routing, CDN / Edge caching.
- **Entry Layer:** Load Balancer, API Gateway / BFF, TLS, auth verification,
  WAF/rate limiting.
- **Compute & Service Topology:**
  - *Modular Monolith* (default for Tier 1 & early Tier 2: local ACID
    transactions, clean internal module seams, zero network hop tax, easy
    extraction later).
  - *Microservices* (justify explicitly via independent scaling profile, fault
    isolation, or multi-team boundaries—never by default).
- **Async & Eventing:** Queues/brokers (SQS, RabbitMQ, Kafka, Pub/Sub),
  background workers, schedulers, batch pipelines, fan-out strategy (on-write vs
  on-read vs hybrid).
- **Caching Layer:** Where (client, CDN, Redis, in-process), pattern
  (cache-aside, read-through, write-through), **TTL**, **eviction policy**, and
  **invalidation strategy** (explicit purge, event-driven, versioned keys).
- **Real-Time / Sync (if applicable):** Polling vs SSE vs WebSockets,
  connection routing state, offline catch-up sync.

### Mandatory Stage A2 Checks
- Trace at least one full **Write Path** and one full **Read Path** end-to-end.
- Map **CAP / Consistency boundaries** explicitly per subsystem.
- Isolate external dependencies (payments, LLMs, webhooks, email) behind clean
  **seams/adapters** so core domain logic stays testable and provider-swappable.
- **Reconfirm Top 2–3 Risk Seams** from Stage A1 now that topology is concrete.

---

## Stage A3 Checklist: Data Modeling, Storage, Contracts & Design Twice

### Data Model & Storage
- Core **domain entities**, primary keys (UUIDv7/ULID/snowflake vs serial),
  foreign keys, relationships, record sizes, and canonical glossary terms.
- List the **top 5–10 access patterns** first — derive storage engines and
  indexes from access patterns, not habit.
- **Storage Trade-offs:**
  - **Relational / SQL (PostgreSQL, MySQL):** Default for structured data,
    integrity, joins, ad-hoc queries, and ACID transactions.
  - **Key-Value / Wide-Column NoSQL (DynamoDB, Cassandra):** Massive write
    throughput, predictable partition-key lookups, horizontal scale at the cost
    of joins/flexibility.
  - **Document Store (MongoDB, Firestore):** Truly polymorphic nested documents
    with document-scoped access.
  - **Object/Blob Storage (S3, GCS, R2) + CDN:** Keep files/media/exports out of
    the primary DB (use presigned URLs for direct upload/download).
  - **Search Engine (Elasticsearch, OpenSearch, Typesense, Postgres FTS):**
    Full-text, fuzzy, faceted, geo-search; sync via Transactional Outbox or CDC
    (never fragile app-level dual-writes).
  - **Analytics / Time-Series (ClickHouse, TimescaleDB, BigQuery):** High-volume
    append-only telemetry, event logs, OLAP dashboards.

### Concurrency, Transactions & Correctness
- **Idempotency:** Deduplicating retried client mutations and webhooks
  (idempotency keys + unique DB constraints + deterministic replay response).
- **Race Conditions:** Check-then-act hazards (inventory, bookings, credits,
  quotas). Remember default `READ COMMITTED` is unsafe for concurrent invariant
  checks; choose explicitly:
  - Atomic conditional update (`UPDATE ... WHERE available > 0`)
  - Pessimistic row lock (`SELECT ... FOR UPDATE`)
  - Optimistic concurrency control (`version` column + retry)
  - `SERIALIZABLE` or distributed locks (only when strictly needed)
- **Cross-Boundary Consistency:** Keep tightly coupled entities in one DB for
  local ACID transactions; when crossing service/broker boundaries, prefer
  **Transactional Outbox** or **Saga** with compensating actions.

### API & Event Contracts
- **Style:** REST (default), GraphQL (multi-source client aggregation), gRPC
  (internal high-throughput typed RPC), WebSockets/SSE (real-time push).
- **Contracts:** Endpoints/topics, request/response shapes, error semantics,
  cursor vs offset pagination, versioning, auth/tenant isolation, rate limiting.

### Design Twice on the Top 2–3 Risk Seams
For each confirmed Top Seam, sketch **2+ genuinely distinct concrete shapes**
(core types/state machine, public signatures, single state owner, boundary
placement, caller snippet — unimplemented bodies) and compare them using the
**Canonical 5-Criterion Selection Rubric** in [SKILL.md](../SKILL.md). Offer
`"arena <seam>"` (protocol in
[brownfield-checklists.md](./brownfield-checklists.md)) when a core greenfield
seam is contested or very expensive to change later.

---

## Stage A4 Checklist: Bottlenecks, Reliability, Failure Modes & Pre-Mortem

### Bottlenecks & Scaling
- What saturates first at **2x** and **10x** load?
- **Read scaling:** Proper indexes, query hygiene, caching, read replicas (plus
  handling replication lag / read-your-own-writes).
- **Write scaling:** Async buffering, batching, partitioning/sharding key
  (avoiding hot keys / celebrity partitions).
- **Compute scaling:** Stateless horizontal auto-scaling, DB connection pooling
  (PgBouncer/RDS Proxy), queue backpressure & concurrency caps.

### Concrete Outage Playbooks
Walk through failures relevant to the system's topology:
- Primary DB failover / lock contention / slow query storm
- Cache outage or cold start (thundering herd / singleflight protection)
- Queue/broker outage (outbox durability, local buffer, append-only fallback if
  zero-loss is required)
- External third-party API slow/down (strict timeouts, circuit breakers,
  exponential backoff + jitter, DLQ + replay, degraded UX)
- AZ / region outage (only to the extent justified by SLA)

### Adversarial Pre-Mortem (Mandatory in Stage A4)
Ask and pressure-test:
> *"Fast-forward 6 months after launch. This project failed in production or
> ground engineering velocity to a halt. What are the top 2–3 most likely root
> causes?"*

Check all three failure axes:
1. **Technical failure** (silent data corruption, cascading timeouts, unindexed
   growth, runaway webhook retries).
2. **Economic / FinOps failure** (unbounded LLM/egress/storage spend, missing
   per-tenant quotas or kill switches).
3. **Operational / Team failure** (too many moving parts for the team size,
   painful local dev/testing, risky schema migrations).

### Security, Lifecycle, Observability & Rollout
- **Security:** TLS in transit, encryption at rest (KMS), E2E only if required,
  secrets management, tenant isolation enforcement, anti-abuse/DDoS.
- **Data Lifecycle:** TTLs, archival, cleanup jobs, GDPR deletion propagation.
- **Observability:** Golden signals / SLIs (p95/p99 latency, error rate,
  throughput, saturation, queue lag), structured logs + correlation IDs,
  tracing, actionable alert thresholds (page vs ticket).
- **Safe Rollouts:** Expand-and-contract zero-downtime migrations, feature
  flags, canary/progressive rollouts, rollback criteria.

---

## Stage A5 Checklist: Spikes, Evolution Triggers & Vertical Slices

- **Technical Spikes / Rabbit Holes:** Any assumption whose Evidence Ladder
  level is insufficient to rule out a high-blast-radius failure (e.g.,
  third-party throughput limits, query latency on real data shapes, auth/SSO
  edge cases) becomes a **1–2 day timeboxed spike** before Slice 1.
- **10x Evolution Triggers:** Every deferred optimization must carry an explicit
  metric threshold (e.g., *"Extract worker service when background queue lag >
  60s sustained or worker CPU starves API p95"*).
- **Vertical Slices Handoff:** Each slice must be:
  - Thin and **end-to-end testable** (walking skeleton first, then core
    invariants, then secondary journeys & hardening).
  - Anchored to explicit **module seams** (high-leverage interfaces to test
    through, minimizing brittle mocks) with a **concrete proof step** beyond
    "tests pass".
  - Scoped cleanly to feed into issue-level grilling or direct implementation.
