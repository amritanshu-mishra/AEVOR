# Aevor · Purpose over noise.

**Personal progress, focus and finance analytics — v1.4.0 (Firebase authentication and configuration repair)**

Aevor is a configurable, multi-user web application for students, professionals and anyone building long-term goals. Each user has one active private workspace; no personal career roadmap, sample transactions or measured achievements are preloaded. An optional study template is available. This project is a self-hostable portfolio SaaS release candidate, not a regulated financial service or an audited production application.

## v1.4 — Firebase authentication and configuration repair

- Firebase Google Sign-In is preferred when its web configuration is complete; direct Google OAuth remains supported as a fallback configuration.
- Server verifies Firebase ID token signature, audience and issuer, recent Google provider login and stable Google identity. The existing Aevor password, account-linking, TOTP and session flows remain in place. No new database or service-account key required.
- Non-secret diagnostics at `/api/config/diagnostics` report missing configuration names; `/api/config` reports version and selected provider. Firebase web configuration is intentionally public; secret keys are not returned.
- Resend configuration accepts the existing Aevor variable names and standard `RESEND_API_KEY` / `RESEND_FROM` aliases. Real email delivery still requires a valid sender/key and permitted recipient.
- See [v1.4 deployment instructions](docs/FIREBASE_UPDATE.md). Local tests: 22 Python passed, 1 PostgreSQL skipped; 13 JavaScript passed. Firebase identity claims are mocked in API tests; live authentication and email delivery remain unverified.

## v1.3 — Identity and integrations

- Optional Google OpenID Connect sign-in with verified ID tokens, browser-bound expiring state, PKCE, nonce and stable provider subject. Google access/refresh tokens are not stored for login.
- Existing accounts with the matching email require their Aevor password and existing MFA before first linking. New accounts choose an Aevor password once for recovery and protected settings. Subsequent Google sign-ins require MFA if enabled. Account owners can unlink Google in Settings after reauthentication.
- Existing Calendar OAuth and email recovery remain separate; login does not request calendar permissions. Password reset delivery failures log only error type/HTTP status, not reset tokens or addresses.
- Additive tables `google_identities`, `google_oauth`, `google_pending` use foreign keys and unique constraints. Existing account IDs, workspaces and TOTP secrets are preserved.
- New configuration and deployment walkthrough: [Google Login, Calendar and password reset](docs/INTEGRATIONS.md).
- Tests: 17 Python passed, 1 PostgreSQL skipped; 13 JavaScript passed. OAuth exchange/verified claims are mocked in integration tests; live Google, SMTP/Resend, PostgreSQL and browser redirect behavior require real deployment verification.

## v1.2 release notes — retained behavior

- **Authentication:** corrected hidden-state styling, guarded concurrent login submissions, show/hide passwords in login and security dialogs, reset-token deep links and clear configuration errors. An email token can recover an account that had not yet verified its email; existing MFA remains enabled. Email delivery still requires a verified sender. Reset token tests use simulated delivery.
- **Workspace:** one active workspace. Existing additional workspaces are preserved read-only in JSON backups. No new workspace creation/switch/delete controls. Do not delete your existing database. Backups must retain existing IDs, timezone and locked records; restoring another account's document is intentionally rejected.
- **Appearance:** profile photo upload (resized to a 192×192 JPEG, workspace-private), avatar initials fallback, explicit dark/light switch, existing themes, accessible responsive forms, CSS transitions and reduced-motion support.
- **Study:** visible Log questions / session button, questions attempted/correct fields, question entry after manually finishing a timer, legacy `pyqs` fields retained internally for backward compatibility. Daily goals and analytics count total attempted questions. Old study durations and question data are not rewritten.
- **Journal:** separate dated private entries with title/body, editing and deletion; old daily reflections remain in daily logs.
- **Metrics:** closed calendar dates are immutable via the API, including backup imports. Only the current date in the account's IANA timezone can be added/changed/deleted after initial state creation. Timezone is fixed once saved. Historical metric names, types and units cannot change once used; create a new metric instead. Account deletion still removes all records. This is an application policy, not cryptographic immutability against a database administrator.
- **Friends:** single-use links and locally generated QR codes valid for one hour; links use the URL fragment, not a public directory. Accept requires a signed-in user and explicit confirmation. Presence remains opt-in. Previously created invitations expire under their original rule.
- **Finance:** choose an existing category or create a new income/expense category inside the transaction form; existing budget and category controls remain.
- **Analytics:** responsive SVG daily trend with axes and tooltip values; improved chronological streak grid with dates, weekdays, minutes and qualification legend; simpler goal progress action and linked-task view.
- **Help/share:** clear usage instructions and native share, clipboard, manual-copy fallback.
- **Google Calendar:** optional OAuth connector, app-created secondary calendar, explicit one-way sync of the first 30 upcoming task/goal/review/career deadlines in the next 90 days. Uses stable IDs to update repeated exports; deleted/completed events must be removed from Google manually. Not two-way or background sync, does not access other calendars. No health/finance data exported.
- **Steps:** manual entry into today's metric. Google Fit REST API is being retired at the end of 2026; no obsolete integration is shipped. A native Android Health Connect bridge or an eligible Google Health API integration is a separate future project. No automatic step import in this release.

### Google Calendar setup (Vercel)

1. In [Google Cloud Console](https://console.cloud.google.com/), create/select a project and enable Google Calendar API.
2. Configure Google Auth Platform branding, audience and OAuth consent. For a testing app, add your own Google account as a test user. Request `https://www.googleapis.com/auth/calendar.app.created` (app-created secondary calendars only). Google may impose verification and testing-mode token expiry.
3. Create a Web application OAuth client. Add the exact redirect URI `https://YOUR-AEVOR-DOMAIN/api/calendar/callback` (replace the domain with the actual production origin). Do not add a trailing slash.
4. In Vercel → Settings → Environment Variables, set `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`. Preserve `AEVOR_ORIGIN` and `AEVOR_TOTP_KEY`; OAuth refresh tokens and PKCE verifier are encrypted using that key. Never commit or rotate it casually. Redeploy.
5. In Aevor Calendar, click Connect Google, complete consent, then Sync deadlines. Open Google Calendar and check the **Aevor deadlines** secondary calendar. Repeated sync updates same event IDs; disconnect revokes the refresh token if Google is reachable, but leaves exported events in Google Calendar.

The OAuth callback is protected by expiring one-time state, a SameSite=Lax callback cookie, PKCE and originating session verification. The integration has mocked event tests; live Google OAuth and API behavior have not been verified. Google Login is separate and included optionally in v1.3; see the integration guide. See [Google Calendar scopes](https://developers.google.com/workspace/calendar/api/auth) and [Google OAuth web server guide](https://developers.google.com/identity/protocols/oauth2/web-server).

### Forgot password setup

In Vercel, preserve the production `AEVOR_ORIGIN` and configure `AEVOR_RESEND_KEY` + `AEVOR_RESEND_FROM` (verified sender/domain), or the documented SMTP variables. Redeploy. A reset email contains a single-use 30-minute token and a clickable `/#reset=...` link. The UI reports generic status to avoid revealing registered accounts; a missing or failed sender can prevent delivery. Existing MFA stays enabled. Test end-to-end using a real mailbox. No hosting or domain purchase is necessary for local testing; a verified sender domain may cost money for public delivery.

### Updating an existing deployment

Export a JSON backup, stop Uvicorn, extract the new ZIP separately, then merge source files into the existing project folder. Preserve `.git`, `.venv`, `.env`, `data/` and database files. Install requirements (new `qrcode` and `tzdata` dependencies). Run `python -m pytest -q`, `npm run check`, `npm test`, and locally verify. Push to the same GitHub repository and Vercel project. New database tables are created on startup. Do not delete Neon or change encryption keys. Historical metrics become locked on the first successful v1.2 write.

### Test status

Local: 14 Python tests passed, 1 PostgreSQL test skipped; 13 JS tests passed; JS syntax checks passed. Browser harness (using embedded modules and mocked network routing to the real local FastAPI TestClient) exercised password toggle, unconfigured reset explanation, single workspace, question logging, journal, goal progress, finance inline category, closed-day form, friend QR, dark mode and mobile layout. Normal network navigation was blocked in the test environment. Production PostgreSQL, OAuth, real email delivery and user-device behavior are not independently verified. See `tests/browser_v12.py` and `tests/test_v12.py`.

The rest of this README retains background architecture and older release notes; v1.3 and retained v1.2 behavior above supersede conflicting historical descriptions.

## Features

| Domain | Implemented |
|---|---|
| Account | Email/password registration and login, opaque cookie sessions, sign out, optional TOTP authenticator, single-use recovery codes, rate limits, password change, MFA disable, revoke other sessions, account deletion, optional SMTP email verification/reset |
| Workspaces | One active workspace; legacy secondary workspaces archived read-only; versioned saves and conflict detection |
| Calendar | Month view, deadline agenda, daily/weekly recurring tasks generated on demand, no duplicate instances |
| Learning | Subject syllabus, topic status, review queue and seven-day review action |
| Habits | Custom habits, dated completion and per-habit current/best streak |
| Career | Custom opportunities, organisations, deadlines, notes and six-stage pipeline |
| Resources | Bookmark library with categories and notes; HTTP(S) links only |
| Planning | Custom goals, numeric or task-linked progress, categories, deadline, priority, task statuses and notes |
| Focus | Custom subjects/topics, stopwatch, countdown, pause/resume, persisted active timer, finished-session logging and midnight splitting |
| Study | Manual study logs, minutes, questions attempted, correct answers, notes, date-based subject totals and study CSV |
| Consistency | Current/longest streak, configurable minimum daily minutes, 28-day heatmap |
| Daily life | Editable numeric, clock-time, Boolean and text metrics; closed-day measurement records locked server-side; separate private journal; default sleep, wake, weight, exercise, screen time, mood and water definitions can be changed |
| Finance | User-created income/expense categories, transactions with date/amount/note, edit/delete, 12 supported workspace currencies, monthly category budgets, over-budget indicators, month selection, income/expense/net cash flow/savings rate, six-month cash-flow chart and monthly CSV and manual savings goals |
| Analytics | 7/30/90-day focus totals, active days, questions attempted, aggregate question accuracy, subject allocation, daily trend (up to 30 displayed days), metric averages/latest observations, streak summary |
| Data | JSON backup/import, study and finance CSV, revision conflict handling, local SQLite and production PostgreSQL adapter |
| Delivery | Responsive web UI, web app manifest, Docker, Vercel entry point, automated local tests and PostgreSQL CI job |

All financial data is manually entered, one currency per workspace. Money is represented in integer minor units (e.g. paise/cents); JPY uses zero decimal places. No live banking, investments, transfers, trading, automatic exchange rates, tax advice or account balances. Net cash flow is not net worth. The savings-rate denominator is income, and no-income periods show no rate. A workspace's UI prevents currency changes after transactions, budgets or savings goals exist. The server validates ledger amounts, dates, types, unique identifiers and category references.

## v1.1 experience update

- A cleaner home overview, grouped navigation, a mobile bottom bar and slide-out menu, touch-size controls and five colour themes plus system mode. Workspace preferences are persisted with account data, not hard-coded to one user.
- Focus timer styles (digital, minimal, ring), maximum session duration, configurable study-day rollover, Monday/Sunday calendar start, optional seconds, wake lock (supported browsers only), countdown chime, optional reflection and caring mode.
- Original procedural rain-like, ocean-like, brown-noise and white-noise soundscapes using Web Audio. No third-party recording, copyrighted track, subscription or CDN. Playback starts only from user interaction; browsers may suspend audio or timers in the background. Sound stops when a session is finished or discarded, on sign-out or workspace switch. Paused sessions may continue playing ambience until turned off.
- Study records by day/week/month/year: subject donut, stacked bar distribution, calendar-period average, explicit share action and monthly focus garden. The garden is a non-competitive visual representation of actual recorded subject time. Existing historical dates are never rewritten when the rollover changes. A new timed session uses the device timezone and chosen rollover. Calendar and task dates continue to use local midnight.
- Editable student, professional and wellness starter templates; blank remains available. Existing tasks and goals are not replaced. Display nickname and avatar initials are workspace preferences, separate from account identity.
- Private friend invitations (one-hour, single use), revocable connections and opt-in presence/subject sharing; no search by email, no public directory, no access to the friend's finances, health or workspace. The visible account name is shared when a friend link is accepted. Active presence expires after two minutes unless refreshed, so this is approximate status, not a real-time guarantee. Optional in-app study-start notices poll once per minute while the page is open; no background push. Night display and subject visibility are configurable. Friends are account-wide; presence uses the active workspace's preferences.
- Forgot password is always visible in sign-in mode. Actual recovery requires a configured transactional email provider; successful reset proves control of the email and marks it verified. Existing MFA remains enabled after password reset. SMTP remains supported; Resend HTTPS API is optional for Vercel.

### New module design

```mermaid
flowchart LR
    UI[Workspace UI] --> PREF[preferences.js / settings-ui.js]
    UI --> REP[study-reports.js]
    UI --> AUDIO[sound.js / Web Audio]
    UI --> TIMER[timer.js]
    PREF --> API[Authenticated API]
    TIMER --> API
    UI --> SOC[Social API]
    API --> WS[(Versioned workspace)]
    SOC --> REL[(Friend invites / friendships / presence)]
    UI --> AUTH[Reset and verification API]
    AUTH --> EMAIL[SMTP or Resend HTTPS]
```

New PostgreSQL/SQLite tables: `friend_invites` (hashed token, inviter, expiry), `friendships` (ordered user pair), `presence` (optional subject, expiry). All reference `users` with cascading deletion. Tables are created idempotently on application startup. Existing workspace format remains version 1; the optional `preferences` object is validated and defaults are applied on read. This is an additive upgrade; do not recreate the existing Neon database.

### Enable password recovery on Vercel

Use either the existing SMTP settings or the Resend API. For Resend, set the following **server-side** environment variables in Vercel and redeploy:

| Variable | Value |
|---|---|
| `AEVOR_RESEND_KEY` | Sending-only Resend API key |
| `AEVOR_RESEND_FROM` | Verified sender (e.g. `Aevor <hello@your-domain.example>`) |
| `AEVOR_ORIGIN` | Existing public HTTPS URL |

See [Resend API](https://resend.com/docs/api-reference/emails/send-email). The `onboarding@resend.dev` test sender only delivers to the Resend account owner's address; a verified sending domain is required for other recipients ([provider explanation](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)). Provider quotas and domain costs may apply. Do not add secrets to GitHub. After deployment, sign in, open Settings, verify your email, sign out, and test Forgot password using a test account. Tokens expire in 30 minutes and reset revokes sessions. No provider was connected during local testing; email delivery must be verified in production.

### Upgrading an existing v1.0 installation

1. Export a JSON backup from the live app and store it securely; use a test account for verification. If available, create a database backup/branch as well. Keep `DATABASE_URL`, `AEVOR_TOTP_KEY` and production origin unchanged.
2. Extract the v1.1 package to a separate folder. Copy its contents into the existing local Git repository, replacing matching source files; preserve `.git`, `.venv`, `.env` and local `data/`. Do not run `git init` or create a new repository.
3. In that repository, activate the existing environment, run `python -m pip install -r requirements.txt`, `python -m pytest -q`, `npm test`, and `python -m uvicorn aevor.main:app --host 127.0.0.1 --port 8000`. Check the updated interface.
4. `git status`, `git add .`, `git diff --cached --stat`, check that no secrets or personal database files are staged, `git commit -m "feat: Aevor v1.1 focus and experience update"`, `git push origin main`.
5. Vercel will build automatically if connected to the production branch. Verify the deployment, account login, saved goals and financial records, and the new features. Keep the old deployment available for rollback. Never rotate the TOTP encryption key casually.

### Validation and remaining limitations

Local checks: 10 Python tests passed, one PostgreSQL test skipped without a configured database; 13 JavaScript tests passed. Browser harness covers registration, visible recovery fallback, existing workflows, report selection, theme changes and mobile navigation. The harness uses a routed local API, not a live production URL. Actual audio on mobile devices, wake lock behaviour, real email delivery, production PostgreSQL and concurrent-device social behaviour need real deployment tests. Google OAuth, photo avatar uploads, language localisation, anonymous feedback/rating and contact support integrations, and push notifications are not part of this update. Sharing via the device share sheet or clipboard is user-initiated. No bank integration or paid service is added automatically.

## Screenshots

Captured from the running UI through the local API browser harness using synthetic demonstration records, not preloaded user data.

![Dashboard](docs/screenshots/dashboard.png)

[Calendar](docs/screenshots/calendar.png) · [Finances](docs/screenshots/finances.png) · [Mobile](docs/screenshots/mobile.png) · [Study records](docs/screenshots/records.png) · [Dark settings](docs/screenshots/settings.png)

## Architecture

A modular monolith is a deliberate choice: one deployable service, a single origin, no paid queues, and minimal operational complexity. The frontend uses native ES modules, HTML and CSS rather than a heavy framework; it is a browser application, not a collection of static mockups. A future React/TypeScript migration is optional, not a prerequisite for a credible portfolio project.

```mermaid
flowchart TD
    U[User browser] -->|HTTPS same-origin| WEB[Responsive UI]
    WEB --> PLAN[Calendar goals tasks habits syllabus career resources]
    WEB --> TIMER[Timer and streak engine]
    WEB --> FIN[Finance and analytics views]
    PLAN --> API[Fetch API client]
    TIMER --> API
    FIN --> API
    API --> APP[FastAPI routes and validation]
    APP --> AUTH[Session and TOTP security]
    APP --> VALID[Workspace and ledger validation]
    APP --> MAIL[Optional SMTP or Resend email delivery]
    AUTH --> DB[Persistence adapter]
    VALID --> DB
    APP --> DB
    DB -->|Local| SQLITE[(SQLite)]
    DB -->|Cloud| PG[(Neon PostgreSQL)]
```

### Stack

| Layer | Choice | Reason |
|---|---|---|
| Presentation | HTML, CSS, native JavaScript | Small build surface, responsive design, accessible native controls |
| Application | ES modules | API, timing, money calculations, analytics views separated |
| Backend | Python, FastAPI, Pydantic | Typed request validation, simple REST API |
| Database | PostgreSQL via psycopg in cloud; SQLite in development | Persistent server-side data and portable local testing |
| Auth | Scrypt, hashed opaque sessions, TOTP, Fernet | No per-user authentication provider fee |
| Hosting | Vercel Python serverless + Neon | Personal non-commercial demo, auto-resuming database compute |
| Quality | pytest, Node test runner, GitHub Actions | Reproducible tests and PostgreSQL CI |

### Database model

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : owns
    USERS ||--|| WORKSPACES : owns
    USERS ||--o| VERIFIED_EMAILS : verifies
    USERS ||--o{ EMAIL_TOKENS : requests
    USERS {
      bigint id PK
      text email UK
      text password
      text totp
      text pending_totp
      bigint last_step
      text recovery
    }
    SESSIONS {
      text token PK
      bigint user_id FK
      bigint expires
    }
    WORKSPACES {
      bigint user_id PK
      bigint revision
      text data
    }
    VERIFIED_EMAILS {
      bigint user_id PK
      bigint verified_at
    }
    EMAIL_TOKENS {
      text token PK
      bigint user_id FK
      text purpose
      bigint expires
    }
    ATTEMPTS {
      text key PK
      int count
      bigint until
    }
```

The `workspaces.data` field is a JSON-encoded aggregate containing an array of private profiles. Each profile contains goals, tasks, subjects, sessions, metrics, logs, targets, optional timer and optional finance document (categories, entries, budgets, currency), savings, routines, habits, topics, career applications and resources. IDs reference related entities within a profile. This design preserves compatibility with v0.2 backup files and lets a workspace snapshot be saved atomically. It is not a fully normalized analytics warehouse: it limits concurrent edits and document size (approximately 2 MB). Account isolation is enforced by authenticated API queries, not PostgreSQL RLS. No browser database credentials are used.

Next scale milestone: migrate workspace collections into normalized `profiles`, `goals`, `tasks`, `subjects`, `study_sessions`, `metric_definitions`, `metric_values`, `finance_categories`, `finance_entries` and `budgets` tables with per-record versioning, foreign keys and tenant indexes; add database-level policies and SQL aggregation. The current physical schema is the six tables above, not these proposed tables.

### Workflows

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as FastAPI
    participant D as Database
    B->>A: Register or log in
    A->>D: Check rate limits and password hash
    opt MFA enabled
        A-->>B: Request TOTP or recovery code
        B->>A: Credentials and second factor
        A->>D: Verify and consume code under lock
    end
    A-->>B: Secure HTTP-only session cookie
    B->>A: GET /api/state
    A->>D: Read authenticated account workspace
    A-->>B: Workspace and revision
    B->>A: PUT /api/state with revision
    A->>D: Compare revision and atomically update
    A-->>B: New revision or conflict
```

**Focus session:** Select a custom subject/topic → start stopwatch/countdown → record timestamp → pause stores segment → resume starts new segment → finish splits elapsed time at local midnight → persist study sessions → recalculate daily subject breakdown and streak. Paused time is excluded. Countdown caps elapsed time. Reopen the app to reconcile expired timers; no background job is required. The browser's clock and timezone are trusted for this beta. Active timers are not continuously saved every second.

**Finance:** Choose workspace currency → create categories → record transactions → parse decimal amount into integer minor units → validate on server → save revision → calculate selected-month income, expenses, net and budgets → export CSV. Category deletion is blocked when linked entries or budgets exist in the UI; server rejects orphan references. No external bank credentials needed.

**Analytics:** Filter recorded observations by date, aggregate study minutes, count PYQs and attempted/correct answers, compute weighted accuracy, subject shares, numeric metric averages and current/longest streak. No invented global productivity score. Charts are descriptive, not medical or financial advice.

**Calendar and habits:** Recurring rules use a deterministic rule/date key. The app generates today's instances when a workspace opens and at the next observed date boundary, or a user can generate instances for a selected date. No server cron, and missed past days are not automatically backfilled. Deleting an instance may cause it to be recreated while its rule remains active. Habit history is a set of checked dates; streaks use local calendar days.

**Learning and career:** Create a subject, add topics and review dates, mark topic status and reschedule reviews. Create opportunities with custom names and a fixed stage vocabulary; dates appear on the calendar. Resource links are checked for HTTP(S) schemes. Savings goals are manual allocations, not transfers or verified bank balances.

**Email and account lifecycle:** Optional SMTP sends random single-use tokens (hashed in storage, 30-minute expiry). Verified email is needed for password reset. Reset revokes all sessions and retains MFA. Password change, MFA disable, revocation and deletion require password and fresh MFA or an unused recovery code when enabled. Deletion cascades to account workspace, sessions and email records; database/provider backups may retain historical copies under their retention policies.

```mermaid
flowchart LR
  A[Authenticated account] --> B[Request email verification]
  B --> C[SMTP sends one-time token]
  C --> D[Confirm and mark verified]
  D --> E[Request password reset if needed]
  E --> F[Consume valid reset token]
  F --> G[Update hash and revoke sessions]
  G --> H[Log in with password and existing MFA]
```

## Run locally

Prerequisites: Python 3.12+, Node 22+ (for JS tests), Git. From the project root:

```bash
python -m venv .venv
# macOS/Linux
source .venv/bin/activate
# Windows PowerShell alternative: .venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn aevor.main:app --host 127.0.0.1 --port 8000
```

Visit http://127.0.0.1:8000. SQLite is initialized automatically in `data/aevor.sqlite3`. Do not commit that directory. Local cookies are non-Secure so HTTP works. For PostgreSQL set `DATABASE_URL` before starting. `.env.example` documents settings; it is not automatically loaded by the app. Use shell environment variables or hosting dashboard.

## Deploy on Vercel + Neon (personal portfolio beta)

1. Create a Neon free project at https://console.neon.tech/. Select a region near your Vercel function region; obtain a **pooled** PostgreSQL connection URL with TLS (`sslmode=require`). Keep it private.
2. Generate a stable encryption key locally after installing requirements:
   `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
3. Create a private or public GitHub repository called `aevor`. Before pushing, verify `git status` contains no `.env`, credentials, user exports or database files.
   ```bash
   git init
   git add .
   git commit -m "Release Aevor v1.0 personal analytics platform"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/aevor.git
   git push -u origin main
   ```
4. Import the repository at https://vercel.com/new. Select FastAPI (root `app.py` exports `app`). The included `vercel.json` declares the framework. No frontend build step is needed. Add the following **server-only** environment variables (Production; for previews use separate DB/keys):

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | Neon pooled PostgreSQL URL |
   | `AEVOR_TOTP_KEY` | Generated Fernet key; save securely outside Git |
   | `AEVOR_ENV` | `production` |
   | `AEVOR_SECURE_COOKIE` | `1` |
   | `AEVOR_ORIGIN` | Your exact deployed HTTPS origin, no trailing slash |

5. Optionally configure `AEVOR_SMTP_HOST`, `AEVOR_SMTP_PORT` (587), `AEVOR_SMTP_FROM`, `AEVOR_SMTP_USER` and `AEVOR_SMTP_PASSWORD` for STARTTLS mail delivery. Provider connectivity and pricing must be checked. Without SMTP, email verification and recovery are unavailable; registration and MFA still work.
6. Deploy. The database schema is initialized idempotently on first use; verify `/healthz` returns `{"status":"ok"}`. Do not use SQLite on Vercel's ephemeral filesystem. If the framework detector needs explicit selection, choose FastAPI and confirm the root entry point in the build logs. The first request may incur a cold start.
7. Smoke test: sign up with a disposable account → create a subject → time and finish a session → add finance category, entry and budget → refresh → confirm persistence → enable TOTP → sign out and sign in using new code → test recovery code → confirm a second account sees no previous data. Export a backup. Inspect GitHub Actions including PostgreSQL job. After idle time, open the app again and verify auto-resume. Do not expose real personal data until security review.

### Free-tier availability and trade-offs (checked Nov 30, 2026)

- Vercel Hobby is personal/non-commercial, quota-limited, not an SLA; a commercial SaaS requires an eligible plan/provider. Functions execute on demand. https://vercel.com/docs/plans/hobby
- Neon Free scales compute to zero after inactivity and normally resumes on connection. There may be wake latency, quota exhaustion or long-inactivity archival policies. No promise of permanent availability. https://neon.com/blog/neon-free-plan-1-gb-per-project and https://neon.com/blog/cutting-storage-costs
- Supabase Free low-activity projects can pause after seven days; manual restoration may be necessary. Its TOTP auth is free, but not sufficient to satisfy the desired inactivity policy. https://supabase.com/docs/guides/platform/free-project-pausing
- Cloudflare Workers/D1 is another request-driven option; porting FastAPI and PostgreSQL to Workers/D1 requires a redesign. https://developers.cloudflare.com/workers/platform/limits/
- Do not use artificial keep-alive traffic to evade platform policies. Check quota and pricing changes, export data, and upgrade when necessary. Domain registration is optional and may cost money; the provider subdomain suffices for a demo.

### Google Authenticator setup

Open Settings → Enable authenticator. In Google Authenticator, add a time-based setup key using the supplied secret and account name. Enter the six-digit code and your password in Aevor. Save the eight recovery codes offline. Google Authenticator is an RFC 6238 code generator, not Google OAuth login. No Google API or Supabase account is needed. Cloud TOTP secrets are encrypted with the configured Fernet key, recovery codes hashed. Preserve the key or existing enrolled accounts may lose MFA access. Existing v0.2 plaintext TOTP secrets are not automatically migrated; use a new cloud database and import workspace JSON, re-enrolling MFA. JSON backups do not include passwords, auth secrets or account sessions.

## HTTP API

| Method | Path | Description |
|---|---|---|
| GET | `/healthz` | Database health |
| POST | `/api/register` | Create account and session |
| POST | `/api/login` | Password, then TOTP/recovery if enabled |
| GET | `/api/me` | Current account |
| POST | `/api/logout` | Revoke current session |
| POST | `/api/mfa/setup` | Generate setup secret |
| POST | `/api/mfa/enable` | Verify password and TOTP; issue recovery codes |
| GET | `/api/config` | Version and email availability |
| POST | `/api/account/{action}` | Password change, disable MFA, revoke sessions or delete account |
| POST | `/api/email/verify/request` | Send verification token if SMTP configured |
| POST | `/api/email/verify/confirm` | Consume verification token |
| POST | `/api/email/reset/request` | Generic response, send token only for verified accounts |
| POST | `/api/email/reset/confirm` | Consume reset token and revoke sessions |
| GET | `/api/state` | Account workspace + revision |
| PUT | `/api/state` | Validate and persist revisioned document |

Write requests require same-origin context and `X-Aevor-Request: 1`; browser API wrapper handles it. Session cookie is HttpOnly, SameSite=Strict, Secure in cloud. Responses are no-store for APIs. Security headers and CSP are set by FastAPI; verify deployed static assets and responses too.

## Repository structure

```text
app.py                    # Vercel entry point
vercel.json               # FastAPI framework config
aevor/
  main.py                 # API routes, middleware, account-scoped authorization
  db.py                   # SQLite / psycopg PostgreSQL adapter
  security.py             # Password, session hash, TOTP, secret encryption
  finance.py              # Typed ledger schema and integrity checks
  workspace.py            # Domain and reference validation
  account.py              # Reauthentication and MFA checks
  mail.py                 # Optional SMTP transport
static/
  index.html              # Authentication and app shell
  styles.css              # Responsive design system
  app.js                  # Main app orchestration and existing workspace views
  api.js                  # Same-origin fetch wrapper
  timer.js                # Pure timestamp and streak logic
  finance.js              # Pure money and cash-flow calculations
  analytics-ui.js         # Finance and analytics view/controller factory
  product-ui.js           # Calendar, habits, syllabus, career, resources, savings
  planning.js             # Pure recurrence/calendar/URL functions
  manifest.webmanifest   # App metadata (not offline support)
  favicon.svg
tests/                    # API, security, timer, finance, planning, browser harness, optional PostgreSQL
docs/                     # Release checklist, screenshots
.github/workflows/ci.yml  # Local and real PostgreSQL jobs
Dockerfile                # Optional container runtime
requirements.txt
package.json
.env.example
README.md
```

## Quality checks

```bash
python -m pip install pytest httpx
python -m pytest -q
npm run check
npm test
# With actual PostgreSQL test database (never production):
# DATABASE_URL=postgresql://... python -m pytest -q tests/test_postgres.py
```

This release passed nine Python tests and ten JavaScript tests locally, plus the Chromium browser harness covering signup, focus, calendar, habit, syllabus, career, resources, savings and persistence. PostgreSQL integration was skipped locally (driver/server unavailable); CI provisions a PostgreSQL service. Email tests use simulated delivery; live SMTP is untested. The harness renders the actual UI and forwards API requests to FastAPI TestClient, rather than a network browser session, because direct navigation was blocked. It does not validate HTTP cookies/CSP/network behaviour in a deployed browser.

To reproduce the optional harness:

```bash
python -m pip install playwright
python -m playwright install chromium
# Set AEVOR_CHROMIUM to a system Chromium path if preferred.
PYTHONPATH=. python tests/browser_harness.py
```

On Windows PowerShell, use `$env:PYTHONPATH='.'` and run the Python command. Screenshots are saved to `test-results/` by default. The harness uses disposable SQLite data and synthetic records.

## Release readiness and limitations

This is a v1 feature release candidate, not a claim of production certification. Before accepting real public users: run the PostgreSQL CI job and a deployed browser smoke test, verify SMTP delivery, review account recovery and abuse controls, audit authorization and privacy, test accessibility and concurrency/load, configure monitoring and provider backups, define retention and a privacy policy appropriate to your jurisdiction, and review hosting terms. See [release checklist](docs/RELEASE_CHECKLIST.md). No bank sync, subscription billing, native mobile app, offline sync, push reminders, automatic device measurements, AI or real-time collaboration. The web manifest alone is not offline support. Data collection is manual. Sensitive health/financial data should not be collected in a public demo. The workspace document is approximately 2 MB maximum; normalized per-record storage is a future scaling migration. Timer timestamps use browser clock/timezone and are not independently verified. Free infrastructure has no guaranteed lifetime availability. The actual deployment is not included; credentials and hosting accounts must be configured by the operator.

## Portfolio description

Aevor — a configurable multi-user productivity and personal finance analytics v1 release candidate. Implemented a Python/FastAPI backend, SQL persistence adapter, MFA, timestamp-based focus tracking, configurable budgets and category-level reports, revisioned workspace synchronization and automated tests. Mention hosted deployment only once it is verified; report actual user metrics only after measurement. Understand and review the AI-assisted code before representing it as your own engineering work.
