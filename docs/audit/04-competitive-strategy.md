# 04 · Competitive strategy

Audit date: 16 December 2026. Competitor facts come from web searches run on that date. Where a claim rests only on a vendor's own page or on third-party coverage, it says so. Sources are listed at the end. Nothing here was hands-on tested.

## Summary

Orbital cannot win on "AI chat over your files". ChatGPT, Claude, Copilot, Notion and NotebookLM all ship that with much larger distribution, and most now have memory, connectors and deep research.

Orbital's credible opening is narrower and harder:

> **Knowledge that knows what changed.** Orbital keeps a dated, sourced record of what you believe, notices when new information replaces or contradicts it, and tells you which plans and decisions are now standing on old ground. Every claim links to the exact passage that supports it.

None of the products below, as described in their own material, centres on tracking how a person's or team's knowledge changes over time with verified provenance. Orbital already has pieces of it: evidence-quoted extraction, maintenance conflicts, research freshness with finding history, and person-confirmed graph edges. It does **not** have it yet; see 03 §1.8.

## 1. Competitor landscape (what each centres on)

| Product | Centre of gravity | Memory / knowledge | Research | Where it's strong | Source quality |
|---|---|---|---|---|---|
| ChatGPT | General assistant | Memory with "sources" you can view, edit, delete; reported to update plans into past-tense facts; shared Projects with project memory; connectors (Gmail, Calendar, Outlook, Teams) | Deep research | Distribution, model quality, memory UX | OpenAI help centre + press |
| Claude | General assistant + projects | Memory and Projects; connectors via MCP, many third-party memory connectors | Research | Writing, analysis, connector ecosystem | Mostly third-party pages, unverified |
| Notion | Workspace + docs | Notion Agent, Custom Agents (launched Feb 2026), Enterprise Search across Slack, Drive, SharePoint, OneDrive, permission-aware | — | Where team docs already live; compliance claims (SOC 2 Type 2, ISO 27001) | Notion marketing |
| Obsidian | Local Markdown vault | A large ecosystem of community AI plugins: local GraphRAG, MCP servers, embeddings in SQLite | Plugins | Local-first, ownership, extensibility | Plugin listings |
| NotebookLM (reportedly renamed Gemini Notebook, July 2026) | Source-grounded notebooks | Sources per notebook | Audio/Video Overviews, mind maps, reports | Grounding to a chosen source set; free tier | Press + third-party guides |
| Mem | AI notes | Mem 2.0 (Oct 2025): agentic chat, meaning-based search, "Heads Up" resurfacing | — | Capture → resurfacing | Mem blog + app listings |
| Glean | Enterprise search → "enterprise context" | Permission-aware Enterprise Graph of people, projects, teams, processes; agents on top; reported $200M ARR | — | Connectors + permissions at enterprise scale | Glean pages + analyst headlines |
| Perplexity | Answer engine | Spaces with files and instructions; Internal Knowledge Search (≤ 500 org files) | Web research | Fresh web answers with citations | Perplexity help centre (2024 launch; no 2026 detail found) |
| Microsoft 365 Copilot | Office suite | Notebooks with SharePoint/OneDrive and Outlook email as sources | Researcher and Analyst agents | Data already in M365; Researcher supports Anthropic models | Microsoft support pages |

## 2. Where Orbital stands

**Already differentiated (VERIFIED in code):**
- Local-first desktop app with an embedded Postgres, free, with no account needed (`desktop/main.cjs`, `server/db/client.ts`).
- Evidence-quoted extraction and memory: an item is kept only if its quote appears in the source (`server/engines/extraction.ts:145-161`, `server/engines/memory.ts:150-197`).
- Research that drops statistics not found in the source text and downgrades unsupported findings (`server/engines/research.ts:220-281`), plus research freshness with finding history (`server/engines/freshness.ts`).
- Person-confirmed knowledge graph: AI suggestions never reach answers until confirmed (`server/engines/retrieval.ts:55-74`).
- Approval-gated operations agent with an audit log (`server/engines/automation.ts`).

**Behind:**
- Retrieval quality, because the embeddings are lexical (03 §1.2).
- Connectors: outbound webhooks only, with nothing reading Drive, M365 or Slack.
- Mobile.
- Compliance: no SOC 2 report.
- Polish and onboarding: 14 sidebar items and no first-run flow.
- Distribution.

**Duplicating others without advantage:**
- Generic chat modes such as Learning and Opportunity.
- The meetings room.
- Dashboards with 18 widget types.
- A Google Docs–style editor (Papers) alongside a second notes editor.
- Focus mode, weather and clock.

These cost maintenance and add cognitive load (see 01 and 05 "What not to build").

## 3. Up to five competitive advantages worth pursuing

| # | Advantage | User problem | Required architecture | Difficulty | Defensibility |
|---|---|---|---|---|---|
| 1 | **Change-aware knowledge** | "My notes contradict each other and I don't know which is current"; "what changed since the plan?" | Claims with dates and spans, entity resolution, supersession and contradiction engine, change feed (03 §3.1, §3.4) | L–XL | High: needs the data model plus user trust built over months; hard to bolt onto chat-first products |
| 2 | **Verified answers ("receipts")** | "I can't trust AI citations" | Citation checker plus passage deep links (03 §3.3) | M | Medium: copyable, but it compounds with #1 |
| 3 | **Local-first with optional hosted** | Privacy-sensitive individuals and small firms | Exists; needs a real local embedding model and sync | M | Medium: Obsidian has the community, Orbital has the integrated engine |
| 4 | **Decision traceability for teams** | "Why did we decide this, and is the reason still true?" | Decisions as claims with `depends_on` edges to assumptions; propagation (03 §3.4) | L | High: built on #1 |
| 5 | **Supervised agents over a trusted knowledge base** | Automation people can let run | Agents read and write claims; approval and audit exist | L | Medium: Glean, Notion and Copilot all ship agents; the edge is the trust layer underneath |

#1, #2 and #4 are one system seen from three sides. #3 and #5 are enablers.

## 4. Three candidate defining capabilities

### Concept A — "Knowledge that knows what changed" (living knowledge)
Orbital keeps a dated, sourced belief record. When something new arrives, it says: "This replaces your January plan's launch date; two projects and one decision depend on the old date." There is a weekly "What changed" brief, and every statement opens the passage it rests on.

### Concept B — "Answers with receipts" (verified intelligence)
Every answer and every report carries per-sentence support status, and each citation opens the exact passage. Orbital refuses or flags when support is missing. The pitch: "the AI you can quote in a board meeting".

### Concept C — "An analyst that works while you're away" (autonomous intelligence)
Agents monitor chosen topics, competitors and internal changes, research them, write reports, and propose tasks and messages for approval.

### Scoring (1 = low, 5 = high; for complexity, 5 = easiest)

| Criterion | A · Living knowledge | B · Receipts | C · Autonomous analyst |
|---|---|---|---|
| User value | 5 | 4 | 4 |
| Technical feasibility on current code | 3 | 4 | 3 |
| Differentiation | 5 | 3 | 2 |
| Defensibility | 5 | 3 | 2 |
| Commercial potential | 4 | 3 | 4 |
| Development complexity (5 = easiest) | 2 | 4 | 2 |
| **Total** | **24** | **21** | **17** |

These scores are judgement, not measurement; the reasoning for each is in the table rows above.

C scores lowest on differentiation, because Glean, Notion Custom Agents and Copilot Researcher/Analyst all ship agents with far larger connector coverage. B is the cheapest and is a prerequisite for A to be trusted.

## 5. Recommendation

**Build Concept A, and treat Concept B as its first milestone.** Order:

1. **Receipts**: verified chat citations and passage deep links (M).
2. **Real retrieval**: multilingual embeddings, hybrid search and dated context (M).
3. **Claims and entities** (L).
4. **Change engine and "What changed"** (L).
5. **Decision traceability** for business workspaces (L).
6. Only then, **agents that act on changes** (Concept C, built on A).

How to use what exists:
- `extracted_items` already has verbatim quotes, so it becomes the claims source.
- The maintenance conflict review becomes the first classifier.
- Research `history[]` becomes the model for claim history.
- Confirmed edges stay the trust gate.
- The job queue runs the change pipeline.

What to avoid:
- A separate graph database.
- Automatic merges without undo.
- Marketing "understands your knowledge" before the evaluation harness shows it (05 quality standards).

## 6. Defensibility strategy

- **Data gravity with provenance:** a claim history with person-confirmed changes builds up per user and can't be recreated by importing files elsewhere.
- **Trust as the brand:** publish the citation-support rate from the evaluation set, and keep the claim honest. Only state measured numbers.
- **Local-first as a wedge:** keep the free desktop app the best private option, and make hosted/business the paid path (see 01 §Monetization).
- **Openness as reassurance:** a complete export (already built) plus an import on desktop (missing) lowers switching fear without lowering stickiness, because the history is the value.

## Sources (opened via search results, 16 Dec 2026)

- ChatGPT memory: [OpenAI Help — Memory FAQ](https://help.openai.com/en/articles/8590148-memory-faq), [OpenAI — more ways to work with your team](https://openai.com/index/more-ways-to-work-with-your-team), [Android Authority on the memory architecture](https://www.androidauthority.com/chatgpt-dreaming-memory-architecture-improved-3674780/)
- Notion: [Notion AI](https://www.notion.com/product/ai), [Notion Enterprise Search](https://www.notion.com/product/enterprise-search), [TechCrunch — Notion agents](https://techcrunch.com/2025/09/18/notion-launches-agents-for-data-analysis-and-task-automation/)
- NotebookLM: [Computerworld](https://www.computerworld.com/article/1611774/google-notebooklm-generative-ai-notes-app.html), [DigitalOcean overview](https://www.digitalocean.com/resources/articles/what-is-notebooklm)
- Mem: [Mem 2.0 announcement](https://get.mem.ai/blog/mem-2-0), [AlternativeTo coverage](https://alternativeto.net/news/2025/10/mem-2-0-relaunches-with-smarter-note-taking-tools-offline-support-and-a-new-agentic-chat)
- Glean: [Glean Enterprise Graph](https://www.glean.com/product/enterprise-graph), [Futurum on Glean ARR](https://futurumgroup.com/insights/glean-doubles-arr-to-200m-can-its-knowledge-graph-beat-copilot/), [Omdia](https://omdia.tech.informa.com/blogs/2026/sep/breaking-down-the-silos-why-glean-matters-to-the-enterprise)
- Perplexity: [Internal Knowledge Search and Spaces](https://www.perplexity.ai/hub/blog/introducing-internal-knowledge-search-and-spaces), [Help — What are Spaces](https://intercom.help/perplexity-ai/en/articles/10352961-what-are-spaces)
- Microsoft 365 Copilot: [Use Researcher in Copilot Notebooks](https://support.microsoft.com/en-us/microsoft-365-copilot/use-researcher-in-microsoft-365-copilot-notebooks), [Copilot release notes](https://learn.microsoft.com/en-us/microsoft-365-copilot/release-notes)
- Obsidian: [PKMRAG plugin](https://community.obsidian.md/plugins/pkmrag), [Vault Knowledge Base (MCP)](https://community.obsidian.md/plugins/okb)
- Claude: third-party pages only ([Mem0 connector](https://mem0.ai/blog/mem0-claude-connector-persistent-memory-across-every-chat)); no primary Anthropic page was found in this search, so Claude's capabilities above are treated as unverified.
