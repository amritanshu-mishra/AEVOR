# Aevor v1.0 release checklist

## Before deploying a portfolio demo

- [ ] Run `python -m pytest -q`, `npm run check`, `npm test`.
- [ ] Push source to GitHub; verify CI including the PostgreSQL job.
- [ ] Use a new Neon database for demo; import old workspace backup only after validating it locally.
- [ ] Configure stable Fernet key, pooled DB URL, exact HTTPS origin and secure cookies. Separate production and preview secrets/databases.
- [ ] Deploy Vercel FastAPI app; check `/healthz`, static assets, authentication, saved data after reload, and return after idle.
- [ ] Configure optional SMTP with TLS and verify real delivery. Email reset requires verified email; keep MFA recovery codes offline.
- [ ] Test accounts A and B in independent browsers; test session revocation, account deletion, import and export, CSRF and CSP headers.
- [ ] Test focus timer pause/resume, countdown expiry, cross-midnight, and changing devices/timezones. Test finance entries, budgets, savings and CSV.
- [ ] Test small screens, keyboard navigation, screen readers, slow network, conflict handling and failed saves.

## Before public SaaS

- [ ] Obtain security review (including authorization, session races, request limits and credential stuffing); patch dependency findings.
- [ ] Assess data protection obligations and publish accurate privacy/retention policy and operator contact.
- [ ] Configure monitoring, backups, restore rehearsal, abuse controls and incident response.
- [ ] Restrict registration to invited beta users if not ready for public use; do not collect actual sensitive records in a portfolio demo.
- [ ] Plan normalized PostgreSQL data migration and per-record concurrency for larger workloads.
- [ ] Review hosting plan terms, quotas and provider inactivity policies. Vercel Hobby is personal/non-commercial only.
- [ ] Establish actual availability targets; do not advertise guaranteed uptime or free hosting forever.

## Existing evidence

Local SQLite API tests: 9 passed, 1 PostgreSQL integration test skipped. JavaScript tests: 10 passed. Browser UI harness: signup, focus, learning, recurrence, habits, career, resources, savings, persisted state and mobile render passed. Direct browser network navigation and real cloud PostgreSQL/SMTP were not verified. Tests are not an independent audit.
