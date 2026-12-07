# Aevor v1.4 — deployment and troubleshooting

This update is based on v1.3. It keeps the existing PostgreSQL database, users, workspace data, TOTP key and Google Calendar connector. Firebase is for Google sign-in only; do not migrate passwords or create Firestore. Direct OAuth is still available if Firebase is not configured and the old OAuth settings are complete. No schema changes relative to v1.3.

## Update the existing repository (Windows PowerShell)

Export a workspace backup and back up your database/local project first. Stop the local server. Download the full ZIP to Downloads. Run these commands in the same existing Git folder; do not create a new repository. If the download name or project path differs, adjust it. Do not overwrite your uncommitted custom changes without backing them up.

```powershell
cd "C:\Users\dell\Downloads\Aevor_v1.0_Release_Candidate"
git status
Expand-Archive -LiteralPath "$HOME\Downloads\Aevor_v1.4_Firebase_Recovery_Update.zip" -DestinationPath . -Force
```

The ZIP contains no `.git`, `.env`, private keys or database. Preserve those existing local files. Review `git status`, and optionally run local tests after activating your existing virtual environment and installing requirements. Stage only project source/docs (do not stage credentials):

```powershell
 git add -- aevor static tests docs .github .env.example .gitignore .vercelignore .dockerignore app.py Dockerfile requirements.txt package.json vercel.json README.md CHANGELOG.md
 git diff --cached --stat
 git diff --cached --name-only
 git commit -m "Aevor v1.4 Firebase authentication and diagnostics"
 git push
```

Before committing, verify that staged files contain no credentials. If Git reports local changes or divergence, resolve those safely instead of force-pushing. Confirm Vercel deploys the new commit on your production branch.

## Firebase settings

Use your existing Firebase project. Enable Google under Authentication > Sign-in method and authorize `aevor-theta.vercel.app` under Authentication > Settings > Authorized domains. Register a Web app; use the standard Firebase authDomain from the Web SDK config (`<projectId>.firebaseapp.com` or `<projectId>.web.app`). Custom auth helper domains are not supported in this release. If Google consent is in Testing, add the account you will use to the test user list. If you customized the Google provider OAuth client, ensure its redirect URI includes the Firebase auth helper (`https://<authDomain>/__/auth/handler`), not the legacy Aevor callback alone. No service account JSON is needed.

In Vercel Production environment variables:

| Name | Firebase config property |
|---|---|
| FIREBASE_API_KEY | apiKey |
| FIREBASE_AUTH_DOMAIN | authDomain |
| FIREBASE_PROJECT_ID | projectId |
| FIREBASE_APP_ID | appId |
| FIREBASE_STORAGE_BUCKET | storageBucket (optional) |
| FIREBASE_MESSAGING_SENDER_ID | messagingSenderId (optional) |

Keep `AEVOR_ORIGIN=https://aevor-theta.vercel.app`, the existing `AEVOR_TOTP_KEY`, `DATABASE_URL`, `AEVOR_ENV=production`, `AEVOR_SECURE_COOKIE=1`, existing Google Calendar variables and Resend variables. The web config is public by design; never expose private API keys or database credentials. Redeploy Production after any environment changes.

## Verify the live version and configuration

1. Visit `https://aevor-theta.vercel.app/api/config/diagnostics`. The version must be `1.4.0`; `firebase.ready` should be true. `missing` lists variable names only; `invalid_config` means authDomain or project ID failed validation. `email.ready` indicates settings are present, not that delivery succeeded. The `google_oauth` object may be false if using Firebase alone.
2. Visit `/api/config`. Expect `google_login_provider: "firebase"` and `google_login_enabled: true`. Do not confuse Firebase web configuration values with private credentials.
3. Open the main site, hard refresh, and click Continue with Google. Allow popups. For an existing email, enter the existing Aevor password and enabled TOTP once to link; for a new account choose a separate Aevor password. On subsequent sign-in, existing MFA remains enforced. A Firebase account by itself does not grant access to Aevor data.
4. Test password recovery separately. `AEVOR_RESEND_KEY` and `AEVOR_RESEND_FROM` (or `RESEND_API_KEY` and `RESEND_FROM`) plus the production origin are required. `Aevor <onboarding@resend.dev>` works only for sending to the Resend account's own email address; a verified domain is needed for general recipients. Check Resend logs and Vercel function logs for delivery failure type/status. A generic reset response is intentional to prevent account enumeration.

## Testing limits

Local tests use temporary SQLite and mocked Firebase claims and OAuth exchanges; no real Firebase account, Google popup, email delivery or live Neon/Vercel access was tested. The PostgreSQL test was skipped without a test database. Google token verification uses the existing `google-auth[requests]` dependency; the backend checks the token's signature, expiry, audience and issuer, Google provider and recent authentication. It does not perform live revocation checks, so recent previously issued tokens can remain usable until the freshness window expires. Firebase SDK is loaded from the official pinned CDN; popup behavior depends on browser/network/provider settings.
