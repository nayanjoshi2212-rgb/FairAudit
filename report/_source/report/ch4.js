module.exports = (L) => {
  const { p, h1, h2, h3, bullets, numbered, table, kv, fig, code } = L;
  const out = [];
  const add = (...x) => x.flat().forEach((e) => out.push(e));

  add(h1('CHAPTER 4: DEVELOPMENT AND IMPLEMENTATION'));

  add(h2('4.1 Development'));
  add(h3('4.1.1 Development approach'));
  add(p('The system was built iteratively in phases, each ending with a review of the changes, automated tests, a build and a manual walk-through before the next phase began. The plan was kept in the repository (docs/IMPLEMENTATION_PLAN.md) together with a requirement traceability matrix (docs/TRACEABILITY.md) that links every requirement to the code that implements it and to the test that proves it.'));
  add(...table('Development phases', ['Phase', 'Scope', 'Result'], [
    ['0', 'Audit of the earlier prototype, baseline checkpoint, plan and repository set-up', 'Baseline commit, requirement matrix'],
    ['1', 'Foundation: .NET API, EF Core on SQL Server, three roles, configuration and secrets, health endpoint, React scaffold with sign-in', 'Working sign-in for each role'],
    ['2', 'Customer and analyst workflow: invitations, assignments, CSV upload to private storage, validation', 'Upload with ownership and assignment checks'],
    ['3', 'Fairness integration: hardened Python engine, .NET client with timeout and correlation id, policy classification, risk, recommendations, persistence', 'Audit run end to end'],
    ['4', 'Analyst review, report publication, customer view, CSV and PDF, notifications', 'Draft to published workflow'],
    ['5', 'Subscriptions without payments: plans, assignment, quota, expiry, requests, public pricing', 'Server-side quota enforcement'],
    ['6', 'Dashboards, public site and synthetic demo with real API data', 'Super Admin overview, landing page'],
    ['7', 'Hardening: security review, end-to-end tests, production build, documentation', 'All suites green'],
    ['8', 'Account security and privacy: e-mail workflows, MFA, PII scan and masking, retention, server PDF', 'Second migration'],
    ['9', 'Payments: checkout, recurring subscription, signed webhooks, immediate suspension on failure, invoices', 'Third migration'],
  ], [1, 8, 4]));

  add(h3('4.1.2 Development environment and tools'));
  add(...table('Tools used', ['Purpose', 'Tool'], [
    ['Editor', 'Visual Studio Code with the Claude Code extension'],
    ['Version control', 'Git, GitHub (repository harshadbaldaniya/fairness-audit)'],
    ['API development', '.NET SDK 10, dotnet-ef 10.0.13 for migrations, user-secrets for secrets'],
    ['Web development', 'Node.js 22, npm, Vite 7 dev server with an /api proxy, TypeScript compiler, Vitest'],
    ['Engine development', 'Python 3.13 virtual environment, pytest, pip-audit, pypdf (to read generated PDFs)'],
    ['Database', 'SQL Server 2025 Express, sqlcmd'],
    ['Browser automation', 'playwright-core driving Microsoft Edge or Chrome'],
    ['Scripts', 'PowerShell scripts for starting each service and running the end-to-end checks'],
    ['Diagrams', 'Generated from code so that they can be updated with the system'],
  ], [3, 8]));

  add(h3('4.1.3 Project structure'));
  add(...code(`FairAudit/
  analysis-engine/       Python FastAPI service (app/, tests/, data/)
  api/
    FairAudit.Api/       ASP.NET Core project
      Domain/            Entities.cs, Billing.cs
      Data/              AppDbContext.cs, Seeder.cs, Migrations/
      Endpoints/         AuthEndpoints, AuthAndPublic, AdminEndpoints,
                         WorkEndpoints, BillingEndpoints
      Services/          Policy, AuditBuilder, Recommendations, Pii,
                         CsvInspector, ReportPdf, InvoicePdf, Email,
                         Accounts (MFA, tokens, notifier), Billing, Jobs
    FairAudit.Tests/     xUnit test project (143+ tests)
  web/
    src/                 App.tsx, api.ts, auth.tsx, ui.tsx, pages/
    e2e/                 browser end-to-end scripts
  react-app/             original prototype (kept for reference)
  scripts/               start-*.ps1, e2e*.ps1
  docs/                  plan, traceability, deployment, payments
  deploy/                container and nginx examples (untested)`));

  add(h3('4.1.4 Fairness engine (Python)'));
  add(p('The engine is a small FastAPI application of about 360 lines. It exposes two endpoints: GET /health and POST /analyze. It deliberately contains no business rules: it returns numbers, and the .NET API decides what they mean. This keeps the mathematics replaceable and the policy auditable in one place.'));
  add(p('For each analysis request the engine takes the following steps:'));
  add(...numbered([
    'Check the shared secret header with a constant-time comparison; reject the call if a secret is configured and does not match.',
    'Resolve the file path and refuse anything outside the configured storage root or without the .csv extension.',
    'Load the file with pandas, check that the requested columns exist and give a clear message if not.',
    'Convert the decision column and the optional outcome column to binary 0/1 using the favourable value; refuse a column with more than two distinct values.',
    'Drop rows with missing values in the chosen columns and remember how many rows were used.',
    'For each protected attribute build a Fairlearn MetricFrame with selection rate, true-positive rate, false-positive rate and count, and compute the four summary metrics.',
    'Flag every group smaller than the minimum group size (default 30) and return a response that contains numbers, group statistics and dataset information only.',
  ]));
  add(...code(`def resolve_csv_path(raw: str) -> Path:
    """Resolve a caller-supplied path and refuse anything outside the storage root."""
    root = storage_root()
    candidate = Path(raw)
    candidate = (candidate if candidate.is_absolute() else root / candidate).resolve()
    if candidate != root and root not in candidate.parents:
        raise PathNotAllowed("The file is outside the permitted storage area.")
    if candidate.suffix.lower() != ".csv":
        raise PathNotAllowed("Only .csv files can be analysed.")
    return candidate`));
  add(p('Special cases are handled explicitly. If a protected attribute has only one group, or a group has no positive cases, the affected metric is returned as undefined (null) with a note instead of 0, because 0 would look like perfect fairness. The disparate impact ratio uses the lowest group selection rate divided by the highest.'));

  add(h3('4.1.5 Web API (.NET)'));
  add(p('The API is organised as minimal-API endpoint groups. Each group declares its authorization once, so an endpoint cannot be added without a decision about who may call it. The main concerns are described below.'));
  add(h3('4.1.5.1 Configuration and start-up checks'));
  add(p('All settings come from configuration. Secrets (JWT key, engine secret, gateway keys, administrator password) are read from user-secrets in development and from environment variables in production and are never committed. The application refuses to start if the JWT key is shorter than 32 characters, if the data-protection key folder is missing in production, if the development e-mail sink is selected in production, or if the simulated payment provider is selected in production. The database is created and migrated at start-up when enabled, and the first Super Admin is seeded from configuration.'));
  add(h3('4.1.5.2 Authentication and sessions'));
  add(p('Passwords are hashed with the ASP.NET Core PasswordHasher (PBKDF2 with a per-user salt). A valid sign-in returns a signed JSON Web Token valid for 60 minutes. The bearer-token handler is extended with a validation event that reloads the user on every request and fails the request if the user or the customer is inactive, if the role in the token differs from the database, or if the token version differs. This is what makes deactivation, role change and "sign out everywhere" take effect immediately.'));
  add(p('One-time tokens (invitation, e-mail verification, password reset) are 256-bit random values. Only their SHA-256 hash is stored, they expire, they can be used once, and a newer request of the same kind supersedes an older one. The forgot-password endpoint does its work off the request path and answers identically whether or not the account exists.'));
  add(p('Two-step verification follows RFC 6238 (TOTP): a 30-second step, a six-digit code and the Otp.NET library. The shared secret is encrypted with ASP.NET Data Protection; the last accepted time step is stored to stop a code being replayed; five wrong codes lock verification for 15 minutes; ten recovery codes are shown once and stored as hashes; disabling or regenerating needs the password and a code. A correct password alone never produces a session when two-step verification is on, and a password reset does not bypass it.'));
  add(h3('4.1.5.3 Authorization and isolation'));
  add(p('Roles are enforced by the endpoint group policies. On top of the role, record-level rules limit what a query can return: a Customer sees only datasets and published audits of their own organisation; an Analyst sees only datasets and audits of customers assigned to them; the Super Admin sees all. These rules are expressed once, as "visible dataset" and "visible audit" queries that every endpoint uses, so a record outside the user\'s scope behaves as if it did not exist and the API answers 404. An automated test enumerates every route and fails the build if a route is not protected or not on the explicit allow-list, and checks that every admin route requires the SuperAdmin role.'));
  add(h3('4.1.5.4 Upload, validation and quota'));
  add(p('The upload endpoint first checks the subscription state and the quota, then validates the file with a hand-written CSV inspector that handles quoted fields with commas and line breaks, rejects binary or non-UTF-8 data, ragged rows, duplicate or empty column names, fewer than 20 or more than 500,000 rows and more than 200 columns. The file is written under a random name inside the private storage folder. The submission counter and the storage counter are increased with a single conditional update, so two simultaneous uploads cannot both pass when only one slot remains (a concurrency test proves this).'));
  add(h3('4.1.5.5 Personal data scan and masking'));
  add(p('The scanner reads at most 20,000 rows and tests each text column with patterns for e-mail, phone, United States social security number, Indian PAN, Aadhaar (checked with the Verhoeff checksum), payment-card numbers (checked with the Luhn checksum) and IPv4 addresses, and also looks at header names such as name, phone, address or dob. Confidence is decided per column: when at least 80 % of the non-empty values match a strong pattern (e-mail, SSN, PAN, Aadhaar or card number) the column is High; at least 80 % with a matching header name is also High; at least 20 % is Medium; anything lower is Low, and a column where fewer than 2 % of the values match and the header gives no hint is ignored as a coincidence. Digit-only phone-like values are common in ordinary data (identifiers, amounts), so without a header hint they never rise above Medium. The result contains column, type, confidence and counts, never the values.'));
  add(...code(`public static bool Luhn(string digits)
{
    if (digits.Length is < 13 or > 19) return false;
    int sum = 0; bool dbl = false;
    for (var i = digits.Length - 1; i >= 0; i--)
    {
        var d = digits[i] - '0';
        if (dbl) { d *= 2; if (d > 9) d -= 9; }
        sum += d; dbl = !dbl;
    }
    return sum % 10 == 0;
}`));
  add(p('Masking creates a new dataset and never modifies the original. Three modes exist: redact (replace by [REDACTED]), hash (replace by a keyed hash with a random per-operation key that is thrown away, so the pseudonym cannot be reversed or linked across files) and drop (remove the column). Masked copies get an expiry date and are deleted by a background job; owners can also delete the stored file of a dataset, which keeps the audit results but releases the storage allowance.'));
  add(h3('4.1.5.6 Fairness policy, risk and recommendations'));
  add(p('The policy class holds the version and the thresholds as constants and contains two small functions that implement the rules of Chapter 2. They are the most heavily unit-tested code in the system.'));
  add(...code(`public static string Classify(string key, double? value)
{
    if (value is null || double.IsNaN(value.Value) || double.IsInfinity(value.Value))
        return MetricStatus.NotAvailable;           // never a pass
    var v = value.Value;
    if (key == MetricKeys.DisparateImpact)
        return v >= RatioPass ? MetricStatus.Pass : v >= RatioReview ? MetricStatus.Review : MetricStatus.Fail;
    var gap = Math.Abs(v);
    return gap <= DiffPass ? MetricStatus.Pass : gap <= DiffReview ? MetricStatus.Review : MetricStatus.Fail;
}

public static string OverallRisk(IEnumerable<string> statuses)
{
    var list = statuses.ToList();
    if (list.Count == 0 || list.All(s => s == MetricStatus.NotAvailable)) return RiskLevel.Undetermined;
    var fails = list.Count(s => s == MetricStatus.Fail);
    var reviews = list.Count(s => s == MetricStatus.Review);
    if (fails >= 2) return RiskLevel.High;
    if (fails == 1 || reviews >= 2) return RiskLevel.Medium;
    return RiskLevel.Low;
}`));
  add(p('The recommendation builder walks the stored metrics and group statistics. For every Fail or Review metric it creates a recommendation whose trigger quotes the real value (for example "Disparate impact ratio on age_band = 0.6642 (Fail)"), with advice text chosen by metric type and a closing sentence that the figure is a statistical indicator and not proof of discrimination. It also adds recommendations for small groups, unavailable metrics and dropped rows.'));
  add(h3('4.1.5.7 Calling the engine'));
  add(p('A typed HTTP client calls the engine with the shared secret header, a correlation identifier and a timeout of 120 seconds. Errors are translated into two classes: invalid input (for example a non-binary outcome), whose message is safe to show to the analyst, and unavailable service, whose message is generic. In both cases the audit is stored as Failed, the internal reason is kept for staff only and the analyst is notified.'));
  add(h3('4.1.5.8 Reports'));
  add(p('Reports are produced by the report mapper (JSON for the screen and CSV) and by QuestPDF (PDF) from the stored audit only. The customer version of the mapper omits analyst notes and failure reasons. CSV cells that start with =, +, - or @ are prefixed so that a spreadsheet cannot execute them as formulas. Every download is written to the audit log.'));
  add(h3('4.1.5.9 Subscriptions and quota'));
  add(p('The subscription rules are collected in one static class: the effective status (computed from stored status and dates), whether a status allows submissions, and the lookup of the current subscription (the newest one). The administrator actions activate, suspend, renew and cancel update the stored state, write a history row and notify the customer. A background job runs hourly to raise expiry notifications and to delete expired files; notifications are de-duplicated with a key so that repeated runs do not repeat messages.'));
  add(h3('4.1.5.10 Payments and invoices'));
  add(p('Payment support is isolated in a payment service and an interface with three implementations: a disabled provider (the default), a simulated provider for development and a Razorpay provider. The design decisions that make it safe are listed below.'));
  add(...bullets([
    '**The server decides the amount.** The client sends only the plan and the interval. The server reads the price, adds the configured tax and stores the amount in paise in a checkout session.',
    '**The webhook is the only trusted signal.** The webhook endpoint reads the raw body, computes HMAC-SHA256 with the webhook secret, compares it in constant time with the signature header and rejects the request before parsing anything if it does not match.',
    '**Each event is applied once.** The gateway event identifier is inserted into a unique table first; a repeated event hits the unique index and is acknowledged without effect.',
    '**The amount must match.** A charge whose amount or currency differs from the checkout is recorded as failed, activates nothing and notifies the administrators.',
    '**A failure suspends at once.** A failed or exhausted renewal sets the subscription to Suspended inside the same transaction. A successful charge, or an administrator, can reactivate it.',
    '**One live plan.** A new paid subscription replaces the earlier one (which is cancelled, and whose gateway renewal is stopped) so that the customer is never billed twice. An active plan cannot be bought again and a smaller plan cannot be bought online.',
    '**Invoices are snapshots.** The invoice number comes from a SQL Server sequence; the invoice stores the names, period, amounts and seller details at the time of payment, and the PDF is rendered from that snapshot.',
  ]));
  add(...code(`/// HMAC-SHA256 of the exact request body, hex encoded, compared in constant time.
public bool VerifyWebhookSignature(string body, string? signature)
{
    if (string.IsNullOrEmpty(signature) || string.IsNullOrEmpty(Cfg.WebhookSecret)) return false;
    var expected = Convert.ToHexString(HMACSHA256.HashData(
        Encoding.UTF8.GetBytes(Cfg.WebhookSecret), Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
    return CryptographicOperations.FixedTimeEquals(
        Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(signature.Trim().ToLowerInvariant()));
}`));
  add(h3('4.1.5.11 Notifications, audit log and background work'));
  add(p('The notifier writes an in-application notification and, if the recipient has a verified address, sends an e-mail through the e-mail interface. A failure of the e-mail provider is recorded as the exception type only (no address or credential) and does not fail the request. The audit logger queues a log row that is saved with the caller\'s own save, so the log entry and the action commit together. A hosted background service runs the subscription monitor and the retention cleaner at a configurable interval.'));
  add(h3('4.1.5.12 Protection of the HTTP surface'));
  add(...bullets([
    'Rate limiting per client address: sign-in, token-accepting and sensitive endpoints 10 per minute, contact form 5 per minute.',
    'Response headers on every call: Content-Security-Policy default-src none, Cache-Control no-store, X-Content-Type-Options nosniff, X-Frame-Options DENY and Referrer-Policy no-referrer; HSTS and HTTPS redirection outside development.',
    'CORS limited to the configured web origin.',
    'Request size limits: 32 MB at the server and the plan\'s limit for each upload; a 256 KB limit on the webhook body.',
    'Generic error messages for authentication failures; 404 rather than 403 for records the user may not know about.',
  ]));

  add(h3('4.1.6 Web application (React)'));
  add(p('The web application is a single-page application written in TypeScript. It has no state-management library; a small authentication context keeps the signed-in user and the token, and a tiny data-loading hook handles loading, error and reload for each screen.'));
  add(...table('Web application structure', ['File', 'Purpose'], [
    ['main.tsx, App.tsx', 'Application entry and the route table: public pages, account flows, and one protected area per role (admin, analyst, portal).'],
    ['api.ts', 'The only place that talks to the server: attaches the bearer token, converts errors into ApiError with the server message, signs the user out on a 401 and downloads files with the token. It also holds the TypeScript types of every response.'],
    ['auth.tsx', 'Authentication context: sign-in (with the second step), sign-out, loading the current user, adopting a fresh token after a password change.'],
    ['ui.tsx', 'Shared components: Badge, Async (loading, error and empty states), Modal, confirmation dialog, Field, toast messages, formatters for dates, bytes and money.'],
    ['pages/Public.tsx', 'Landing page with the interactive demo, pricing, contact, privacy and terms.'],
    ['pages/AccountFlows.tsx, Account.tsx', 'Sign-in, forgot and reset password, accept invitation, verify e-mail; password change, two-step verification set-up with QR code, sessions and notifications.'],
    ['pages/Customer.tsx, ReportView.tsx, PiiPanel.tsx', 'Customer portal: reports, upload, submissions, subscription; report view with downloads; privacy findings and masking dialog.'],
    ['pages/Analyst.tsx', 'Work queue, datasets, run-audit dialog, audits list and audit detail with notes and publish.'],
    ['pages/Admin.tsx', 'Super Admin overview, users, customers, plans, subscriptions, requests, audits and audit log.'],
    ['pages/Billing.tsx', 'Pay online panel, simulated checkout page and the administrator payments list.'],
    ['pages/Shell.tsx', 'Layout with role-specific navigation and a role guard. The guard is only a convenience; the server enforces every permission.'],
  ], [4, 8]));
  add(p('The session token is kept in sessionStorage so that it disappears when the tab is closed. This is a documented trade-off: it is exposed to cross-site scripting, which is mitigated by the strict content security policy and by the absence of any code that inserts HTML. Because the token is sent in the Authorization header and not in a cookie, classic cross-site request forgery does not apply.'));

  add(h3('4.1.7 API reference'));
  add(p('The API has more than sixty routes. The tables list them by area. All routes except those marked public require a signed-in user of the stated role.'));
  add(...table('Public and authentication routes', ['Method and path', 'Access', 'Purpose'], [
    ['GET /api/health', 'Public', 'Reports api, database and engine state.'],
    ['GET /api/public/plans', 'Public', 'Active plans for the pricing page.'],
    ['POST /api/public/contact', 'Public, rate limited', 'Stores a contact, demo or get-started request.'],
    ['POST /api/auth/login', 'Public, rate limited', 'Password sign-in; returns a token or requests the second step.'],
    ['POST /api/auth/mfa/verify', 'Public, rate limited', 'Completes sign-in with a TOTP or recovery code.'],
    ['GET /api/auth/me', 'Any role', 'Current user.'],
    ['POST /api/auth/change-password, logout-all', 'Any role', 'Password change and global sign-out.'],
    ['POST /api/auth/forgot-password, reset-password', 'Public, rate limited', 'Password reset flow.'],
    ['POST /api/auth/accept-invite, verify-email, send-verification', 'Public / any role', 'Invitation and e-mail verification.'],
    ['POST /api/auth/mfa/setup, enable, disable, recovery-codes', 'Any role, rate limited', 'Manage two-step verification.'],
    ['GET /api/notifications; POST {id}/read, read-all', 'Any role', 'In-application notifications.'],
  ], [5, 2.5, 5]));
  add(...table('Work routes (datasets, audits, reports, subscription)', ['Method and path', 'Access', 'Purpose'], [
    ['GET /api/datasets; POST /api/datasets', 'Customer, Analyst, Admin (scoped)', 'List visible datasets; upload a CSV.'],
    ['POST /api/datasets/{id}/mask; DELETE /api/datasets/{id}/file', 'Owner or assigned staff', 'Create a masked copy; delete the stored file.'],
    ['GET /api/audits; POST /api/audits; GET /api/audits/{id}', 'Analyst, Admin', 'List, run and read audits (internal view).'],
    ['PUT /api/audits/{id}/notes; POST /api/audits/{id}/publish', 'Analyst, Admin', 'Add internal notes; publish a draft.'],
    ['GET /api/reports; GET /api/reports/{id}', 'Customer (scoped)', 'Published reports of the organisation.'],
    ['GET /api/reports/{id}/csv, /pdf', 'Customer, staff', 'Download a published report.'],
    ['GET /api/me/subscription; POST /api/me/subscription-requests', 'Customer', 'Plan and usage; send an upgrade or renewal request.'],
  ], [5.5, 3, 4.5]));
  add(...table('Administration routes (all require Super Admin)', ['Method and path', 'Purpose'], [
    ['GET /api/admin/overview', 'Counters, subscriptions by status, risk distribution, analyst workload.'],
    ['GET, POST /api/admin/users; PUT /users/{id}', 'List, create (invitation or temporary password) and update users.'],
    ['POST /api/admin/users/{id}/reset-password, reset-mfa, resend-invite', 'Sensitive actions; password re-entry required for the first two.'],
    ['GET, POST /api/admin/customers; PUT /customers/{id}', 'Customers and analyst assignment.'],
    ['GET, POST /api/admin/plans; PUT /plans/{id}', 'Plan management.'],
    ['GET, POST /api/admin/subscriptions; GET {id}/history; POST {id}/action; GET /expiring', 'Assign, activate, suspend, renew, cancel and follow up subscriptions.'],
    ['GET /api/admin/contact-requests; POST {id}/handled', 'Website requests.'],
    ['GET /api/admin/subscription-requests; POST {id}/resolve', 'Customer upgrade and renewal requests.'],
    ['GET /api/admin/audit-logs', 'Audit log.'],
    ['GET /api/admin/billing/payments; GET /billing/invoices/{id}/pdf', 'Payments list and invoice PDF.'],
  ], [6, 6]));
  add(...table('Payment routes', ['Method and path', 'Access', 'Purpose'], [
    ['GET /api/me/billing', 'Customer', 'Payments enabled, tax rate, auto-renew state, invoices and payments.'],
    ['POST /api/me/billing/checkout', 'Customer, rate limited', 'Creates a checkout and returns the payment page address.'],
    ['POST /api/me/billing/auto-renew', 'Customer, rate limited', 'Turns automatic renewal off.'],
    ['GET /api/me/billing/invoices/{id}/pdf', 'Customer (own)', 'Invoice PDF.'],
    ['GET, POST /api/me/billing/simulate/{id}', 'Customer, simulated provider only', 'Development payment page and outcome.'],
    ['POST /api/webhooks/razorpay', 'Anonymous, signature verified', 'Receives gateway events.'],
  ], [5.5, 3.5, 4.5]));

  add(h3('4.1.8 How the system is run'));
  add(...code(`# one-time set-up
cd analysis-engine; python -m venv .venv; .\\.venv\\Scripts\\python -m pip install -r requirements.txt
cd api\\FairAudit.Api
dotnet user-secrets set "Jwt:Key" "<random 64+ characters>"
dotnet user-secrets set "Engine:Secret" "<random 40 characters>"
dotnet user-secrets set "Seed:AdminEmail" "admin@example.com"
dotnet user-secrets set "Seed:AdminPassword" "<10+ characters, letters and digits>"
cd web; npm install

# run (three terminals)
scripts\\start-engine.ps1     # Python engine on 127.0.0.1:8000
scripts\\start-api.ps1        # .NET API on http://localhost:5021
scripts\\start-web.ps1        # Vite on http://localhost:5173`));
  add(p('The database is created and migrated automatically on first start. In development, e-mail is written to text files in storage/dev-mail instead of being sent, and the simulated payment provider is switched on in the local development settings, so the complete flow can be demonstrated without any external account.'));

  add(h3('4.1.9 Security measures at a glance'));
  add(...table('Threats and the measures that address them', ['Threat', 'Measure in the system'], [
    ['Stolen or guessed passwords', 'PBKDF2 hashing, 10-character minimum with letters and digits, generic errors, per-IP rate limit, optional TOTP.'],
    ['Stolen one-time link or code', 'Random 256-bit tokens stored as hashes, short life, single use, supersession; TOTP replay protection and lock-out.'],
    ['Access to another customer\'s data (IDOR)', 'Record-level queries, 404 for out-of-scope records, tests for every resource type including PDF and CSV.'],
    ['Privilege escalation', 'Server-side role policies, guard test over all routes, no self-demotion, sensitive admin actions need password re-entry.'],
    ['Session persistence after a change', 'Token version and per-request revalidation.'],
    ['Malicious file upload', 'Extension and content checks, text-only CSV, size and row limits, random stored name, no execution, private folder.'],
    ['Path traversal to the engine', 'Engine accepts only .csv inside the storage root and only with the shared secret on localhost.'],
    ['Formula injection in CSV or PDF', 'Prefixing of dangerous cells; PDF text laid out as plain text, never as markup.'],
    ['Leaking personal data', 'Findings without values, masking by new copy, retention deletion, logs without data.'],
    ['Forged payment notification', 'HMAC verification of the raw body, event de-duplication, amount check.'],
    ['Client tampering with price', 'The server computes the amount; the client sends only plan and interval.'],
    ['Double billing', 'One live plan, refusal of duplicate purchase, cancelling the replaced subscription\'s renewal.'],
    ['Dependency vulnerabilities', 'npm, pip and NuGet audits were clean at the last run; FastAPI and Starlette were upgraded to patched versions.'],
  ], [4, 8]));

  add(h3('4.1.10 Problems faced and how they were solved'));
  add(...table('Problems and solutions', ['Problem', 'Cause', 'Solution'], [
    ['The first audit failed with "The uploaded CSV file could not be found"', 'The engine\'s storage folder in the local environment file pointed to a folder that did not exist, while the API had saved the file in the project folder.', 'The storage path was corrected and the engine restarted; the failed run remains in the audit list as evidence that failures are stored safely and hidden from the customer.'],
    ['Metrics undefined for some groups', 'A group with no positive cases makes a rate undefined.', 'Undefined values are returned as null, shown as "Not available" and never counted as a pass.'],
    ['Risk of exceeding the quota with two simultaneous uploads (identified at design time)', 'A separate check and update would leave a gap between them.', 'A single conditional update on the counters, proved with a concurrency test.'],
    ['Customer could pay twice for the same plan', 'Checkout did not look at the current subscription.', 'Eligibility check: active plan refused, smaller plan refused, upgrade replaces the old subscription.'],
    ['Replayed or duplicated gateway notifications', 'Gateways retry notifications.', 'Unique event table; duplicates are acknowledged and ignored.'],
    ['Build failed because the running API locked its files', 'The development server held the executable open.', 'Stop the API before building or running the tests.'],
    ['Test assembly blocked on one machine by Windows application control', 'A security policy prevented a freshly built unsigned test assembly from loading.', 'Documented; the tests are run from a machine or session where the policy allows it.'],
  ], [4, 4, 5]));

  // ------------------------------------------------------------------ 4.2
  add(h2('4.2 Coding Standards'));
  add(p('A coding standard keeps a codebase that several people write readable and predictable. The following standards were followed in the three code bases and were checked by the compilers, by the type checker, by reviewing every change and by the tests.'));
  add(h3('4.2.1 Naming conventions'));
  add(...table('Naming conventions', ['Item', 'Convention', 'Example'], [
    ['C# classes, records, methods, properties', 'PascalCase', 'SubscriptionRules, EffectiveStatus, ApplyChargedAsync'],
    ['C# private fields and locals, parameters', 'camelCase', 'customerId, session'],
    ['C# constants', 'PascalCase', 'DiffPass, MaxScanRows'],
    ['C# async methods', 'End with Async', 'NotifyCustomerUsersAsync'],
    ['TypeScript components and types', 'PascalCase', 'SubscriptionPage, BillingInfo'],
    ['TypeScript variables and functions', 'camelCase', 'downloadPdf, reload'],
    ['Python functions and variables', 'snake_case', 'resolve_csv_path, positive_label'],
    ['Python classes', 'PascalCase', 'ValidationError, AnalyzeRequest'],
    ['Database tables', 'Plural PascalCase (EF Core convention)', 'Subscriptions, AuditMetrics'],
    ['Database columns', 'PascalCase; UTC dates end with Utc; ids end with Id', 'ExpiryUtc, CustomerId'],
    ['Test methods', 'A sentence that states the rule', 'A_failed_payment_suspends_immediately_and_an_administrator_can_lift_it'],
    ['Git commits', 'Imperative sentence summarising the change', 'Add account-security UI, privacy panel, PDF download and e2e scripts'],
  ], [4, 4, 5]));
  add(h3('4.2.2 Structure and layout'));
  add(...bullets([
    'One responsibility per file: endpoints only translate HTTP to calls, rules live in services, data shapes in the domain folder.',
    'Rules that must be identical everywhere (policy thresholds, subscription status, visible-record queries) exist exactly once and are reused.',
    'Nullable reference types are enabled in C#, TypeScript is compiled in strict mode, and Pydantic models validate the engine\'s input and output, so type errors are found at build time.',
    'Four-space indentation in C# and Python, two in TypeScript; lines are kept readable; no commented-out code is left in the repository.',
    'Constants and limits are named values, not numbers repeated in code.',
  ]));
  add(h3('4.2.3 Comments and documentation'));
  add(...bullets([
    'Comments explain why, not what: for example why a value is returned as null instead of 0, or why a token is stored only as a hash.',
    'Every public rule that affects users (thresholds, retention, subscription policy, payment rules) is also written in the documentation under docs/.',
    'The requirement traceability matrix lists the requirement, the code location and the evidence, and was updated after each phase.',
  ]));
  add(h3('4.2.4 Error handling and logging'));
  add(...bullets([
    'Errors that a user can fix return a clear message and a suitable status code (400, 403, 404, 409, 413, 422, 429); errors the user cannot fix return a generic message.',
    'Exceptions from the engine, the e-mail provider and the gateway are caught at the boundary and converted into safe messages. Response bodies from third parties are never logged or returned.',
    'Logs record the exception type and identifiers, not personal data, tokens, passwords or dataset values.',
    'Failures never leave half-applied state: multi-step changes use a transaction, and notifications are sent only after the change has been saved.',
  ]));
  add(h3('4.2.5 Security coding rules'));
  add(...bullets([
    'Never trust the client: amounts, roles, owners and file names are decided on the server.',
    'Every endpoint declares its authorization; new endpoints that are not on the allow-list and not protected fail the guard test.',
    'Use parameterised access through Entity Framework Core only; no string-built SQL.',
    'Compare secrets and signatures in constant time.',
    'Secrets come from configuration, never from source code; the repository contains only example files.',
    'Validate everything that comes from outside: file content, column names, enumerations and lengths.',
    'Prefer "not found" to "forbidden" for records outside the user\'s scope.',
  ]));
  add(h3('4.2.6 Database standards'));
  add(...bullets([
    'Schema changes only through EF Core migrations that are committed with the code; migrations are additive and their Down method drops only what they created.',
    'Keys, unique constraints and indexes are declared in the model (for example unique e-mail, unique invoice number, unique gateway event).',
    'Money uses decimal(12,2) and gateway amounts use integer minor units; times are UTC.',
    'Foreign keys restrict deletion unless the child has no meaning without the parent.',
  ]));
  add(h3('4.2.7 Version control and review'));
  add(...bullets([
    'Work is committed in small, described steps; the main branch is kept buildable.',
    'Before a change is accepted: build with no warnings introduced, type check, run the test suites, walk through the changed screen.',
    'Generated and local files (secrets, local settings, uploads, e-mail sink, build output) are excluded by .gitignore.',
  ]));
  add(h3('4.2.8 Testing standards'));
  add(...bullets([
    'Every business rule and every security rule has at least one test written so that it fails if the rule is removed.',
    'Tests use a separate test database that is recreated on each run, and a fake engine so that results are deterministic.',
    'Negative tests are as important as positive ones: other customer, wrong role, expired link, replayed code, forged signature, wrong amount.',
  ]));
  return out;
};
