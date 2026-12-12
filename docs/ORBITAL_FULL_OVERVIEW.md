# Orbital: everything built so far (full overview)

_Written 11 December 2026. This document describes the whole project: what Orbital is, every feature, how it's built, what shipped when, decisions made, what's blocked and known gaps._
_It's meant for a person or an AI agent reviewing the project to suggest what to add next. Section 15 lists the ideas we already have._

---

## 1. What Orbital is

**Orbital** ("Your intelligence. Compounding.") is a desktop app for Mac, Windows and Linux. It also has a web/server mode. It works as a personal and team "second brain":

- Every conversation, note, document, research session and project feeds a private knowledge base.
- The knowledge base remembers what matters, connects ideas, researches with cited sources, and turns what you know into opportunities.
- **Local-first:** in the desktop app, all data stays on the user's computer in an embedded database. Nobody has an account on our side.
- **AI is optional and bring-your-own-key:** users paste their own Anthropic key in Settings → AI & research. Without a key, Orbital still works as a knowledge base: chat answers from your own notes, and search, reminders, projects and so on all work. Offering built-in paid AI was considered and **declined**.
- **Signature visual: "the Core".** Tens of thousands of WebGL particles start as a colored knowledge graph and pull into an orb. The orb is animated by what the app is really doing (thinking, researching, learning, connecting, voice). It was called "Neural Core" until 0.4.0.
- **Website:** https://orbitalai.us (GitHub Pages; the domain was bought on Cloudflare).
- **Code:** github.com/zaybaker132-spec/orbital (branch `main`; `production-hardening` mirrors it).

## 2. Status right now

| | |
|---|---|
| Latest published release | **v0.4.1** (11 Dec 2026), with installers for Mac (Apple chip and Intel), Windows and Linux |
| Updates | From 0.4.0 on, the app shows an "Update available: Update now / Later" card. Windows and Linux AppImage install updates automatically. Macs download by hand until the app is Apple-signed |
| Tests | 107 automated tests passing, on both the embedded database (PGlite) and real PostgreSQL 16 with pgvector |
| Security checks | Typecheck clean, 0 known vulnerabilities in production dependencies; all 232 API routes fuzzed with no 500 errors |
| Orbital Pro (payments) | Built but **switched off** (`PRO_ENABLED = false` in `desktop/main.cjs`) until Stripe is set up |
| Code signing | None yet: Mac is ad-hoc signed, Windows is unsigned, so both show first-launch warnings |
| Website | Live. Full-screen hero with the Core as a knowledge map, download buttons, a one-line Mac installer, Privacy and Terms pages |

## 3. Tech stack and where things live

- **Server:** Node 22 + Express + TypeScript (run with `tsx`). Every route is validated with zod.
- **Database:** PostgreSQL with pgvector. The desktop app and default dev setup use embedded **PGlite**, stored in a data folder. Setting `DATABASE_URL` uses a real Postgres (Supabase was planned for hosting). Migrations are in `server/db/migrations/001…018` and only ever add to the schema.
- **Front end:** React + Vite + Tailwind + zustand. Charts and graphs use d3-force; the Core uses three.js with custom shaders (`src/neural/`).
- **Desktop:** Electron 45 (`desktop/main.cjs`, `desktop/preload.cjs`), packaged with electron-builder (`electron-builder.yml`). Updates use electron-updater from GitHub Releases.
- **AI:** Anthropic SDK behind a provider interface (`server/ai/`). Without a key, the provider is "none".
- **On-device speech:** Whisper (base) through Transformers.js and ONNX Runtime (WebAssembly). The model (about 80 MB) downloads once; the server proxies and caches it from Hugging Face.
- **Collaborative editing (Papers):** Yjs.
- **Background jobs:** a Postgres-backed job queue (`server/lib/jobs.ts`) with retries, backoff, a heartbeat, takeover of stuck jobs, and permanent failure for unknown job types.
- **Languages:** English, Spanish, French, Portuguese and German.
  - Catalogs: `scripts/i18n/*.txt` + `ids.json`.
  - Rebuild with `node scripts/i18n-build.cjs`; find untranslated text with `node scripts/i18n-extract.cjs`.
  - The AI also answers in the user's language.
- **Website:** static files in `site/`, deployed to GitHub Pages by `.github/workflows/site.yml` on every push to `main` that changes `site/`.
- **Installers:** built by `.github/workflows/desktop.yml` when a GitHub Release is published. It runs the tests, builds on real macOS, Windows and Linux runners, and attaches the files. It also keeps the previous release as "latest" until the new installers are attached, so download links never break.
- **Paid license service:** a Cloudflare Worker in `license-server/worker.js` that handles Stripe Checkout, HMAC-signed license keys, verification and the customer portal. It isn't deployed yet.

Main folders: `server/engines/` (logic), `server/routes/` (API), `src/pages/` (screens), `src/components/`, `shared/` (code used by both server and app), `desktop/`, `site/`, `docs/`, `scripts/`, `license-server/`.

Existing docs worth reading: `docs/ARCHITECTURE.md`, `BACKEND_ARCHITECTURE.md`, `API_DOCUMENTATION.md`, `DATABASE_DOCUMENTATION.md`, `EVERYDAY.md`, `RESEARCH.md`, `BUSINESS.md`, `PAPERS.md`, `MEETINGS.md`, `ENVIRONMENT.md`, `DESKTOP.md`, `BILLING.md`, `LANGUAGES.md`, `SECURITY_AUDIT.md`, `PRODUCTION_READINESS.md`, `TEST_RESULTS.md`, `WHERE_WE_LEFT_OFF.md`.

## 4. Every feature, by area

### Chat and AI
- **Chat modes:** Standard, Deep Research, Deep Thinking, Opportunity and Learning, each with its own approach.
- **Grounded answers:** answers cite the memories, notes and sources they drew on, shown in a context panel on the right.
- **Without an AI key:** chat answers from your own knowledge base and says so honestly.
- **Answer actions:** copy, **read aloud** (new in 0.4.1; uses the voice chosen in Settings; press again to stop), save as a note, research further, and helpful / not helpful ratings.
- **Typed reminders:** "remind me to…" in chat creates a reminder.
- **AI usage:** metered with limits; errors are explained in plain language.

### Memory and knowledge
- **Knowledge:** notes and documents with tags. Memories are extracted from conversations and wait for review.
- **Connections:** a force-directed graph of concepts, notes, documents, memories, findings, research, projects and opportunities. Orbital suggests links you confirm or reject; possible contradictions are marked in amber. Nodes are solid dots in the Core's colours (one per kind). The graph grows in, oldest first, the first time it opens in a session, and new knowledge pops in; a timeline replays the growth or shows the graph on any past day (0.4.2).
- **Universal search:** across everything at once.
- **File intelligence:** reads Word, Excel, images and scanned PDFs (with OCR).
- **Web clipper:** save pages into Knowledge.
- **Knowledge health:** a daily check for stale notes, duplicates, conflicting memories, unfinished ideas and stalled opportunities. Each finding can become a reminder, be snoozed or be dismissed.

### Research
- **Deep research:** cited sources from Wikipedia, OpenAlex and AI web search.
- **Source intelligence:** scores each source.
- **Contradiction lab:** shows where sources disagree.
- **Research lineage:** tracks where findings came from.
- **Hypotheses:** test a claim against the evidence.
- **Living research documents:** reports you can refresh with new findings.
- **Knowledge extraction:** findings from research join the knowledge graph.

### Papers (documents)
- A Google Docs-style editor with live co-editing (Yjs), version history, comments and AI writing help.
- Download as PDF, Word, Markdown, plain text or web page.

### Projects
- Projects with tasks, milestones, a deadline and progress.
- A GitHub-style activity grid, and a "Continue where you left off" brief.
- Links from a project to discuss it with Orbital, research for it, or focus on it.

### Everyday tools
- **Reminders:**
  - Keep working with the window closed: Orbital stays in the menu bar or tray and shows system notifications, with a count on the Dock/taskbar icon.
  - Repeating reminders: daily, weekdays, chosen days, every N weeks, monthly or yearly, with an end date; safe across time zones and daylight-saving changes.
  - Plain-English input with no AI needed, e.g. "pay rent every month on the 1st".
- **Focus mode:** a focus timer.
- **Learning mode:** a chat mode for studying a topic.
- **Import from school:** assignments from Google Classroom, Canvas, Moodle, Schoology or Outlook.
  - Works from an iCal link that stays in sync, or from a .ics or .zip file.
  - Each class becomes a project and each assignment a task, with a reminder the evening before.
- **Voice:**
  - Talk to Orbital in a full-screen voice conversation: it listens, answers and speaks, and the orb animates with it.
  - Dictate in Papers, and turn recordings into text.
  - Speech recognition runs on the computer (Whisper); spoken answers use the system voices.
- **Media library:** screenshots, screen/voice/camera recordings, uploads and meeting recordings. Play them back, search, rename, download and transcribe.
- **Meetings:** video meetings joined by code, connecting people directly (WebRTC), with recording that everyone in the meeting can see is on.

### Your environment
- **Dashboards:** custom dashboards built from 18 widgets; several dashboards and templates.
- **Look and layout:** choose the start page, reorder or hide sidebar sections, and pick an accent color, Core colors, a background and text size. Light and dark themes.
- **Sidebar:** clock and weather (location found from the time zone, or exact with permission), recently viewed, and favorites.
- **Polish:** the intro screen (the wordmark assembles from particles), cards that glow on hover, the ⌘K command palette and keyboard shortcuts.

### Business and team
- **Workspaces** with the roles owner, admin, member and viewer; invites; business context; private conversations.
- **Automations:** morning briefings, monitors (recurring research) and an operations agent that proposes actions.
- **Safeguards:** approvals before anything leaves Orbital, and an audit log.
- **Integrations:** signed webhook connectors (Slack, Teams, Zapier, Make, n8n) and a public API (`/api/v1`) with workspace tokens.
- **Opportunities:** a pipeline of opportunities, with AI discovery.
- **Operations page:** jobs, failures and retries.

### Accounts and security
- Passwords hashed with scrypt, hashed sessions, lockout after repeated failures, password reset (by email in server mode, from inside the app on desktop), and revoking sessions.
- Sign in with Google and Apple on the hosted web version, switched on by the server owner's keys (docs/SIGN_IN.md). An existing email is never joined to a Google/Apple login automatically; its owner connects it from Settings.
- Roles enforced on the server; CSRF protection, secure cookies, security headers and HSTS.
- Account deletion (password-confirmed) and a JSON export of your data.
- Waitlist and invite-only sign-up for the hosted web version, with consent, confirmation, unsubscribe and admit.
- Logs: JSON with request IDs, secrets removed, an error-alert webhook, a readiness check and an admin status page.

### Orbital Pro (built, switched off)
- A 14-day trial of everything; after that the core stays free.
- Pro costs **$10/month or $96/year** and unlocks deep research and hypotheses, meetings and recordings, the Media library, opportunity discovery, automations and knowledge-health scans.
- Past work always stays readable.
- In the app: Settings → Plan, an upgrade window, a trial badge in the sidebar and license key activation.
- A pricing section for the website is ready on the branch `site-pricing`; it needs updating to the new hero design before it goes live.

## 5. The desktop app specifically
- **Tray / menu bar mode:** Orbital keeps running in the background, can open at login, and handles `orbital://` links.
- **Notifications:** native system notifications, triggered from the main process.
- **First run:** a new install opens on "Create your Orbital", and a forgotten password can be reset inside the app.
- **Updates:** the update card is described in section 2. A system notification also appears if an update arrives while the window is closed.
- **Data folder:** Mac `~/Library/Application Support/Orbital`, with the equivalent folder on Windows and Linux.

## 6. The website (orbitalai.us)
- **Top of the page:** a full-screen, mindcorpus-style design. The live Core stays a spread-out knowledge map on the right, with a big bold "Your intelligence. Compounding." at the bottom left, plus the Download for Mac / Windows buttons.
- **Downloads:** the buttons start the installer directly, with no GitHub page in between. Short links: `/download/mac`, `/download/mac-intel`, `/download/windows`, `/download/linux`. The page detects Apple chip vs Intel Macs and shows a "download started" box.
- **One-line Mac installer:** `curl -fsSL https://orbitalai.us/install.sh | bash` installs the right build with no Gatekeeper warning.
- **Other sections:** the tour, features, business, the 31-second intro film, and the download section with first-launch steps.
- **Pages:** Privacy (`privacy.html`) and Terms (`terms.html`; plain-language, not legal advice, needs review before charging money).
- **Search engines:** `sitemap.xml`, `robots.txt` and SEO basics are in place, but the site hasn't been submitted to Google or Bing yet.

## 7. Timeline (what shipped when)
- **Nov 18:**
  - Initial build: the waitlist, video meetings and the Core.
  - Everyday tools: voice, search, file intelligence, project tracking, reminders, the web clipper, learning and focus.
  - Research intelligence, knowledge maintenance, and four extra languages.
- **Nov 19:**
  - Papers (live co-editing) and preparation for hosting (Supabase, Render, invite-only).
  - Production hardening: security fixes, email, AI metering, operations, tests.
  - Electron 45, release automation and the public website. **0.3.0, then 0.3.1.**
- **Nov 20:**
  - Light and dark themes, the Outfit wordmark, the intro screen and the showcase film.
  - Dashboards and widgets, card glow, clock and weather, recently viewed and favorites (**0.3.2–0.3.4**).
  - Media library (**0.3.5**); background, repeating and plain-English reminders (**0.3.6**).
- **Nov 22:** orbitalai.us; on-device voice (**0.3.7**); fixes from a new-user walkthrough (**0.3.8**).
- **Nov 24:** Orbital Pro billing; orb voice animations and an "Orb lab"; the where-we-left-off doc.
- **Nov 28:** **0.3.9** published with Pro off; auto-updates.
- **Dec 2:** Import from school; **0.4.0** prepared.
- **Dec 4:**
  - The "Flux handoff" features were added (Discoveries, Data flow, a network look for Connections), then **removed at the owner's request**. The bug fixes found while adding them were kept.
  - Backend test: three bugs found and fixed.
  - The Update now / Later card, and the "Neural Core" → "Core" rename.
  - A safer release process. **0.4.0 published.**
- **Dec 11:**
  - Read aloud, the one-line Mac installer, the Terms page and the website redesign.
  - **0.4.1 published** (by the owner).

## 8. Decisions already made (don't re-ask)
- **AI:** bring your own key only; no built-in paid AI.
- **Payments:** Stripe. Pro unlocks features, not AI. A 14-day trial, then $10/month or $96/year.
- **Distribution:** website downloads, not app stores. Files are hosted on GitHub Releases, but visitors never see GitHub.
- **Domain:** orbitalai.us. Cloudflare DNS only (grey cloud), served by GitHub Pages.
- **Removed and not wanted back:** Discoveries, Data flow, and the Flux "orbital network" look for Connections. Connections keeps its original force-directed graph.
- **Name:** the feature is called **Core**, not "Neural Core".

## 9. Blocked on the owner (needs their accounts)
1. **Rotate the leaked keys:** an Anthropic key and a Supabase secret key were pasted into a chat earlier. They have never been in the code or git history; this was checked.
2. **Check GitHub Pages:** the custom domain should be `orbitalai.us` with Enforce HTTPS on.
3. **Google Search Console and Bing:** verify the site and submit the sitemap. Also fill in the GitHub repo's About section and write launch posts (Product Hunt, Reddit, Hacker News, AlternativeTo).
4. **Stripe and Cloudflare license service:** set up and test, then switch Pro on and merge `site-pricing` (steps in `docs/BILLING.md`).
5. **Optional:**
   - Apple Developer ID ($99/year): removes the Mac warning and enables Mac auto-updates.
   - Windows code signing.
   - A contact email `hello@orbitalai.us` (Cloudflare Email Routing).
6. **For the hosted web version only:** email (Resend) for resets and invites, backups with a test restore, and a live staging check on Render + Supabase.

## 10. Known gaps, limits and stale docs
- **Never tested live:** real Stripe payments, a real AI provider, real email sending. They're only tested with mocks.
- **Single server instance:** rate limits, live events and meeting rooms are kept in memory, so the hosted version must run one instance.
- **No MFA, SSO (SAML/OIDC) or SCIM.**
- **Business gaps:** a single AI key for the whole server (no per-workspace keys), no seat-based billing, no compliance work (SOC 2 etc.).
- **Meetings:** no phone dial-in, breakout rooms or waiting room.
- **Mac auto-updates** need Apple signing.
- **Stale docs:**
  - `README.md`: the "Open Orbital" install steps (old zip + `install-mac.sh`), "Settings → Desktop" for the AI key, and "Neural Core" wording.
  - `docs/PRODUCTION_READINESS.md`: still says Electron 33 is a FAIL (it's Electron 45 now).
  - `docs/MEETINGS.md`: says there's "no recording" (recording exists since 0.3.5).
- **Leftover database tables:** `discoveries` and the job-stage columns from migration 018 are unused but kept, because migrations must never be removed.

## 11. Ideas we already have (candidates for an agent to weigh)
- **Google Classroom Takeout import:** needs a real export sample to build against.
- **More orb animations:** a "knock" when a reminder is due, a bloom for focus, a spark when a memory is saved.
- **Native integrations:** Google Drive, Notion and Gmail ingestion; a native Slack app; Google Calendar two-way sync.
- **A mobile companion** (iOS/Android) for quick capture and reminders, syncing over the local network or the hosted version.
- **Optional end-to-end-encrypted sync** between a user's own computers.
- **A browser extension** for the web clipper.
- **Security:** MFA for the hosted version.
- **Business:** per-workspace AI keys and usage reports, and seat billing.
- **Onboarding:** a sample workspace and a guided first-run tour.
- **Templates:** for Papers, projects and dashboards.
- **Data portability:** export to Markdown or Obsidian, and import from Notion, Obsidian, Apple Notes and Evernote.
- **Accessibility:** an audit (keyboard paths, screen-reader labels on the Core, reduced-motion behavior).

## 12. Rules any agent working on Orbital must follow (set by the owner)
- Do not deploy or change production infrastructure without explicit authorization.
- Never delete production data to resolve a migration issue (migrations only add).
- Never put secrets in source code, front-end bundles, logs or API responses.
- Never claim an email was delivered when it wasn't.
- Don't claim something is fixed without testing it.
- Use isolated test data; never run destructive tests against production.
- Don't give Orbital a passing production-readiness verdict while critical security issues or essential functions remain unresolved. Today the main one is the leaked keys, until they're rotated.
- Keep all five languages translated when adding UI text.
- Every change should pass `npm run typecheck` and `npm test`.

## 13. How to run it
```bash
npm install
npm run dev        # web app at http://localhost:5173, API at :8787
npm run desktop    # the desktop app
npm test           # all tests (set TEST_DATABASE_URL to run against real Postgres)
```
Releases: publish a GitHub Release with a new tag (for example `v0.4.2`) and the notes from `.github/release-notes.md`. The installers build and attach automatically in about 20 minutes. Bump `version` in `package.json` first.
