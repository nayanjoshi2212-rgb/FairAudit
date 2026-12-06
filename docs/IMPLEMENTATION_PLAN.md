> **Status update:** Phases 1 to 7 and the follow-up "remaining work" sprint are implemented and verified; see `docs/TRACEABILITY.md` for evidence per requirement and `docs/DEPLOYMENT.md` for Phase 9. The "Open items" at the bottom of this file are resolved (GitHub remote configured and pushed; `FairAudit` database created). What remains is listed under "Known limitations" in the traceability matrix.
# FairAudit â€” Phased Implementation Plan

## Target layout

```
D:\FairAudit
â”œâ”€ analysis-engine/   Python 3.13 + FastAPI + Fairlearn (existing; hardened in Phase 3)
â”œâ”€ api/               .NET 10 Web API + EF Core (new, Phase 1)
â”œâ”€ web/               React 19 + TypeScript 5 + Vite 7 (new, Phase 1+; replaces the prototype UI)
â”œâ”€ react-app/         ORIGINAL prototype wrapper â€” preserved untouched as reference
â””â”€ docs/
```
`react-app/` is retained until `web/` reaches feature parity, then archived (not deleted). A byte copy of the original also exists at `D:\FairAudit_backup_original` (outside the repo).

Architecture: `web` â†’ `api` (.NET, only public service) â†’ `analysis-engine` (private, localhost + shared secret) ; `api` â†’ SQL Server `localhost\SQLEXPRESS`.

## Decisions / defaults (documented, non-blocking)
- DB: new database `FairAudit` created via EF Core migrations in Phase 1 (not in Phase 0).
- Secrets via user-secrets / environment variables; `.env.example` only is committed.
- Auth: cookie or JWT with short expiry decided in Phase 1; passwords hashed with ASP.NET Identity hasher; login rate limiting.
- Difference metrics use **absolute** gaps; policy version `v1` = thresholds in the master prompt.
- Payments: none. Payment-related code will live behind a separate `IPaymentProvider` seam added only when approved.

## Phases

| Phase | Scope | Exit criteria |
|---|---|---|
| 0 | Audit, matrix, plan, `.gitignore`, git init + checkpoint | This document set committed; baseline results recorded |
| 1 | Foundation: `api` solution, EF Core + migrations on SQLEXPRESS, Identity/roles (SuperAdmin, Analyst, Customer), config/secrets, health endpoint, `web` scaffold (React 19/TS/Vite 7) with login | `dotnet build/test`, migration applied, login works for each role, role-denied tests pass |
| 2 | Customer/Analyst workflow: invitations, assignments, CSV upload to private storage, validation, submission status machine | Ownership + assignment IDOR tests pass |
| 3 | Fairness integration: harden Python (storage root, secret, no CORS `*`), .NET client w/ timeout + correlation ID, classification + risk + recommendations in .NET, persistence | Threshold unit tests exact; success/failure analysis integration tests |
| 4 | Analyst review, report publication, customer report view/PDF/CSV, notifications | Report access control tests |
| 5 | Subscriptions without payments: plans, assignment, usage/quota enforcement, expiry/suspension, upgrade/renewal requests, public pricing | Quota enforced server-side; tests |
| 6 | Dashboards + public site + synthetic demo, real API data everywhere | No unlabeled mock data |
| 7 | Hardening: security, E2E, production builds, docs | All suites green; setup docs verified |

## Per-phase cycle
Implement â†’ review diff â†’ unit/integration tests â†’ build/type-check â†’ manual workflow â†’ fix â†’ regression â†’ update matrix/docs â†’ report â†’ commit (only if verified) â†’ push after remote confirmation.

## Open items needing the owner
1. GitHub remote URL (a public `fairness-audit` repo exists on GitHub â€” confirm it is the intended destination before any remote is added or pushed; pushing to a public repo publishes the code).
2. Confirm Phase 1 may create the `FairAudit` database on `localhost\SQLEXPRESS`.
