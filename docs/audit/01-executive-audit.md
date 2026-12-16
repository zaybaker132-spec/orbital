# 01 · Executive audit

**Orbital, 16 December 2026** · Commit `9c92257` · Read-only audit. No application code, data, configuration or deployment was changed.

Method:
- Five parallel read-only investigations: intelligence, security, agents and jobs, database and performance, product and UX.
- Consolidation, with the most serious findings re-checked by hand.
- The full test suite, typecheck and dependency audit run locally.
- Live health and status checks against the hosted server.
- Web research on competitors.

Evidence and file references are in 02–06.

---

## What Orbital actually is today

Orbital is a **broad, well-built personal knowledge workspace with an AI layer**. It runs as:
- a free Electron desktop app with an embedded database;
- an invite-only hosted web app;
- business workspaces with an unusually complete enterprise sign-in stack (Google/Apple, OIDC/SAML SSO, SCIM, TOTP, verified domains, legal hold, retention, AI policies).

The size of what exists:
- about 54,000 lines across server, React app, site and desktop;
- 27 engines, about 294 HTTP routes and 23 migrations;
- **151 tests that all pass**, and a clean typecheck.

The released product is the desktop app, v0.4.2. The hosted server is up, but **has no AI key and no email configured**. It runs on Render's free plan, and a cold start took 22 seconds during this audit.

Under the hood, the intelligence is **retrieve, then ask an LLM**. The "semantic" vectors that power retrieval, suggested connections, duplicate detection and memory dedup are **hashed word counts**, not a meaning model. They ignore "not" and "no", and they can't see non-Latin scripts. There is no entity resolution and no model of time. Chat citations are labels nobody checks.

## What it does exceptionally well

- **Grounding discipline where it exists.**
  - Extraction and memory keep an item only when its quote appears verbatim in the source.
  - Research drops statistics not found in the source text.
  - AI-suggested graph links never reach answers until a person confirms them.

  These are the right instincts, and rare.
- **Security fundamentals.** Hashed session tokens, CSRF on every mutation, AES-GCM secrets, a hardened Electron configuration, careful OAuth (PKCE, nonce, signature checks). No SQL injection was found, and no cross-workspace data access.
- **Breadth with consistency.** One codebase serves desktop, hosted and business with very few special cases. It is fully translated into five languages, and the job queue is durable.
- **Honest product copy**, mostly. The site labels what needs an AI key and what is beta. Exceptions are below.

## What is incomplete

- **Restricted collections were never built**, although the internal task list marks them done.
- **No hosted billing.** The desktop Pro licence exists but is switched off.
- **Connectors:** outbound webhooks only. Nothing reads Drive, M365 or Slack.
- **No onboarding.** Navigation is not responsive or mobile-ready.
- **The agent is a single LLM call** with four fixed actions. It has no tools, no run history and no per-run limits.
- **No backup has ever been restored.**
- **No measurement of AI quality.** The AI tests use canned replies.

## Biggest weaknesses

1. **Private conversations aren't private in shared workspaces.**
   - Any member can list other members' chat titles and opening messages.
   - Facts extracted from a person's private chat become shared memories in everyone's answers.

   (02 S1, S2.) The website promises the opposite.
2. **Account takeover paths.**
   - Whoever first registers the admin email becomes server admin.
   - Unverified accounts get adopted by SCIM/SSO.
   - SSO skips the user's own 2FA.

   (02 S3–S5.)
3. **Admin AI controls leak.** Scheduled maintenance ignores AI-off, spending caps and PII redaction (02 S6).
4. **The intelligence is shallower than the product says.** Lexical vectors, no entities, no time, unchecked chat citations (03).
5. **Too much surface.** 14 sidebar items, 5 chat modes, 2 editors, 4 ways to organise and 4 separate contradiction systems, for a team of one.

## Strongest opportunities

- **Knowledge that knows what changed** (04 Concept A). Nobody in the market centres on tracking how a person's or team's knowledge changes, with verified provenance. Orbital already holds the raw materials: quoted extraction, finding history, maintenance conflicts and confirmed edges.
- **Receipts.** Every sentence opens the exact passage that supports it, and unsupported claims are flagged. This is cheap relative to its trust value, and it is the first step toward the above.
- **Local-first as a wedge.** The free desktop app is the best private option once it has a real local embedding model.

## Readiness

| Use | Ready? |
|---|---|
| Personal desktop use (own AI key) | **Yes, with caveats**: unsigned builds, lexical retrieval |
| Hosted invite-only beta, personal workspaces | **Not yet**: AI and email not configured, free plan, untested backups, account takeover risk S3 |
| Business workspaces with more than one person | **No**: conversation privacy broken (S1, S2); no access control below the workspace |
| Paid customers | **No**: no hosted billing, AI cost per user unmeasured, legal pages unreviewed |
| Enterprise procurement | **No**: no penetration test, no SOC 2 readiness, no tested recovery |

## Monetization in brief

- Keep **Desktop Free** as the acquisition channel and sell **Desktop Pro** (already designed at $10/mo, $96/yr).
- Price **Hosted** and **Team** to include an AI allowance:
  - Team is per seat, plus a pooled AI allowance per workspace.
  - Enterprise is annual and comes later.
- On today's one-model setup, a moderately active hosted user is estimated at **about $7 a month in AI cost**, and up to $14 at the current 2M-token cap. That is an assumption to replace with measured data (COM-02). A $10 hosted plan would have little or no margin until cheap tasks move to a small model.
- Blockers before charging, in summary:
  - the Phase 1 P0 fixes;
  - hosted billing with cancellation and export;
  - measured costs;
  - reviewed legal pages;
  - a support channel.

  The full list is in 05 §Monetization.

## The three experiences that must become exceptionally good

1. **A grounded answer with receipts.** Ask; get an answer in which every citation opens the exact passage, and anything unsupported is flagged.
2. **The first ten minutes.** Sign up, add three things, ask one question, get a cited answer, with no setup jargon.
3. **Capture → organise → find in one Library.** One document model, one way to organise, one search, and change awareness on top.

## Most important recommendations

1. Fix conversation privacy and the account takeover paths before anything else (SEC-01 to SEC-05).
2. Make the admin AI controls real everywhere, and fix approval double-sends and job robustness (SEC-06, REL-01, REL-02).
3. Configure production properly: paid instance, email, AI key, verified database TLS, and a tested restore (REL-05, REL-06, SEC-08).
4. Build the evaluation harness and publish a baseline before changing any intelligence code (INT-01).
5. Then build receipts, real embeddings, claims and the change engine, in that order (INT-02 to INT-06).
6. Cut the navigation to six destinations and add onboarding (UX-01, UX-02).
7. Make the docs and the website match the code today (REL-07).

---

## Final answers

**1. Honest assessment.** Orbital is an impressively broad and carefully engineered prototype of a knowledge product. Its security basics are better than most early products. But it promises understanding while delivering keyword-level retrieval, and it promises privacy while leaking private chats within shared workspaces. It is ready for personal desktop use. It is not ready for teams or for payment. Its breadth is now its main risk.

**2. Single biggest weakness.** In shared workspaces, private conversations and the facts drawn from them are visible to other members. This breaks the core trust promise, and it is the one finding that would end a business relationship.

**3. Single biggest competitive opportunity.** Owning **how knowledge changes over time with proof**: what's current, what was replaced, what contradicts what, and which decisions now rest on outdated ground. Chat-first products aren't built around this, and it compounds with every week of use.

**4. Defining capability to build.** **"Knowledge that knows what changed"**: a dated, sourced claim record with entity resolution and a change engine, delivered first as **receipts** (verified, passage-linked citations), then as a "What changed" feed, then as decision traceability for teams.

**5. Five highest-priority engineering initiatives.**
1. Conversation and memory privacy in shared workspaces (SEC-01, SEC-02).
2. Account takeover closure: verified admin, SCIM/SSO adoption, SSO + 2FA (SEC-03 to SEC-05).
3. AI policy enforcement and job/approval correctness (SEC-06, REL-01, REL-02).
4. Evaluation harness with a baseline (INT-01).
5. Real multilingual embeddings plus verified citations (INT-02, INT-04).

**6. First action for the owner.** Today:
- rotate the secrets that were pasted into chat;
- confirm your admin account exists and is verified on the hosted server;
- change the "conversations stay private" wording until SEC-01 and SEC-02 ship.

All three take under an hour and close the worst exposure before any code changes.

## If Orbital were my company, what I would refuse to compromise on

- **A privacy promise is either true or not made.**
- **Every claim the product makes is backed by a measured number**, whether that's "understands", "verified" or "learns".
- **No agent acts on unconfirmed knowledge or without permission.**
- **Depth over breadth**: no new destination ships until the three core experiences above are excellent.
