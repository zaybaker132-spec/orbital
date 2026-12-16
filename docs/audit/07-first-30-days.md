# 07 · The first 30 days

Starting point: 16 December 2026, commit `9c92257`.

The month has one goal: **make Orbital safe and honest, then measure it.** The new intelligence work starts only once the privacy and account fixes are merged and there is a baseline number to improve.

Task IDs refer to 06.

## Day 0 — owner actions (none of these need code)

1. **Rotate the leaked secrets:** the Anthropic keys, the Supabase secret and the database password pasted in chat. Do this first.
2. **Make sure your own admin account exists and is verified on the hosted server.** This closes most of the window in SEC-03 today, before any code changes.
3. **Decide the hosting plan:** move Render off the free plan (paid instance, at least 1 GB) and Supabase to a plan with backups or point-in-time recovery.
4. **Set up Resend** (verify the domain, add the key and sender) and **set `ANTHROPIC_API_KEY`** on Render.
5. **Change the website and app wording now.** In shared workspaces, conversations are not yet private from other members (REL-07). Until SEC-01 and SEC-02 ship, say so, or keep business workspaces invite-only with that disclosure.

## Week 1 — close the privacy and account holes (P0)

| Task | Why now | Parallel? |
|---|---|---|
| SEC-01 Conversation layer filter | One-line class of fix; High severity | Yes |
| SEC-02 Memory ownership + backfill | Biggest privacy defect | Starts with SEC-01, same engineer |
| SEC-03 Verified email for server admin | Small | Yes |
| SEC-04 / SEC-05 SCIM/SSO adoption and 2FA | Account takeover paths | Yes (auth area) |
| REL-04 Chat hooks crash | 30-minute fix | Yes |
| REL-07 Correct documentation and website claims | Honesty | Yes (non-engineer) |

Exit: the isolation matrix covers chat-derived data and passes, and all three account-takeover tests fail to break in.

## Week 2 — policy, correctness, runtime

| Task | Why now | Parallel? |
|---|---|---|
| SEC-06 AI context everywhere + metering | Admin controls and cost must be real before billing | Yes |
| REL-01 Atomic, idempotent approvals | Prevents duplicate external messages | Yes |
| REL-02 Job timeouts, cancellation, poison protection | Keeps the queue alive | After REL-01 (same files) |
| REL-05 Compiled server, timeouts, compression, caching | Speed and stability on the new instance | Yes |
| SEC-08 Database TLS verification | Quick once the CA is set | Yes |
| SEC-12 Dependency upgrades | Shipped advisory | Yes |

Exit: no `ai_usage` rows without a workspace, a concurrent-approval test sends exactly once, and a cold start takes under 5 s.

## Week 3 — backups, measurement baseline

| Task | Why now | Parallel? |
|---|---|---|
| REL-06 Backup + restore drill | Last P0 | Owner + engineer |
| INT-01 Evaluation harness + baseline | Everything in Phase 2 needs it | Yes: the largest task this month |
| COM-02 AI cost per active user report | Pricing can't be set without it | Yes |
| SEC-07 2FA per-account limit, gentler lockout | P1 security | Yes |
| UX-01 design only (onboarding flow and copy) | Ready for week 4 | Yes (design) |

Exit: one successful restore, and a committed baseline eval report with recall@10, label validity, citation support and supersession accuracy.

## Week 4 — first intelligence improvements

Start these only after the baseline exists.

| Task | Expected effect |
|---|---|
| INT-08 Per-task model routing | Lower cost with no quality loss (check against the baseline) |
| INT-02 Real multilingual embeddings + HNSW (start; re-index behind a setting) | The biggest single retrieval improvement |
| INT-04 Verified citations, part 1: label validation + passage deep links | The visible "receipts" feature begins |
| UX-02 Navigation simplification (behind a setting) | Lower cognitive load for new users |

## What can run in parallel

- **Auth track:** SEC-03, SEC-04, SEC-05, SEC-07.
- **Data/privacy track:** SEC-01, SEC-02, then INT-07.
- **Platform track:** REL-01, REL-02, REL-05, SEC-06, SEC-08.
- **Measurement track:** INT-01, COM-02.
- **Product/content track:** REL-07, UX-01 design.

The only hard ordering: SEC-02 before any memory or claims work (INT-05, INT-07), and INT-01 before INT-02, INT-03 and INT-04 are judged.

## Measure at the end of the month

| Measure | Target by day 30 |
|---|---|
| Open P0 findings (02 §5, 05 Phase 1) | 0 |
| Isolation matrix | Covers conversations, memories, gaps, activity, counts, export; 100% pass |
| `ai_usage` rows with NULL workspace (last 7 days) | 0 |
| Restore drill | 1 successful, documented |
| Status page | All components operational (app, database, AI, email) |
| Baseline eval | Published: recall@10, label validity, citation support, supersession accuracy, non-English recall |
| AI cost per active user | Measured (not estimated) |
| Cold start / p95 API latency | < 5 s / < 500 ms on the paid instance |
| Website and docs claims | All match the code |

## What NOT to do this month

- Don't start the change engine, agents or connectors.
- Don't turn on billing.
- Don't announce "AI that understands your knowledge".
- Don't release a new desktop version until signing is set up, unless a release is needed to ship a security fix.
