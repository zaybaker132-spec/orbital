# 05 · Master development roadmap

Audit date: 16 December 2026. Built on 01–04. Task-level detail (IDs such as `SEC-01`) is in 06.

Priorities:
- **P0**: must be fixed before safe production operation.
- **P1**: core differentiator or essential capability.
- **P2**: important expansion.
- **P3**: experimental.

Complexity:
- **S**: under 3 days.
- **M**: 1–2 weeks.
- **L**: 3–6 weeks.
- **XL**: more than 6 weeks.

These estimates assume one experienced engineer working with Claude Code.

The rule throughout: **a security or data-integrity problem outranks any new AI capability.**

---

## Phase 1 — Foundation and reliability (weeks 1–6)

Goal: Orbital is safe for an invite-only paid beta. Private data stays private, money and data aren't lost, and the service is up.

| # | Initiative | Problem | Status today | Solution | Benefit | Depends on | Size | Risks | Tests | Acceptance | P |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1.1 | Conversation privacy | Other members can read your chat titles and openings; your private-chat facts become shared memories | Broken (02 S1, S2) | Filter the chats layer and counts by `created_by`; set `memories.owner_user_id` from the conversation author; retrieval shows owned memories only to their owner unless shared; backfill ownership; let the user share a memory explicitly | The website's privacy promise becomes true | — | M | Backfill can't always tell the author for old memories (leave them as owned by the workspace owner and flag them for review) | Extend the isolation matrix: member B sees none of A's conversations, memories, counts or excerpts | A two-member test passes on all chat-derived endpoints, retrieval and export | P0 |
| 1.2 | Account takeover paths | Unverified emails can become admin or be adopted by SCIM/SSO; SSO skips 2FA | Broken (02 S3–S5) | Require a verified email for server-admin rights and before SCIM/SSO adoption (or reset the password on adoption); run SSO through `startSession`; require OIDC `email_verified`; restrict SSO sign-in to existing members or JIT-provisioned users | Closes three high-impact paths | — | M | Existing users must verify (send a one-time prompt) | Unit tests for each path; regression tests in `identity.test.ts` | All three attack paths fail in tests | P0 |
| 1.3 | AI policy everywhere | Scheduled maintenance ignores AI-off, caps and redaction; embeddings and transcription are unmetered; the company cap isn't aggregated | Partial (02 S6) | Run every timer through `runInContext(workspace)`; make `checkBudget` throw when the context is missing, instead of allowing; meter embeddings and transcription; sum usage over parent + departments | Admin controls mean what they say; predictable cost | — | S–M | A missing context starts throwing in other code paths (good: that finds them) | A test that every LLM call without context fails; a cap test across departments | 0 calls with `workspace_id IS NULL` in `ai_usage` after a week | P0 |
| 1.4 | Backups and restore | No tested restore | Not done | Supabase point-in-time recovery (PITR) or a nightly `pg_dump` to object storage; a quarterly restore drill to a scratch project; written RPO/RTO | Survive mistakes | Owner access to Supabase | S | Cost of a paid Supabase plan | The restore drill itself | One documented successful restore | P0 |
| 1.5 | Production essentials | Email not configured; AI key not set; free plan cold starts take 22 s | Not done | Resend domain + key; `ANTHROPIC_API_KEY`; a paid Render instance (≥ 1 GB); precompile the server (stop running `tsx` in production); `statement_timeout`; database TLS with the CA | A working, fast service | Owner | S | Monthly cost | Live checklist in `docs/PRODUCTION_READINESS.md` | `/api/public/status` all operational; p95 cold load < 3 s | P0 |
| 1.6 | Rotate leaked keys | Keys were pasted in chat | Not done | Rotate Anthropic, Supabase and DB secrets | Removes standing exposure | Owner | S | — | — | Old keys revoked | P0 |
| 1.7 | Approvals and jobs correctness | Double-send race; non-idempotent automation runs; poison jobs loop; no job timeout or cancel | Partial | Conditional `UPDATE … WHERE status='proposed' RETURNING`; idempotency keys on actions and webhook deliveries; per-job timeout via AbortSignal; count attempts on requeue; per-workspace concurrency | No duplicate messages; no stuck queue | — | M | Touches every job handler | Concurrency tests (two approvals), crash-requeue test | 0 duplicate sends under a concurrent-approval test | P0 |
| 1.8 | Brute-force and lockout | 2FA guessable across IPs; lockout DoS | Weak | Per-account 2FA attempt counter; single-use pending tickets; progressive delay instead of a hard lockout; scrypt N=2^17 on next login | Stronger accounts | — | S | — | Unit tests | 2FA locked after N tries per account | P1 |
| 1.9 | Fix the React hooks crash | `Chat.tsx:144` returns before hooks | Bug | Move the early return below the hooks | No crash on a missing chat | — | S | — | A component test for a missing conversation | Visiting `/c/<bad id>` shows Not found | P0 (S) |
| 1.10 | Dependency hygiene | `react-router` advisory ships to users; Electron updater `semver` | Open | Upgrade `react-router-dom` to a fixed 6.x; patch `electron-updater`; update `vite` | — | — | S | Regressions in routing | Full test + browser smoke | `npm audit --omit=dev` clean; react-router fixed | P1 |
| 1.11 | Sign desktop builds | Unsigned updates | Not done | Apple Developer ID + notarization; Windows certificate | Update integrity; fewer OS warnings | Owner purchases certificates | S–M | Cost (Apple ≈ $99/yr; Windows certificate cost varies) | Install on a clean Mac and Windows | Signed installers on the next release | P1 |
| 1.12 | Truth in documentation and marketing | Internal docs are stale; the site says conversations stay private | Open | Correct `PRODUCTION_READINESS.md`, the task list, and website privacy wording until 1.1 ships | Trust | 1.1 | S | — | — | No claim contradicts the code | P0 |
| 1.13 | Release hygiene | `package.json` 0.4.4 but no release; tags missing | Open | Tag and publish releases from CI; changelog from tags | Predictable updates | — | S | — | — | Every shipped version has a tag and release | P2 |

**Milestone M1 (end of week 6): "Safe private beta"**
- 1.1–1.7 and 1.9 done.
- The isolation matrix includes chat-derived data.
- A restore has been tested.
- The status page is all green.

---

## Phase 2 — Intelligence engine (weeks 4–16, overlapping)

Goal: answers are measurably better and every claim is traceable. The defining capability (04 Concept A) gets its foundation.

| # | Initiative | Problem | Status | Solution | Size | Acceptance | P |
|---|---|---|---|---|---|---|---|
| 2.1 | Evaluation harness | No way to measure quality | None | A synthetic seeded workspace (≈ 300 documents in 3 languages, known plans that supersede each other, contradictions, entities); a golden set of 150 questions with expected sources; metrics below; runs in CI against a recorded or live model on demand (opt-in, budgeted) | M | Baseline report committed; CI fails if citation validity < threshold | P1 (first) |
| 2.2 | Real embeddings | Lexical, negation-blind, Latin-only vectors | Default | A multilingual embedding model: local ONNX via the existing `@huggingface/transformers` on desktop and server, or a remote provider for hosted; keep `not`/`no`; dimension per model; **HNSW indexes**; a background re-index job with a progress bar; meter remote usage | M | recall@10 on the eval set improves over baseline; non-Latin queries return results | P1 |
| 2.3 | Hybrid retrieval v2 | No fusion, rerank, dedupe, budget or dates | Partial | Full-text + vector + entity candidates → reciprocal-rank fusion → per-document dedupe → rerank top 50 → token-budgeted context with dates and status | M | Context ≤ budget; answer quality up on the eval set | P1 |
| 2.4 | Verified citations ("receipts") | Chat citations unchecked; clicking opens the top of the document | None | Server-side label validation + support check; store per-citation status; deep links to the exact chunk span; UI marks unsupported citations | M | ≥ 95% of citations "supported" on the eval set; every citation opens its passage | P1 |
| 2.5 | Claims and entities | No entity resolution; no unit of truth | None | `claims`, `entities`, `entity_aliases` tables; extraction emits claims with spans; three-step entity resolution; reversible merges | L | "Everything about Acme" returns one entity with all sources; duplicate concept nodes fall by > 80% on the eval set | P1 |
| 2.6 | Change engine | Old and new facts blended; four separate contradiction systems | Partial | One pipeline: same / refines / supersedes / contradicts / compatible; propagation to dependent decisions and projects; `change_events`; retire `growth.ts` maintenance and the `discoveries` table | L | The Jan/Feb/Mar test (03 §1.8) passes end to end | P1 |
| 2.7 | "What changed" feed | Users can't see change | None | A weekly digest + timeline per entity/project, each item with receipts | M | Users can answer "what changed since X" in one click | P1 |
| 2.8 | Memory model clean-up | Topic categories only; research summaries become user memories; the importer writes an invalid category | Partial | Kinds: fact / plan / assumption / opinion / preference / decision; stop writing research summaries as user memories; validate categories | S–M | No model-written text in user memories without evidence | P1 |
| 2.9 | Per-task model routing | Every call uses the top model | None | Route classification, titles, extraction and relation labels to a small model; keep synthesis and answers on the main model; config per task | S | AI cost per active user falls with no eval regression | P1 |
| 2.10 | Restricted collections / item ACLs | Every member sees everything | None | `visibility` + `collection_members`; enforced in SQL for search, retrieval, v1 API and export | L | Isolation matrix extended to collections | P1 (business) |
| 2.11 | Search performance | Unindexed full-text and `ILIKE` | Partial | Stored `tsv` + GIN on the 5 missing tables; `pg_trgm` on titles; drop the per-row `ts_headline` on big bodies | S–M | p95 search < 300 ms at 100k items (synthetic load) | P2 |
| 2.12 | Maintenance at scale | O(n²) self-joins | Partial | kNN with `LATERAL … ORDER BY <=> LIMIT k` over items changed since the last scan, through the job queue | M | A scan of a 50k-item workspace finishes in < 2 min | P1 (after 2.2) |

**Milestone M2 (week 12): "Receipts"**
- 2.1–2.4 and 2.9 shipped.
- The public eval report shows citation support and retrieval recall.

**Milestone M3 (week 16): "Knowledge that knows what changed" (beta)**
- 2.5–2.7 shipped to opted-in users.

---

## Phase 3 — Autonomous intelligence (weeks 14–26)

Goal: agents that are **reliable and bounded** first, and capable second. They are built on claims and change events.

| # | Initiative | Status | Solution | Size | Acceptance | P |
|---|---|---|---|---|---|---|
| 3.1 | Agent runtime | One structured call; no tools; no run history | Tool-use support in `LLMProvider` (Anthropic tool runner); `agent_runs` / `agent_steps` tables (prompt hash, tool calls, tokens, cost, status); step, token and dollar limits per run; cancellation; idempotent tools | L | Every run is replayable from its log; limits are enforced in tests | P1 |
| 3.2 | Action registry and permissions | Hard-coded 4 actions | A registry with risk level (read / internal-write / external); role-based approval; standing authority re-checked at run time (member still admin?) and expiring | M | An ex-admin's automations stop; external actions always need approval unless a policy says otherwise | P1 |
| 3.3 | Monitors on change events | Monitors re-run research | Monitors subscribe to entities/topics → new claims → change engine → report with receipts | M | A monitor report lists only changes, each with a source | P2 |
| 3.4 | Specialised agents | Partial pieces | Research (exists, move onto the runtime), Knowledge (curation suggestions from the change engine), Analyst (structured data later), Operations (move onto the runtime); Strategy later | L | Each agent has eval tasks and a completion-rate metric | P2 |
| 3.5 | Event bus for multiple instances | In-memory SSE | Postgres `LISTEN/NOTIFY` fan-out; doc locks via row locks; rate limits in Postgres | M | Two web instances + one worker pass an end-to-end test | P2 (needed before scaling) |

Avoid:
- multi-agent "swarms";
- agents that write to external systems without approval;
- agents that act on suggested (unconfirmed) knowledge.

**Milestone M4 (week 26):**
- The agent runtime is live with run logs and limits.
- Operations and Research run on it.
- Monitors are change-driven.

---

## Phase 4 — Connectivity and integrations (weeks 20–32)

| # | Initiative | Status | Solution | Size | P |
|---|---|---|---|---|---|
| 4.1 | Read connectors: Google Drive, Microsoft 365 (OneDrive/SharePoint), Slack | Outbound webhooks only | OAuth apps (owner registers them); incremental sync into documents → claims; permission mapping (start with "visible to the connecting user only") | XL | P2 |
| 4.2 | Desktop import of exports | Web only | Reuse the importer in desktop | S | P1 (it's a stated gap) |
| 4.3 | Email-in / share sheet capture | None | A per-user inbound address or mobile share target into Library | M | P2 |
| 4.4 | Mobile-responsive web app | Desktop-only shell | Responsive shell, read and capture first | L | P2 |
| 4.5 | MCP server | None | Expose search and claims as an MCP server so Orbital works inside other assistants | M | P3 |

Avoid: dozens of shallow connectors. Three deep ones with permission mapping are worth more.

---

## Phase 5 — Commercialization and enterprise readiness (weeks 8–40, staged)

| # | Initiative | Status | Solution | Size | P |
|---|---|---|---|---|---|
| 5.1 | Hosted billing | Desktop Pro license exists (Stripe + Cloudflare Worker), switched off; **no hosted billing** | Stripe subscriptions for hosted Personal and Team; seats; usage allowances; dunning; invoices | L | P1 (before charging) |
| 5.2 | Usage economics | One global top model; 2M-token cap per workspace | Per-task routing (2.9); prompt caching on context; per-plan AI allowances; usage dashboard per member | M | P1 |
| 5.3 | Onboarding | None | First-run flow: new-user greeting, import 3 things, ask a cited question; hosted AI works by default | M | P1 |
| 5.4 | Simplified navigation | 14 sidebar items | 6 grouped destinations; personal workspaces hide business features | M | P1 |
| 5.5 | Support and status | Status page exists | Help centre, in-app feedback, incident process | S | P2 |
| 5.6 | Security programme | Features exist; no audits | Pen test → SOC 2 readiness → Type I (see 02 §5.4) | XL | P2 |
| 5.7 | Data region choice | None | EU database option (separate Supabase project per region) | L | P3 until demand |

### Monetization

Facts used:
- Claude Opus 5.5 costs $4 / $20 per million input/output tokens; Haiku 5.5 costs $0.10 / $0.50 (current Anthropic list prices).
- The hosted cap is 2,000,000 tokens per workspace per month (`render.yaml`).
- Desktop users bring their own key.

**Economic assumptions** (to be replaced by real data from `ai_usage`):
- An active hosted user uses about 1M tokens a month, split 80% input and 20% output.
- On Opus only, that costs about **$7.20 per user per month**: 0.8M × $4 + 0.2M × $20.
- At the full 2M cap, it costs about **$14.40**.
- With classification and extraction routed to Haiku (assume 40% of tokens), and prompt caching on retrieved context, that could fall to roughly **$4–5**.
- This must be measured, not assumed.

Recommended model:

| Plan | Who | Price basis | Notes |
|---|---|---|---|
| Desktop Free | Individuals, privacy-first | $0; bring your own AI key | Keep it excellent: it is the acquisition channel |
| Desktop Pro | Power users | Subscription (the existing $10/mo, $96/yr design is plausible) | Value: change engine, research, automations; AI is still their own key |
| Hosted Personal | People who don't want keys | Subscription that **includes** an AI allowance, plus a usage top-up | Price must exceed measured AI cost ×3 for gross margin; at $7/user cost, $10 is too low |
| Team | Small businesses | Per seat + pooled AI allowance per workspace | Hybrid: seats for access, pooled usage for AI |
| Enterprise | Companies | Annual contract; SSO/SCIM, ACLs, audit, retention, region | Only after 2.10, 5.6 |

**Blockers before taking money:**
1. 1.1–1.7 (privacy, takeover, policy, backups, production essentials, job correctness).
2. Hosted billing (5.1) with cancellation and export.
3. Terms and privacy policy finished by legal review.
4. Measured AI cost per active user.
5. A support channel.
6. Signed desktop builds, if Desktop Pro is sold.

---

## What to build, improve, consolidate, remove, and not build

- **Build:** eval harness; real embeddings; verified citations; claims and entities; change engine; agent runtime; hosted billing; onboarding; ACLs.
- **Improve:** retrieval, search indexes, jobs, approvals, AI policy enforcement, i18n leaks, accessibility (focus ring, contrast), loading and error states.
- **Consolidate:**
  - maintenance (`growth.ts` + `maintenance.ts`);
  - contradiction mechanisms (4 into 1);
  - Knowledge, Connections, Core and Maintenance into one Library with a health inbox;
  - Research, Hypotheses, Theses and the Contradiction lab into one "Investigate" area;
  - notes and Papers into one document model;
  - folders, collections and tags into one way to organise.
- **Remove or hide by default:**
  - the `discoveries` table;
  - the clock/weather and Core-state chrome;
  - the Opportunity and Learning chat modes, which become prompt starters;
  - Dashboard templates beyond one;
  - Meetings (WebRTC rooms) for personal users.
- **Explicitly do NOT build (now):**
  - a separate graph database;
  - microservices;
  - autonomous external actions without approval;
  - more chat modes;
  - more dashboard widgets;
  - native mobile apps before the responsive web app;
  - a model-agnostic plugin marketplace;
  - SOC 2 work before the P0 fixes;
  - "AI that learns" marketing beyond what the eval set measures.

## Milestone sequence

| Week | Milestone | Exit criteria |
|---|---|---|
| 6 | M1 Safe private beta | Phase 1 P0s closed; restore tested |
| 10 | M1.5 Paid beta ready | Hosted billing, onboarding, simplified navigation, measured AI cost |
| 12 | M2 Receipts | Eval harness public numbers; verified citations; real embeddings |
| 16 | M3 What changed (beta) | Claims, entities, change engine on opt-in workspaces |
| 26 | M4 Bounded agents | Agent runtime, registry, change-driven monitors |
| 32 | M5 Connected | Drive / M365 / Slack read connectors with permission mapping |
| 40 | M6 Enterprise-ready | ACLs, pen test passed, SOC 2 readiness underway |

The released desktop app is the constraint on every schema change. Migrations must stay additive and must run on PGlite on users' machines. Each phase ships behind settings flags and goes to desktop through the normal release workflow after the hosted beta.

---

## Engineering quality standards

| Metric | Target | How it is measured |
|---|---|---|
| Citation validity (label exists) | 100% | Server check on every answer; nightly eval |
| Citation support | ≥ 95% supported on the eval set | Entailment check of claim vs cited span (LLM judge at low effort plus a human-labelled subset of 100 for calibration) |
| Retrieval recall@10 | ≥ 0.85 on the golden set | The expected source ids for each question |
| Retrieval precision@5 | ≥ 0.6 | Same |
| Supersession accuracy | ≥ 90% on the 40 seeded change cases | The eval set |
| Hallucinated-user-fact rate | ≤ 1% | Answers asserting user facts not in context (judge) |
| Search latency | p95 < 300 ms at 100k items per workspace | Synthetic load test (`server/test/bench.ts` extended) |
| Chat time to first token | p95 < 2.5 s (hosted, warm) | Server timing logs |
| API error rate | < 0.5% 5xx per day | `error_log` and status page |
| Workspace isolation | 0 failures | Isolation matrix covering every resource and every chat-derived artefact, run in CI |
| Agent task completion | ≥ 80% on 30 scripted tasks, with 0 unauthorised actions | Agent eval suite on the seeded workspace |
| Agent recovery | 100% of injected failures end in a clean failed or retried state | Fault-injection tests |
| Backup restore | 1 successful drill per quarter; RTO < 4 h | Drill log |
| Critical workflow coverage | Every P0 path has an end-to-end test | A test map in `docs/TEST_RESULTS.md` |
| AI cost per active user | Tracked monthly; below 30% of plan price | `ai_usage` joined to active users |

### The evaluation framework (no real user data)

1. Generate the seeded workspace deterministically from a script (`scripts/eval/seed.ts`): documents, chats, memories, plans with versions, contradictions, multilingual notes and entities with aliases.
2. Store the golden questions with expected source ids, expected answer facts and expected status (current / superseded).
3. The runner calls the real retrieval and chat engines against a chosen model, behind a budget flag, plus a recorded-response mode for CI.
4. Judges: deterministic checks first (label validity, source ids, numbers), then an LLM judge for support and answer correctness, calibrated against a small human-labelled set.
5. Report: a JSON plus Markdown summary committed per run, and a trend chart. Releases are blocked on regressions.

Today's tests are plumbing tests. They prove routes, permissions and parsing work, but say nothing about answer quality, because the AI mock returns canned replies chosen by schema property names (`server/test/mockAI/index.ts`).

## The three most dangerous assumptions

1. **"The knowledge graph understands my knowledge."** It doesn't yet. Connections are lexical overlap with LLM labels, and nothing tracks time or entities (03).
2. **"Conversations are private in a shared workspace."** They aren't (02 S1, S2).
3. **"Breadth wins."** About 30 screens and 14 sidebar items compete with products that have far more distribution. Depth in one capability is the only credible path (04).

## The five decisions with the greatest long-term impact

1. **Claims as the unit of truth** (with dates, spans, owners). Everything else (change engine, receipts, agents, ACLs) hangs on it.
2. **Which embedding model, local and hosted.** It sets retrieval quality, the desktop footprint and multilingual support.
3. **Pricing that includes AI cost**, with per-task model routing. It decides whether hosted is a business.
4. **Agents only act on confirmed knowledge and through a permissioned registry.** It decides whether teams can trust automation.
5. **Cut the surface area** to the three core experiences (01). It decides whether a small team can make anything excellent.
