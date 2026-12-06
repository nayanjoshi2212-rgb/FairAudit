const tests = require('./tests.json');

module.exports = (L) => {
  const { p, h1, h2, h3, bullets, numbered, table, kv, fig, code } = L;
  const out = [];
  const add = (...x) => x.flat().forEach((e) => out.push(e));
  const human = (n) => { const s = n.replace(/_/g, ' ').replace(/\bpii\b/gi, 'PII').replace(/\bmfa\b/gi, 'MFA').replace(/\btotp\b/gi, 'TOTP').replace(/\bpdf\b/gi, 'PDF').replace(/\bcsv\b/gi, 'CSV').replace(/\bhtml\b/gi, 'HTML'); return s[0].toUpperCase() + s.slice(1) + '.'; };
  const pending = new Set(['An_active_plan_cannot_be_paid_for_twice_but_an_expiring_one_can', 'A_smaller_plan_is_refused_online_and_an_upgrade_replaces_the_old_subscription']);
  const moduleOf = {
    InvitationAndVerificationTests: 'Accounts', PasswordResetAndSessionTests: 'Accounts and sessions', MfaTests: 'Two-step verification',
    BillingTests: 'Payments', RazorpayWebhookTests: 'Payments (webhook)', NotificationTests: 'Notifications', PiiScannerTests: 'PII scan', PiiWorkflowTests: 'PII workflow',
    PdfTests: 'PDF report', AuthTests: 'Authentication', RoleAuthorizationTests: 'Roles', IsolationTests: 'Isolation', WorkflowTests: 'Audit workflow',
    UploadValidationTests: 'Upload', SubscriptionEnforcementTests: 'Subscriptions', PublicTests: 'Public site', SecurityReviewTests: 'Security review',
    PolicyTests: 'Policy', RecommendationTests: 'Recommendations', CsvInspectorTests: 'CSV validation',
  };

  add(h1('CHAPTER 5: TESTING'));
  add(h2('5.1 Test Cases'));
  add(h3('5.1.1 Testing strategy'));
  add(p('Testing in this project has one rule: a statement in this report is only made if a test or a recorded run can reproduce it. The strategy therefore combines several levels, each aimed at a different kind of defect.'));
  add(...table('Levels of testing', ['Level', 'What is tested', 'How'], [
    ['Unit tests', 'Policy thresholds and risk rule, recommendation builder, CSV inspector, PII patterns and checksums, masking, engine path rules and metric calculation.', 'xUnit (C#) and pytest (Python); no network and no database.'],
    ['Integration tests', 'Every endpoint through the real HTTP pipeline against a real SQL Server test database, including authentication, authorization, validation, quota, workflow, notifications, PDF and payments.', 'xUnit with WebApplicationFactory; a fake engine gives deterministic numbers; the test database is dropped and recreated on each run.'],
    ['Security tests', 'Unprotected endpoints, role restrictions, record isolation, token reuse, replay, lock-out, rate limits, production guards, forged payment notifications.', 'Negative tests inside the integration suite and a route-enumeration test.'],
    ['System (end-to-end) API tests', 'The real engine, real database and real e-mail sink running together: invitation, reset, MFA with real TOTP codes, PII masking, audit, publication, PDF read by an independent library.', 'PowerShell scripts e2e.ps1 and e2e-account.ps1 against the running stack.'],
    ['System (end-to-end) UI tests', 'The browser flows of every role, including mobile width and absence of console errors.', 'Playwright driving Edge or Chrome: ui.mjs and ui-account.mjs.'],
    ['Component tests', 'API client, formatters and the sign-in/second-step component.', 'Vitest with Testing Library.'],
    ['Static checks', 'Type correctness and dependency vulnerabilities.', 'tsc, vite build, npm audit, pip-audit, dotnet list package --vulnerable.'],
  ], [2.5, 6, 5]));
  add(h3('5.1.2 Test environment'));
  add(...kv('Test environment', [
    ['Machine', 'Windows 11 laptop, SQL Server 2025 Express, .NET SDK 10, Node.js 22, Python 3.13'],
    ['Test database', 'FairAuditTest on the local server, recreated for each test run so that every migration is exercised on an empty database'],
    ['Engine in API tests', 'A fake engine selected by the prediction column name (for example pred_fail gives a biased result, pred_boom simulates an outage)'],
    ['Engine in system tests', 'The real Python engine with Fairlearn 0.12 on the 1,200-row sample lending dataset'],
    ['E-mail', 'Development sink writing text files; a throwing sender is used to test provider failure'],
    ['Payments', 'Simulated provider for flows; real HMAC signatures computed in the tests for the webhook'],
    ['Browser', 'Microsoft Edge or Google Chrome through playwright-core'],
  ], [3, 8]));
  add(h3('5.1.3 Summary of results'));
  add(...table('Test suites and results', ['Suite', 'Tests', 'Result', 'Remarks'], [
    ['Engine (pytest)', '15', 'All passed', 'Metrics, validation, path and secret hardening.'],
    ['API (xUnit)', '143 run + 2 added', '143 passed, 0 failed at the last full run', 'The two newest tests (duplicate plan purchase and upgrade replacement) were written after that run; the test assembly could not be loaded afterwards because of a Windows application-control policy on the development laptop, so they are marked "not yet run" below.'],
    ['Web component (Vitest)', '11', 'All passed', 'Type check and production build also pass.'],
    ['End-to-end API (e2e.ps1)', '30 checks', 'All passed', 'Real engine and database.'],
    ['End-to-end API (e2e-account.ps1)', '39 checks', 'All passed', 'Invitation, reset, MFA, PII, notification and PDF flows.'],
    ['End-to-end UI (ui.mjs)', '33 checks', 'All passed', 'Public site, admin, customer, analyst.'],
    ['End-to-end UI (ui-account.mjs)', '32 checks', 'All passed', 'Invitation, reset, privacy panel, PDF, MFA.'],
    ['Dependency audits', '3', 'No known vulnerabilities', 'npm, pip and NuGet.'],
  ], [3.5, 2, 3, 6]));
  add(p('The end-to-end suite counts are those recorded in the traceability matrix at the last run of each suite. The payment module was added later and is covered by the API test suite.'));

  add(h3('5.1.4 Representative detailed test cases'));
  add(p('The following test cases are written in the usual form: a scenario, the input or steps, the expected result and the outcome. Each is implemented by the automated test named in the last column, so it can be repeated at any time.'));
  const tcs = [
    ['TC-01', 'Authentication', 'Sign in with a correct e-mail and password', 'POST /api/auth/login with valid credentials', 'Token returned; user role and name in the response', 'AuthTests.Login_succeeds_and_failures_are_generic'],
    ['TC-02', 'Authentication', 'Sign in with a wrong password and with an unknown e-mail', 'Two login requests with bad data', 'The same generic error for both; no hint which part is wrong', 'AuthTests.Login_succeeds_and_failures_are_generic'],
    ['TC-03', 'Authentication', 'Passwords stored hashed', 'Read the stored password value after creating a user', 'Stored value is a hash, never the plain text', 'AuthTests.Passwords_are_stored_hashed'],
    ['TC-04', 'Authentication', 'Repeated sign-in attempts', 'More than the allowed attempts from one address in a minute', '429 Too Many Requests after the limit', 'AuthTests.Login_is_rate_limited'],
    ['TC-05', 'Authentication', 'Deactivated user with a still-valid token', 'Admin deactivates a user; the user calls an API with the old token', '401; access stops immediately', 'AuthTests.Deactivated_user_is_locked_out_immediately_even_with_a_valid_token'],
    ['TC-06', 'Authentication', 'Weak password when creating a user', 'Create a user with a password of 5 characters', '400 with the password rule', 'AuthTests.Weak_passwords_are_rejected_when_creating_users'],
    ['TC-07', 'Invitation', 'Invitation link is single use', 'Accept an invitation, then open the same link again', 'First use succeeds and verifies the e-mail; second use is refused', 'InvitationAndVerificationTests.Invitation_lifecycle_is_single_use_and_verifies_the_email'],
    ['TC-08', 'Invitation', 'Tokens stored only as hashes and expire', 'Inspect the token table; use an expired token', 'No raw token in the database; expired token refused', 'InvitationAndVerificationTests.Tokens_are_stored_only_as_hashes_and_expire'],
    ['TC-09', 'Password reset', 'Forgot password for a known and an unknown account', 'Two requests', 'Identical responses; mail only for the known account', 'PasswordResetAndSessionTests.Forgot_password_response_is_identical_for_known_and_unknown_accounts'],
    ['TC-10', 'Password reset', 'Reset revokes old sessions', 'Reset a password; call the API with an older token', 'Old token rejected; new password works; link is single use', 'PasswordResetAndSessionTests.Reset_password_changes_credentials_revokes_sessions_and_is_single_use'],
    ['TC-11', 'Two-step verification', 'Second factor required and replay blocked', 'Enable TOTP; sign in with password only; use a code twice', 'No session without the code; the second use of the same code fails', 'MfaTests.Login_requires_the_second_factor_and_totp_codes_cannot_be_replayed'],
    ['TC-12', 'Two-step verification', 'Lock-out after repeated failures', 'Send five wrong codes, then the right one', 'Verification locked even for the right code', 'MfaTests.Repeated_failures_lock_verification_even_for_a_correct_code'],
    ['TC-13', 'Two-step verification', 'Recovery code works once', 'Sign in with a recovery code twice', 'First works; second is refused', 'MfaTests.Recovery_codes_work_once_and_can_be_regenerated_with_reauthentication'],
    ['TC-14', 'Authorization', 'Only the Super Admin can use admin endpoints', 'Call /api/admin routes as Analyst and as Customer', '403 for both', 'RoleAuthorizationTests.Only_super_admin_can_use_admin_endpoints'],
    ['TC-15', 'Authorization', 'Every route is protected', 'Enumerate all routes', 'Only the nine allow-listed routes (and the webhook) are anonymous; admin routes require the SuperAdmin role', 'SecurityReviewTests.Every_endpoint_requires_authorization_unless_explicitly_allow_listed'],
    ['TC-16', 'Isolation', 'Customer reads another customer\'s data', 'Customer B requests the dataset and the report of customer A', '404 for both', 'IsolationTests.Customer_cannot_see_another_customers_datasets_or_reports'],
    ['TC-17', 'Isolation', 'Analyst reassignment', 'Reassign a customer to another analyst', 'The first analyst loses access immediately; the new one gains it', 'IsolationTests.Analyst_only_accesses_assigned_customers_and_reassignment_is_immediate'],
    ['TC-18', 'Isolation', 'Draft report invisible', 'Customer asks for a draft audit', '404 until published', 'IsolationTests.Draft_reports_are_invisible_to_customers'],
    ['TC-19', 'Upload', 'Bad files rejected', 'Upload empty, binary, non-UTF-8, ragged, too short and wrong-extension files', '400 with a specific reason each time', 'UploadValidationTests.Bad_files_are_rejected'],
    ['TC-20', 'Upload', 'Private storage under a random name', 'Upload a file named with path characters', 'Stored under a server-generated name; the original name is only metadata', 'UploadValidationTests.Uploaded_file_is_stored_privately_under_a_server_generated_name'],
    ['TC-21', 'Upload', 'File above the plan limit', 'Upload a file larger than the plan\'s maximum', '413 Payload Too Large', 'UploadValidationTests.File_larger_than_plan_limit_is_rejected_413'],
    ['TC-22', 'Quota', 'Quota counted and enforced', 'Upload up to and beyond the number of submissions of the plan', 'The extra upload is refused with quota_exceeded', 'SubscriptionEnforcementTests.Quota_is_enforced_on_the_server_and_counted'],
    ['TC-23', 'Quota', 'Concurrent uploads', 'Two uploads at the same moment with one slot left', 'Exactly one succeeds', 'SubscriptionEnforcementTests.Concurrent_uploads_cannot_exceed_the_quota'],
    ['TC-24', 'Subscription', 'Expired subscription', 'Upload with an expired plan; open an existing published report', 'Upload 403 subscription_inactive; report still readable', 'SubscriptionEnforcementTests.Expired_subscription_blocks_new_submissions_but_published_reports_stay_accessible'],
    ['TC-25', 'Subscription', 'Renewal', 'Admin renews an expired subscription', 'Access restored, quota reset, history recorded', 'SubscriptionEnforcementTests.Renewal_restores_access_resets_quota_and_records_history'],
    ['TC-26', 'Policy', 'Threshold boundaries', 'Classify values exactly at 0.05, 0.10, 0.80 and 0.70 and just beyond', 'Pass or Review or Fail exactly as the policy states', 'PolicyTests (boundary cases)'],
    ['TC-27', 'Policy', 'No metric computed', 'Overall risk with no metrics or all Not available', 'Undetermined, never Low', 'PolicyTests.Empty_metric_list_is_undetermined'],
    ['TC-28', 'Audit workflow', 'Full workflow', 'Upload, run audit, publish, customer reads and downloads', 'Every step succeeds; customer data matches analyst data', 'WorkflowTests.Full_workflow_upload_audit_publish_customer_report_and_download'],
    ['TC-29', 'Audit workflow', 'No real-outcome column', 'Run an audit without the outcome column', 'Equal opportunity and equalized odds are Not available; risk is never Low by default', 'WorkflowTests.Missing_ground_truth_marks_metrics_not_available_and_never_low_risk_by_default'],
    ['TC-30', 'Audit workflow', 'Engine outage', 'Run an audit while the engine fails', 'Stored as Failed; hidden from the customer; cannot be published', 'WorkflowTests.Engine_failure_is_persisted_as_failed_hidden_from_customer_and_unpublishable'],
    ['TC-31', 'PII', 'Detect identifiers', 'Scan columns with e-mail, SSN, PAN, card and Aadhaar values', 'High confidence findings; checksums applied', 'PiiScannerTests.Detects_emails_ssn_pan_cards_and_aadhaar_with_high_confidence'],
    ['TC-32', 'PII', 'No false alarm on numbers', 'Scan a plain numeric column', 'Not reported as high confidence', 'PiiScannerTests.Plain_numeric_columns_are_not_flagged_as_high_confidence_pii'],
    ['TC-33', 'PII', 'Values never exposed', 'Inspect the scan result', 'Contains columns, types and counts only', 'PiiScannerTests.Results_never_contain_the_detected_values'],
    ['TC-34', 'PII', 'Masking keeps the original', 'Mask a column of an uploaded dataset', 'A new dataset is created; the original bytes are unchanged', 'PiiWorkflowTests.Masking_creates_a_new_dataset_and_never_changes_the_original'],
    ['TC-35', 'PII', 'Retention', 'Run cleanup after a masked copy has expired', 'File deleted, deletion recorded, new audits on it blocked', 'PiiWorkflowTests.Retention_cleanup_deletes_expired_files_records_it_and_blocks_new_audits'],
    ['TC-36', 'PDF', 'PDF download and access', 'Owner downloads a PDF; another customer tries', 'Owner gets a valid PDF and an audit-log entry; the other gets 404', 'PdfTests.Owner_downloads_a_valid_pdf_and_it_is_audit_logged; PdfTests.Pdf_access_follows_report_ownership_and_publication'],
    ['TC-37', 'PDF', 'Hostile text and undefined metrics', 'Report with markup-like names and undefined metrics', 'PDF generated; text shown literally; undefined shown as Not available', 'PdfTests.Undefined_metrics_and_hostile_text_are_handled'],
    ['TC-38', 'Notifications', 'Publication notification', 'Analyst publishes a report', 'Customer users get one in-app notification and one e-mail', 'NotificationTests.Publishing_notifies_customer_users_in_app_and_by_email_exactly_once'],
    ['TC-39', 'Notifications', 'E-mail provider failure', 'Send a notification while the provider throws', 'Request succeeds; the failure is recorded safely', 'NotificationTests.Email_provider_failure_is_recorded_safely_and_does_not_break_the_request'],
    ['TC-40', 'Payments', 'Successful payment', 'Checkout, then a successful payment event', 'Subscription Active; payment and numbered invoice created; invoice PDF is valid', 'BillingTests.A_successful_payment_activates_the_plan_and_issues_a_numbered_invoice_with_a_pdf'],
    ['TC-41', 'Payments', 'Client cannot choose the price', 'Send an amount of 1 in the checkout body', 'The checkout amount is the plan price plus tax', 'BillingTests.The_amount_is_decided_by_the_server_not_the_client'],
    ['TC-42', 'Payments', 'Failed payment', 'A renewal charge fails', 'Subscription Suspended immediately; uploads blocked; admin can activate it and uploads work again', 'BillingTests.A_failed_payment_suspends_immediately_and_an_administrator_can_lift_it'],
    ['TC-43', 'Payments', 'Renewal', 'A second successful charge on the same subscription', 'Expiry extended by one period; quota reset; second invoice', 'BillingTests.A_renewal_extends_the_period_and_resets_the_quota'],
    ['TC-44', 'Payments', 'Replay and uniqueness', 'Apply the same gateway event twice', 'Second application is ignored; invoice numbers unique', 'BillingTests.Invoice_numbers_are_unique_and_a_replayed_event_is_applied_once'],
    ['TC-45', 'Payments', 'Wrong amount', 'A charge event for 1.00 when 11.80 was expected', 'Recorded as failed; nothing activated', 'BillingTests.A_payment_for_the_wrong_amount_is_recorded_but_never_activates_anything'],
    ['TC-46', 'Payments', 'Forged webhook', 'Post a webhook with no, wrong or altered signature', '400 each time; state unchanged', 'RazorpayWebhookTests.Only_a_correctly_signed_webhook_is_accepted_and_it_is_applied_once'],
    ['TC-47', 'Payments', 'Invoice isolation', 'Another customer requests an invoice and a checkout', '404', 'BillingTests.Customers_cannot_see_each_others_invoices_or_checkouts_and_the_simulator_needs_a_session'],
    ['TC-48', 'Payments', 'Auto-renew off', 'Customer turns auto-renew off', 'Paid period stays Active; turning it on via the API is refused', 'BillingTests.Turning_auto_renew_off_keeps_the_paid_period'],
    ['TC-49', 'Payments', 'Payments switched off', 'Use checkout and the simulator with payments disabled', '404; the manual subscription flow is unchanged', 'BillingTests.With_payments_off_nothing_changes_and_the_simulator_does_not_exist'],
    ['TC-50', 'Payments', 'Production guard', 'Start the application in Production with the simulated provider', 'Start-up fails', 'BillingTests.Production_refuses_the_simulated_provider'],
    ['TC-51', 'Payments', 'Duplicate and downgrade', 'Buy an already active plan; buy a smaller plan; buy a bigger plan', 'First two refused (409); the upgrade replaces the old subscription, which becomes Cancelled', 'BillingTests.An_active_plan_cannot_be_paid_for_twice_but_an_expiring_one_can; BillingTests.A_smaller_plan_is_refused_online_and_an_upgrade_replaces_the_old_subscription (not yet run)'],
    ['TC-52', 'Engine', 'Path outside storage', 'Ask the engine to analyse a path outside its folder', '400, nothing read', 'test_hardening.test_path_outside_storage_root_rejected; test_parent_traversal_rejected'],
    ['TC-53', 'Engine', 'Shared secret and CORS', 'Call without the secret; send a browser Origin header', '401 without the secret; no CORS headers in any case', 'test_hardening.test_secret_enforced_when_configured; test_no_cors_headers'],
    ['TC-54', 'Engine', 'Metric correctness', 'Compare computed metrics with a manual calculation', 'Values equal', 'test_metrics.test_matches_manual_calculation'],
    ['TC-55', 'Engine', 'Undefined results', 'One group only; group without positives', 'Undefined (null), never 0', 'test_hardening.test_single_group_is_undefined_not_zero'],
  ];
  add(...table('Detailed test cases', ['ID', 'Module', 'Scenario', 'Input / steps', 'Expected result', 'Implemented by'], tcs.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5]]), [1.1, 1.8, 2.8, 3.2, 3.6, 4.2], { size: 19 }));
  add(p('Every detailed case above passed in the last full run of its suite, except TC-51, whose two tests were written after that run and are marked "not yet run".'));

  add(h3('5.1.5 Complete inventory of automated API tests'));
  add(p('The table below lists every automated test method of the API test project (parameterised tests are listed once and run several times). The names are written as sentences so that the table doubles as a statement of the behaviour that is guaranteed.'));
  let n = 0;
  add(...table('Inventory of automated API tests', ['No.', 'Module', 'Test (behaviour verified)', 'Result'], tests.map(([cls, m]) => {
    n += 1;
    return [String(n), moduleOf[cls] || cls, human(m), pending.has(m) ? 'Not yet run' : 'Passed'];
  }), [1, 3, 9, 2], { size: 20 }));

  add(h3('5.1.6 End-to-end API test cases'));
  add(p('These checks run against the live system (real engine, real database, development e-mail sink). The first group follows the main business workflow; the second group follows the account-security workflows.'));
  const e2e1 = ['Health: API, database and engine all report ok', 'Super Admin signs in', 'Public pricing lists the seeded plans', 'Admin creates analysts, customers and customer users', 'Admin assigns the Starter plan to both customers', 'All four accounts can sign in', 'Customer uploads the sample CSV (1,200 rows)', 'A non-CSV upload is rejected', 'Quota shows 1 used, 4 remaining', 'Analyst runs the audit through the real Python engine', 'Overall risk is High on the deliberately biased sample', 'Gender demographic parity difference is stored (about 0.1249, Fail)', 'Age-band disparate impact ratio is stored (about 0.6642, Fail)', 'Recommendations and caveats are generated', 'An unassigned analyst cannot see the audit (404)', 'The customer cannot see an unpublished report (404)', 'A customer cannot run audits (403)', 'A customer cannot reach the admin API (403)', 'Publishing succeeds', 'The customer sees the published report', 'The customer report contains no analyst notes', 'The customer downloads the CSV report', 'Another customer cannot read the report (404)', 'Another customer cannot download it (404)', 'A wrong favourable value gives a clear engine validation error (422, stored as Failed)', 'Without a real-outcome column, equal opportunity is Not available and never Pass', 'A suspended subscription blocks uploads (403 subscription_inactive)', 'A published report is still readable while suspended', 'Renewal restores uploads', 'The audit log recorded publication and subscription actions'];
  add(...table('End-to-end checks: business workflow (e2e.ps1)', ['No.', 'Check', 'Result'], e2e1.map((t, i) => ['E-' + String(i + 1).padStart(2, '0'), t, 'Passed']), [1.2, 10, 1.6], { size: 20 }));
  const e2e2 = ['Admin signs in', 'Admin invites an analyst without setting a password', 'Invitation e-mail is delivered to the sink with a one-time link', 'Invitation cannot be accepted with a weak password', 'Invitation accepted', 'Invitation link is single use', 'Invited analyst signs in; e-mail verified', 'Invited customer user signs in', 'Forgot-password answers identically for known and unknown accounts', 'Reset e-mail delivered', 'No e-mail is sent for an unknown account', 'Password reset completes', 'Reset link is single use', 'The old session was revoked by the reset', 'Customer signs in with the new password', 'Upload accepted and the PII scan flags the e-mail column (high confidence)', 'The scan result contains no raw values', 'A masked copy is created (original untouched)', 'The masked copy has a retention expiry', 'Analyst audits the masked copy through the real engine (gender and age still analysable)', 'Publish', 'The customer was notified in the application of the published report', 'The analyst was notified of the new submission', 'The customer downloads a PDF (%PDF header)', 'The PDF opens in an independent reader and contains the report content', 'Another customer cannot download the PDF', 'MFA set-up returns a secret and an otpauth address', 'MFA enable rejects a wrong code', 'MFA enabled; ten recovery codes issued once', 'Enabling MFA signed out the old session', 'Password alone no longer gives a session', 'A wrong code is rejected', 'A valid TOTP code completes the sign-in', 'The same TOTP code cannot be replayed', 'A recovery code completes sign-in once', 'The used recovery code is rejected', 'Admin MFA reset needs the admin password', 'Admin resets MFA with re-authentication', 'The user can sign in without MFA after the admin reset'];
  add(...table('End-to-end checks: account security, privacy, PDF and MFA (e2e-account.ps1)', ['No.', 'Check', 'Result'], e2e2.map((t, i) => ['A-' + String(i + 1).padStart(2, '0'), t, 'Passed']), [1.2, 10, 1.6], { size: 20 }));

  add(h3('5.1.7 End-to-end browser test cases'));
  const ui1 = ['Landing hero renders', 'Landing lists the four metrics', 'Demo: equal rates give Pass', 'Demo: a large gap gives Fail', 'Demo is labelled synthetic', 'Pricing shows three or more plans from the API', 'Pricing labels proposed pricing', 'Yearly toggle shows the per-year price', 'Contact form submits', 'Unauthenticated /admin redirects to sign-in', 'Admin overview loads with live health', 'Admin sees the website contact request', 'Admin creates an analyst', 'Admin creates a customer with an analyst', 'Admin creates a customer user', 'Admin assigns a plan', 'First sign-in with a temporary password lands on the Account page', 'Customer lands on the portal with an empty state', 'Customer is kept out of /admin', 'Customer submits the CSV and gets a submission ID', 'Customer sees quota 1 of 5', 'Customer sees the contact-administrator message', 'Customer sends an upgrade request', 'Analyst runs the audit and sees the report', 'Risk is High for the biased sample', 'Metrics, group table and recommendations render', 'Analyst publishes the report', 'Customer sees the published report', 'Customer does not see analyst notes', 'Customer downloads the CSV report', 'Landing page has no horizontal overflow at 390 px', 'Pricing page has no horizontal overflow at 390 px', 'No unexpected browser console or page errors'];
  add(...table('Browser checks: roles and public site (ui.mjs)', ['No.', 'Check', 'Result'], ui1.map((t, i) => ['U-' + String(i + 1).padStart(2, '0'), t, 'Passed']), [1.2, 10, 1.6], { size: 20 }));
  const ui2 = ['Set-up: analyst, customer and subscription created', 'A blank password shows the invitation call to action', 'Admin sees the invitation confirmation', 'The invitation e-mail reached the sink with a link', 'Accept-invite sets the password', 'Reusing the invitation link is rejected', 'Invited user lands on the portal (no forced password change)', 'Forgot-password shows the generic confirmation', 'Reset e-mail delivered', 'Password reset completes', 'The old session was revoked by the reset', 'Customer uploads a CSV containing e-mails', 'Privacy dialog flags the contact_email column as high confidence', 'The heuristic-detection notice is shown', 'The high-confidence column is pre-selected and nothing else', 'The masked copy appears as a separate submission', 'Analyst audit with the real engine succeeded', 'Customer sees the "report available" notification', 'The PDF downloaded from the interface is a real PDF', 'QR code is displayed', 'Manual-entry key is displayed', 'A wrong code is rejected', 'Recovery codes are shown once after enabling', 'Ten distinct recovery codes', 'Sign-in now requires the second step', 'A wrong code is rejected at sign-in', 'A valid authenticator code completes sign-in', 'A recovery code completes sign-in', 'A used recovery code is rejected', 'No unexpected browser console or page errors'];
  add(...table('Browser checks: account flows, privacy and MFA (ui-account.mjs)', ['No.', 'Check', 'Result'], ui2.map((t, i) => ['V-' + String(i + 1).padStart(2, '0'), t, 'Passed']), [1.2, 10, 1.6], { size: 20 }));

  add(h3('5.1.8 Manual acceptance test of the payment flow'));
  add(p('The payment screens were also exercised by hand on 23 October 2026 using the simulated provider. The steps and the observed results correspond to the screenshots in Chapter 3.'));
  add(...table('Manual acceptance test: payment flow', ['Step', 'Action', 'Observed result'], [
    ['1', 'Super Admin creates a customer, assigns an analyst, creates the customer user (no password) and opens the invitation link from the e-mail sink.', 'Customer sets a password and signs in; the portal shows "no reports yet".'],
    ['2', 'Customer opens Subscription and chooses the Starter plan, Monthly, then presses Pay and subscribe.', 'The simulated payment page opens with the amount.'],
    ['3', 'Customer presses Pay successfully.', 'Subscription shows Starter, Active, period of one month; invoice FA-000001 appears with a Download PDF button; a "Payment received" notification is created.'],
    ['4', 'Super Admin opens Payments and Subscriptions.', 'The payment is listed with its invoice; the earlier manual subscription of the same customer is shown as Cancelled.'],
    ['5', 'Customer uploads the sample CSV; analyst runs and publishes the audit.', 'Dashboard counters change to datasets 1, audits 2 (one failed earlier, one published) and published 1; the report shows overall risk High.'],
    ['6', 'Customer downloads the report PDF and the invoice PDF.', 'Both open as valid PDF files; the audit log shows InvoiceDownloaded.'],
  ], [1, 6, 6]));

  add(h3('5.1.9 Defects found by testing'));
  add(...table('Defects found and fixed', ['Defect', 'How it was found', 'Fix'], [
    ['First audit failed because the engine looked in the wrong folder', 'Manual run: "The uploaded CSV file could not be found".', 'Corrected the storage setting and restarted the engine; confirmed by a successful audit.'],
    ['A customer could start a payment for a plan that was already active', 'Manual review of the payment flow with an administrator screenshot showing two Active subscriptions for one customer.', 'Added the eligibility check and the replacement of the old subscription, with new tests.'],
    ['Test assembly blocked from loading on the development laptop', 'Running the API tests after the last change: "An Application Control policy has blocked this file".', 'Environment issue, not a code defect; the affected tests are marked "not yet run" and must be repeated on a machine without the restriction.'],
    ['Vulnerable dependency versions', 'pip-audit and npm audit.', 'Upgraded FastAPI/Starlette, pytest and Vitest.'],
  ], [5, 4, 4]));
  add(h3('5.1.10 Limits of the testing'));
  add(...bullets([
    'The Razorpay adapter has not been run against a live Razorpay account; it is verified through the signature, parsing and state-change tests and the simulated provider.',
    'SMTP delivery has not been tested against a real mail server; the dev sink and a failing sender were used.',
    'No load or performance testing and no formal accessibility audit were done.',
    'Browser tests ran on Edge or Chrome only.',
    'The container deployment files in the deploy folder were not built or run.',
  ]));
  return out;
};
