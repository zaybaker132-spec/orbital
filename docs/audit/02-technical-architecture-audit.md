# 02 · Technical architecture audit

Audit date: 16 December 2026 · Commit `9c92257` on `main`, clean working tree · Read-only.

Evidence labels: **VERIFIED** (code read end to end or command run), **PARTIAL** (code read, behaviour not run), **UNVERIFIED** (needs credentials, live infrastructure or tests that don't exist).

## 0. What was run during this audit

| Check | Result |
|---|---|
| `git status` / branch | `main`, clean, 124 commits |
| `npm test` (embedded PGlite in a temp folder, mock AI server; no real credentials) | **151 / 151 pass**, 68 s |
| `npm run typecheck` (client + server) | Pass |
| `npm audit --omit=dev` | 2 moderate (`semver` ReDoS via `electron-updater`) |
| `npm audit` (all) | 1 critical (`cross-spawn`), 3 high (`react-router`, `tar`, `vite`), 15 moderate. Note: `react-router-dom@6.30.6` is a devDependency but **is shipped in the browser bundle**, so its advisory (open redirect via backslash in `<Link>`/`useNavigate`) applies to production. |
| Live: `GET /api/health/ready` | 200 after **22 s** (cold start on Render's free plan) |
| Live: `GET /api/public/status` | App operational, database 9 ms, **AI not configured, email not configured**, version 0.4.4 |
| GitHub releases | Latest published v0.4.2 (13 Dec 2026). `package.json` says 0.4.4; no v0.4.3/v0.4.4 release exists. Local git tags stop at v0.4.1. |

## 1. Size and shape (measured)

| Area | Lines (all file types) | Notes |
|---|---|---|
| `server/` | 18,854 | 12,466 non-test + 5,161 test code (`server/test`) + SQL |
| `src/` (React app) | 18,123 | 24 lazy routes |
| `site/` (marketing) | 7,888 | 7 pages, static |
| `desktop/` | 530 | Electron main + preload |
| `shared/` | 476 | Routes, environment config shared by client and server |
| Server engines / route files / migrations / test files | 27 / 21 / 23 / 26 | ~294 HTTP route handlers |

The project's own documentation figures (54k lines, 28 engines, 151 tests) are close. There are 27 engine files, not 28.

## 2. Architecture overview

```text
                 ┌───────────── Browser (React/Vite SPA) ─────────────┐
                 │  src/pages/* · src/state/* (zustand) · SSE client   │
                 └──────────────┬──────────────────────────▲──────────┘
                    REST + CSRF header        SSE /api/events (in-memory bus)
                 ┌──────────────▼──────────────────────────┴──────────┐
Electron ───────▶│ Express app  server/index.ts                         │
utilityProcess   │  auth/* (sessions, OIDC, SAML, SCIM, TOTP)           │
(desktop/main.cjs)│  routes/* (21 files)  → engines/* (27 files)        │
                 │  ai/provider.ts → anthropic.ts | openai.ts (+budget, │
                 │                    redaction, language wrapper)       │
                 │  lib/jobs.ts (Postgres queue, 3 workers/process)      │
                 │  timers: automations, reminders, maintenance,         │
                 │          freshness, calendar, housekeeping            │
                 └──────────────┬───────────────────────────────────────┘
                                │ pg.Pool(max 10)  |  PGlite (single connection, serialised)
                 ┌──────────────▼──────────────┐
                 │ Postgres + pgvector (Supabase) │   Desktop: PGlite + pgvector in the app data folder
                 └───────────────────────────────┘
```

One codebase serves all three environments.

- **Desktop:** Electron spawns the same server in a `utilityProcess`. The server binds to loopback and uses PGlite (`desktop/main.cjs:97-107`, `server/main.ts:9`).
- **Hosted:** one Render web service on the **free plan** (`render.yaml:9`: 512 MB, sleeps after 15 minutes). Supabase Postgres. The server runs TypeScript through `tsx` at runtime (`package.json` `start`), with no precompiled build.
- **Business:** the same code. `workspaces.kind = 'business'` enables teams, invites and policies (`server/routes/business.ts:17-19`). Departments are child workspaces (`021_identity.sql`).

Desktop-specific branches are few and small (VERIFIED): SSRF private-address allowance, loopback bind, skipped email verification, Pro/trial gating (`server/lib/plan.ts`), PGlite job recovery. **The three environments do share behaviour, not just code.** The main real divergence is that PGlite serialises every query, so heavy background work freezes the desktop UI (§6).

## 3. Subsystem inventory

Legend for the verdict column: **Keep** · **Improve** · **Consolidate** · **Replace** · **Remove**.

| Subsystem | Key files | What it does | Complete? | Tested? | Main limitation | Verdict |
|---|---|---|---|---|---|---|
| HTTP app & middleware | `server/index.ts` | Helmet-style headers, CSRF header, JSON 4 MB, static files | Yes | Yes (`api.test.ts`) | No compression; static `maxAge` 1h, not immutable | Improve |
| Auth: passwords, sessions | `server/auth/*` | scrypt, hashed session tokens, lockout, reset | Yes | Yes | See §5 | Keep |
| Auth: OIDC (Google/Apple), SSO (OIDC/SAML), SCIM, TOTP | `auth/oauth.ts`, `auth/sso.ts`, `routes/scim.ts` | Enterprise sign-in | Yes (code) | Yes (mock IdPs) | Live IdPs untested (UNVERIFIED) | Keep |
| Workspaces, roles, departments, policies | `auth/workspace.ts`, `routes/business.ts`, `routes/enterprise.ts` | Tenancy, RBAC, legal hold, retention, AI policy | Mostly | Yes | No access control below workspace; restricted collections **not built** | Improve |
| Knowledge storage & indexing | `engines/knowledge.ts`, `engines/files.ts` | Documents, chunks, file parsing (PDF, Office, images via AI) | Yes | Yes | Parsing on the main thread; 400 single-row inserts per document | Improve |
| Embeddings | `ai/embeddings.ts` | Hashed lexical vectors (default) or remote | Yes | Indirectly | Not semantic; negation-blind; Latin-only; no ANN index | **Replace default** |
| Graph | `engines/graph.ts`, `engines/linkup.ts` | Nodes, edges, suggestions | Yes | Yes | No entity resolution; one LLM call per upsert; `getGraph` loads all edges | Improve |
| Retrieval & chat | `engines/retrieval.ts`, `engines/chat.ts` | Hybrid context, streaming answers | Yes | Plumbing only | No token budget, rerank, dates; citations unchecked | Improve |
| Memory | `engines/memory.ts` | Extraction with evidence check, dedup | Yes | Partly | Not user-scoped; negation-blind dedup | Improve (P0 for scoping) |
| Answer preferences | `engines/answerStyle.ts` | Learned per-user answer rules | Yes | Yes (4 tests) | — | Keep |
| Search | `engines/search.ts` | 9 parallel full-text queries | Yes | Yes | 5 queries on unindexed `to_tsvector`; `ILIKE '%q%'` defeats indexes | Improve |
| Research | `engines/research.ts`, `research/*`, `engines/sourceIntel.ts`, `engines/lineage.ts`, `engines/freshness.ts` | Plan → search → synthesise → verify → store | Yes | Yes (mock) | Finding text not checked against source; summary → memory | Improve |
| Extraction | `engines/extraction.ts` | Concepts, evidence, events with verbatim quotes | Yes | Yes | Concepts not linked across documents | Keep / extend into claims |
| Maintenance | `engines/maintenance.ts`, `engines/growth.ts` | Duplicates, conflicts, outdated, disconnected | Yes | Yes | O(n²) vector self-joins; two engines doing similar work; runs outside AI policy | Consolidate |
| Hypotheses, Theses, Opportunities | `engines/hypotheses.ts`, `engines/theses.ts`, `engines/opportunity.ts` | AI assessments | Yes | Yes (mock) | Overlapping concepts | Consolidate (UX) |
| Docs (Papers) | `engines/docs.ts`, `routes/docs.ts`, `src/pages/docs/*` | Collaborative editor (Yjs) | Yes | Yes | Live sync over in-memory SSE + per-process lock: single instance only | Keep; fix for multi-instance later |
| Automations & operations agent | `engines/automation.ts`, `routes/business.ts` | Briefings, monitors, operator, approvals | Yes | Partly | Single LLM call; approval race; no idempotency; no run history | Improve (Phase 3) |
| Jobs | `lib/jobs.ts` | Durable Postgres queue | Yes | Yes | 3 workers/process, no timeout/cancel, poison loop | Improve |
| Events (live updates) | `lib/events.ts` | In-memory SSE bus | Yes | Partly | Single process only; membership checked only at connect | Replace (when >1 instance) |
| Usage & budgets | `lib/usage.ts`, `ai/provider.ts` | Metering, monthly caps, AI off, PII redaction | Mostly | Yes | Bypassed by scheduled maintenance; embeddings & transcription unmetered; no aggregate company cap | Improve (P0) |
| Media & meetings | `routes/media.ts`, `routes/meetings.ts`, `lib/transcribe.ts` | Video/audio storage as 1 MiB `bytea` rows; WebRTC rooms | Yes | Partly | Media in Postgres; rooms in memory | Re-scope |
| Reminders, focus, calendar, weather | `engines/reminders.ts`, `engines/schoolCalendar.ts`, `routes/weather.ts` | Everyday tools | Yes | Yes | — | Keep / hide by default |
| i18n | `src/i18n`, `scripts/i18n/*` | 5 languages, ~2,500 keys | Mostly | — | Several untranslated strings (see 01) | Improve |
| Desktop packaging | `desktop/*`, `electron-builder.yml`, `.github/workflows/desktop.yml` | Electron 45, auto-update via GitHub releases | Yes | Manual | Unsigned builds (no Apple/Windows certificates) | Improve |
| Marketing site | `site/*`, `.github/workflows/site.yml` | Static site | Yes | Manual browser checks | Claims must track the product (see §8) | Keep |

## 4. Dependency map (major systems)

```text
routes/* ──▶ auth/workspace.ts (ws(), roles, policies) ──▶ db
   │
   ├─▶ engines/chat ──▶ retrieval ──▶ embeddings, graph(confirmed edges), memory
   │        │                └──▶ answerStyle (per user)
   │        └──(enqueue)──▶ jobs: memory.extract, gaps.detect, style.learn
   ├─▶ engines/knowledge ──▶ files (parsing, ai/readFile) ──▶ embeddings
   │        └──(enqueue)──▶ jobs: document.index, extraction.run
   │                                     └─▶ graph.upsertNode ──▶ suggestConnections (LLM per node)
   ├─▶ engines/research ──▶ research/sources (web search via Anthropic) ──▶ verifyReport
   │        └──▶ graph, memory (summary sentence), sourceIntel, lineage; freshness re-runs it
   ├─▶ engines/automation ──▶ retrieval, research, actions/approvals, connectors(webhooks)
   └─▶ everything ──▶ ai/provider (budget check, redaction, language) ──▶ lib/usage

timers (not jobs): automations, reminders, maintenance(scan → LLM), freshness, calendar, housekeeping
lib/events (SSE) ◀── emit() from chat, research, jobs, docs, reminders, style
```

The most connected pieces are `ai/provider.ts`, `ai/embeddings.ts`, `engines/graph.ts` and `lib/jobs.ts`. Changes to embeddings ripple into chat, search, graph suggestions, maintenance, Link up and memory dedup. So replacing the embedding model needs a re-index job and the evaluation harness first.

**Duplicated or disconnected (VERIFIED):**
- Two maintenance engines: `growth.ts:78-119` and `maintenance.ts:scan`.
- Three nearest-neighbour candidate generators with different floors: Link up 0.12, maintenance 0.15, suggestions 0.3.
- Four contradiction mechanisms that never share data: graph `contradicts` edges, maintenance memory conflicts, research `conflicting_evidence`, and the unused `discoveries` table.
- Two document editors (Papers and the Markdown notes editor).
- Several copies of `norm()`, tokenizers and stop-word lists across engines.

## 5. Security analysis

This is the view an enterprise security reviewer would take. Severity combines impact with how easy the flaw is to exploit. Findings marked ✔ were re-checked by hand during the consolidation step, not only by the investigator. Orbital does **not** meet SOC 2, ISO 27001 or GDPR because these features exist. Compliance requires audited controls, policies and evidence over time, and none of that exists yet.

### 5.1 What is solid (VERIFIED)

- **Sessions:** 32-byte random tokens stored only as SHA-256 hashes; `httpOnly`, `SameSite=Lax`, `Secure` cookies; all sessions revoked on password reset and SCIM deprovision (`server/auth/auth.ts:29-33`, `routes/core.ts:101-104,169`, `routes/scim.ts:93`).
- **Password reset:** 256-bit hashed single-use tokens, 60-minute expiry, second factor still required afterwards (`routes/core.ts:114-178`).
- **TOTP:** secret encrypted at rest, codes single-use, recovery codes hashed (`routes/identity.ts:59`, `auth/identity.ts:238-257`).
- **Google/Apple sign-in:** state, nonce, PKCE, RS256 signature, issuer, audience and expiry checked; verified email required; never links to an existing account automatically (`auth/oauth.ts:156-176,226,267`).
- **SAML:** signed assertions required, `InResponseTo` validated (`auth/sso.ts:148-166`).
- **CSRF:** a custom header is required on every mutating `/api` call; the three exemptions have their own checks (`auth/auth.ts:69-79`). CORS is narrow and credential-less (`index.ts:101-113`).
- **Tenant isolation:** every `/api` request passes `requireUser` and `resolveWorkspace` (membership, 2FA policy, legal hold, viewer read-only). Spot checks across all route files found `workspace_id` on queries and both ends verified on link tables. **No IDOR and no SQL injection found.**
- **Secrets at rest:** AES-256-GCM (`lib/crypto.ts`). The logger redacts secrets (`lib/log.ts:126-139`). 500 errors are generic with a request id.
- **XSS:** scheme filtering in Markdown, no images in AI markdown, a CSP without inline scripts, uploads sniffed with nosniff and a sandbox CSP.
- **Electron:** `contextIsolation`, `sandbox`, no `nodeIntegration`, new windows denied, API key in `safeStorage`, server bound to loopback.
- **Domain auto-join** requires a confirmed email ✔ (`routes/enterprise.ts:115-121`).

### 5.2 Findings

| ID | Severity | Finding | Evidence | Exploitability |
|---|---|---|---|---|
| S1 ✔ | **High** | **Other members' private conversations exposed.** `GET /api/graph/layers/chats/items` returns titles and the first 400 characters of every conversation in the workspace, with no `created_by` filter. Counts of others' chats also leak. | `routes/core.ts:383` (`LAYER_SQL.chats`), `core.ts:351,361`, `enterprise.ts:335` | Any member or viewer of a business workspace, by opening Core → Layers → Chats |
| S2 ✔ | **High** | **Private-chat facts become shared memories.** Memories extracted from a person's private conversation (with a verbatim excerpt and the conversation title) are workspace-wide and reach every member's chat context. They survive the conversation's deletion and retention. | `engines/memory.ts:47-52` (no `created_by`), `memory.ts:113,119`, `engines/chat.ts:97,172,176`, `lib/housekeeping.ts:61-74` | Automatic in any business workspace. The website promises "each person's conversations stay private". |
| S3 ✔ | **High** (time-limited) | **Server-admin takeover by registering the admin email first.** `isServerAdmin` is an email match; `maySignUp` lets admin emails sign up even when sign-up is closed; sign-up doesn't verify the address on the web. Server admin sees the waitlist (personal data), error log, jobs and usage. | `routes/waitlist.ts:178,229-230`, `routes/core.ts:40-55` | Only until the real admin account exists. Whether it exists in production is UNVERIFIED. |
| S4 ✔ | **High** | **Account pre-hijacking via SCIM/SSO.** Anyone can register `newhire@corp.com` unverified. When the company later provisions that person through SCIM or they sign in through SSO, the existing account (with the attacker's password) is adopted and marked verified. | `routes/scim.ts:155-168`, `auth/sso.ts:196-214` | Requires guessing future employees' addresses; mitigated only if the company turns on "enforce SSO" |
| S5 ✔ | Medium | **SSO sign-in skips the person's own 2FA**, and an owner with a verified domain and their own IdP can sign in as any Orbital user on that domain, including people who aren't members, reaching their personal workspace. The OIDC path doesn't require `email_verified`. | `auth/sso.ts:214` (`createSession` not `startSession`), `sso.ts:120-123` | Requires owning a workspace and verifying the domain (DNS) |
| S6 | Medium | **Scheduled maintenance bypasses AI policy.** It runs with no workspace context, so AI-off, monthly caps and PII redaction are skipped, and usage is recorded with no workspace. | `engines/maintenance.ts:384-391`, `lib/usage.ts:98-99` ✔ | Automatic, daily |
| S7 | Medium | **2FA brute force.** The limit is 10 per 15 min **per IP** only; no per-account limit; the pending ticket is reusable for 5 min, and a new one comes with each correct password. | `routes/identity.ts:17-36`, `identity.ts:277-295` | Needs the password; rotating IPs makes 6-digit guessing practical over days |
| S8 ✔ | Medium | **Database TLS not verified** unless `DATABASE_SSL_CA` is set (`rejectUnauthorized: false`). | `server/db/client.ts:59` | Network-position attacker between Render and Supabase |
| S9 | Medium | **SSRF gaps.** Webhooks and the clipper resolve DNS then fetch separately (rebinding window); missing private ranges (198.18/15, 192.0.0/24, NAT64); OIDC discovery/JWKS/token URLs have no private-IP check and echo status and error text to the owner. | `engines/automation.ts:71-109`, `engines/clipper.ts:20-38`, `auth/sso.ts:46-58`, `routes/enterprise.ts:217-218` | Workspace owner or member configuring URLs |
| S10 | Medium | **Agent and prompt-injection exposure.** With `autoApproveInternal`, the operator auto-creates tasks and notes and starts research with model-chosen queries; monitors with `autoDeliver` post web-derived summaries straight to webhooks. Attachments are wrapped in `<file>` without escaping. | `engines/automation.ts:211-216,279-281,308-314`, `engines/chat.ts:136` | Poisoned web page or document → content in a team channel |
| S11 | Medium | **Approval double-execution.** Status is read, then updated with no guard; two concurrent approvals can send twice. Actions stuck in `approved` after a crash are never recovered. | `engines/automation.ts:130-133`, `routes/business.ts:264-272` ✔ | Two admins clicking at once; crash mid-send |
| S12 | Medium | **Lockout as denial of service.** 8 failed logins from anywhere lock the account for everyone for 15 min. | `lib/authEvents.ts:129-136` | Trivial, per account |
| S13 | Medium | **Rate limits are per process and in memory**; `trust proxy` defaults to loopback off Render (all clients share one bucket); SAML request-ID cache is in memory. Several write routes have no limit (`/docs/:id/snapshot`, `/docs/:id/sync`, `POST /memories`, `POST /documents`). | `lib/rateLimit.ts`, `config.ts:344`, `auth/sso.ts:128` | Depends on deployment |
| S14 | Low–Med | **Desktop:** origin checks use a bare `startsWith("http://127.0.0.1:PORT")` with no trailing slash; some IPC handlers don't check the sender; no Host-header allowlist on the local server (DNS rebinding can reach unauthenticated endpoints); builds are unsigned and not notarized, so update integrity rests on the GitHub account. | `desktop/main.cjs:184-314,480`, `electron-builder.yml:88-91` | PARTIAL: Chromium URL handling not tested |
| S15 | Low | Other issues: scrypt N=2^14 (current guidance is about 2^17); no encryption key rotation; webhook HMAC has no timestamp (replayable); members can approve "pending" memories and delete any document; account enumeration on sign-up and reset; zip-bomb risk in Office parsing (`unzipSync` with no size cap); the importer can set any column; v1 API tokens never expire and ignore the 2FA policy; the meeting TURN credentials are static. | `auth/auth.ts:10`, `lib/crypto.ts`, `engines/automation.ts:105-108`, `routes/core.ts:44,156,310-320`, `engines/files.ts:63-66`, `engines/importer.ts:42-59`, `routes/v1.ts:168-191`, `routes/meetings.ts:52-58` | — |
| S16 | Info | **Dependency advisories.** `react-router-dom@6.30.6` (open redirect) ships to browsers; `semver` (moderate) in production dependencies; `cross-spawn`, `tar`, `vite` in build tooling. | `npm audit` | Build-time issues affect CI and developer machines |

### 5.3 Multi-tenant isolation verdict

**Across workspaces:** no path was found for one workspace to read another's data (VERIFIED by route-by-route review, plus the existing 7-resource IDOR matrix test).

**Within a business workspace:** the "private conversations" promise is **broken** by S1 and S2. There is no access control below the workspace level: no restricted collections, and any member can delete any document. So a single workspace can't safely hold HR, legal or finance material. Use separate departments as the boundary until item-level permissions exist.

### 5.4 Preparing for a formal security assessment

1. Fix S1–S5 and add regression tests to the isolation matrix: a member must see no other member's conversations, memories derived from them, or counts.
2. Write a threat model and data-flow diagram, including the AI provider as a sub-processor.
3. Set up and test backups and restore (`docs/PRODUCTION_READINESS.md` B3), with a written recovery point objective (RPO) and recovery time objective (RTO).
4. Sign the desktop builds (Apple Developer ID, a Windows certificate) and publish update hashes.
5. Verify database TLS with the Supabase CA.
6. Add logging of admin actions to an append-only store and set retention for security logs.
7. Commission an external penetration test of the hosted app and the desktop IPC surface.
8. Only then start a SOC 2 readiness project: policies, access reviews, vendor management, incident response.

## 6. Database and performance

### 6.1 Schema

There are about 60 tables across 23 migrations. Tenancy is `workspace_id` with `ON DELETE CASCADE` (`002_workspaces.sql`), and every foreign key is indexed (`011_fk_indexes.sql`, 47 indexes). This is good.

Gaps (VERIFIED):
- **No vector index** on any of the three `vector(256)` columns (`knowledge_nodes`, `memories`, `document_chunks`). Every similarity query is an exact scan of the workspace.
- **No trigram indexes**, while there are 34 `ILIKE '%q%'` filters (e.g. `engines/search.ts:55,71,98`, `routes/media.ts:47` over full transcripts).
- **Search on unindexed expressions**: `projects`, `tasks`, `opportunities`, `hypotheses` and `research_sessions` build a `tsvector` per row per query (`engines/search.ts:80-158`).
- `knowledge_nodes` has no `(workspace_id, created_at)` index, but `getGraph` sorts by it (`engines/graph.ts:174-179`).
- Binary data in Postgres: media as 1 MiB `bytea` rows (`014`), document images, full-copy `doc_versions`, Yjs state up to 24 MB per doc.
- Migrations have no lock against two instances booting at once (`server/db/migrate.ts`).
- `pg.Pool` has `max: 10` with no `statement_timeout` or connection timeout (`server/db/client.ts:106-108`).

### 6.2 Hot spots (VERIFIED)

1. **O(n²) vector self-joins** in `maintenance.ts:90-94` (document nodes), `maintenance.ts:124-128` (memories) and `growth.ts:81-84`. These are about 50M distance computations at 10k items, run for up to 50 workspaces in sequence every 3 hours.
2. `getGraph` loads **all** edges unbounded (`graph.ts:182-185`).
3. Export builds the whole workspace as one in-memory JSON (`routes/account.ts:55-90`). Import buffers up to 100 MB and inserts row by row (`routes/enterprise.ts:354`, `engines/importer.ts:44-59`).
4. Chat retrieval scores **every** memory and node row with a blended formula no index can serve (`retrieval.ts:28-43`).
5. PDF parsing (`unpdf`), Office unzip (`fflate.unzipSync`) and local embedding all run on the main event loop.
6. `checkBudget` runs `sum()` over `ai_usage` for the month before **every** AI call (`lib/usage.ts:105`). It is indexed, but grows with use.

### 6.3 Process model

Single Node process. This in-memory state breaks with two or more instances (VERIFIED):
- rate limiters (`lib/rateLimit.ts:4-6`, SCIM `hits`);
- the SSE bus (`lib/events.ts:28`, which also carries collaborative doc updates);
- per-doc write locks (`engines/docs.ts:24`);
- meeting rooms (`routes/meetings.ts:35`).

Schedulers that use `setInterval` with no claim (maintenance, calendar sync) would run on every instance unless `ORBITAL_RUN_JOBS=false`. Note that `docs/ENVIRONMENT_SETUP.md:47` calls that setting "safe everywhere", which is wrong for these timers.

### 6.4 Frontend

First paint loads about **2.35 MB of uncompressed JavaScript**: the index chunk (903 KB), `three` (815 KB), `markdown` (346 KB) and `react` (283 KB). This is because `ChatPage` and `AuthPage` are imported eagerly and both pull in the three.js `NeuralCore` (`src/App.tsx:14,16`; `vite.config.ts:36-40`). Even the sign-in page loads three.js. The 26.9 MB ONNX wasm is loaded only for voice. There is no compression middleware.

### 6.5 Scaling stages (hypothetical; no load test at these levels was run)

| Users | What breaks first (evidence) | Practical next step |
|---|---|---|
| 100 | Hosting: free plan sleeps, 512 MB RAM; runtime `tsx`; a 25 MB PDF or a 100 MB import can exhaust memory; media fills Supabase's 500 MB free database | Paid instance (≥ 1–2 GB), precompiled server, compression, lazy three.js, media to object storage |
| 1,000 | Database CPU: maintenance self-joins, unindexed search, per-upsert vector scans; 10-connection pool with no timeouts | HNSW indexes; kNN rewrites of self-joins over changed items; GIN/trigram indexes; `statement_timeout`; scans through the job queue |
| 10,000 | Single process: in-memory SSE/rate-limit/locks prevent a second instance; event loop shared by parsing, embedding, streaming | Postgres LISTEN/NOTIFY (or Redis) for events and rate limits; a separate worker instance; worker threads for parsing; ANN-first retrieval |
| 100,000 | Database size and write churn: blobs, `ai_usage`, jobs heartbeats, versions | Object storage + CDN; running usage counters; time-partitioned log tables; a purpose-built queue only if metrics show job-table churn |

Microservices are not justified at any of these stages by the evidence found.

## 7. AI architecture

- **Provider layer** (`server/ai/provider.ts`): `stream`, `json`, `webSearch`, `readFile`. Anthropic is the primary provider, with adaptive thinking by effort, server-side refusal fallback, and system-prompt caching (stream only). There is an OpenAI-compatible fallback that ignores `effort`. **One global model** for every call (default `claude-opus-5-5`); no per-task routing.
- **Wrapper**: budget check, PII redaction and language instruction on every call, **except** calls with no request/job context. Scheduled maintenance is the known case (`engines/maintenance.ts:384-391` + `lib/usage.ts:98-99`).
- **20 LLM call sites** (from the intelligence investigation, VERIFIED against the files):
  - chat answer, public `answerOnce`, conversation title, gap detection;
  - memory extraction, graph relation classification (on every node upsert), answer-style learning;
  - research plan, synthesis and web search; source assessment; freshness refresh; extraction (3 workers, ≤ 150 parts per document); maintenance conflict review;
  - thesis write and review; opportunity discovery and plan; briefing and operator; project resume brief; document assist; PDF/image reading.
- **Tool use**: none. The provider interface has no tool-calling, so the "agent" is one structured JSON call (`engines/automation.ts:253-266`).
- **Prompt-injection posture**: retrieved context is wrapped in `<context>` with an instruction to treat it as data, and closing tags are stripped (`retrieval.ts:101,119`). The operator's only external action (`send_message`) always needs approval (`routes/business.ts:216`). This is a sound baseline. See §5 for the gaps.
- Full detail: 03.

## 8. Technical debt (ranked by cost of carrying it)

1. **Lexical default embeddings** under every "semantic" feature (03 §1.2).
2. **Single-process assumptions** (SSE, locks, rate limits, rooms) that block horizontal scaling and make "safe everywhere" documentation wrong.
3. **Blobs in Postgres** (media, files, versions, Yjs).
4. **Duplicate engines**: maintenance ×2, contradiction ×4, nearest-neighbour ×3, editors ×2.
5. **Runtime `tsx` in production**, with no build step for the server on the web host. The desktop build does precompile (`scripts/build-server.mjs`).
6. **Stale internal documents.** `docs/PRODUCTION_READINESS.md` says "MFA not implemented" (it is), "Electron 33" (it is 45.4.1), and "Production dependencies 0 known vulnerabilities" (2 moderate today). The task list says restricted collections were built; they weren't.
7. **Tests prove plumbing, not quality**: AI tests use canned mock replies keyed on schema property names (`server/test/mockAI/index.ts`).
8. **`Chat.tsx` hooks-order bug** (`src/pages/Chat.tsx:144` returns before `useLocation`/`useRef`/`useEffect`). React will throw when a conversation turns out to be missing.

## 9. Critical risks (summary; details in §5 and 06)

| Risk | Severity | Evidence |
|---|---|---|
| Private-conversation memories visible to all workspace members | High | `engines/memory.ts:47-52` (no `created_by`), retrieval filters by workspace only |
| Other members' conversation titles and first messages listed | High | `routes/core.ts:383` (`chats` layer SQL has no `created_by` filter) |
| Scheduled maintenance ignores AI-off, caps and PII redaction | High | `engines/maintenance.ts:384-391`, `lib/usage.ts:98-99` |
| Approval double-execution race (duplicate webhook sends) | Medium | `engines/automation.ts:130-133` (read, then update without a status guard) |
| No tested backups/restore | High (operational) | `docs/PRODUCTION_READINESS.md` B3; nothing in this audit changes that |
| Email and AI not configured in production | Blocker | `/api/public/status` |
| Free hosting plan (cold starts of 22 s, 512 MB) | High (operational) | `render.yaml:9`, live measurement |
