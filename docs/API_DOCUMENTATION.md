# API documentation

All endpoints are JSON over HTTPS on the same origin as the app. This file lists every route; request and
response shapes for the important ones are noted, and the zod schemas in `server/routes/*.ts` are the
source of truth for the rest.

## Conventions

- **Auth:** session cookie `orbital_session` (set by signup/login/reset). Routes under `/api` need a signed-in
  user unless listed as public (`/api/health*`, `/api/auth/signup|login|password/forgot|password/reset|me`, `/api/public/*`).
- **CSRF:** every non-GET request must send `x-orbital-request: 1`.
- **Workspace:** send `x-orbital-workspace: <id>`; default is the personal workspace. Membership and role are
  checked on every request. `[admin]`/`[owner]` below = minimum role. Viewers can only read.
- **Server admins:** `/api/admin/*` needs an account listed in `ORBITAL_ADMIN_EMAILS` (401 signed out, 403 otherwise).
- **Errors:** `{error: string, code?: string}` with the HTTP status. Codes include `invalid_input` (400),
  `unauthenticated` (401), `csrf` and `forbidden` (403), `not_found` and `workspace_not_found` (404), `rate_limited` / `account_throttled` (429),
  `email_unavailable` (503), `server_error` (500, with `requestId` only).
- **Request ids:** every response has `x-request-id`; send your own (8–64 of `[A-Za-z0-9_-]`) to correlate.
- **Language:** `accept-language` or the user's setting chooses the language of messages and AI output.
- **Deletes** are idempotent: deleting something that isn't yours (or doesn't exist) changes nothing and returns 200.
- **Rate limits** (per user unless noted): sign-in 20/15 min/IP, password reset 6/h/IP, waitlist 8/h/IP, chat 20/min,
  research 30/h, upload 20/min, clip 30/min, Papers AI 30/min, transcription 40/min, token API 120/min/token.

## Health

| Method | Path | Notes |
|---|---|---|
| GET | /api/health | Liveness. Always plain http-allowed for platform probes. `ai.problem` says in words why AI is off or likely to fail (no key, `AI_PROVIDER=none`, wrong kind of key), or null; it never includes any part of a key. |
| GET | /api/health/ready | Readiness: pings the database. 503 if unreachable. Use as the load-balancer health check. |

## Auth, account, chat, memory, graph

Prefix: `/api/auth/*` for the first block (signup…sessions/revoke-others, me), `/api/*` for the rest.

| Method | Path | Role | Notes |
|---|---|---|---|
| POST | /signup |  | `{email, password}` (10–200 chars). 201 + session cookie. 403 when sign-up is invite-only and the email wasn't let in. |
| POST | /login |  | `{email, password}`. 401 `bad_credentials`; 429 `account_throttled` after 8 failures in 15 min; 429 per-IP limit. |
| POST | /logout |  |  |
| PATCH | /me |  |  |
| POST | /password |  | `{current, next}`. Signs out other sessions, voids reset links. |
| POST | /password/forgot |  | `{email}`. 200 with the same message whether or not the account exists; 503 `email_unavailable` if email or ORBITAL_PUBLIC_URL isn't configured; 502 `email_failed` if the send failed. 6/hour/IP. |
| POST | /password/reset |  | `{token, password}`. One use, 1 h. Signs out every device, then signs in. 400 `invalid_token`. |
| GET | /sessions |  |  |
| POST | /sessions/revoke-others |  |  |
| GET | /me |  | The user, workspaces, language, `serverAdmin`; `passwordReset` availability when signed out. |
| GET | /events |  | Server-Sent Events for live updates in the current workspace. |
| GET | /conversations |  |  |
| POST | /conversations |  |  |
| GET | /conversations/:id |  |  |
| PATCH | /conversations/:id |  |  |
| DELETE | /conversations/:id |  |  |
| POST | /conversations/:id/messages |  | Streams the answer as Server-Sent Events. 20/min/user. Refused with the allowance message when the workspace's monthly AI tokens are used. |
| GET | /memories |  |  |
| POST | /memories |  |  |
| PATCH | /memories/:id |  |  |
| DELETE | /memories/:id |  |  |
| POST | /memories/merge |  |  |
| GET | /graph |  |  |
| GET | /graph/layers |  | Counts per source, the unlinked count and monthly history for the Core layers chart |
| GET | /graph/layers/:layer/items |  | One layer's items (`?q=`, `?limit=` up to 400), each with its link counts, plus the confirmed links between them |
| GET | /graph/unlinked |  | Items with no confirmed link, each with up to 3 candidates (Link up) |
| POST | /edges/dismiss |  | Remember that two items aren't related |
| GET | /nodes/:id |  |  |
| POST | /nodes |  |  |
| PATCH | /nodes/:id |  |  |
| DELETE | /nodes/:id |  |  |
| POST | /nodes/:id/suggest |  |  |
| POST | /edges |  |  |
| PATCH | /edges/:id |  |  |
| DELETE | /edges/:id |  |  |
| POST | /feedback |  |  |

## Documents, research, projects, opportunities, account

Prefix: `/api`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | /folders |  |  |
| POST | /folders |  |  |
| PATCH | /folders/:id |  |  |
| DELETE | /folders/:id |  |  |
| GET | /collections |  |  |
| POST | /collections |  |  |
| DELETE | /collections/:id |  |  |
| PUT | /collections/:id/documents/:docId |  |  |
| DELETE | /collections/:id/documents/:docId |  |  |
| GET | /documents |  |  |
| GET | /tags |  |  |
| POST | /documents |  |  |
| GET | /documents/:id |  |  |
| PATCH | /documents/:id |  |  |
| DELETE | /documents/:id |  |  |
| GET | /documents/:id/related |  |  |
| POST | /documents/upload |  | multipart `file` (≤ MAX_UPLOAD_MB), optional `projectId`, `folderId`. Text is extracted from PDF, Word, Excel, images (OCR). |
| GET | /documents/:id/file |  | The original upload, served with its detected type, `nosniff`, `default-src 'none'`. |
| POST | /clip |  |  |
| POST | /documents/from-message |  |  |
| GET | /research |  |  |
| POST | /research |  |  |
| GET | /research/:id |  |  |
| POST | /research/:id/retry |  |  |
| DELETE | /research/:id |  |  |
| POST | /research/:id/save-note |  |  |
| GET | /projects |  |  |
| POST | /projects |  |  |
| GET | /projects/:id |  |  |
| PATCH | /projects/:id |  |  |
| DELETE | /projects/:id |  |  |
| POST | /projects/:id/links |  |  |
| DELETE | /projects/:id/links/:type/:itemId |  |  |
| GET | /projects/:id/brief |  |  |
| POST | /projects/:id/tasks |  |  |
| PATCH | /tasks/:id |  |  |
| DELETE | /tasks/:id |  |  |
| POST | /projects/:id/milestones |  |  |
| PATCH | /milestones/:id |  |  |
| DELETE | /milestones/:id |  |  |
| GET | /opportunities |  |  |
| POST | /opportunities/discover |  |  |
| POST | /opportunities |  |  |
| PATCH | /opportunities/:id |  |  |
| POST | /opportunities/:id/validate |  |  |
| POST | /opportunities/:id/refresh-evidence |  |  |
| POST | /opportunities/:id/plan |  |  |
| DELETE | /opportunities/:id |  |  |
| GET | /dashboard/tasks |  | Open tasks across the workspace's active and paused projects, soonest due first (max 12), with `overdue` and `project_name`. `?today=YYYY-MM-DD`. |
| GET | /growth |  |  |
| GET | /growth/maintenance |  |  |
| PATCH | /gaps/:id |  |  |
| POST | /gaps/:id/research |  |  |
| GET | /search/all |  |  |
| GET | /search |  |  |
| PUT | /preferences |  | Partial update of your preferences. `environment` (dashboards, layout, theme) is replaced whole and strictly validated: see docs/ENVIRONMENT.md. |  |
| GET | /export |  | Everything in the workspace as a JSON download. |
| POST | /account/delete |  | `{confirm: "DELETE", password}`. Deletes the user, their personal workspace and sessions. 401 on a wrong password. |

## Papers (live documents)

Prefix: `/api`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | /docs |  |  |
| POST | /docs |  |  |
| GET | /docs/:id |  |  |
| POST | /docs/:id/seed |  |  |
| POST | /docs/:id/sync |  | Yjs update exchange (base64). Viewers may read only. |
| POST | /docs/:id/awareness |  |  |
| PUT | /docs/:id/snapshot |  |  |
| PATCH | /docs/:id |  |  |
| POST | /docs/:id/star |  |  |
| POST | /docs/:id/copy |  |  |
| DELETE | /docs/:id |  |  |
| GET | /docs/:id/versions |  |  |
| GET | /docs/:id/versions/:vid |  |  |
| POST | /docs/:id/versions |  |  |
| PATCH | /docs/:id/versions/:vid |  |  |
| GET | /docs/:id/comments |  |  |
| POST | /docs/:id/comments |  |  |
| PATCH | /docs/:id/threads/:tid |  |  |
| DELETE | /docs/:id/comments/:cid |  |  |
| POST | /docs/:id/assist |  |  |

## Team workspaces, members, invites, tokens, connectors, automations

Prefix: `/api`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | /workspaces |  | Every workspace you belong to, for the workspace chooser: `id, name, kind, role, created_at, members, items, projects, last_active` (last change to its knowledge or projects; `null` if empty). |
| POST | /workspaces |  | Create a team (business) workspace; you become its owner. |
| GET | /workspace |  |  |
| PATCH | /workspace | admin |  |
| DELETE | /workspace | owner | `{confirm: <workspace name>}`. Owners; team workspaces only. |
| GET | /workspace/members |  |  |
| PATCH | /workspace/members/:userId | admin |  |
| DELETE | /workspace/members/:userId |  |  |
| GET | /workspace/invites | admin |  |
| POST | /workspace/invites | admin |  |
| DELETE | /workspace/invites/:id | admin |  |
| POST | /invites/accept |  |  |
| GET | /workspace/tokens | admin |  |
| POST | /workspace/tokens | admin |  |
| DELETE | /workspace/tokens/:id | admin |  |
| GET | /connectors |  |  |
| POST | /connectors | admin |  |
| PATCH | /connectors/:id | admin |  |
| DELETE | /connectors/:id | admin |  |
| POST | /connectors/:id/test | admin |  |
| GET | /automations |  |  |
| POST | /automations | admin |  |
| PATCH | /automations/:id | admin |  |
| DELETE | /automations/:id | admin |  |
| POST | /automations/:id/run | admin |  |
| GET | /actions |  |  |
| POST | /actions/:id/approve | admin |  |
| POST | /actions/:id/reject | admin |  |
| GET | /audit | admin |  |

## Reminders, nudges, focus, voice

Prefix: `/api`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | /reminders |  | Your reminders: scheduled, fired, and finished this week. Repeating series have `repeat` and `time_zone`; the reminders they create have `series_id`. |
| POST | /reminders |  | `{ title?, note?, dueAt, itemType?, itemId?, repeat?: { freq: daily\|weekdays\|weekly\|monthly\|yearly, interval?: 1–99, days?: [0–6], until?: YYYY-MM-DD }, timeZone? }`. `timeZone` (IANA) is required with `repeat`. |
| PATCH | /reminders/:id |  | `{ title?, note?, dueAt?, status?: done\|dismissed, repeat?: rule\|null, timeZone? }`. `repeat: null` stops a series (its next time stays as a one-off). |
| DELETE | /reminders/:id |  |  |
| GET | /nudges |  |  |
| POST | /nudges/dismiss |  |  |
| GET | /focus |  |  |
| POST | /focus |  |  |
| PATCH | /focus/:id |  |  |
| POST | /focus/:id/end |  |  |
| GET | /voice/config |  |  |
| POST | /voice/transcribe |  |  |
| POST | /conversations/:id/remember |  |  |
| GET | /activity/calendar |  |  |

## Research intelligence, hypotheses, extraction, maintenance

Prefix: `/api`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | /research/:id/lineage |  |  |
| POST | /research/:id/assess |  |  |
| POST | /research/:id/freshness |  |  |
| POST | /research/:id/refresh |  |  |
| POST | /edges/:id/investigate |  |  |
| GET | /hypotheses |  |  |
| POST | /hypotheses |  |  |
| GET | /hypotheses/:id |  |  |
| PATCH | /hypotheses/:id |  |  |
| DELETE | /hypotheses/:id |  |  |
| POST | /hypotheses/:id/test |  |  |
| POST | /hypotheses/:id/next-test |  |  |
| GET | /theses |  | Optional `?subjectType=` and `?subjectId=` |
| POST | /theses | member | `mode: "ai"` (Orbital writes it; a count-based check without AI, for the workspace or a project) or `mode: "user"` (your own points) |
| GET | /theses/:id |  | Includes where any tasks made from its points stand |
| PATCH | /theses/:id | member | Title and statement |
| DELETE | /theses/:id | member |  |
| POST | /theses/:id/points | member | Add a point |
| PATCH | /theses/:id/points/:pid | member | Status (open, done, dismissed), kind, text, detail |
| DELETE | /theses/:id/points/:pid | member |  |
| POST | /theses/:id/points/:pid/task | member | Turn a point into a project task |
| POST | /theses/:id/review | member | Needs AI: a verdict on each of your points, plus what you left out |
| POST | /theses/:id/revisit | member | Write it again from what the workspace holds now, keeping what still stands |
| POST | /documents/:id/extract |  |  |
| GET | /documents/:id/extraction |  |  |
| GET | /maintenance |  |  |
| POST | /maintenance/scan |  |  |
| POST | /maintenance/:id/apply |  |  |
| POST | /maintenance/:id/undo |  |  |
| POST | /maintenance/:id/dismiss |  |  |

## Meetings (WebRTC signalling)

Prefix: `/api`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | /meetings/config |  |  |
| POST | /meetings |  |  |
| GET | /meetings |  |  |
| GET | /meetings/:code |  |  |
| GET | /meetings/:code/stream |  |  |
| POST | /meetings/:code/signal |  |  |
| POST | /meetings/:code/state |  |  |
| POST | /meetings/:code/chat |  |  |
| POST | /meetings/:code/lock |  |  |
| POST | /meetings/:code/remove |  |  |
| POST | /meetings/:code/end |  |  |

## Waitlist

Prefix: `/api/public/waitlist*` (no account) and `/api/admin/waitlist*` (server admins)

| Method | Path | Role | Notes |
|---|---|---|---|
| POST | /waitlist | public | `{email, persona, remember[], scale, aiTools[], notesApps[], computers[], devices[], heardFrom, consent: true, …}`. 201 `{position, confirmation: sent|already_confirmed|not_configured|failed}`. 8/hour/IP. A filled `website` field (honeypot) is silently dropped. |
| GET | /waitlist/confirm | public | `?token=` from the email. HTML page. |
| GET | /waitlist/unsubscribe | public |  |
| POST | /waitlist/unsubscribe | public | RFC 8058 one-click (no cookie or CSRF header needed). GET shows a page. |
| GET | /admin/waitlist | server admin |  |
| POST | /admin/waitlist/:id/admit | server admin | Lets the person sign up; emails them. `{notification: sent|failed|not_configured|unsubscribed}`. |
| GET | /admin/waitlist.csv | server admin | CSV export; formula-looking cells are neutralised. |

## Operations

Prefix: `/api`

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | /workspace/ai-usage | admin | This month: requests, failed, tokens `{input, output, cacheRead, cacheWrite}`, `costUsd` (estimate at list price), `cap`, `byFeature[]`. |
| GET | /admin/ai-usage | server admin | Same, across the server, plus `byWorkspace[]`. Server admins. |
| GET | /admin/status | server admin | Database ping, job counts, email/AI configuration, security settings, process memory. No secrets. |
| GET | /admin/jobs/failed | server admin | Last 100 failed jobs (type, attempts, error), without payloads. |
| POST | /admin/jobs/:id/retry | server admin | Requeues a failed job. 404 if it isn't failed. |
| POST | /admin/housekeeping | server admin | Runs retention now. `{removed: {table: count}}`. |

## Media

| Method | Path | Notes |
|---|---|---|
| GET | /api/media | `?kind&type=image|video|audio&q=` newest first (max 500). |
| POST | /api/media | Body = the file (Content-Type = its type); `?kind&title&duration&width&height&meeting`. Streams into 1 MiB pieces. 413 `too_large` / `quota`, 415 unsupported types. 30/min. |
| GET | /api/media/usage | `{used, quota, maxFile, transcription}` |
| GET | /api/media/:id · /file · /thumbnail | Metadata; the file with Range support (`?download=1` to save); JPEG preview. |
| PUT | /api/media/:id/thumbnail | JPEG ≤ 300 KB. |
| PATCH / DELETE | /api/media/:id | Rename / transcript; delete (whoever added it, or an admin). |
| POST | /api/media/:id/transcribe | Speech to text for recordings ≤ 25 MB (needs a transcription service). |

## Weather

| Method | Path | Notes |
|---|---|---|
| GET | /api/weather/places | `?q=` (2–100 chars) `&lang=en|es|fr|pt|de` → `[{name, region, country, lat, lon}]` (max 6). Cached 24 h. 30/min. |
| GET | /api/weather | `?lat&lon&unit=c|f` → `{temperature, code (WMO), isDay, unit, high, low, timezone}`. Coordinates rounded to 0.01°; cached 10 min. 502 `weather_unavailable` when Open-Meteo is down. |

## Identity: email confirmation and two-factor sign-in

Prefix: `/api/auth`

| Method | Path | Notes |
|---|---|---|
| POST | /login, /signup, /reset | When the account has two-factor sign-in, these return `{twoFactor: true}` and set a short-lived second-step cookie instead of signing in. |
| POST | /login/2fa | `{code}` (6 digits) or `{recovery}`. 401 `bad_code`, 401 `mfa_expired` (start again). A code works once. |
| GET | /2fa | `{enabled, recoveryCodesLeft}` |
| POST | /2fa/setup | `{password}` → `{secret, uri}` for the authenticator app. |
| POST | /2fa/enable | `{code}` → `{recoveryCodes[10]}` (shown once). |
| POST | /2fa/recovery-codes | `{code}` (a current authenticator code) → a fresh set; old codes stop working. |
| POST | /2fa/disable | `{password, code}` (code may be a recovery code). |
| POST | /verify-email/send | Emails a confirmation link. 503 `email_unavailable` when no email service is set up; nothing is claimed as sent. |
| POST | /verify-email | `{token}` → confirms the address the link was sent to. |

## Company sign-in (SSO)

Prefix: `/api/auth/sso`. Only people whose email domain the workspace has **verified** can sign in this way.

| Method | Path | Notes |
|---|---|---|
| POST | /check | `{email}` → `{sso: boolean}` |
| POST | /start | `{email}` → `{url}` of the identity provider. |
| GET | /oidc/callback | OpenID Connect return (state, nonce, PKCE checked). |
| POST | /saml/acs | SAML response (signed assertion and matching InResponseTo required). |
| GET | /saml/:workspaceId/metadata | Service-provider metadata XML for the IdP admin. |

Errors return to `/login?sso_error=<code>`.

## Company administration

Prefix: `/api`; header `X-Orbital-Workspace`.

| Method | Path | Role | Notes |
|---|---|---|---|
| GET / POST | /workspace/domains | admin | Add `{domain}` → a TXT record to publish: `_orbital-verification.<domain>` = `orbital-verification=<token>`. |
| POST | /workspace/domains/:id/verify | admin | Looks up the TXT record. |
| PATCH / DELETE | /workspace/domains/:id | admin | `{autoJoin, joinRole: member|viewer}` |
| GET | /workspaces/joinable | signed in | Companies that verified your confirmed email's domain with auto-join on. |
| POST | /workspaces/:id/join | signed in | |
| GET / PATCH | /workspace/policies | admin (legal hold: owner) | `{require2fa, enforceSso, legalHold, retention: {conversationsDays}, ai: {enabled, monthlyTokens, redactPii}}`. Departments inherit the company's hold and AI rules. |
| GET / PUT / DELETE | /workspace/sso | owner to change | OIDC `{issuer, clientId, clientSecret}` or SAML `{idpEntityId, idpSsoUrl, idpCert}`; `{enabled, defaultRole}`. The secret is never returned. |
| GET / POST / DELETE | /workspace/scim-tokens | owner to create | Tokens start `orbscim_`; shown once. Needs a verified domain. |
| GET / POST | /workspace/departments | admin | Departments are workspaces under the company. |
| POST | /workspace/department-members | admin | `{departmentId, userId, role}` (company members only). |
| GET | /workspace/company-members | admin | |
| GET | /workspace/overview | admin | People, activity, 2FA coverage, AI spend, content counts, security switches, recent audit events. |
| POST | /import | admin | Multipart `file` = an Orbital export (JSON). Adds copies; nothing is overwritten. 100 MB. |
| GET | /admin/errors | server admin | Recent server errors (paths with ids replaced, messages redacted). |
| GET | /public/status | public | `{status, components: {app, database, ai, email}, serverErrorsLastHour}` |

Workspace rules: legal hold → deletes return 423 `legal_hold`; required 2FA → 403 `2fa_required` until the member turns it on; AI off → 403 `ai_disabled`; allowance used → 429 `ai_budget`.

## SCIM 2.0 provisioning

Base: `/scim/v2`, `Authorization: Bearer orbscim_…`. 600 requests/min per token.
`ServiceProviderConfig`, `ResourceTypes`, `Schemas`, and `Users` (list with `filter=userName eq "…"`, GET, POST, PUT, PATCH, DELETE).
Only addresses on the workspace's verified domains can be provisioned. Deactivating or deleting removes the person from the workspace and its departments and signs them out; the Orbital account itself is never deleted. Groups return 501.

## Answer preferences

Prefix: `/api`. Personal to the signed-in person, in every workspace.

After each chat reply, Orbital looks at the turn before it. If the person had to ask for something the previous answer should have included (for example how to cite a quote they were just given), or said how they want answers from now on, a short rule is saved. Active rules (up to 25) are added to the chat's instructions on every later answer. They describe what to include and how to format it; they never override Orbital's rules and never permit invented sources. Rules are plain text, capped at 60 per person; the least-used learned rule makes room for a new one.

| Method | Path | Notes |
|---|---|---|
| GET | /answer-preferences | `{learning, max, preferences: [{id, rule, topic, example, origin: learned|stated|added, timesSeen, active}]}` |
| POST | /answer-preferences | `{rule, topic?}` (3–240 chars). |
| PATCH | /answer-preferences/:id | `{rule?, topic?, active?}`. Editing the wording makes it the person's own (`origin: added`); later reinforcement keeps their wording. |
| DELETE | /answer-preferences/:id, /answer-preferences | One, or all. |
| PUT | /preferences | `{learnAnswerStyle: false}` stops learning; existing rules are still used until switched off. |

Live event `{type: "style", rule, reinforced}` goes only to that person's windows.

## Token API (`/api/v1`)

For scripts and integrations. Authenticate with `Authorization: Bearer <token>` (create tokens in Settings →
Workspace → API tokens; only a hash is stored). No cookies, so no CSRF header. 120 requests/min per token.

| Method | Path | Scope | Notes |
|---|---|---|---|
| POST | /api/v1/documents | ingest | `{title, body, tags?}` adds a document to the token's workspace |
| POST | /api/v1/memories | ingest | `{content, category?}` |
| GET | /api/v1/search | query | `?q=` hybrid search over documents and memories |
| POST | /api/v1/ask | query | `{question}` grounded answer with citations (uses the workspace's AI allowance) |
