# 03 · Intelligence engine blueprint

Audit date: 16 December 2026 · Commit audited: `9c92257` (main) · Read-only audit; no code was changed.

Evidence labels: **VERIFIED** = the code path was read end to end. **PARTIAL** = some of it was read, or the behaviour was inferred from the code but not run. **UNVERIFIED** = needs credentials, live infrastructure or a test that doesn't exist.

## The answer in one paragraph

Today Orbital's intelligence is **"retrieve, then ask an LLM"**, with some useful additions. These are a person-confirmed knowledge graph, memory extraction that checks the quoted evidence, quote and number checks in research, and scheduled maintenance. It does **not** yet understand knowledge in the sense the product promises:

- The default "semantic" vectors are hashed word counts, not a meaning model.
- There is no entity resolution: the same subject in two documents is two unrelated things.
- There is no model of time. Nothing knows that February's plan replaces January's.
- Chat citations are labels that nobody checks.
- None of this can be measured, because there is no evaluation set.

The good news is that the data model (nodes, edges with status, evidence quotes, a durable job queue) is a sound base to build the real thing on.

---

## 1. Existing architecture (what is really there)

### 1.1 Storage

| Store | Table (migration) | Holds | Notes |
|---|---|---|---|
| Documents | `documents`, `document_chunks` (001) | Notes, files, clips; chunks of ≤ 900 chars, max 400 per document (`server/engines/knowledge.ts:25`) | Chunk vector `vector(256)` |
| Graph | `knowledge_nodes`, `knowledge_edges` (001) | One node per document, conversation, research finding, extracted concept; edges with `relation`, `status` = suggested / confirmed / rejected, `confidence`, `rationale` | VERIFIED |
| Memory | `memories` (001, 007) | Facts about the user/workspace in 11 topical categories (`server/engines/memory.ts:11-13`), confidence, importance, status, source excerpt, `user_corrected` | VERIFIED |
| Extraction | `extractions`, `extracted_items` (006) | Concepts, evidence, events, relations from documents, each with a verbatim `quote` and `verified` flag | VERIFIED |
| Research | `research_sessions`, `research_sources` (001, 006) | Reports (JSON), sources with retrieved excerpts, per-finding `history[]` after refresh | VERIFIED |
| Preferences | `answer_preferences` (023) | Per-user answer-style rules | VERIFIED, correctly user-scoped |
| Discoveries | `discoveries` (018) | Has a `contradiction` kind | **Dead schema**: no code reads or writes it (VERIFIED by grep) |

### 1.2 Embeddings — the most important finding in this document

`server/ai/embeddings.ts:36-56` (VERIFIED). The default provider is `local`:

- Each feature (word unigram, word bigram, 4-character grams of long words) is hashed with FNV-1a into **256 buckets**.
- It uses an English-only suffix stemmer and an English stop-word list.
- The stop-word list includes **`not` and `no`** (line 11). So "I like X" and "I do not like X" produce nearly the same vector.
- The tokenizer keeps only `[a-z0-9]` after Unicode normalisation (line 21). Text in Cyrillic, Greek, Arabic, Chinese, Japanese or Korean produces **no tokens at all**, so it never matches anything, even though the UI is translated into five languages.
- Hashing many thousands of features into 256 dimensions causes heavy collisions, so unrelated texts can score as similar.

The file's own comment and `aiStatus()` (`server/ai/provider.ts:110`) call this "lexical". It is a reasonable offline fallback. But everything downstream that is called "semantic" sits on it: chat retrieval, suggested connections, duplicate detection, memory dedup and Link up. That makes all of them **lexical overlap detectors**.

An OpenAI-compatible remote provider exists (`EMBEDDINGS_PROVIDER=openai`, default `text-embedding-3-small` truncated to 256 dims). It is off by default, its usage isn't metered (`embeddings.ts:59` calls `fetch` directly, bypassing `recordUsage`/`checkBudget`), and it has no retry, timeout or batch cap.

There is no approximate-nearest-neighbour index (no HNSW or IVFFlat in any migration), so every vector query is an exact scan of the workspace (VERIFIED).

### 1.3 How connections are made (VERIFIED)

1. **Similarity, then LLM classification** — `suggestConnections` (`server/engines/graph.ts:72-146`). Candidates are nodes with cosine ≥ 0.3. An LLM call then labels each with one of 8 relations, including `contradicts`. The result is always stored as `suggested`. This runs on **every node upsert**, so bulk imports make one LLM call per item.
2. **Manual** — `createEdge`, Link up (`server/engines/linkup.ts:57`) and maintenance "connect".
3. **Structural** — `[[wiki links]]` (confirmed), finding → research `derived_from`, concept → document `derived_from`.
4. **Extraction relations** become `related_to` suggestions. The actual verb (e.g. "acquired") survives only in `rationale` text.

Only **confirmed** edges feed chat (`server/engines/retrieval.ts:55-74`). This is a good safety choice. It also means AI-found connections do nothing for answers until a person clicks Confirm.

### 1.4 Entities (VERIFIED: none across sources)

`upsertNode` (`graph.ts:29-65`) deduplicates only by `(ref_type, ref_id)`. Concepts from extraction (`server/engines/extraction.ts:198`) and research findings (`server/engines/research.ts:440`) have no ref, so they are always inserted as new nodes. "Acme Corp" extracted from five documents becomes five unrelated nodes. There is no alias table, no canonical entity and no merge.

### 1.5 Retrieval for chat (VERIFIED, `server/engines/retrieval.ts:23-99`)

| Source | Ranking | Limit (standard / deep) | Floor |
|---|---|---|---|
| Memories | `0.7·cosine + 0.3·min(1, 4·ts_rank) + 0.08·importance` | 6 / 12 | 0.18 |
| Graph nodes | `0.7·cosine + 0.3·min(1, 4·ts_rank)` | 6 / 12 | 0.18 |
| Document chunks | cosine only (no full-text component) | 4 / 8 | 0.25 |
| Connected nodes | one hop over confirmed edges | — | — |
| Knowledge gaps | deep mode only | 8 | — |

What's missing:
- no reranker or diversity step, so four chunks from the same document are possible;
- no recency or validity weighting;
- no dates in the text given to the model (`formatContext`, lines 104-120);
- no token budget. History adds up to 16 × 12,000 characters, and attachments up to 5 × 60,000 characters (`server/engines/chat.ts:127-141`).

Every query filters on `embedding_model = <current>`. If the provider is switched, everything not yet re-indexed silently disappears from answers.

Scope is strictly one workspace. Projects add a header and task list but do **not** narrow retrieval. Collections are a UI filter only (`server/routes/workspace.ts:45-78`). **Restricted collections do not exist**, so every member's chat can retrieve every document in the workspace (VERIFIED: no ACL code anywhere).

### 1.6 Citations

- **Chat (VERIFIED: labels only).** The model is asked to cite `[M2]`, `[K1]`, `[D3]`. The client turns any `[MKCD]\d` into a chip (`src/components/Markdown.tsx:13`). The server never checks that a label exists, let alone that the cited excerpt supports the sentence. The only chat citation test is tautological: the mock always answers "Based on your goal [M1]" (`server/test/mockAnthropic.ts:46`). Clicking a document citation opens the top of the document, not the passage.
- **Research (VERIFIED, `verifyReport`, `server/engines/research.ts:220-281`).**
  - Cited source numbers must exist. A "verified" finding with no valid source is downgraded to "inference".
  - A statistic is kept only if its number appears in the source excerpt.
  - The **text of a finding is never checked** against its source. The Lineage tab's `bestPassage` word overlap (`server/engines/lineage.ts:17-49`, "matched" if ≥ 2 shared words) is for display and never downgrades anything.
  - "Every citation checked" on the website is true only in this narrow sense.
- **Extraction (VERIFIED).** Evidence, event and relation quotes must appear verbatim (`extraction.ts:145-161`). This is the strongest grounding check in the codebase.

### 1.7 Memory (VERIFIED)

How memories are created:
1. Explicit "remember …" regex → active.
2. LLM extraction after each chat turn (`memory.ts:150-197`). The quoted evidence must appear in the user's own words. A memory goes active only if the quote matches **and** confidence ≥ 0.8; otherwise it is pending, or dropped.
3. Research: the first sentence of the executive summary becomes an **active, confidence-1 memory with no evidence check** (`research.ts:452-456`). This puts model-written text into "what Orbital knows about you".
4. Manual or API.
5. Importer, which writes category `"fact"`, a value not in the allowed category list (`server/engines/importer.ts:85`).

Problems:
- **Deduplication.** If the nearest memory has cosine ≥ 0.92, the new one is dropped and the old one's importance goes up (`memory.ts:36-45`). Because `not`/`no` are ignored, "No longer working with Acme" can be absorbed as **reinforcement of** "Working with Acme".
- **Isolation (VERIFIED: a privacy defect).** Memories are filtered by workspace only. `memories.created_by` exists but `createMemory` never sets it. In a business workspace, facts extracted from one person's **private** conversation become visible to every member, through their chats and through `/api/memories`.
- **Memory types.** The 11 categories are topics (goal, skill, decision…). There is no distinction between fact, opinion, assumption and preference, and no validity period.

### 1.8 Knowledge evolution (VERIFIED)

| Mechanism | What it does | Limit |
|---|---|---|
| `maintenance.scan` (`server/engines/maintenance.ts:82-243`, daily) | Duplicate notes → "merge"; memory pairs → heuristic + LLM "conflict / duplicate / compatible" + `likely_current`; outdated memories by date words and age; stale research; disconnected nodes; broken links | Compares **memories**, not documents. Two plan versions become a "merge" that concatenates them (`maintenance.ts:301`), not "February supersedes January". Every change waits for a human. |
| Research freshness (`server/engines/freshness.ts`) | Shelf life by topic speed; refresh keeps finding history and re-checks statistics | Research only |
| Thesis revisit (`server/engines/theses.ts:283-300`) | Tracks which points were fixed | Theses only |
| Graph `contradicts` edges | Suggested by the LLM on upsert | Ignored by retrieval; only among top-5 similar nodes |
| `growth.ts` maintenance (`/growth/maintenance`) | A second, older duplicate/outdated detector with different thresholds | Duplicate of `maintenance.ts` |

There are **four contradiction mechanisms that don't share data**: graph edges, maintenance memory conflicts, research `conflicting_evidence`/Contradiction lab, and the unused `discoveries.contradiction`.

#### The January / February / March test

The scenario: a January plan is saved, a revised February plan is uploaded, and a March conversation shows an assumption was wrong. Today:

- Both plans are retrieved with equal weight and no dates. The model may blend them.
- Maintenance may suggest merging them into one note, which destroys the history.
- The March statement becomes a new memory, or is absorbed as reinforcement of the old one.
- Nothing links the assumption to the projects that depend on it, so no project is flagged.

**Orbital cannot answer "what changed, why, what is now outdated, which projects are affected" today.** (VERIFIED by reading every path above; there is no code that could produce that answer.)

### 1.9 Model configuration (VERIFIED)

- `getLLM()` (`server/ai/provider.ts:51-58`) uses one global model for everything (default `claude-opus-5-5`). There is no per-task routing, so cheap classification calls (graph relation labels on every upsert, titles, memory extraction) run on the most expensive model, only at lower effort.
- A wrapper adds the budget check, PII redaction and language instruction to every call (`provider.ts:65-77`). Scheduled maintenance bypasses it, because it runs without a workspace context. See 02 §5.
- 20 LLM call sites are listed in 02 §4.4.

---

## 2. Current limitations, ranked by user impact

| # | Limitation | Evidence | User-visible effect |
|---|---|---|---|
| L1 | Lexical, negation-blind, Latin-only embeddings | `embeddings.ts:11,21,36` | Misses paraphrases; merges opposites; non-Latin notes are invisible to "semantic" features |
| L2 | No entity resolution | `graph.ts:46-48`, `extraction.ts:198` | Graph grows as duplicates; "everything about Acme" isn't answerable |
| L3 | No time/supersession model | no fields; `retrieval.ts:104-120` | Old and new facts are blended; "what changed?" is impossible |
| L4 | Chat citations unverified | `Markdown.tsx:13`; no server check | Wrong or invented `[D3]` looks as trustworthy as a right one |
| L5 | Memories shared across members | `memory.ts:47-52` | Private-chat facts reach colleagues |
| L6 | No access control below workspace | no ACL code | A shared workspace can't hold HR/finance material |
| L7 | No token budgeting or reranking | `chat.ts:127-141`, `retrieval.ts` | Cost spikes; diluted context; duplicate excerpts |
| L8 | Research findings not checked against source text | `research.ts:227-231` | "Verified" can mean "has a citation number" |
| L9 | Model-written research summaries stored as user memories | `research.ts:452` | Pollutes the user model |
| L10 | No evaluation set | `server/test/mockAI/*` canned replies | No way to know whether a change helped |

---

## 3. Recommended architecture

The design keeps Postgres plus pgvector, the job queue and the existing tables, and changes how knowledge is represented. It adds no new services before 10k users (see 02 §6).

### 3.1 Layered knowledge model

```text
Sources            documents, chunks, messages, research sources, media transcripts   (exists)
   │ extraction (exists, extend)
Claims             one atomic statement + verbatim quote + source span + asserted_at  (NEW: claims table)
   │ entity linking (NEW)
Entities           canonical people / orgs / projects / concepts + aliases            (NEW: entities, entity_aliases)
   │ relations over time (extend edges)
Assertions graph   (entity) -[relation, valid_from, valid_to, status]-> (entity|claim)  (extend knowledge_edges)
   │
Beliefs            the current view per subject: latest valid claim(s), with history    (derived view, NEW)
```

Key decisions:

1. **Claims are the unit of truth, not documents.** A claim row holds:
   - `id`, `workspace_id`, `owner_user_id` (nullable = shared);
   - `text`, `quote`, `source_type`, `source_id`, `span_start`, `span_end`;
   - `asserted_at` (when the source said it), `observed_at` (when Orbital saw it);
   - `kind`: fact | plan | assumption | opinion | preference | decision;
   - `subject_entity_id`;
   - `status`: current | superseded | disputed | retracted;
   - `superseded_by`, `confidence`.

   Extraction already produces evidence with verbatim quotes. Extend it to emit claims with spans.
2. **Entity resolution in three steps, the cheapest first.**
   1. Exact normalised name or alias match.
   2. Embedding nearest-neighbour above a threshold, plus type match.
   3. An LLM adjudicates only the ambiguous candidates (low effort, small model).

   Merges are reversible (keep `merged_into`).
3. **Time is first-class.** Every claim has `asserted_at`. Supersession is a relation between claims about the same subject and attribute: the newer claim supersedes the older unless they are marked compatible. Retrieval prefers `status = current` and shows dates to the model.
4. **Memories become claims with `owner_user_id`.** Answer preferences already work this way. Private-conversation memories are owned by their author by default and are shared only by an explicit action.
5. **Access control at retrieval time.** Add `visibility` (workspace | owner | collection) and a `collection_members` table. Apply the filter inside the SQL of every retrieval and search query, never in the UI.

### 3.2 Retrieval pipeline (target)

1. **Query understanding** (cheap model, or rules): entities mentioned, time intent ("latest", "in March", "what changed").
2. **Candidate generation**, run in parallel and each limited by ACL and workspace:
   - full-text with a GIN index on chunks;
   - vector search with an HNSW index;
   - an entity lookup of current claims about the mentioned entities.
3. **Fusion**: reciprocal-rank fusion, then dedupe per source document.
4. **Rerank** the top ~50 with a cross-encoder or an LLM reranker at low effort, keeping the top 8–12. Boost recent and current claims; demote superseded ones unless the question is historical.
5. **Budget**: count tokens and fill by priority within a fixed context budget per mode (for example 6k standard, 20k deep). Summarise long attachments instead of truncating at 60k characters.
6. **Context format**: every item carries a label, its date and its status ("superseded on 14 Feb by [D4]").

### 3.3 Verified citations (chat)

After the answer streams:
1. Parse the cited labels. Drop labels that don't exist in the context.
2. For each sentence with a citation, check support against the cited passage. Use a fast lexical/number check first, then a low-effort LLM entailment check on a sample or in deep mode.
3. Mark each citation `supported`, `weak` or `unsupported`, and store the result in `messages.metadata`.
4. In the UI, a citation opens the **exact span** (chunk offsets already exist per chunk; add character offsets), and unsupported citations are shown as such.

This turns "never fabricate citations" from a prompt instruction into a measured property.

### 3.4 Contradiction and change resolution — one engine instead of four

Use one `changes` pipeline, run as a job whenever claims are added:

1. New claim C about subject S and attribute A.
2. Fetch the current claims about (S, A).
3. Classify the relation: same | refines | supersedes | contradicts | compatible. Rules handle numbers, dates and negation; an LLM handles the rest.
4. Apply the result:
   - supersedes → mark the old claim superseded and link the two;
   - contradicts with no clear winner → mark it disputed and create a review item;
   - **propagate** → find assumptions and decisions that cite the old claim (via edges) and flag their projects.
5. Write a `change_event` (what, when, why, source) that powers a "What changed" feed.

Retire `growth.ts` maintenance and the unused `discoveries` table. Fold research `conflicting_evidence` into the same claim model.

### 3.5 Source verification (research)

Keep `verifyReport`. Add finding-level support checking against the retrieved text, with the same supported / weak / unsupported marking as chat. Show the stored retrieved text when a citation is clicked, not the live web page. Stop writing executive-summary sentences into user memories, or write them as `kind=research_claim` owned by the research, not by the user.

### 3.6 Agent integration

Agents (see 05 Phase 3) should read and write **claims and change events**, not raw documents. A monitor's output is new claims. An analyst's output is a report whose every sentence links to claims. That makes agent work auditable with the same citation checker.

---

## 4. What to build, in order

| Step | Change | Why first | Size |
|---|---|---|---|
| 1 | Evaluation harness with a synthetic workspace and golden questions (see 05 §Quality standards) | Every later step needs a number to move | M |
| 2 | Fix memory ownership and the conversation-preview leak | Privacy, not intelligence, but blocks business use | S |
| 3 | Real embeddings: a multilingual model (local ONNX on desktop and server, or a remote provider), with `not`/`no` kept, HNSW indexes, metered usage, and a backfill job | Lifts every downstream feature | M |
| 4 | Hybrid retrieval with fusion, per-document dedupe, token budget and dated context | Better answers now | M |
| 5 | Verified chat citations, with passage deep links | The trust feature | M |
| 6 | Claims, entities and entity resolution, built on extraction | Foundation for evolution | L |
| 7 | Change engine (supersede, contradict, propagate) and a "What changed" feed | The defining capability (04) | L |
| 8 | Per-task model routing (small model for classification) | Cost | S |

## 5. What not to do

- Don't swap in a bigger model to fix retrieval. The model can't cite what retrieval didn't fetch.
- Don't auto-confirm AI-suggested edges to "make the graph richer". Unverified edges in context will produce confident wrong answers.
- Don't build a separate graph database. Postgres with good indexes handles the claim graph at this scale.
- Don't add more contradiction features before the four existing ones are unified.
