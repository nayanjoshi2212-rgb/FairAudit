# FairAudit — Deployment Guide

Nothing here has been deployed, and no hosting account, domain, certificate, email provider or paid resource exists yet. This guide says what is needed and which parts were verified locally.

## 1. Components and where they can run

| Component | Needs | Suitable hosts |
|---|---|---|
| **web** (static React build) | any static file host that can rewrite unknown paths to `index.html` | Azure Static Web Apps, Netlify, Cloudflare Pages, Vercel, S3+CDN, nginx |
| **api** (.NET 10, ASP.NET Core) | .NET 10 runtime, outbound access to SQL Server + the engine + SMTP, a **persistent writable folder** for uploads and Data-Protection keys | Azure App Service (Windows/Linux, with a mounted volume), a VM (IIS/Kestrel+nginx), a container platform with persistent volumes |
| **analysis-engine** (Python 3.13, FastAPI) | Python 3.13 or a container; **private** network only; read access to the same upload folder | container (Azure Container Apps / ACI / Docker on the same VM) or a service on the API's VM |
| **database** | SQL Server 2022/2025 (or compatible: Azure SQL Database, SQL Server Express for small use) | Azure SQL Database, SQL Server on a VM, managed SQL Server |

Vercel/Netlify-style hosts can serve **only the web build**; they cannot run the .NET API, the Python engine or SQL Server. The API and the engine must share the upload folder (same VM, or a shared volume) because the engine reads files by name from `FAIRNESS_STORAGE_ROOT`.

```
Internet ──HTTPS──► web (static)            Internet ──HTTPS──► api ──► SQL Server
                                                                  │
                                                                  └──private network + X-Service-Secret──► engine (never public)
```

## 2. Configuration (environment variables)

Use `__` for nested keys in .NET (e.g. `Jwt__Key`). **Never commit real values.** Templates: [`api/.env.example`](../api/.env.example), [`web/.env.example`](../web/.env.example), [`.env.example`](../.env.example).

| Variable | Required | Purpose |
|---|---|---|
| `ASPNETCORE_ENVIRONMENT=Production` | yes | Enables HSTS/HTTPS redirect and the production safety checks below |
| `ConnectionStrings__Default` | yes | SQL Server connection string (use a least-privilege login, not `sa`) |
| `Jwt__Key` | yes | ≥ 32 random chars. The API **refuses to start** without it (verified) |
| `Engine__BaseUrl`, `Engine__Secret` | yes | Private URL of the engine and the shared secret; same value as the engine's `FAIRNESS_SERVICE_SECRET` |
| `FAIRNESS_SERVICE_SECRET`, `FAIRNESS_STORAGE_ROOT` | yes (engine) | Shared secret and the upload folder the engine may read |
| `Storage__Root` | yes | Private upload folder (not web-served). Must equal the engine's `FAIRNESS_STORAGE_ROOT` |
| `DataProtection__KeysPath` | yes | Persistent folder for key ring that encrypts MFA secrets. **Required in Production** (startup fails otherwise). Back it up together with the database — losing it makes enrolled MFA secrets unreadable |
| `Cors__AllowedOrigins__0` | yes | Exact origin of the web app, e.g. `https://app.example.com` |
| `App__BaseUrl` | yes | Public URL of the web app (used in email links) |
| `Email__Provider=Smtp`, `Email__From`, `Email__Smtp__Host/Port/User/Password/UseStartTls` | yes | Real email delivery. **`DevSink` is refused in Production** (startup fails) |
| `Seed__AdminEmail`, `Seed__AdminPassword` | first run only | Creates the first Super Admin if none exists; remove afterwards |
| `Retention__MaskedDays`, `Retention__OriginalDays` | optional | Deletion policy for masked copies (default 30) and originals (default 0 = keep until deleted) |
| `RateLimit__LoginPerMinute`, `RateLimit__SensitivePerMinute` | optional | Per-IP limits (defaults 10). Behind a proxy, configure forwarded headers so the real client IP is seen |
| `VITE_API_URL` | web build | Public API origin, e.g. `https://api.example.com` (empty = same origin / reverse-proxied `/api`) |

### Configuring a real email provider
Any SMTP service works (Amazon SES, SendGrid SMTP relay, Mailgun SMTP, Microsoft 365, Postmark…). Create SMTP credentials with the provider, verify your sending domain (SPF/DKIM/DMARC), then set `Email__Provider=Smtp` and the `Email__Smtp__*` variables. Passwords belong in the host's secret store (App Service settings / Key Vault / user-secrets), not in files. **Not tested against a live provider** — only the dev sink and a failing-sender test double were exercised.

## 3. Database provisioning, migrations, backup, restore

* Create an empty database and a login limited to it (`db_datareader`, `db_datawriter`, `db_ddladmin` is enough for migrations; use a separate migration login if you prefer).
* **Migrations** apply automatically on API start (`Database:MigrateOnStartup`, default true). To control it, set it to `false` and run:
  ```
  dotnet tool restore
  dotnet dotnet-ef database update --project api/FairAudit.Api --connection "<connection string>"
  ```
  Existing records are preserved: the second migration was applied to a populated development database (31 users, 16 audits intact) after a verified backup.
* **Fresh database setup** was verified by the test suite, which drops and recreates a test database and applies all migrations on every run.
* **Backup** (verified locally): 
  ```sql
  BACKUP DATABASE [FairAudit] TO DISK = N'<path>\FairAudit.bak' WITH INIT, CHECKSUM, COPY_ONLY;
  RESTORE VERIFYONLY FROM DISK = N'<path>\FairAudit.bak' WITH CHECKSUM;
  ```
  Also back up the **uploads folder** and the **Data-Protection keys folder**; the three must be restored together.
* **Restore:** stop the API → `RESTORE DATABASE [FairAudit] FROM DISK = N'…' WITH REPLACE` → restore uploads + keys from the same point in time → start the API. (The restore statement itself was not executed here, to avoid overwriting the development database.)

## 4. HTTPS, headers, CORS, health, logging

* Terminate TLS at the host/proxy and forward `X-Forwarded-Proto`; in Production the API enables HSTS and HTTPS redirection. Serve the web app over HTTPS only.
* The API sends `Content-Security-Policy: default-src 'none'`, `nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store` on every response. For the **web** host add, at the host: `Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self' https://api.example.com; frame-ancestors 'none'`, plus HSTS. A ready nginx example is in `deploy/nginx.conf`.
* CORS: only the configured origin(s). The engine has no CORS and must not be reachable from the internet.
* Health: `GET /api/health` → `{api, database, engine}` (use it for probes; it reveals only up/down). The engine exposes `GET /health`.
* Logs: ASP.NET console logging. Logs deliberately contain no dataset contents, passwords or tokens; email provider failures log only the exception type. Ship them to your platform's log service.
* Background jobs (subscription-expiry notices, retention cleanup) run inside the API process hourly. Run **one** API instance, or disable with `Monitor__Enabled=false` on extra instances.

## 5. Deploy steps (outline)

1. Provision SQL Server, a persistent volume/folder for uploads and keys, an SMTP provider, DNS names and TLS certificates.
2. Engine: `pip install -r requirements.txt`, run `uvicorn app.main:app --host <private-ip> --port 8000` with `FAIRNESS_SERVICE_SECRET` and `FAIRNESS_STORAGE_ROOT` set. Restrict inbound traffic to the API only.
3. API: `dotnet publish api/FairAudit.Api -c Release` (verified), deploy the output, set the variables above, start. On Linux, QuestPDF needs fontconfig (`libfontconfig1`).
4. Web: `cd web && npm ci && npm run build` with `VITE_API_URL` set; upload `web/dist` and add the SPA fallback (all unknown paths → `index.html`).
5. Sign in with the seeded Super Admin, remove `Seed__*`, enable MFA on that account, create analysts/customers.
6. Smoke test: `/api/health`, login, upload, audit, publish, PDF download.

## 6. Rollback

* **Web:** redeploy the previous static build (keep the last 2–3 builds).
* **API/engine:** redeploy the previous published build. Migrations are additive; a code rollback across the `AccountSecurityNotificationsPii` migration is safe because the older build ignores the extra columns/tables.
* **Database:** if a migration must be undone, restore the pre-deployment backup (section 3) or run `dotnet ef database update <PreviousMigration>` (this drops the new tables/columns and their data — take a backup first).
* Take a database backup **before every deployment**.

## 7. Containers (UNTESTED)

`deploy/` contains Dockerfiles, an nginx config and a compose example. **They have not been built or run** — Docker was not running in the development environment. Treat them as a starting point and test before relying on them.

## 8. Known deployment blockers / decisions for you

* Choose hosts, a domain and TLS; obtain SMTP credentials; decide the retention periods and legal text (privacy/terms pages are drafts).
* QuestPDF is used under its Community licence; confirm your organisation's eligibility, or buy a licence.
* Confirm whether `OriginalDays` retention should be enabled for customer uploads.
