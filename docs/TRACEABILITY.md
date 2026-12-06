# FairAudit — Requirement Traceability Matrix

Updated after the "complete remaining work" sprint. Status: **Verified** (automated test run and passing) · **Partial** · **Missing** · **N/A**.

Evidence at last run: `pytest` 15 · `dotnet test` 128 (own test DB, fake engine) · `vitest` 11 · `scripts/e2e.ps1` 30 · `scripts/e2e-account.ps1` 39 (real engine + DB + dev mail sink, real TOTP, PDF opened with pypdf) · `web/e2e/ui.mjs` 33 · `web/e2e/ui-account.mjs` 32 (real browser) · `tsc` 0 errors · `vite build` ok · `npm audit`, `pip-audit`, `dotnet list package --vulnerable`: no known vulnerabilities.

| ID | Requirement | Status | Where | Evidence |
|---|---|---|---|---|
| R01 | Four fairness metrics (Fairlearn) | Verified | `analysis-engine/app/metrics.py` | pytest; live e2e values 0.1249 / 0.6642 |
| R02 | Group stats, small-sample flag | Verified | engine + `GroupStat` | pytest, UI |
| R03 | Missing columns / label / ground truth handled | Verified | engine + API validation | pytest, e2e (422 with clear message) |
| R04 | Absolute-gap policy defined | Verified | `Policy.cs` | PolicyTests (boundaries) |
| R05 | Undefined metrics never pass | Verified | `Policy.cs`, `AuditBuilder` | PolicyTests, workflow tests, e2e |
| R06 | Engine private: no CORS, secret, path-restricted, patched deps | Verified | `main.py`, `config.py`, pinned FastAPI/Starlette | pytest hardening; pip-audit clean |
| R07 | Classification + overall risk in .NET | Verified | `Policy.cs` | risk-rule tests + e2e High |
| R08 | Recommendations from real results | Verified | `Recommendations.cs` | RecommendationTests, UI |
| R09 | Persistence incl. policy/engine version | Verified | EF migrations `InitialCreate`, `AccountSecurityNotificationsPii` | e2e on real DB; second migration applied to populated DB after verified backup |
| R10 | .NET 10 API | Verified | `api/` | build, 128 tests, Release publish |
| R11 | React 19 + TS 5 + Vite 7 | Verified | `web/` | `tsc`, build, 11 unit tests |
| R12 | Redesigned UI, responsive, states | Partial | `web/` | browser suites incl. 390 px no-overflow; no formal accessibility audit |
| R13 | Auth: hashing, login, expiry, rate limit, safe errors | Verified | `AuthEndpoints.cs`, `Infrastructure.cs` | AuthTests, SecurityReviewTests |
| R13b | Invitations, email verification, password reset by email | Verified | `AuthEndpoints.cs`, `Accounts.cs`, `Email.cs` | InvitationAndVerificationTests, PasswordResetAndSessionTests, e2e, UI suite. **Provider:** dev sink + SMTP adapter; SMTP not tested against a live server |
| R13c | MFA (TOTP, recovery codes, re-auth, lockout) | Verified | `MfaService`, `/api/auth/mfa/*` | MfaTests (enroll, enforce, replay, recovery, lockout, disable, admin reset, reset≠bypass), real-TOTP e2e + UI |
| R13d | Session revocation | Verified | `TokenVersion` + JWT check | tests: change/reset password, logout-all, MFA change, role change |
| R14 | Roles with server-side authz | Verified | all endpoints | RoleAuthorizationTests + endpoint-metadata guard test |
| R15 | Analyst assignment enforcement (+immediate reassignment) | Verified | `VisibleDatasets/Audits` | IsolationTests, e2e |
| R16 | Customer isolation | Verified | same | IsolationTests, PDF/CSV ownership tests, UI |
| R17 | CSV upload validation, private storage | Verified | `CsvInspector`, `StorageService` | UnitTests, UploadValidationTests |
| R18 | Submission/audit workflow + status | Partial | `Audit.Status` Draft/Published/Failed | Verified; the richer 7-state lifecycle is simplified |
| R19 | PII detection / masking / retention | Verified (heuristic) | `Pii.cs`, `/api/datasets/{id}/mask`, `RetentionCleaner` | PiiScannerTests, PiiWorkflowTests, e2e, UI. Detection is heuristic by design and documented as non-exhaustive; names/free text are not detected |
| R20 | Reports: view, CSV, **server PDF**, print | Verified | `ReportPdf.cs`, `/api/reports/{id}/pdf` | PdfTests (valid PDF, access control, undefined metrics, hostile names), pypdf text check in e2e, UI download |
| R21 | Notifications (in-app + email, dedupe, safe failures) | Verified | `Notifier`, `/api/notifications`, `SubscriptionMonitor` | NotificationTests incl. failing provider |
| R22 | Subscriptions without payments | Verified | `AdminEndpoints`, `SubscriptionRules` | SubscriptionEnforcementTests |
| R23 | Public site, pricing, synthetic demo | Verified | `web/src/pages/Public.tsx` | UI suite |
| R24 | Super Admin ops | Verified | `Admin.tsx` | UI + API suites |
| R25 | Audit log of privileged actions | Verified | `AuditLogger` | workflow/PII/PDF/MFA tests, e2e |
| R26 | Contact requests stored for admin | Verified | `/api/public/contact` | PublicTests, UI |
| R27 | Rate limiting, CORS, secrets in env, production guards | Verified | `Program.cs` | tests; Production refuses DevSink email, missing Jwt key, missing DataProtection path (verified by test / manual start). HTTPS is a hosting step |
| R28 | Payment gateway | N/A | — | deferred by decision; `docs/PAYMENT_READINESS.md` |
| R29 | Git | Verified | repo + GitHub | pushed to `harshadbaldaniya/fairness-audit` (no force) |
| R30 | Dependency vulnerabilities | Verified | — | npm / pip / NuGet audits clean after upgrading FastAPI→0.143.2 (Starlette 1.8.0), pytest, vitest 5 |
| R31 | Deployment readiness | Partial | `docs/DEPLOYMENT.md`, `.env.example`s, `deploy/` | Release publish and fail-fast start verified; container files **untested**; nothing deployed |

## Known limitations / remaining work
1. **Live email provider untested** — only the dev sink and a failing-sender double were exercised; configure SMTP and send a test message.
2. **Heuristic PII** — misses names, addresses and free text; no ML detector. A masked copy is only as good as the detection plus the user's choices.
3. **Token storage** — JWT in `sessionStorage`; consider httpOnly cookie + CSRF if the threat model requires.
4. **Simplified submission lifecycle** (Draft/Published/Failed) rather than seven states; no per-customer retention configuration UI.
5. **Containers untested**; no CI pipeline; no load/performance testing; no formal accessibility audit.
6. **Frontend**: component tests cover API client, formatters and login/MFA step only; the rest is covered by browser end-to-end tests.
7. **QuestPDF Community licence** must be confirmed for your organisation.
8. Seed prices are proposed samples. SQL Server here is 2025 Express (spec said 2022).
