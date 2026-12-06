# FairAudit — AI Bias Detection & Fairness Auditing (SaaS)

```
React 19 + TS (web :5173) ──► .NET 10 API (api :5021) ──► SQL Server  localhost\SQLEXPRESS / FairAudit
                                   │
                                   └──► Python FastAPI + Fairlearn (analysis-engine, 127.0.0.1:8000, private, secret-protected)
```

* `web/` – React 19, TypeScript 5, Vite 7: public site, Super Admin, Analyst and Customer workspaces
* `api/` – ASP.NET Core (.NET 10), EF Core, JWT auth, MFA, role + record-level authorization, subscriptions, notifications, PII scan/masking, PDF reports
* `analysis-engine/` – Fairlearn metrics. Numbers only; no DB, no rules. Only the API calls it
* `react-app/` – the **original prototype**, preserved untouched for reference
* `deploy/` – container files / nginx example (**untested**), `docs/` – traceability, deployment, payment-readiness

## Features
Four fairness metrics with policy-v1 classification and risk · CSV upload to private storage · heuristic PII detection and non-destructive masking (redact / pseudonymize / drop) with retention · analyst review and report publication · customer report view, **CSV and server-generated PDF** download · subscriptions and quotas without payments · invitations, email verification, password reset · optional TOTP two-step verification with recovery codes · in-app and email notifications · audit log.

## Prerequisites
.NET SDK 10, Node 22+, Python 3.13, SQL Server Express (`localhost\SQLEXPRESS`, Windows auth). Open a *new* terminal after installing .NET so `dotnet` is on PATH.

## One-time setup
```powershell
# 1. Python engine
cd analysis-engine; python -m venv .venv; .\.venv\Scripts\python -m pip install -r requirements.txt; cd ..

# 2. API secrets (never committed). Generate your own values:
cd api\FairAudit.Api
dotnet user-secrets set "Jwt:Key" "<random 64+ chars>"
dotnet user-secrets set "Engine:Secret" "<random 40 chars>"          # must equal FAIRNESS_SERVICE_SECRET below
dotnet user-secrets set "Seed:AdminEmail" "you@example.com"
dotnet user-secrets set "Seed:AdminPassword" "<min 10 chars, letters+digits>"
cd ..\..
copy .env.example .env     # repo-root, git-ignored: FAIRNESS_SERVICE_SECRET + FAIRNESS_STORAGE_ROOT

# 3. Frontend
cd web; npm install; cd ..
```
The `FairAudit` database is created and migrated automatically on first API start (`Database:MigrateOnStartup`). Development email is written to `storage\dev-mail\` (nothing is sent) — open the file to get invitation / reset links.

## Run (three terminals)
```powershell
scripts\start-engine.ps1   # Python engine on 127.0.0.1:8000
scripts\start-api.ps1      # .NET API on http://localhost:5021
scripts\start-web.ps1      # Vite on http://localhost:5173 (proxies /api)
```
Sign in at http://localhost:5173/login with the seeded Super Admin, then invite an Analyst, create a Customer org (assign the analyst), invite a customer user, and assign a plan.

## Tests (actual counts at last run)
```powershell
cd analysis-engine; .\.venv\Scripts\python -m pytest tests -q        # 15 engine tests
cd api; dotnet test FairAudit.Tests                                  # 128 tests (own DB "FairAuditTest", fake engine; stop the dev API first - it locks the DLLs)
cd web; npm run typecheck; npx vitest run; npm run build             # tsc + 11 unit tests + production build
# with engine + API + web running:
powershell -File scripts\e2e.ps1            # 30 API checks, real engine + real DB
powershell -File scripts\e2e-account.ps1    # 39 checks: invite, reset, MFA (real TOTP), PII masking, notifications, PDF (opened with pypdf)
cd web; node e2e/ui.mjs                     # 33 browser checks (Edge/Chrome through playwright-core)
cd web; node e2e/ui-account.mjs             # 32 browser checks: invite/reset/MFA/privacy/PDF flows
```
Login (10/min) and sensitive endpoints (10/min) are rate limited per IP: leave a minute between the live suites. Tooling for verification: `pip install -r analysis-engine/requirements-dev.txt` (pip-audit, pypdf).

## Policy v1 (project defaults — not legal definitions of fairness)
Difference metrics use the **absolute** gap: Pass ≤ 0.05, Review ≤ 0.10, Fail > 0.10. Disparate Impact Ratio: Pass ≥ 0.80, Review ≥ 0.70, Fail < 0.70.
Risk: **High** ≥ 2 Fail; **Medium** 1 Fail or ≥ 2 Review; **Low** otherwise. A metric that cannot be computed is `NotAvailable`, is never a pass, and adds a caveat; if *nothing* is computable the risk is `Undetermined`.

## Access model (enforced in the API; a test fails the build if any endpoint is unprotected)
| Role | Can |
|---|---|
| Super Admin | everything under `/api/admin/*` (sensitive actions need password re-entry), all audits |
| Analyst | datasets/audits of customers assigned to them (reassignment is effective immediately); run, annotate, publish |
| Customer | upload for own org (quota enforced), **published** reports of own org (view/CSV/PDF), subscription page + requests, privacy tools on own files |
Inaccessible records return 404. Customers never receive analyst notes or failure diagnostics.

## Account security
* **Passwords:** ASP.NET `PasswordHasher` (PBKDF2), min 10 chars with letters+digits. New users are **invited by email** (single-use link, 72 h); admins may still set a temporary password (forced change).
* **Tokens:** invitation / verification / reset tokens are 256-bit random, single-use, expiring, stored only as SHA-256 hashes; a newer request supersedes older ones. Forgot-password answers identically for known and unknown accounts (work is done off the request path) and is rate limited.
* **Sessions:** JWT, 60 min, re-validated against the database on every request. Password change/reset, MFA change, role change/deactivation and "sign out everywhere" bump a per-user version that revokes all older tokens.
* **MFA (TOTP, optional):** secrets encrypted with ASP.NET Data Protection (persisted keys), 10 hashed single-use recovery codes, replay protection per 30 s step, lockout after 5 failures, password+code re-authentication to disable/regenerate, admin reset with password re-entry. A correct password alone never yields a session when MFA is on, and password reset does not bypass it.
* **Token storage trade-off:** the web app keeps the JWT in `sessionStorage` (cleared on tab close). That is exposed to XSS, mitigated by a strict CSP and no HTML injection sinks; an httpOnly-cookie design would need CSRF protection and is listed as a possible next step. Because the token is sent in the `Authorization` header, classic CSRF does not apply.

## Privacy and PII
Uploads are scanned with heuristics (email, phone, SSN/PAN/Aadhaar/card patterns with checksums, IP, header hints). Findings list **column, type, confidence and counts only — never values**, are labelled high vs uncertain, and the notice states detection is not exhaustive. Masking creates a **new** dataset (original bytes untouched), only for columns the user ticks (high-confidence ones pre-selected; protected attributes are never touched unless chosen, and masking one means it cannot be audited). Masked copies expire after `Retention:MaskedDays` (30); originals can be deleted by the owner or expire if `Retention:OriginalDays` > 0; deletions are audit-logged and release storage allowance, completed audit results are kept. Pseudonymization is not a guarantee of anonymity.

## Subscriptions (no payments)
Plans, assignment, status lifecycle (Pending/Trial/Active/Expiring/Expired/Suspended/Cancelled), history and usage are database records. Quotas (submissions, upload size, storage) are enforced atomically on upload. **Policy:** expired/suspended/cancelled subscriptions block *new* submissions; previously published reports stay accessible to their owner. Seed prices are **proposed** (`IsPriceConfirmed = false`). See `docs/PAYMENT_READINESS.md`.

## Payments (optional)
Online payment, auto-renewal, GST invoices (PDF) and a Super Admin payments list are implemented but **off by default**; set `Billing:Provider` to `Simulated` (development, no money) or `Razorpay`. A failed payment suspends immediately and the admin can reactivate. See [`docs/PAYMENT_READINESS.md`](docs/PAYMENT_READINESS.md) - the Razorpay calls have not been run against a real account.

## Deployment
See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md): required variables, SMTP configuration, database provisioning / backup / restore, HTTPS and headers, health checks, rollback, hosting options. Nothing has been deployed.

## Licences to be aware of
PDF generation uses **QuestPDF under its Community licence** — confirm your organisation is eligible or purchase a licence.
