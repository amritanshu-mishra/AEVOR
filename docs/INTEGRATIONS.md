# Aevor — direct OAuth, Calendar and email configuration

For v1.4 Firebase-first setup, see [Firebase update](FIREBASE_UPDATE.md).

Use the existing GitHub repository, Vercel project and Neon database. No Supabase or new Neon service is needed. Do not expose client secrets, DB URLs, TOTP encryption keys or email tokens. No actual Google or email credentials are bundled. Use the canonical production origin (`https://<your-domain>` with no trailing slash), not a temporary Vercel preview URL.

## 1. Update source

Export a backup, stop the local server, merge the ZIP into the existing project (preserve `.git`, `.venv`, `.env`, `data/` and databases). In the activated virtual environment run `python -m pip install -r requirements.txt`, `python -m pytest -q`, `npm run check`, `npm test`. Review staged filenames before committing. Push to the existing production branch. Google Login is hidden until configuration is complete. Tables are created additively; no reset or migration of user data required.

## 2. Google Cloud

1. Create/select a Cloud project (e.g. Aevor) at https://console.cloud.google.com/ and enable Google Calendar API in APIs & Services → Library.
2. Google Auth Platform → Branding: app name Aevor, support email and developer contact email. Audience: External for personal Google accounts; add your email under Test users while Testing. Complete required branding/privacy information before public release; do not claim verified until approved.
3. Data Access: select `openid`, `email` (`https://www.googleapis.com/auth/userinfo.email`), `profile` (`https://www.googleapis.com/auth/userinfo.profile`), and `https://www.googleapis.com/auth/calendar.app.created`. Avoid broader calendar scopes. Sign-in asks for basic identity only; Calendar requests the calendar scope separately.
4. Clients → Create client → Web application: **Aevor Login**, authorized redirect URI `https://YOUR-DOMAIN/api/google/callback`. Server redirect flow does not require a JavaScript origin; if entering one, use the production origin only. Store its ID and secret as `GOOGLE_LOGIN_CLIENT_ID`, `GOOGLE_LOGIN_CLIENT_SECRET` in Vercel.
5. Create a separate Web application client **Aevor Calendar** with redirect URI `https://YOUR-DOMAIN/api/calendar/callback`. Store its ID and secret as `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`. Both can be in the same Cloud project for a beta; separate projects can further isolate grants. Revoking a Google grant can affect other clients in the same project; reconnect as needed.
6. External Testing apps using Calendar scopes may receive refresh tokens that expire in 7 days. Use test users first; publishing and any required Google verification/branding review are separate steps. Do not bypass provider warnings or verification.

## 3. Resend email

Create a sending-only API key at https://resend.com/api-keys. For your own-email test only, `AEVOR_RESEND_FROM=Aevor <onboarding@resend.dev>`; the recipient must be your registered Resend email. For other users, add and verify a domain you control at https://resend.com/domains with the DNS records supplied by Resend, then set e.g. `AEVOR_RESEND_FROM=Aevor <accounts@auth.yourdomain.com>` with the exact verified domain. Free API allowance does not include a custom domain. Turn off link/open tracking for recovery messages. The Vercel subdomain is not a domain you control for Resend DNS verification. Existing SMTP is an alternative when correctly configured. Do not use both unless intentionally choosing Resend precedence. `AEVOR_RESEND_KEY` is the API key. If mail delivery fails, check Resend Logs and Vercel logs (sanitized error type/status); the public reset endpoint intentionally returns a generic response to avoid account enumeration. Tokens expire in 30 minutes and are single-use. Reset revokes sessions; existing MFA remains enabled. Google-linked users can still sign in via Google if their email provider is not configured.

## 4. Vercel production variables

| Key | Value |
| --- | --- |
| AEVOR_ORIGIN | canonical HTTPS URL without trailing slash |
| GOOGLE_LOGIN_CLIENT_ID | Login client's ID |
| GOOGLE_LOGIN_CLIENT_SECRET | Login client's secret |
| GOOGLE_CALENDAR_CLIENT_ID | Calendar client's ID |
| GOOGLE_CALENDAR_CLIENT_SECRET | Calendar client's secret |
| AEVOR_RESEND_KEY | sending-only Resend API key |
| AEVOR_RESEND_FROM | verified sender or test-only onboarding address |

Preserve `DATABASE_URL`, `AEVOR_TOTP_KEY`, `AEVOR_ENV`, `AEVOR_SECURE_COOKIE`. Set variables in Settings → Environment Variables for Production; do not commit `.env`. Redeploy latest commit. `/api/config` returns boolean feature flags `google_login_enabled`, `email_enabled` and version (no secrets). `/healthz` verifies DB connectivity.

## 5. Smoke tests on actual deployment

- Login with existing password first. Record a harmless task, sign out. Continue with Google using the matching registered email; supply your Aevor password and existing MFA on the first link. Confirm the same task remains. Sign out, use Google again, and verify MFA is still required. New accounts choose an Aevor password once. Settings → Account security allows unlink with password/MFA. Verify another Google account cannot access the first account's workspace.
- Calendar → Connect Google; grant app-created-calendar permission; select Sync deadlines. Check `Aevor deadlines` in Google Calendar, including an upcoming dated task. Repeated sync updates matching events. Current behavior: manual one-way export, next 30 deadlines in 90 days, no automatic deletion or import of personal events.
- Use a separate test account matching your Resend email (or verified sender setup). Sign out → Forgot password → request reset → open email link → set new password. Verify old password fails and second use of token fails. Check spam/provider logs. For MFA-enabled account, reset must not disable authenticator requirement.
- Verify PostgreSQL CI and live runtime, then mobile and desktop. Do not onboard public users with sensitive data before security review.

Official docs: https://developers.google.com/identity/openid-connect/openid-connect ; https://developers.google.com/workspace/calendar/api/auth ; https://developers.google.com/identity/protocols/oauth2 ; https://resend.com/docs/knowledge-base/403-error-resend-dev-domain ; https://vercel.com/docs/environment-variables/managing-environment-variables
