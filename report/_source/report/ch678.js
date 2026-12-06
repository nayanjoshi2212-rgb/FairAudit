module.exports = (L) => {
  const { p, h1, h2, h3, bullets, numbered, table, D } = L;
  const out = [];
  const add = (...x) => x.flat().forEach((e) => out.push(e));

  // ------------------------------------------------------------------ 6
  add(h1('CHAPTER 6: PROPOSED ENHANCEMENTS'));
  add(p('FairAudit in its present form is a complete, working platform for one operator. The following enhancements are proposed for later versions. They are grouped by purpose and ordered roughly by value.'));
  add(h2('6.1 Fairness analysis'));
  add(...bullets([
    '**More metrics and intersectional groups.** Add calibration, predictive parity and false-negative-rate difference, and allow combined groups such as "women aged 60 and above", because bias often appears only at the intersection of attributes.',
    '**Statistical confidence.** Show confidence intervals or bootstrap ranges for every metric so that small groups are not over-interpreted, and extend the small-sample warning with a recommended minimum size.',
    '**Multi-class and score outputs.** Support multi-class decisions and probability scores, with threshold analysis that shows how metrics change as the decision threshold moves.',
    '**Mitigation guidance.** Run Fairlearn mitigation algorithms (reweighing, threshold optimiser) on the customer\'s data and report the trade-off between accuracy and fairness without changing the customer\'s model.',
    '**Policy versions per customer.** Allow an operator to publish policy v2 with different thresholds for a regulated domain, while keeping old reports tied to the version that produced them.',
    '**Explainability of drivers.** Show which input columns are most associated with the protected attribute (proxy detection) so that the cause of a gap is easier to find.',
  ]));
  add(h2('6.2 Data protection and privacy'));
  add(...bullets([
    '**Better personal data detection.** Add name and address recognition with a named-entity model, and a user-defined pattern list per customer.',
    '**Encryption at rest.** Encrypt stored CSV files with a key held outside the file server and support customer-managed keys.',
    '**Configurable retention.** A screen where each customer chooses how long originals and masked copies are kept, with an automatic deletion certificate.',
    '**Compliance support.** Data-processing agreement templates, a consent log and export of all data held about an organisation, aligned with the Digital Personal Data Protection Act, 2023 of India.',
  ]));
  add(h2('6.3 Accounts and security'));
  add(...bullets([
    '**Single sign-on.** OpenID Connect and SAML sign-in for enterprise customers and WebAuthn passkeys as a second factor.',
    '**HttpOnly cookie sessions.** Move from session storage to a secure, HttpOnly, SameSite cookie with anti-forgery tokens to remove the exposure to cross-site scripting.',
    '**Anomaly alerts.** Notify an administrator of impossible-travel sign-ins, repeated lock-outs or unusual download volume.',
    '**Continuous integration.** Build, test, audit dependencies and run the end-to-end suite on every commit.',
  ]));
  add(h2('6.4 Payments and subscriptions'));
  add(...bullets([
    '**Live payment gateway.** Run the Razorpay integration against test keys and then live keys, add UPI Autopay and card-update flows, and send reminders before renewal.',
    '**Refunds, credit notes and proration.** Credit the unused part of the old plan when a customer upgrades, and issue credit notes.',
    '**Tax compliance.** Per-state GST handling (intra-state and inter-state), HSN or SAC codes, customer GSTIN capture and e-invoicing integration after review by an accountant.',
    '**Usage-based plans and coupons.** Pay-per-audit pricing, promotional codes and annual discounts that are driven by configuration, not code.',
    '**Dunning.** A configurable grace period per plan as an option for customers who prefer it (the current policy suspends immediately).',
  ]));
  add(h2('6.5 Platform and user experience'));
  add(...bullets([
    '**API for automation.** Customer API keys and a public API so that a model pipeline can submit data and fetch the report automatically, with webhooks for audit completion.',
    '**Scheduled and monitored audits.** Re-run an audit weekly on fresh decisions and chart the metrics over time to detect drift.',
    '**Richer reports.** Charts of group rates, an executive summary page, a comparison against the previous audit and a branded, digitally signed PDF.',
    '**Collaboration.** Comments between analyst and customer on a draft, review approval by a second analyst, and a status page for the platform.',
    '**Internationalisation and accessibility.** Hindi and Gujarati interfaces, a formal accessibility review against WCAG 2.2 AA, and keyboard-only test runs.',
    '**Scalability and operations.** A job queue for large files, container images with a continuous deployment pipeline, structured logging with dashboards and alerting, database backups to a schedule and a recovery drill.',
    '**Mobile.** A responsive progressive web application or a native app for approvals and notifications.',
  ]));

  // ------------------------------------------------------------------ 7
  add(h1('CHAPTER 7: CONCLUSION'));
  add(p('This project set out to build a platform that lets an organisation find out, in a repeatable and understandable way, whether the decisions of its model treat groups of people differently, and to wrap that measurement in the security, privacy, review and billing features that a real service needs. FairAudit achieves this goal. A customer can upload a table of decisions, an analyst can run four standard fairness metrics through Fairlearn, the system classifies the results against a documented policy, explains them in plain language, and publishes a reviewed report that the customer can read and download as a CSV file or a PDF document.'));
  add(p('The system is more than a calculator. Three roles with server-enforced permissions and record-level isolation protect each customer\'s data; accounts are created by invitation and protected by hashed passwords, rate limiting, optional two-step verification and immediate session revocation; uploaded files are scanned for personal identifiers, can be masked without touching the original, and are deleted by a retention policy; every privileged action is written to an audit log; and subscriptions with enforced quotas, online payment with automatic renewal, immediate suspension on a failed payment and numbered PDF invoices make it possible to run the service commercially.'));
  add(p('Care was taken not to overstate what the numbers mean. Undefined metrics are shown as "Not available" and never as a pass, thresholds are described as project defaults and not legal tests, and every report says that passing the metrics does not prove that a model is fair. These choices are as important as the calculations themselves, because a fairness report that gives false comfort is worse than no report.'));
  add(h2('7.1 Objectives achieved'));
  add(...table('Objectives and outcome', ['Objective (Chapter 1)', 'Outcome'], [
    ['Measure fairness consistently', 'Four metrics per protected attribute with group statistics; verified against a manual calculation.'],
    ['Explain the result', 'Policy v1 classification, overall risk and recommendations that quote the triggering value.'],
    ['Never overstate', 'Undefined metrics are Not available; limits stated on every report and on the public site.'],
    ['Separate roles', 'Super Admin, Analyst, Customer and Visitor; guard test over all routes; isolation tests.'],
    ['Protect personal data', 'PII scan without values, non-destructive masking, retention deletion.'],
    ['Secure accounts', 'Invitation, verification, reset, TOTP with recovery codes, session revocation.'],
    ['Manage subscriptions', 'Plans, quotas enforced atomically, expiry, history, requests.'],
    ['Support online payment', 'Checkout, signed webhooks, auto-renewal, immediate suspension, invoices (verified with the simulated provider and signature tests; live gateway pending).'],
    ['Be traceable and verifiable', 'Audit log, notifications, traceability matrix and a test suite of more than 140 API tests plus end-to-end scripts.'],
  ], [4, 9]));
  add(h2('7.2 What was learned'));
  add(...bullets([
    'Fairness is not a single number: choosing a definition is a judgement, and software should make the judgement visible rather than hide it.',
    'Most of the work in a data product is the work around the algorithm: validation, access control, privacy, review, notifications and billing.',
    'Security is a set of small decisions repeated everywhere; writing the negative tests (the other customer, the replayed code, the forged signature) found more than the positive tests did.',
    'Separating a computation service from the business rules made both easier to test and to explain.',
    'Writing documentation and a traceability matrix while building, not afterwards, kept the report honest.',
  ]));
  add(h2('7.3 Limitations and way forward'));
  add(p('The principal limitations are the heuristic nature of the personal data scan, the absence of a live test of the payment gateway and of a real mail server, and the lack of performance and accessibility audits. These are listed with their remedies in Chapter 6. With those items addressed, FairAudit can be deployed as a small production service; the deployment guide in the repository already lists the configuration, database provisioning, backup, HTTPS and rollback steps.'));

  // ------------------------------------------------------------------ 8
  add(h1('CHAPTER 8: BIBLIOGRAPHY'));
  add(h2('8.1 Books and papers'));
  add(...numbered([
    'Bird, S., Dudík, M., Edgar, R., Horn, B., Lutz, R., Milan, V., Sameki, M., Wallach, H. and Walker, K. (2020). Fairlearn: A toolkit for assessing and improving fairness in AI. Microsoft Technical Report MSR-TR-2020-32.',
    'Hardt, M., Price, E. and Srebro, N. (2016). Equality of Opportunity in Supervised Learning. Advances in Neural Information Processing Systems 29.',
    'Barocas, S., Hardt, M. and Narayanan, A. (2023). Fairness and Machine Learning: Limitations and Opportunities. MIT Press.',
    'Mehrabi, N., Morstatter, F., Saxena, N., Lerman, K. and Galstyan, A. (2021). A Survey on Bias and Fairness in Machine Learning. ACM Computing Surveys, 54(6).',
    'Verma, S. and Rubin, J. (2018). Fairness Definitions Explained. Proceedings of the International Workshop on Software Fairness (FairWare).',
    'Bellamy, R. K. E. et al. (2019). AI Fairness 360: An extensible toolkit for detecting and mitigating algorithmic bias. IBM Journal of Research and Development, 63(4/5).',
    'Pressman, R. S. and Maxim, B. R. (2019). Software Engineering: A Practitioner\'s Approach, 9th edition. McGraw-Hill Education.',
    'Sommerville, I. (2015). Software Engineering, 10th edition. Pearson.',
    'Elmasri, R. and Navathe, S. B. (2016). Fundamentals of Database Systems, 7th edition. Pearson.',
    'Luhn, H. P. (1960). Computer for Verifying Numbers. United States Patent 2,950,048.',
    'Verhoeff, J. (1969). Error Detecting Decimal Codes. Mathematical Centre Tracts 29, Amsterdam.',
  ]));
  add(h2('8.2 Standards and regulations'));
  add(...numbered([
    'M\'Raihi, D., Machani, S., Pei, M. and Rydell, J. (2011). RFC 6238: TOTP: Time-Based One-Time Password Algorithm. Internet Engineering Task Force.',
    'Jones, M., Bradley, J. and Sakimura, N. (2015). RFC 7519: JSON Web Token (JWT). Internet Engineering Task Force.',
    'Krawczyk, H., Bellare, M. and Canetti, R. (1997). RFC 2104: HMAC: Keyed-Hashing for Message Authentication. Internet Engineering Task Force.',
    'Equal Employment Opportunity Commission and others. Uniform Guidelines on Employee Selection Procedures, 29 CFR Part 1607, section 4D (the four-fifths rule).',
    'OWASP Foundation. Application Security Verification Standard, version 4.0.',
    'OWASP Foundation. OWASP Top 10: 2021.',
    'Government of India. The Digital Personal Data Protection Act, 2023.',
  ]));
  add(h2('8.3 Online documentation'));
  add(...numbered([
    'Fairlearn documentation and API reference. https://fairlearn.org',
    'Microsoft. ASP.NET Core and Entity Framework Core documentation. https://learn.microsoft.com',
    'Microsoft. SQL Server documentation. https://learn.microsoft.com/sql',
    'React documentation. https://react.dev',
    'TypeScript Handbook. https://www.typescriptlang.org/docs',
    'Vite documentation. https://vite.dev',
    'FastAPI documentation. https://fastapi.tiangolo.com',
    'pandas and scikit-learn documentation. https://pandas.pydata.org and https://scikit-learn.org',
    'Razorpay. Subscriptions and Webhooks documentation. https://razorpay.com/docs',
    'QuestPDF documentation. https://www.questpdf.com',
    'MailKit documentation. https://github.com/jstedfast/MailKit',
    'Playwright documentation. https://playwright.dev',
    'xUnit.net documentation. https://xunit.net',
  ]));
  return out;
};
