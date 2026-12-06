module.exports = (L) => {
  const { p, h1, h2, h3, bullets, numbered, table, kv, fig } = L;
  const out = [];
  const add = (...x) => x.flat().forEach((e) => out.push(e));

  add(h1('CHAPTER 3: SYSTEM DESIGN'));

  // ------------------------------------------------------------------ 3.1
  add(h2('3.1 Use Case Diagram'));
  add(p('A use case diagram shows what each kind of user can do with the system. FairAudit has four human actors (Visitor, Customer, Analyst and Super Admin) and one external system actor (the payment gateway). Customer, Analyst and Super Admin all sign in with the same sign-in use case and manage their own account in the same way; for readability the diagram shows that shared behaviour once for the staff roles and once for the customer.'));
  add(fig('diagrams/usecase.png', 'Use case diagram of FairAudit', 5.75, 8.3));
  add(h3('3.1.1 Use case descriptions'));
  add(p('The most important use cases are described below in a standard template. Each description lists the actor, the conditions before and after, the main flow and the alternative or exception flows.'));

  const uc = (id, name, rows) => kv(`${id}: ${name}`, rows, [2.4, 8]);
  add(uc('UC-01', 'Sign in with two-step verification', [
    ['Actor', 'Customer, Analyst, Super Admin'],
    ['Pre-condition', 'The user has an active account and has set a password through the invitation link.'],
    ['Main flow', '1. The user enters e-mail and password.\n2. The system checks the rate limit and the password hash.\n3. If two-step verification is off, the system issues a signed session token that is valid for 60 minutes.\n4. If it is on, the user enters the 6-digit code from the authenticator application (or a recovery code); the system verifies it and issues the token.'],
    ['Alternate / exception', 'Wrong password: the same generic error is shown for every failure. Wrong code: after five failures the verification is locked for 15 minutes even for a correct code. A code that was used once cannot be used again in the same 30-second step.'],
    ['Post-condition', 'The user has a token that is re-checked against the database on every request.'],
  ]));
  add(uc('UC-02', 'Create a customer and invite a user', [
    ['Actor', 'Super Admin'],
    ['Pre-condition', 'The Super Admin is signed in.'],
    ['Main flow', '1. The Super Admin creates a customer (organisation name) and assigns an analyst.\n2. The Super Admin creates a user with the role Customer for that organisation and leaves the password empty.\n3. The system sends an invitation e-mail with a one-time link that expires in 72 hours.\n4. The customer opens the link, sets a password and the e-mail is marked verified.'],
    ['Alternate / exception', 'The link expires or is reused: the system refuses it and the Super Admin can resend a new one, which invalidates the old link. A customer name that already exists is refused.'],
    ['Post-condition', 'The organisation and its first user exist. A plan must still be assigned before uploads are allowed.'],
  ]));
  add(uc('UC-03', 'Upload a dataset', [
    ['Actor', 'Customer (or Analyst on behalf of an assigned customer)'],
    ['Pre-condition', 'The customer has an Active, Trial or Expiring subscription with remaining quota.'],
    ['Main flow', '1. The user selects a CSV file.\n2. The system checks the plan limits and validates the file (UTF-8, header, row consistency, 20 to 500,000 rows, at most 200 columns).\n3. The file is stored under a random name in private storage and the quota counter is incremented atomically.\n4. The PII scan runs and its findings (without values) are saved.\n5. The analyst is notified; the customer sees the submission in the list.'],
    ['Alternate / exception', 'Subscription not active: 403 with a clear message. Quota used: 403. File larger than the plan limit: 413. Malformed file: 400 with the reason.'],
    ['Post-condition', 'A dataset exists with status "In review" for the customer.'],
  ]));
  add(uc('UC-04', 'Review personal data and mask it', [
    ['Actor', 'Customer or Analyst'],
    ['Pre-condition', 'A dataset exists and its file has not been deleted.'],
    ['Main flow', '1. The user opens Privacy for the dataset and sees the columns that look like personal identifiers, with a confidence level.\n2. The user ticks the columns to mask and chooses redact, pseudonymise or drop.\n3. The system creates a new masked dataset; the original is unchanged.'],
    ['Alternate / exception', 'If a protected attribute is ticked the system warns that it can no longer be audited. A masked copy is deleted automatically after the retention period (30 days by default).'],
    ['Post-condition', 'A masked copy exists and can be audited instead of the original.'],
  ]));
  add(uc('UC-05', 'Run a fairness audit', [
    ['Actor', 'Analyst (assigned to the customer)'],
    ['Pre-condition', 'The dataset belongs to a customer assigned to this analyst.'],
    ['Main flow', '1. The analyst selects the decision column, the optional real-outcome column, the favourable value and the protected attributes.\n2. The API validates the request and calls the engine.\n3. The engine returns the metrics and group statistics.\n4. The API classifies each metric, computes the overall risk, builds recommendations and stores the audit as Draft.'],
    ['Alternate / exception', 'Engine error or invalid column: the audit is stored as Failed with an internal reason that the customer never sees, and the analyst is notified.'],
    ['Post-condition', 'A draft report exists that only staff can see.'],
  ]));
  add(uc('UC-06', 'Publish a report and let the customer read it', [
    ['Actor', 'Analyst, then Customer'],
    ['Pre-condition', 'The audit is a Draft.'],
    ['Main flow', '1. The analyst reads the results, writes internal notes and publishes.\n2. The customer users are notified in the application and by e-mail.\n3. The customer opens the report and may download it as CSV or PDF; each download is written to the audit log.'],
    ['Alternate / exception', 'A failed audit cannot be published. A customer requesting a draft or another customer\'s report receives "not found".'],
    ['Post-condition', 'The report is visible to the owner only.'],
  ]));
  add(uc('UC-07', 'Pay online and renew automatically', [
    ['Actor', 'Customer; Payment gateway'],
    ['Pre-condition', 'Payments are enabled; the customer does not already hold the same active plan (unless it is within 14 days of expiry).'],
    ['Main flow', '1. The customer chooses a plan and Monthly or Yearly and presses Pay and subscribe.\n2. The server computes the amount, creates a checkout session and a recurring subscription at the gateway, and returns the gateway page.\n3. The customer pays on the gateway page.\n4. The gateway sends a signed webhook; the server verifies the signature, ignores duplicates, checks the amount, activates the subscription for the period, records the payment and issues an invoice.\n5. The customer is notified.'],
    ['Alternate / exception', 'Bad signature: the notification is rejected. Wrong amount: the payment is recorded as failed and nothing is activated; administrators are notified. Smaller plan or duplicate plan: refused with an explanation.'],
    ['Post-condition', 'The subscription is Active with auto-renew on; the invoice can be downloaded.'],
  ]));
  add(uc('UC-08', 'Handle a failed payment', [
    ['Actor', 'Payment gateway, Super Admin, Customer'],
    ['Pre-condition', 'A paid subscription exists with auto-renew on.'],
    ['Main flow', '1. A renewal charge fails and the gateway sends a failure notification.\n2. The system records a failed payment and suspends the subscription immediately; there is no grace period.\n3. The customer and the Super Admin are notified.\n4. New submissions are blocked; published reports remain readable.\n5. The Super Admin may reactivate the subscription from Subscriptions at once, or a later successful charge reactivates it.'],
    ['Alternate / exception', 'If the subscription has already expired, the Super Admin renews it instead of activating it.'],
    ['Post-condition', 'The subscription is Suspended until it is reactivated or paid.'],
  ]));
  add(uc('UC-09', 'Assign a plan manually', [
    ['Actor', 'Super Admin'],
    ['Pre-condition', 'The customer exists.'],
    ['Main flow', '1. The Super Admin opens Subscriptions and chooses Assign plan.\n2. The Super Admin selects customer, plan, initial status (Pending, Trial or Active) and optional start and expiry dates.\n3. The system stores the subscription, writes a history event and notifies the customer.'],
    ['Alternate / exception', 'An expiry earlier than the start date is refused. A cancelled subscription cannot be reactivated; a new one is assigned.'],
    ['Post-condition', 'The customer\'s newest subscription is the current one.'],
  ]));

  add(h3('3.1.2 System architecture and modules'));
  add(p('The system is divided into three programs that communicate over narrow interfaces. The browser talks only to the API. The API is the single trusted component: it authenticates users, applies the business rules and talks to the database, the private storage, the e-mail service, the payment gateway and the engine. The engine performs mathematics only. The figure below lists the modules inside each program.'));
  add(fig('diagrams/modules.png', 'Module structure of the web application, API and engine', 5.7));
  add(h3('3.1.3 Data flow diagrams'));
  add(p('The context diagram (level 0) shows the platform as one process with its external entities. The level 1 diagram breaks it into six processes and five data stores.'));
  add(fig('diagrams/dfd0.png', 'Data flow diagram, level 0 (context diagram)', 5.7));
  add(fig('diagrams/dfd1.png', 'Data flow diagram, level 1', 5.7));
  add(h3('3.1.4 Audit workflow'));
  add(p('An audit moves through a short, deliberate life cycle. Only the Draft and Failed states are internal; a customer can see an audit only after the analyst has published it.'));
  add(fig('diagrams/workflow.png', 'Life cycle of a submission and its audit', 5.7));
  add(h3('3.1.5 Sign-in and session flow'));
  add(fig('diagrams/loginflow.png', 'Sign-in flow with optional two-step verification', 5.7));
  add(p('A session token is valid for 60 minutes but is not trusted blindly: on every request the API reloads the user and checks that the account and its customer are active, that the role has not changed and that the token version still matches. Changing a password, enabling or disabling two-step verification, changing a role, deactivating the user or pressing "sign out everywhere" increments the token version, which invalidates every older token immediately.'));
  add(h3('3.1.6 Subscription life cycle'));
  add(fig('diagrams/substates.png', 'State diagram of a subscription', 5.7));
  add(p('The status "Expiring" is not stored. It is computed when a subscription has fewer than 14 days left, so it can never be out of date. The other states are stored and changed only through audited administrator actions or through verified payment events.'));
  add(h3('3.1.7 Payment sequence'));
  add(fig('diagrams/paymentflow.png', 'Sequence of an online payment and its renewal', 5.7, 7.2));
  add(p('The decisive step is the signed webhook. The browser returning from the gateway proves nothing; only a notification whose HMAC-SHA256 signature matches the shared webhook secret, whose event identifier has not been seen before and whose amount equals the amount fixed at checkout can change a subscription.'));
  add(h3('3.1.8 Entity relationship diagrams'));
  add(p('The database has 21 tables. The first diagram shows the identity, dataset and audit tables; the second shows the subscription and payment tables. Foreign keys use restrict-delete behaviour so that history cannot be lost by deleting a parent record, except for child rows that have no meaning without their parent (audit metrics, group statistics, recommendations, tokens, recovery codes and notifications), which cascade.'));
  add(fig('diagrams/er.png', 'Entity relationship diagram: users, datasets and audits', 5.75, 8.2));
  add(fig('diagrams/er2.png', 'Entity relationship diagram: subscriptions and payments', 5.75, 8.2));

  // ------------------------------------------------------------------ 3.2
  add(h2('3.2 Data Dictionary'));
  add(p('The data dictionary lists every table with its columns, data types, constraints and meaning. Types are the SQL Server types produced by the Entity Framework Core migrations. "PK" is primary key, "FK" is foreign key, "UQ" is unique and "NULL" means the column may be empty. Dates are stored in UTC.'));
  const dd = (title, intro, rows) => {
    add(h3(title));
    add(p(intro));
    add(table(title + ' table', ['Column', 'Type', 'Constraint', 'Description'], rows, [3, 2.6, 2.4, 6]));
  };
  dd('3.2.1 Users', 'Every person who can sign in. The password is never stored, only its hash.', [
    ['Id', 'uniqueidentifier', 'PK', 'Unique identifier of the user.'],
    ['Email', 'nvarchar(256)', 'UQ, NOT NULL', 'Sign-in name and delivery address.'],
    ['DisplayName', 'nvarchar(200)', 'NOT NULL', 'Name shown in the interface.'],
    ['PasswordHash', 'nvarchar(max)', 'NOT NULL', 'Salted PBKDF2 hash produced by the ASP.NET Core password hasher.'],
    ['Role', 'nvarchar(32)', 'NOT NULL', 'SuperAdmin, Analyst or Customer.'],
    ['IsActive', 'bit', 'NOT NULL', 'False blocks sign-in and invalidates tokens immediately.'],
    ['MustChangePassword', 'bit', 'NOT NULL', 'True when an administrator set a temporary password.'],
    ['CustomerId', 'uniqueidentifier', 'FK, NULL', 'Organisation of a Customer user; empty for staff.'],
    ['CreatedUtc / LastLoginUtc', 'datetime2', 'NOT NULL / NULL', 'Creation time and last successful sign-in.'],
    ['EmailVerifiedUtc', 'datetime2', 'NULL', 'When the address was verified.'],
    ['TokenVersion', 'int', 'NOT NULL', 'Incremented to revoke every token issued earlier.'],
    ['MfaEnabled', 'bit', 'NOT NULL', 'Two-step verification switched on.'],
    ['MfaSecretProtected', 'nvarchar(max)', 'NULL', 'TOTP secret encrypted with Data Protection; never returned by the API.'],
    ['MfaLastStep', 'bigint', 'NOT NULL', 'Last accepted 30-second time step; prevents replay.'],
    ['MfaFailedCount / MfaLockedUntilUtc', 'int / datetime2', 'NOT NULL / NULL', 'Wrong-code counter and the end of a 15-minute lock-out.'],
  ]);
  dd('3.2.2 Customers', 'An organisation that buys the service.', [
    ['Id', 'uniqueidentifier', 'PK', 'Unique identifier.'],
    ['Name', 'nvarchar(200)', 'UQ, NOT NULL', 'Organisation name.'],
    ['IsActive', 'bit', 'NOT NULL', 'False blocks all users of the organisation.'],
    ['AnalystId', 'uniqueidentifier', 'FK to Users, NULL', 'The analyst who handles this customer.'],
    ['CreatedUtc', 'datetime2', 'NOT NULL', 'Creation time.'],
  ]);
  dd('3.2.3 Plans', 'The offers a customer can subscribe to.', [
    ['Id', 'uniqueidentifier', 'PK', 'Unique identifier.'],
    ['Name', 'nvarchar(100)', 'UQ, NOT NULL', 'Starter, Professional or Enterprise.'],
    ['Description', 'nvarchar(max)', 'NOT NULL', 'One-line description for the pricing page.'],
    ['MonthlyPrice / YearlyPrice', 'decimal(12,2)', 'NOT NULL', 'Prices excluding tax.'],
    ['Currency', 'nvarchar(3)', 'NOT NULL', 'ISO currency code, INR.'],
    ['IsPriceConfirmed', 'bit', 'NOT NULL', 'False marks sample pricing.'],
    ['MaxSubmissions', 'int', 'NOT NULL', 'Dataset submissions per period.'],
    ['MaxUploadMb', 'int', 'NOT NULL', 'Largest single upload.'],
    ['StorageMb', 'int', 'NOT NULL', 'Total stored data allowed.'],
    ['ReportAccess / SupportLevel', 'nvarchar(max)', 'NOT NULL', 'Text shown on the plan.'],
    ['Features', 'nvarchar(max)', 'NOT NULL', 'One feature per line.'],
    ['IsActive / SortOrder', 'bit / int', 'NOT NULL', 'Visibility and display order.'],
  ]);
  dd('3.2.4 Subscriptions', 'The right of a customer to use a plan for a period.', [
    ['Id', 'uniqueidentifier', 'PK', 'Unique identifier.'],
    ['CustomerId', 'uniqueidentifier', 'FK, NOT NULL', 'Owner. Index on (CustomerId, CreatedUtc); the newest row is the current subscription.'],
    ['PlanId', 'uniqueidentifier', 'FK, NOT NULL', 'The plan.'],
    ['Status', 'nvarchar(20)', 'NOT NULL', 'Pending, Trial, Active, Expired, Suspended or Cancelled (Expiring is computed).'],
    ['StartUtc / ExpiryUtc', 'datetime2', 'NOT NULL', 'Period of validity.'],
    ['UsedSubmissions', 'int', 'NOT NULL', 'Submissions used in the period.'],
    ['UsedStorageBytes', 'bigint', 'NOT NULL', 'Bytes stored.'],
    ['CreatedUtc', 'datetime2', 'NOT NULL', 'Creation time.'],
    ['AutoRenew', 'bit', 'NOT NULL', 'True for a gateway subscription that renews itself.'],
    ['PaidInterval', 'nvarchar(10)', 'NULL', 'Monthly or Yearly for a paid subscription.'],
    ['GatewayProvider', 'nvarchar(20)', 'NULL', 'Razorpay or Simulated.'],
    ['GatewaySubscriptionId', 'nvarchar(100)', 'NULL, indexed', 'Identifier of the recurring subscription at the gateway.'],
  ]);
  dd('3.2.5 SubscriptionEvents and SubscriptionRequests', 'The history of a subscription and the requests that customers send to the administrator.', [
    ['SubscriptionEvents.Id', 'uniqueidentifier', 'PK', 'Event identifier.'],
    ['SubscriptionEvents.SubscriptionId / CustomerId', 'uniqueidentifier', 'indexed', 'The subscription and its owner.'],
    ['SubscriptionEvents.Action / Detail', 'nvarchar(max)', 'NOT NULL', 'What happened (assigned, activate, suspend, renew, cancel, payment, payment-failed, replaced, auto-renew-off).'],
    ['SubscriptionEvents.ActorId / CreatedUtc', 'uniqueidentifier / datetime2', 'NULL / NOT NULL', 'Administrator who acted (empty for gateway events) and the time.'],
    ['SubscriptionRequests.Id', 'uniqueidentifier', 'PK', 'Request identifier.'],
    ['SubscriptionRequests.CustomerId', 'uniqueidentifier', 'FK, NOT NULL', 'Requesting organisation.'],
    ['SubscriptionRequests.RequestedByUserId', 'uniqueidentifier', 'NOT NULL', 'Customer user who sent it.'],
    ['SubscriptionRequests.Kind', 'nvarchar(max)', 'NOT NULL', 'Renewal or Upgrade.'],
    ['SubscriptionRequests.RequestedPlanId', 'uniqueidentifier', 'NULL', 'Preferred plan for an upgrade.'],
    ['SubscriptionRequests.Message', 'nvarchar(2000)', 'NOT NULL', 'Optional text.'],
    ['SubscriptionRequests.Status / CreatedUtc', 'nvarchar(max) / datetime2', 'NOT NULL', 'Open, Resolved or Rejected; creation time.'],
  ]);
  dd('3.2.6 Datasets', 'An uploaded file, its metadata and its privacy scan. Only metadata is in the database; the file is in private storage.', [
    ['Id', 'uniqueidentifier', 'PK', 'Submission identifier.'],
    ['CustomerId', 'uniqueidentifier', 'FK, NOT NULL', 'Owner. Indexed.'],
    ['UploadedByUserId', 'uniqueidentifier', 'NOT NULL', 'Uploader (customer or analyst).'],
    ['OriginalName', 'nvarchar(260)', 'NOT NULL', 'File name as shown to users; never used as a path.'],
    ['StoredName', 'nvarchar(100)', 'UQ, NOT NULL', 'Server-generated name of the file in storage.'],
    ['SizeBytes / RowCount', 'bigint / int', 'NOT NULL', 'Size and number of data rows.'],
    ['ColumnsJson', 'nvarchar(max)', 'NOT NULL', 'Header columns as JSON.'],
    ['PiiScanJson', 'nvarchar(max)', 'NOT NULL', 'Scan summary: column, type, confidence, counts (never values).'],
    ['ParentDatasetId', 'uniqueidentifier', 'FK (self), NULL', 'Original dataset of a masked copy.'],
    ['IsMasked', 'bit', 'NOT NULL', 'True for a masked copy.'],
    ['ExpiresUtc / FileDeletedUtc', 'datetime2', 'NULL', 'Retention deadline and the time the file was deleted.'],
    ['CreatedUtc', 'datetime2', 'NOT NULL', 'Upload time.'],
  ]);
  dd('3.2.7 Audits', 'One run of the fairness analysis on a dataset.', [
    ['Id', 'uniqueidentifier', 'PK', 'Report identifier.'],
    ['DatasetId / CustomerId', 'uniqueidentifier', 'FK, NOT NULL', 'Dataset audited and its owner. Index on (CustomerId, Status).'],
    ['RunByUserId', 'uniqueidentifier', 'NOT NULL', 'Analyst who ran it.'],
    ['ConfigJson', 'nvarchar(max)', 'NOT NULL', 'Columns, favourable value, protected attributes and minimum group size used.'],
    ['Status', 'nvarchar(20)', 'NOT NULL', 'Draft, Published or Failed.'],
    ['Risk', 'nvarchar(20)', 'NULL', 'High, Medium, Low or Undetermined.'],
    ['PolicyVersion / EngineVersion', 'nvarchar(max)', 'NOT NULL', 'Policy (v1) and engine (fairlearn version) that produced the result.'],
    ['TotalRows / UsedRows', 'int', 'NOT NULL', 'Rows in the file and rows used after dropping missing values.'],
    ['CaveatsJson', 'nvarchar(max)', 'NOT NULL', 'Caveats shown on the report.'],
    ['AnalystNotes', 'nvarchar(max)', 'NULL', 'Internal notes. Never sent to customers.'],
    ['FailureReason', 'nvarchar(max)', 'NULL', 'Internal reason when Failed. Never sent to customers.'],
    ['CreatedUtc / PublishedUtc', 'datetime2', 'NOT NULL / NULL', 'Run time and publication time.'],
  ]);
  dd('3.2.8 AuditMetrics, GroupStats and Recommendations', 'The results of an audit. All three cascade-delete with the audit.', [
    ['AuditMetrics.Id / AuditId', 'uniqueidentifier', 'PK / FK', 'Identifier and parent audit.'],
    ['AuditMetrics.Attribute', 'nvarchar(max)', 'NOT NULL', 'Protected attribute analysed.'],
    ['AuditMetrics.Key / Label', 'nvarchar(max)', 'NOT NULL', 'Metric key (for example demographic_parity_difference) and display label.'],
    ['AuditMetrics.Value', 'float', 'NULL', 'The computed value; empty when not available.'],
    ['AuditMetrics.Status', 'nvarchar(20)', 'NOT NULL', 'Pass, Review, Fail or NotAvailable.'],
    ['AuditMetrics.Note', 'nvarchar(max)', 'NULL', 'Why a metric is not available.'],
    ['GroupStats.Id / AuditId', 'uniqueidentifier', 'PK / FK', 'Identifier and parent audit.'],
    ['GroupStats.Attribute / Group', 'nvarchar(max)', 'NOT NULL', 'Attribute and group value (for example gender, Female).'],
    ['GroupStats.Count', 'int', 'NOT NULL', 'Rows in the group.'],
    ['GroupStats.SelectionRate', 'float', 'NOT NULL', 'Share of favourable decisions.'],
    ['GroupStats.TruePositiveRate / FalsePositiveRate', 'float', 'NULL', 'Error rates; empty without a real-outcome column.'],
    ['GroupStats.SmallSample', 'bit', 'NOT NULL', 'True when the group has fewer than the minimum rows.'],
    ['Recommendations.Id / AuditId', 'uniqueidentifier', 'PK / FK', 'Identifier and parent audit.'],
    ['Recommendations.Priority', 'nvarchar(max)', 'NOT NULL', 'High or Medium.'],
    ['Recommendations.Trigger / Title / Body', 'nvarchar(max)', 'NOT NULL', 'The metric value that caused it, a short title and the advice text.'],
  ]);
  dd('3.2.9 UserTokens and RecoveryCodes', 'One-time links and single-use recovery codes. Only hashes are stored.', [
    ['UserTokens.Id', 'uniqueidentifier', 'PK', 'Identifier.'],
    ['UserTokens.UserId', 'uniqueidentifier', 'FK (cascade)', 'Owner of the token.'],
    ['UserTokens.Purpose', 'nvarchar(20)', 'NOT NULL', 'Invite, VerifyEmail or ResetPassword.'],
    ['UserTokens.TokenHash', 'nvarchar(64)', 'UQ, NOT NULL', 'SHA-256 of the 256-bit random token.'],
    ['UserTokens.ExpiresUtc / UsedUtc / CreatedUtc', 'datetime2', 'NOT NULL / NULL', 'Lifetime and use.'],
    ['RecoveryCodes.Id / UserId', 'uniqueidentifier', 'PK / FK (cascade)', 'Identifier and owner.'],
    ['RecoveryCodes.CodeHash', 'nvarchar(64)', 'UQ with UserId', 'Hash of one of the ten recovery codes.'],
    ['RecoveryCodes.UsedUtc', 'datetime2', 'NULL', 'Set when used; a code works once.'],
  ]);
  dd('3.2.10 Notifications, ContactRequests and AuditLogs', 'Messages, public requests and the log of privileged actions.', [
    ['Notifications.Id / UserId', 'uniqueidentifier', 'PK / FK (cascade)', 'Identifier and recipient.'],
    ['Notifications.Type', 'nvarchar(40)', 'NOT NULL', 'Audit, Subscription, Payment, Security, Dataset and similar.'],
    ['Notifications.Subject / Body', 'nvarchar(200) / nvarchar(1000)', 'NOT NULL', 'Text. Never contains tokens, credentials or data contents.'],
    ['Notifications.DedupeKey', 'nvarchar(200)', 'NULL, unique per user', 'Prevents the same notification being created twice.'],
    ['Notifications.EmailStatus / EmailError', 'nvarchar(10) / nvarchar(100)', 'NOT NULL / NULL', 'None, Sent, Failed or Skipped; the exception type only.'],
    ['Notifications.CreatedUtc / ReadUtc', 'datetime2', 'NOT NULL / NULL', 'Time created and read.'],
    ['ContactRequests.Id', 'uniqueidentifier', 'PK', 'Identifier.'],
    ['ContactRequests.Name / Email / Organization', 'nvarchar', 'NOT NULL', 'Who asked (e-mail up to 256 characters).'],
    ['ContactRequests.Kind / Message', 'nvarchar / nvarchar(4000)', 'NOT NULL', 'Contact, Demo or GetStarted; the message.'],
    ['ContactRequests.Handled / CreatedUtc', 'bit / datetime2', 'NOT NULL', 'Handling flag and time.'],
    ['AuditLogs.Id / UserId / UserEmail', 'uniqueidentifier / nvarchar', 'PK / NULL', 'Identifier and the acting user (empty for the gateway).'],
    ['AuditLogs.Action / Entity / EntityId', 'nvarchar', 'NOT NULL', 'What was done, to which kind of record and which record.'],
    ['AuditLogs.Detail / CreatedUtc', 'nvarchar(1000) / datetime2', 'NOT NULL, indexed', 'Short, non-sensitive detail and the time.'],
  ]);
  dd('3.2.11 Payment tables: CheckoutSessions, Payments, Invoices, WebhookEvents and GatewayPlans', 'These five tables were added by the Payments migration. None of them is used unless payments are switched on.', [
    ['CheckoutSessions.Id', 'uniqueidentifier', 'PK', 'Checkout reference.'],
    ['CheckoutSessions.CustomerId / RequestedByUserId / PlanId', 'uniqueidentifier', 'NOT NULL, PlanId FK', 'Who started it and for which plan.'],
    ['CheckoutSessions.Interval', 'nvarchar(10)', 'NOT NULL', 'Monthly or Yearly.'],
    ['CheckoutSessions.Provider / GatewaySubscriptionId', 'nvarchar(20) / nvarchar(100)', 'NOT NULL / UQ, NULL', 'Gateway used and its subscription id; webhooks find the session through it.'],
    ['CheckoutSessions.AmountMinor / Currency', 'bigint / nvarchar(3)', 'NOT NULL', 'Amount in paise decided by the server, tax included.'],
    ['CheckoutSessions.Status / SubscriptionId', 'nvarchar(20) / uniqueidentifier', 'NOT NULL / NULL', 'Created, Completed, Failed or Cancelled; resulting subscription.'],
    ['Payments.Id / CustomerId / SubscriptionId / CheckoutSessionId / PlanId', 'uniqueidentifier', 'PK', 'Payment and its links.'],
    ['Payments.Provider / GatewayPaymentId', 'nvarchar(20) / nvarchar(100)', 'UQ together', 'Gateway payment identifier; makes a payment unique.'],
    ['Payments.Amount / Currency', 'decimal(12,2) / nvarchar(3)', 'NOT NULL', 'Amount charged.'],
    ['Payments.Status / FailureReason', 'nvarchar(20) / nvarchar(300)', 'NOT NULL / NULL', 'Succeeded or Failed; short reason.'],
    ['Payments.InvoiceId / CreatedUtc', 'uniqueidentifier / datetime2', 'NULL / NOT NULL', 'Invoice and time.'],
    ['Invoices.Id / PaymentId', 'uniqueidentifier', 'PK / UQ', 'One invoice per payment.'],
    ['Invoices.Number', 'nvarchar(30)', 'UQ, NOT NULL', 'FA-000001 upward, from a SQL sequence.'],
    ['Invoices.CustomerName / PlanName / Interval', 'nvarchar', 'NOT NULL', 'Snapshot of the names at issue time.'],
    ['Invoices.PeriodStartUtc / PeriodEndUtc', 'datetime2', 'NOT NULL', 'Period covered.'],
    ['Invoices.Subtotal / TaxPercent / TaxAmount / Total', 'decimal', 'NOT NULL', 'Amounts; tax added on top of the plan price.'],
    ['Invoices.SellerName / SellerAddress / SellerGstin', 'nvarchar', 'NOT NULL', 'Seller details copied from the configuration.'],
    ['Invoices.IssuedUtc', 'datetime2', 'NOT NULL', 'Issue time.'],
    ['WebhookEvents.Provider / EventId', 'nvarchar(20) / nvarchar(100)', 'UQ together', 'A gateway event already processed; makes retries harmless.'],
    ['WebhookEvents.Type / ReceivedUtc', 'nvarchar(60) / datetime2', 'NOT NULL', 'Event type and time.'],
    ['GatewayPlans.Provider / PlanId / Interval / AmountMinor', 'nvarchar / uniqueidentifier / bigint', 'UQ together', 'Cache key for a recurring plan at the gateway.'],
    ['GatewayPlans.GatewayPlanId', 'nvarchar(100)', 'NOT NULL', 'The gateway\'s plan identifier.'],
  ]);

  // ------------------------------------------------------------------ 3.3
  add(h2('3.3 User Interface Design'));
  add(h3('3.3.1 Design principles'));
  add(p('The interface was designed for people who are not statisticians. The principles followed on every screen are listed below.'));
  add(bullets([
    '**One layout for every signed-in role.** A dark navigation column on the left lists only what the role may use, the main area shows one task, and the signed-in name, the role and the Sign out button sit at the bottom of the column.',
    '**Plain colour language.** Green means Pass or Active, amber means Review or Expiring, red means Fail or Suspended. Colour is always accompanied by a word, so meaning does not depend on colour alone.',
    '**Every state is designed.** Each list has a loading state, an empty state ("No notifications yet.") and an error state with a retry.',
    '**Dangerous actions ask first.** Deactivating a user, cancelling a subscription, turning off auto-renew or deleting a stored file opens a confirmation dialog.',
    '**Show limits, not promises.** Reports and the public site repeat that the metrics are indicators; pricing pages state which prices are proposed.',
    '**Responsive.** The navigation collapses into a menu button on narrow screens and the layout was verified at 390 px width.',
    '**Accessible basics.** Form fields have labels, dialogs have titles and close buttons, status badges contain text and focus order follows reading order.',
  ]));
  add(p('The screens below are real screenshots of the running system, grouped by role. They were taken on 22 and 23 October 2026 with the sample lending dataset (1,200 applicants, columns gender, age band, actual repayment and model decision).'));

  const shot = (file, title, text) => {
    add(h3(title));
    add(p(text));
    add(fig('shots/' + file, title.replace(/^\d+(\.\d+)*\s+/, ''), 5.75, 4.3));
  };

  add(h3('3.3.2 Public site screens (Visitor)'));
  const V = (f, t, x) => { add(p(x)); add(fig('shots/' + f, t, 5.75, 4.4)); };
  V('viewer__landing_page1.png', 'Landing page: headline and call to action', 'The landing page opens with the promise of the product, "Know whether your decisions treat every group fairly", and three buttons: Get started, Try the demo and Contact sales. The top bar links to Features, Demo, Pricing, Contact and Sign in.');
  V('viewer__landing_page2.png', 'Landing page: the four metrics and how it works', 'Below the headline the four metrics are explained in one sentence each together with their Pass, Review and Fail thresholds. The "How it works" strip shows the four steps of the service: submit, validate, compute and review.');
  V('viewer__landing_page3.png', 'Landing page: interactive demo', 'The interactive demo lets a visitor move a slider for the approval rate of Group B and watch the demographic parity difference and the disparate impact ratio change class. It uses made-up groups of 500 applicants and is labelled "Synthetic example data", so no real data is involved.');
  V('viewer__landing_page4.png', 'Landing page: demo result and trust statements', 'The demo result cards show the metric value and a coloured status. The cards under it explain the design promises: private by design, role-based access and honest limits.');
  V('viewer__landing_page5.png', 'Landing page: FAQ and footer', 'The frequently asked questions explain what data is needed, how personal data is handled, that the service is not legal certification and how billing works. The footer repeats that the figures are statistical indicators, not legal advice.');
  V('viewer__try_a_demo.png', 'Try a demo', 'The "Try the demo" button scrolls to the interactive demonstration section of the landing page.');
  V('viewer__pricing1.png', 'Pricing page', 'The pricing page shows the three plans Starter, Professional and Enterprise with monthly prices, the number of submissions, upload size and storage, and a Get started button. A notice says that proposed prices are shown and a toggle switches to yearly pricing.');
  V('viewer__pricing2.png', 'Pricing comparison table', 'The comparison table puts the plans side by side: submissions per period, maximum upload size, storage, report access and support level.');
  V('viewer__contact.png', 'Contact page', 'The contact form collects name, work e-mail, organisation, the kind of request (contact sales, demo or get started) and a message. It is rate limited and the request is stored for the Super Admin.');
  V('viewer__contact_sales.png', 'Contact sales request', 'Opening the page with the "contact sales" option selected pre-fills the request type.');
  V('viewer__get_started.png', 'Get started request', 'The Get started button leads to the same form because accounts are created by invitation, not by self-registration.');
  V('viewer__sign_in.png', 'Sign-in page', 'The sign-in page asks for e-mail and password, offers "Forgot your password?" and explains that accounts are created by invitation. After a correct password for a user who has two-step verification, a second field for the six-digit code appears.');
  V('viewer__forget_password.png', 'Forgot password', 'The reset page asks only for an e-mail address and always replies that a reset link will be sent if the account exists, so that nobody can discover which addresses are registered.');
  V('viewer__privacy.png', 'Privacy policy page', 'The privacy policy explains how files are stored privately, who can see them and that pseudonymisation does not guarantee anonymity. A banner marks the text as a draft pending legal review.');
  V('viewer__terms.png', 'Terms of service page', 'The terms state that reports are statistical indicators computed under documented thresholds, that they are not legal advice or certification, and that customers must have the right to submit the data.');

  add(h3('3.3.3 Customer screens'));
  const C = (f, t, x) => { add(p(x)); add(fig('shots/' + f, t, 5.75, 4.4)); };
  C('customer__reports_apge.png', 'Customer: reports list', 'After signing in the customer sees "Your reports": only published reports of the organisation, with dataset name, overall risk badge and publication time, a View report link and a Submit a dataset button.');
  C('customer__submit_dataset.png', 'Customer: submit a dataset', 'The upload page accepts a CSV file and states the rules in plain words: UTF-8, a header row, at least 20 rows, and remove names, e-mails, phone numbers and ID numbers first. The button stays disabled until a file is chosen.');
  C('customer__dataset_submissions.png', 'Customer: submissions list', 'The list shows each submission with its number, file name, rows, size, time and status ("In review" until published) and a Privacy button that opens the PII findings and masking tools.');
  C('customer__subscriptions1.png', 'Customer: subscription and usage', 'The subscription page shows the plan, its period, a usage bar for submissions (0 of 5) and storage (41 KB of 100 MB), the features of the plan and, when payments are on, the Pay online card with the auto-renew switch.');
  C('customer__subscriptions2.png', 'Customer: pay online', 'The customer chooses Monthly or Yearly and one of the plans; each card shows the price, the submission limit and the upload size. The note explains automatic renewal and what happens when a payment fails. The invoice list below shows FA-000001 with a Download PDF button.');
  C('customer__subscriptions3.png', 'Customer: payments and upgrade request', 'The payment history shows each attempt and its status. The older request form lets the customer ask the administrator for an upgrade or renewal; the table lists earlier requests and their status, and the assigned analyst is named at the bottom.');
  C('customer__notifications.png', 'Customer: notifications', 'Notifications are listed newest first: subscription updates, a published report, a received payment with the invoice number and a cancelled subscription. Each has a Mark read button and there is a Mark all read button on top.');
  C('customer__account_profile1.png', 'Customer: account and security (1)', 'Account and security shows the profile with the verified e-mail badge and the Change password form with the 10-character rule.');
  C('customer__account_profile2.png', 'Customer: account and security (2)', 'Further down are two-step verification (Set up) and Sessions, where "Sign out everywhere" invalidates every token of the user.');

  add(h3('3.3.4 Analyst screens'));
  const A = (f, t, x) => { add(p(x)); add(fig('shots/' + f, t, 5.75, 4.4)); };
  A('analyst__work_queue.png', 'Analyst: work queue', 'The work queue shows four counters (new datasets awaiting audit, drafts to review and publish, failed runs and published reports) followed by the lists "Awaiting audit" and "Drafts to review".');
  A('analyst__dataset.png', 'Analyst: datasets', 'The analyst sees the datasets of assigned customers with rows, size, submission time and number of audits, and a Run audit and a Privacy button per row. The analyst can also submit on behalf of a customer.');
  A('analyst__run_audit.png', 'Analyst: run audit dialog', 'The dialog asks for the decision column (model output), an optional real-outcome column, the favourable outcome value and the protected attributes. The columns come from the uploaded header. Without a real-outcome column the equal opportunity and equalized odds metrics are reported as Not available.');
  A('analyst__audits.png', 'Analyst: audits list', 'The audits list shows customer, dataset, status (Published or Failed), risk and run time with an Open link. The failed row corresponds to the first attempt when the engine could not find the file.');
  A('analyst__privacy.png', 'Analyst: privacy dialog', 'The Privacy dialog reports whether likely personal identifiers were found. It repeats that detection is heuristic and does not guarantee that none exist, and offers "Delete stored file".');
  A('analyst__notifications.png', 'Analyst: notifications', 'The analyst is notified of each new dataset, of a completed audit with its overall risk and of a failed audit.');
  A('analyst__account_profile1.png', 'Analyst: account and security (1)', 'The same account page is used by every role: profile and Change password.');
  A('analyst__account_profile2.png', 'Analyst: account and security (2)', 'Two-step verification and Sessions below the password form.');

  add(h3('3.3.5 Super Admin screens'));
  const S = (f, t, x) => { add(p(x)); add(fig('shots/' + f, t, 5.75, 4.4)); };
  S('super_admin__overview.png', 'Super Admin: platform overview', 'The overview shows counters for customers, analysts, datasets, audits, awaiting review, published, failed and open requests, then subscriptions by status, risk distribution and the workload of each analyst (customers, audits and drafts waiting).');
  S('super_admin__users.png', 'Super Admin: users', 'The users table lists name, e-mail, role, customer, status and last sign-in, with Deactivate or Activate buttons. A Create user button opens the invitation form.');
  S('super_admin__create_user.png', 'Super Admin: create user', 'The form takes display name, e-mail and role (and the customer for a Customer user). Leaving the temporary password empty sends an invitation e-mail; entering one creates a user who must change it at first sign-in.');
  S('super_admin__customers.png', 'Super Admin: customers', 'The customers table shows the organisation, the assigned analyst (changeable from a drop-down, effective immediately), the current subscription and the status with a Suspend button.');
  S('super_admin__create_customer.png', 'Super Admin: create customer', 'A customer is created with an organisation name and an optional analyst.');
  S('super_admin__plans.png', 'Super Admin: subscription plans', 'The plans page lists the three plans with monthly price, submissions, upload size, storage, pricing status ("Confirmed") and an Edit button.');
  S('super_admin__new_plan.png', 'Super Admin: new plan', 'The new plan dialog sets name, description, prices, currency, limits, report access, support level, features and visibility.');
  S('super_admin__subscriptions.png', 'Super Admin: subscriptions', 'Each subscription row shows the customer, plan, status, period and usage with the actions Renew 30 days, Suspend, Cancel and History. The cancelled row is the manual subscription that was replaced when the customer paid online.');
  S('super_admin__assign_plan.png', 'Super Admin: assign plan', 'Assigning a plan needs a customer, a plan, an initial status and optional start and expiry dates; the default length is 30 days (14 for a trial).');
  S('super_admin__payments.png', 'Super Admin: payments', 'The payments list shows every payment with date, customer, plan, amount, status and the invoice number, which opens the invoice PDF.');
  S('super_admin__requests.png', 'Super Admin: requests', 'Subscription upgrade and renewal requests and the website contact requests are handled on one page, each with a Resolve action.');
  S('super_admin__audit.png', 'Super Admin: all audits', 'The administrator sees every audit with customer, dataset, status, risk and time.');
  S('super_admin__audit_log.png', 'Super Admin: audit log', 'The audit log lists who did what and when: subscription cancel, invoice downloaded, payment received (by the gateway), checkout started, e-mail verified, report published, notes updated, audit run and audit failed, with short, non-sensitive details.');
  S('super_admin__notifications.png', 'Super Admin: notifications', 'The notification list is empty here because no event has addressed the administrator yet; it uses the same component as the other roles.');
  S('super_admin__account_profile1.png', 'Super Admin: account and security (1)', 'Profile and password change for the administrator.');
  S('super_admin__account_profile2.png', 'Super Admin: account and security (2)', 'Two-step verification and sessions for the administrator.');

  // ------------------------------------------------------------------ 3.4
  add(h2('3.4 Report Design'));
  add(p('FairAudit produces five kinds of output: the fairness report (on screen, as CSV and as PDF), the invoice, the administrator overview, the audit log and the notification messages. Each is built from stored data only, never from numbers sent by a browser.'));
  add(h3('3.4.1 Fairness report (PDF)'));
  add(p('The report that the system produces after an audit is published is shown below exactly as it is generated by the server (two pages): the PDF pages are not redrawn or edited.'));
  add(fig('report-1.png', 'Fairness report PDF generated by the system, page 1', 5.75, 8.8));
  add(fig('report-2.png', 'Fairness report PDF generated by the system, page 2', 5.75, 8.8));
  add(h3('3.4.2 CSV export'));
  add(p('The CSV download contains the same numbers as the report in tabular form so that an analyst can load them into another tool: one row per metric with attribute, metric, value and status, and one row per group with the counts and rates. Text cells that could be interpreted as formulas by a spreadsheet are neutralised before they are written.'));
  add(h3('3.4.3 Invoice'));
  add(p('The invoice is generated from the stored invoice snapshot, so a later change of price, plan name or customer name never alters an issued invoice. It shows the seller and its tax number (when configured), the invoice number and date, the customer, a line for the plan with its billing period, the subtotal, the tax line when tax is charged, and the total paid. The heading reads "TAX INVOICE" only when a seller tax number is configured and tax is charged; otherwise it reads "INVOICE".'));
  add(fig('invoice-1.png', 'Invoice FA-000001 (PDF)', 4.6, 6.5));
  add(h3('3.4.4 Administrator reports'));
  add(bullets([
    '**Platform overview:** counts and distributions as shown in the Super Admin overview screen.',
    '**Payments list:** all payments with status and invoice link (500 most recent).',
    '**Audit log:** the most recent privileged actions with actor, action, entity and detail.',
    '**Expiring subscriptions:** a list of subscriptions that are expiring or expired, used to follow up renewals.',
  ]));
  add(h3('3.4.5 Notification messages'));
  add(p('Notifications are short and never contain tokens, credentials or dataset contents. Examples are "A new audit report is available: your audit report is published (overall risk: High). Sign in to view or download it." and "Payment received: we received INR 4999.00 for your Starter plan. Invoice FA-000001 is available under Subscription." A message is sent by e-mail only when the recipient\'s address is verified; otherwise it is kept in the application only.'));
  return out;
};
