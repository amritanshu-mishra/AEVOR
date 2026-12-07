# Changelog

## 1.4.0 — Firebase authentication and configuration repair

- Firebase Google popup and server-side token verification with existing account-linking and MFA.
- Firebase preference, direct OAuth fallback, explicit login availability messages, restricted Firebase CSP and non-secret configuration diagnostics.
- Resend aliases and missing-variable diagnostics.
- 22 Python passed, 1 PostgreSQL skipped; 13 JavaScript passed. Live external services unverified.

## 1.3.0 — Identity and integration update

- Optional Google Login with verified OIDC identity, state, nonce, PKCE and one-time completion.
- Explicit first-time local account linking, MFA preservation, Google unlinking and no duplicate workspace.
- Separate Calendar authorization and Resend setup documentation.
- Sanitized email-delivery diagnostics; configuration-gated login button.
- 17 Python tests passed, 1 PostgreSQL skipped; 13 JavaScript tests passed. Live integrations unverified.

## 1.2.0 — Workflow and reliability update

- Single active workspace; retain secondary data as archives.
- Photo avatars, password visibility, stable authentication visibility, password recovery link and UI.
- Private journal, simplified question logging, goal progress and transaction category creation.
- Server-enforced closed-day metric locking, fixed timezone.
- One-hour friend invitation links and QR codes.
- Dark mode switch, responsive trend/streak views, reduced-motion animations.
- Optional one-way Google Calendar OAuth export; manual steps, not Google Fit sync.
- Tests: 14 Python passed, 1 PostgreSQL skipped; 13 JavaScript passed. Live integrations require configuration.

# Changelog

## 1.1.0 — Purpose over noise

Mobile navigation and calmer dashboard, workspace themes and templates, focus sounds and timer settings, date-based study records and garden, private friends and opt-in status, visible password recovery and optional Resend delivery. Additive database migration. Existing v1.0 account and workspace format retained. See README for setup and limitations.

# Changelog

## 1.0.0 — release candidate

- Calendar, dated agenda and recurring daily/weekly task generation.
- Habit check-ins and individual habit streaks.
- Subject syllabus and review queue; career pipeline and resource bookmarks.
- Savings goals in workspace currency; finance and cross-domain analytics retained.
- Stronger workspace validation and server-validated backup imports.
- Password change, MFA disable, session revocation and account deletion with reauthentication.
- Optional SMTP email verification and verified-email password reset, hashed expiring tokens.
- Improved responsive navigation, accessible form labels, app manifest and icons.
- Extended API/unit tests, local Chromium harness, screenshots and release checklist.

This release retains v0.3's versioned workspace storage and SQLite/PostgreSQL adapters. Cloud deployment and security review remain release gates.
