# 06 · Implementation backlog

Audit date: 16 December 2026, against commit `9c92257`. Each task stands alone, so a new Claude Code session can pick it up.

**Conventions for every task:**
- Migrations are additive and must run on PGlite (desktop) and Postgres.
- Every UI string goes through `tx`/`t`/`tn`; add translations via `scripts/i18n/*`.
- Run `npm test` and `npm run typecheck`.
- Never use real user data in tests.

Priorities:
- **P0:** before safe production.
- **P1:** core.
- **P2:** expansion.
- **P3:** experimental.

---

## Security and privacy (Phase 1)

### SEC-01 · Hide other members' conversations in the Layers view — P0
- **Subsystem:** `server/routes/core.ts` (`LAYER_SQL.chats` ~line 383; counts ~351, 361), `server/routes/enterprise.ts:335`
- **Description:**
  - Add `AND c.created_by = $2` (the current user) to the chats layer query and to every conversation count shown to members.
  - Admin overviews may show totals, but never titles or content.
- **Depends on:** —
- **Acceptance:** As member B, `GET /api/graph/layers/chats/items` returns only B's conversations. The counts shown to B include only B's.
- **Tests:** Add the case to the isolation matrix in `server/test/` (two users, one business workspace). Assert that A's titles and first message never appear in any response to B.

### SEC-02 · Make memories from private chats private — P0
- **Subsystem:** `server/engines/memory.ts` (`createMemory` 33-55, `extractMemories` 150-197, `listMemories` ~100-120), `server/engines/retrieval.ts:28-43`, `server/engines/chat.ts:97,172,176`, `server/lib/housekeeping.ts:61-74`
- **Description:**
  - New migration: `memories.owner_user_id uuid NULL REFERENCES users ON DELETE CASCADE` and `memories.shared boolean DEFAULT false`.
  - Set `owner_user_id` from the conversation's `created_by` when extracting. Explicit "remember" and manual memories are owned by the actor.
  - Retrieval, `/api/memories`, search and the memories layer show a memory only if `shared OR owner_user_id = me OR owner_user_id IS NULL`.
  - Dedup only within the same owner.
  - Add a "Share with workspace" action (PATCH `shared`).
  - Retention or deletion of a conversation deletes its unshared memories, gaps and activity entries.
  - Backfill: set the owner from `source_type='conversation'` → `conversations.created_by`.
- **Depends on:** —
- **Acceptance:** Two-member test: B's chat context, `/api/memories`, search and the export never contain A's unshared memories. Deleting A's conversation removes its unshared memories.
- **Tests:** Isolation matrix plus a retention test.

### SEC-03 · Require a verified email for server-admin rights — P0
- **Subsystem:** `server/routes/waitlist.ts:175-178` (`isServerAdmin`, `requireServerAdmin`), `server/routes/ops.ts`
- **Description:** Server admin is true only if the email is in `ORBITAL_ADMIN_EMAILS` **and** `email_verified_at IS NOT NULL`. On the desktop, keep today's behaviour (the address is auto-verified).
- **Acceptance:** A freshly signed-up, unverified admin email gets 403 on `/admin/*` and the ops routes.
- **Tests:** Unit test in `server/test/production.test.ts` or a new `admin.test.ts`.

### SEC-04 · Stop SCIM/SSO adopting accounts created by someone else — P0
- **Subsystem:** `server/routes/scim.ts:155-168`, `server/auth/sso.ts:196-214`
- **Description:** When SCIM or SSO finds an existing user whose email was **not verified**:
  - invalidate their password (`password_hash='!sso'` or require a reset);
  - revoke all their sessions;
  - record an `auth_event`.

  Verified existing users can still be linked.
- **Acceptance:** An attacker-created unverified account loses password access the moment the company provisions it.
- **Tests:** SCIM and SSO test cases in `identity.test.ts`.

### SEC-05 · SSO must respect the user's 2FA and the workspace boundary — P0
- **Subsystem:** `server/auth/sso.ts:120-123, 196-214`
- **Description:**
  - Use `startSession` (the 2FA-aware path) instead of `createSession`.
  - Require `email_verified === true` in OIDC claims.
  - Allow SSO sign-in only for existing members of that workspace, or for new users when just-in-time provisioning is enabled. Never for existing Orbital users who aren't members.
- **Acceptance:** A user with TOTP enabled who signs in via SSO gets the 2FA step. A non-member's personal account can't be entered through another company's IdP.
- **Tests:** Mock IdP tests.

### SEC-06 · Every AI call must have a workspace context — P0
- **Subsystem:** `server/lib/usage.ts:97-108` (`checkBudget`), `server/engines/maintenance.ts:380-397`, `server/engines/schoolCalendar.ts`, `server/engines/freshness.ts`, all `setInterval` schedulers
- **Description:**
  - Wrap each per-workspace unit of scheduled work in `runInContext({ workspaceId, feature: 'timer:<name>' })`.
  - Change `checkBudget` to **throw** when there is no workspace in context, unless the call is explicitly marked `system`.
  - Meter remote embeddings (`server/ai/embeddings.ts:59`) and transcription (`server/lib/transcribe.ts:19`) with `recordUsage`.
  - Sum usage across the parent company and its departments for the parent cap.
- **Acceptance:** After running all schedulers in a test, there are zero `ai_usage` rows with a NULL workspace. With AI turned off for a workspace, no scheduled LLM call is made for it.
- **Tests:** New `policy.test.ts`.

### SEC-07 · Per-account 2FA limit and gentler lockout — P1
- **Subsystem:** `server/routes/identity.ts:17-36,277-295`, `server/lib/authEvents.ts:129-136`
- **Description:**
  - Count `2fa_failed` events per user: 5 failures in 15 minutes invalidates the pending ticket and requires the password again.
  - Make pending tickets single-use.
  - Replace the hard account lockout with per-IP plus per-account exponential delay.
- **Acceptance:** A 6th wrong 2FA code fails regardless of IP. A stranger can't lock a user out for more than a short delay.

### SEC-08 · Verify database TLS — P1
- **Subsystem:** `server/db/client.ts:52-62`, `docs/ENVIRONMENT_SETUP.md`
- **Description:** In production, refuse to start with `rejectUnauthorized:false` unless `DATABASE_SSL=no-verify` is set explicitly. Document how to set `DATABASE_SSL_CA` with Supabase's CA.
- **Acceptance:** Production connects with certificate verification.

### SEC-09 · Close the SSRF gaps — P1
- **Subsystem:** `server/engines/automation.ts:71-113`, `server/engines/clipper.ts:20-38`, `server/auth/sso.ts:46-58`
- **Description:**
  - One shared `safeFetch` that resolves DNS once and connects to that IP (a custom `lookup`).
  - Block all special-use ranges (including 198.18/15, 192.0.0/24, 64:ff9b::/96, 100.64/10).
  - Use it for webhooks, the clipper and OIDC discovery/JWKS/token.
  - Don't echo remote error bodies.
- **Acceptance:** Unit tests for each blocked range and for a DNS answer that changes between lookups.

### SEC-10 · Electron origin and IPC hardening — P2
- **Subsystem:** `desktop/main.cjs:184-314,350,480`, `server/index.ts`
- **Description:**
  - Compare origins with `new URL(u).origin === expectedOrigin`.
  - Check `event.senderFrame.url` on every IPC handler.
  - Add a Host-header allowlist (`127.0.0.1:<port>`, `localhost:<port>`) to the local server when `config.desktop`.
- **Acceptance:** Navigation to `http://127.0.0.1:<port>0` or a URL with userinfo is denied. Requests with a foreign Host header get 421.

### SEC-11 · Small hardening batch — P2
- **Subsystem:** `server/auth/auth.ts:10` (scrypt N→2^17, rehash on login); `server/lib/crypto.ts` (key id + rotation path); `server/engines/automation.ts:105-108` (timestamped HMAC `t=…,v1=…`); `server/routes/core.ts:310-320` (pending-memory approval admin-only, as documented); `server/engines/files.ts:63-66` (zip uncompressed-size cap); `server/routes/v1.ts` (token expiry option, respect `require2fa` by requiring an admin to create tokens); `server/routes/core.ts:44,156` (uniform responses).
- **Acceptance:** A test for each.

### SEC-12 · Dependency upgrades — P1
- **Description:**
  - Upgrade `react-router-dom` to a patched 6.x.
  - Upgrade `electron-updater` (the `semver` advisory) and `vite`.
  - Run a browser smoke test of routing.
- **Acceptance:** `npm audit --omit=dev` shows 0 issues. `npm audit` shows no critical or high issues in shipped code.

---

## Reliability (Phase 1)

### REL-01 · Atomic, idempotent approvals — P0
- **Subsystem:** `server/engines/automation.ts:128-160`, `server/routes/business.ts:264-279`
- **Description:**
  - Claim the action with `UPDATE actions SET status='executing' WHERE id=$1 AND workspace_id=$2 AND status IN ('proposed','approved') RETURNING *`. Only the caller that gets a row executes.
  - Send `Idempotency-Key: <action id>` on webhooks.
  - A recovery sweep marks actions stuck in `executing` for over 10 minutes as `failed` (no automatic resend).
- **Acceptance:** Two concurrent approve calls produce exactly one webhook delivery.
- **Tests:** A concurrency test with a mock webhook server counting calls.

### REL-02 · Job timeouts, cancellation, poison protection, fairness — P0
- **Subsystem:** `server/lib/jobs.ts`
- **Description:**
  - Add a per-type `timeoutMs`; pass an `AbortSignal` to handlers and thread it to `llm` calls.
  - Add `cancel(jobId)` and an admin route.
  - `requeueStale` increments attempts and fails after max attempts.
  - Fix the dead backoff branch (line 140).
  - Per-workspace concurrency of 1–2 within the global limit.
  - Unique index for `enqueueOnce` keys.
- **Acceptance:** A handler that never resolves is failed at its timeout. A job that crashes the process 3 times is marked failed. One workspace can't occupy all slots.

### REL-03 · Make automation runs idempotent — P1
- **Subsystem:** `server/engines/automation.ts:294-305`
- **Description:** Give each run a `run_id` (stored in an `automation_runs` table). Outputs (documents, actions) carry `run_id` with a unique constraint, so a requeued run doesn't duplicate them. Store the prompt hash, tokens and status per run.
- **Acceptance:** Killing the process mid-run and restarting creates no duplicate briefing or action.

### REL-04 · Fix the React hooks crash in Chat — P0
- **Subsystem:** `src/pages/Chat.tsx:144-155`
- **Description:** Move `if (missing) return <NotFoundPage …/>` below the `useLocation`/`useRef`/`useEffect` block.
- **Acceptance:** Navigating from a valid chat to `/c/00000000-0000-0000-0000-000000000000` shows Not found with no console error.

### REL-05 · Production runtime — P0
- **Subsystem:** `package.json` (`start`), `scripts/build-server.mjs`, `render.yaml`, `server/db/client.ts:106-108`, `server/index.ts:176`
- **Description:**
  - Build the server to JS for production (reuse the desktop build script) and start with `node`.
  - Add `statement_timeout` (e.g. 15 s for web, longer for jobs) and pool timeouts.
  - Add `compression`.
  - Serve `/assets/*` with `immutable, max-age=31536000` and `index.html` with `no-cache`.
  - Document the move to a paid plan in `render.yaml` (owner decision).
- **Acceptance:** Cold start < 5 s on a paid instance. Assets are cached immutably.

### REL-06 · Backups and restore drill — P0 (owner + engineer)
- **Subsystem:** `docs/DATABASE_DOCUMENTATION.md`, new `scripts/backup/`
- **Description:**
  - Enable Supabase PITR, or schedule a `pg_dump` (GitHub Action with a secret) to object storage.
  - Write a restore runbook and perform one drill into a scratch project.
- **Acceptance:** A dated drill log in `docs/`.

### REL-07 · Correct stale documentation — P0
- **Subsystem:** `docs/PRODUCTION_READINESS.md`, `docs/ENVIRONMENT_SETUP.md:47`, `site/index.html` (privacy wording in the data table and business section), `site/business.html`
- **Description:**
  - Update MFA status, the Electron version and the dependency status.
  - Remove "safe everywhere" for `ORBITAL_RUN_JOBS`.
  - Until SEC-01/02 ship, change "each person's conversations stay private" to accurate wording.
  - Remove any mention of restricted collections.
- **Acceptance:** No document claims something the code doesn't do.

---

## Intelligence (Phase 2)

### INT-01 · Evaluation harness — P1 (do first in Phase 2)
- **Subsystem:** new `scripts/eval/` (seed, questions, runner, judge), `server/test/`
- **Description:** Build the harness described in 05 "The evaluation framework":
  - a deterministic seed;
  - 150 golden questions, including 40 change/supersession cases and 20 non-English cases;
  - deterministic metrics (label validity, recall@k, precision@k), plus an LLM judge for support behind `EVAL_BUDGET_USD`;
  - a recorded-response mode for CI.
- **Acceptance:** `npm run eval` produces `docs/eval/<date>.md` with baseline numbers. CI runs the recorded mode.

### INT-02 · Multilingual semantic embeddings with HNSW — P1
- **Subsystem:** `server/ai/embeddings.ts`, `server/config.ts:87-92,146`, migrations, a new `reindex` job
- **Description:**
  - Add a provider `local-onnx` using `@huggingface/transformers` (already a dependency) with a small multilingual sentence-embedding model, run in a worker thread.
  - Hosted may use a remote provider.
  - Store the dimension per model.
  - Add `CREATE INDEX … USING hnsw (embedding vector_cosine_ops)` on all three vector columns. Check that PGlite's pgvector supports HNSW and fall back to exact search if not.
  - Remove `not`/`no` from the lexical STOP list.
  - Re-index as a background job with progress. Keep the lexical model as the offline fallback.
  - Meter remote calls.
- **Acceptance:** recall@10 improves on the INT-01 baseline. Queries in Cyrillic, Greek and Japanese return their documents. A desktop memory increase under 300 MB is measured and documented.

### INT-03 · Retrieval v2: fusion, dedupe, rerank, budget, dates — P1
- **Subsystem:** `server/engines/retrieval.ts`, `server/engines/chat.ts:127-141`
- **Description:**
  - Candidates come from three sources:
    - full-text (a GIN index on chunks: add a `tsv` column to `document_chunks`);
    - vector (HNSW);
    - memories/nodes.
  - Merge them with reciprocal-rank fusion, keeping at most 2 chunks per document.
  - Optionally rerank the top 50 with a low-effort small-model call.
  - Token-count and fill a per-mode budget.
  - Include `updated_at`/`asserted_at` and status in `formatContext`.
  - Summarise attachments over the budget instead of truncating.
- **Acceptance:** Eval answer quality ≥ baseline with lower context tokens. No answer context exceeds its budget.

### INT-04 · Verified citations with passage links — P1
- **Subsystem:** `server/engines/chat.ts` (after the stream), `server/engines/retrieval.ts` (`contextSummary`), `src/components/Markdown.tsx:13`, `src/components/RightPanel.tsx`, `src/pages/Knowledge.tsx`
- **Description:**
  - After the answer, validate labels and drop unknown ones.
  - For each cited sentence, check support: numbers and key terms against the span, then a low-effort LLM judge in deep mode or on a sample.
  - Store `{label, status, span}` in message metadata.
  - The UI shows supported, weak and unsupported states.
  - Clicking a citation opens the document scrolled to the chunk with a highlight (add `?chunk=<id>` handling in Knowledge).
  - Pass `sources` to deep-research results rendered in chat (`Chat.tsx:352`).
- **Acceptance:** On the eval set, 100% label validity and ≥ 95% supported. A click lands on the highlighted passage.

### INT-05 · Claims, entities and entity resolution — P1
- **Subsystem:** new migration (`claims`, `entities`, `entity_aliases`, `claim_entities`), `server/engines/extraction.ts`, new `server/engines/entities.ts`, `server/engines/graph.ts:29-65`
- **Description:**
  - Extraction emits claims (text, quote, span, `asserted_at` from the document date or message time, kind) and entity mentions.
  - Resolve entities in three steps: alias match, then vector + type, then an LLM for ambiguous cases only.
  - Merges are reversible.
  - Graph concept nodes point to entities, so they are no longer duplicated per document.
- **Acceptance:** Eval: the duplicate concept count falls by > 80%. "Everything about <entity>" returns one entity with all sources.

### INT-06 · Change engine and "What changed" — P1
- **Subsystem:** new `server/engines/changes.ts`, a `change_events` table, `server/engines/maintenance.ts` (retire the memory-pair conflict code once migrated), `server/engines/growth.ts` (remove maintenance), the `discoveries` table (drop in a later major version), new UI in Library
- **Description:**
  - On new claims, compare them with the current claims for the same subject and attribute.
  - Classify as same, refines, supersedes, contradicts or compatible.
  - Apply status changes.
  - Propagate to decisions and assumptions linked by edges, and flag their projects.
  - Write `change_events`.
  - Build a weekly digest and a per-entity timeline.
- **Acceptance:** The Jan/Feb/Mar scenario in `docs/audit/03` passes as an automated eval case.

### INT-07 · Memory kinds and provenance clean-up — P1
- **Subsystem:** `server/engines/memory.ts`, `server/engines/research.ts:452-456`, `server/engines/importer.ts:85`
- **Description:**
  - Add a `kind` column (fact, plan, assumption, opinion, preference, decision).
  - Stop creating user memories from research summaries.
  - Validate the category on import.
  - Fix dedup to compare within owner and kind, and never across a negation difference.
- **Acceptance:** Tests for a negated update ("no longer …") producing a supersede suggestion rather than reinforcement.

### INT-08 · Per-task model routing — P1
- **Subsystem:** `server/ai/provider.ts:51-58`, `server/config.ts`
- **Description:** Add `getLLM({ task })` with a config map. Classification, titles, relation labels, extraction and reranking use a small model (e.g. `claude-haiku-5-5`); answers, synthesis and the operator use the main model. Record the model per call in `ai_usage` (this already happens).
- **Acceptance:** Measured tokens on the main model fall by ≥ 30% on the eval workload with no metric regression.

### INT-09 · Item-level access (restricted collections) — P1 for business
- **Subsystem:** migrations (`collections.visibility`, `collection_members`), `server/engines/retrieval.ts`, `server/engines/search.ts`, `server/routes/v1.ts:211-228`, `server/routes/account.ts` (export), `server/routes/workspace.ts:45-78`
- **Description:** A document in a restricted collection is visible only to collection members and admins. Enforce this in SQL in every read path, including retrieval, search, v1 and export.
- **Acceptance:** The isolation matrix is extended to restricted collections across all read paths.

### INT-10 · Search and maintenance performance — P2
- **Subsystem:** `server/engines/search.ts:55-158`, `server/engines/maintenance.ts:90-128,194-198`, `server/engines/growth.ts:81-84`, `server/engines/graph.ts:174-185`
- **Description:**
  - Add stored `tsv` columns with GIN indexes on projects, tasks, opportunities, hypotheses and research_sessions.
  - Add `pg_trgm` on titles, or drop the ILIKE fallback.
  - Rewrite the self-joins as per-item kNN over changed items.
  - Run scans as jobs.
  - Cap graph edges to those touching the returned nodes.
  - Add a `(workspace_id, created_at)` index on knowledge_nodes.
- **Acceptance:** A synthetic 100k-item workspace gives search p95 < 300 ms and a maintenance scan < 2 min.

---

## Agents (Phase 3)

### AGT-01 · Agent runtime with tool use and run logs — P1
- **Subsystem:** `server/ai/provider.ts` (add tool calling via the Anthropic SDK tool runner), new `agent_runs`/`agent_steps` tables, `server/lib/jobs.ts`
- **Description:**
  - Runs execute as jobs with step, token and dollar limits and cancellation.
  - Every tool call and result is logged.
  - Tools are idempotent and permission-checked.
- **Acceptance:** A replay of any run from its log. Limit and cancel tests.

### AGT-02 · Action registry with risk levels and re-checked authority — P1
- **Subsystem:** `server/engines/automation.ts:116-118,215,279-281`, `server/routes/business.ts:239-241`
- **Description:**
  - The registry defines risk (read, internal, external) and the role required.
  - Standing authority is checked against the current role of `created_by` at run time, and expires (e.g. after 90 days).
  - `autoDeliver` of web-derived content requires an explicit policy.
- **Acceptance:** Demoting the automation's owner stops auto-execution.

### AGT-03 · Cross-instance event bus — P2
- **Subsystem:** `server/lib/events.ts`, `server/engines/docs.ts:24,61`, `server/lib/rateLimit.ts`, `server/routes/meetings.ts:35`, `server/auth/sso.ts:128`
- **Description:**
  - Move fan-out to Postgres `LISTEN/NOTIFY`.
  - Replace doc locks with row locks.
  - Store rate-limit buckets in Postgres or Redis.
  - Move the SAML request cache to the database.
  - Re-check workspace membership periodically on SSE streams.
- **Acceptance:** An end-to-end test with two app processes plus one worker: live doc edits and job progress reach users connected to either instance.

---

## Product and UX (Phases 1–5)

### UX-01 · First-run onboarding — P1
- **Subsystem:** `src/components/IntroScreen.tsx:127`, `src/App.tsx:182`, new `src/pages/Welcome.tsx`
- **Description:**
  - A new-user greeting (not "Welcome back").
  - Three steps: add something (file, clip or note), ask a question, see the cited answer.
  - On hosted, AI works without server environment-variable instructions to the user.
- **Acceptance:** A new account reaches a cited answer in under 3 minutes in a usability test.

### UX-02 · Simplify navigation — P1
- **Subsystem:** `src/components/Shell.tsx:24-39`, `shared/environment.ts` (`NAV_KEYS`)
- **Description:**
  - Six grouped destinations: Chat, Library, Investigate, Write, Projects, More.
  - Personal workspaces hide Operations and Opportunities by default.
  - Make Search the expanded palette.
- **Acceptance:** A new user sees no more than 6 primary items.

### UX-03 · Error, retry and confirm consistency — P2
- **Subsystem:** `src/state/*` (`useResource`), the 23 `confirm()` calls, `src/pages/Chat.tsx:122,273`
- **Description:**
  - Every list shows its error with Retry.
  - Destructive actions use `Dialog` plus an undo toast.
  - Chat errors get Retry/Regenerate.
  - Translate "Stopped.".
- **Acceptance:** No native `confirm()` remains. Each page has an error state.

### UX-04 · Accessibility fixes — P2
- **Subsystem:** `src/styles/index.css` (`.input` outline, `mute-soft` token), `src/components/CommandPalette.tsx`, `src/components/ui/index.tsx` (`Tabs`), `src/App.tsx:114`
- **Description:**
  - Add a visible input focus ring.
  - Raise `mute-soft` to meet 4.5:1 contrast.
  - Give the palette a focus trap that restores focus on close.
  - Add arrow keys and ARIA to Tabs.
  - Make framer-motion transitions respect reduced motion.
- **Acceptance:** An axe scan of the main pages shows 0 serious issues.

### UX-05 · i18n leaks — P2
- **Subsystem:** `src/pages/Research.tsx:89-97`, `src/components/RightPanel.tsx:17`, `src/pages/Knowledge.tsx:367,373,452`, `src/pages/Chat.tsx:56,258`, `src/components/CommandPalette.tsx`, `src/pages/Theses.tsx:443`, `src/pages/PublicPages.tsx:79`
- **Description:**
  - Wrap these strings for translation.
  - Replace concatenated sentences with templates.
  - Use `locale()` for every date and number.
- **Acceptance:** A pseudo-locale test shows no untranslated strings on the main pages.

### UX-06 · Responsive shell — P2
- **Subsystem:** `src/components/Shell.tsx`, `src/components/RightPanel.tsx`, list/detail pages
- **Description:**
  - Auto-collapse the sidebar below 900 px.
  - Show the right panel as an overlay on narrow screens.
  - List/detail pages stack on narrow screens.
- **Acceptance:** Chat, Library and Search are usable at 390 px wide.

### UX-07 · Lighter first paint — P2
- **Subsystem:** `src/App.tsx:14,16`, `vite.config.ts:36-40`, `src/components/NeuralCore*`
- **Description:**
  - Lazy-load `NeuralCore` (three.js) and Markdown.
  - Don't preload `three` from `index.html`.
- **Acceptance:** First-load JS under 1 MB uncompressed for the sign-in page.

---

## Commercial (Phase 5)

### COM-01 · Hosted billing — P1 before charging
- **Subsystem:** new `server/routes/billing.ts`, Stripe (reuse patterns from `license-server/worker.js` and `server/lib/plan.ts`)
- **Description:** Subscriptions for Personal and Team, with seats, an AI allowance per plan, top-ups, the customer portal, and cancellation that keeps export available.
- **Depends on:** Owner Stripe account, pricing decision (05 Monetization)
- **Acceptance:** Test-mode flows pass end to end. Usage over the allowance is blocked or billed per policy.

### COM-02 · Measured AI unit economics — P1
- **Subsystem:** `server/lib/usage.ts`, an admin dashboard
- **Description:** Report the cost per active user per month by feature and model, from `ai_usage` and current prices.
- **Acceptance:** A monthly report exists before prices are set.

### COM-03 · Desktop import — P1
- **Subsystem:** `server/routes/enterprise.ts:353-370` (import), the desktop settings UI
- **Description:** Enable import on desktop using the same importer, so the stated gap on the website is closed.
- **Acceptance:** Exporting from hosted and importing into desktop round-trips documents, memories and research.
