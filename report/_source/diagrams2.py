import os
_here = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(_here, 'diagrams.py'), encoding='utf-8').read().split('for f in (architecture')[0]
exec(compile(_src, 'diagrams_base', 'exec'))
__file__ = os.path.join(_here, 'diagrams2.py')


def architecture():
    fig, ax = canvas(11.5, 7.6)
    box(ax, 5, 62, 30, 9, 'Web browser\nReact 19 + TypeScript 5 + Vite 7', fc='#fff7e6', ec=AMBER, bold=True)
    box(ax, 5, 38, 30, 14, '.NET 10 Web API\n(ASP.NET Core, EF Core)\nauth, roles, rules, reports', bold=True)
    box(ax, 5, 12, 30, 14, 'Fairness Engine\nPython 3.13 + FastAPI + Fairlearn\n127.0.0.1:8000 (private)', fc='#eef3ff', ec='#3b5bdb', bold=True)
    box(ax, 55, 38, 26, 14, 'SQL Server\nlocalhost\\SQLEXPRESS\ndatabase: FairAudit', fc='#f3f0ff', ec='#6741d9', bold=True)
    box(ax, 55, 62, 26, 9, 'Private file storage\n(uploaded CSV files)', fc='#f1f3f5', ec=GREY, bold=True)
    box(ax, 55, 12, 26, 14, 'E-mail\nSMTP (MailKit)\nor development sink', fc='#fff0f0', ec=RED, bold=True)
    box(ax, 92, 62, 20, 9, 'Payment gateway\nRazorpay / simulated', fc='#e9f7ef', ec=GREEN, bold=True)
    arrow(ax, (20, 62), (20, 52), 'HTTPS / JSON + JWT', both=True)
    arrow(ax, (20, 38), (20, 26), 'localhost + secret', both=True)
    arrow(ax, (35.5, 45), (54.5, 45), 'EF Core (SQL)', both=True)
    arrow(ax, (35.5, 51), (54.5, 64), 'save / read CSV', both=True, off=(-4, 1.5))
    arrow(ax, (35.5, 40), (54.5, 24), 'notifications', off=(-2, -4))
    arrow(ax, (82, 66.5), (91.5, 66.5), None, both=True)
    ax.text(86.8, 68.5, 'checkout,\nwebhook', fontsize=8.5, ha='center', color=GREY)
    ax.text(5, 76, 'Only the API is public; the engine and database are never reachable from the browser.', fontsize=10, color=NAVY, style='italic')
    save(fig, 'architecture')


def usecase():
    fig, ax = canvas(12.4, 10.2)
    ax.add_patch(Rectangle((22, 2), 80, 96, fc='white', ec=NAVY, lw=1.6))
    ax.text(62, 94.5, 'FairAudit system', ha='center', fontsize=13, fontweight='bold', color=NAVY)

    def actor(x, y, label):
        ax.add_patch(Circle((x, y + 8), 2.2, fc='white', ec='black', lw=1.5))
        ax.plot([x, x], [y + 5.8, y + 0.5], color='black', lw=1.5)
        ax.plot([x - 3, x + 3], [y + 4, y + 4], color='black', lw=1.5)
        ax.plot([x, x - 2.6], [y + 0.5, y - 3.5], color='black', lw=1.5)
        ax.plot([x, x + 2.6], [y + 0.5, y - 3.5], color='black', lw=1.5)
        ax.text(x, y - 7.5, label, ha='center', fontsize=11, fontweight='bold')

    def uc(x, y, text, w=24, h=5.6):
        ax.add_patch(Ellipse((x, y), w, h, fc=LIGHT, ec=TEAL, lw=1.3))
        ax.text(x, y, text, ha='center', va='center', fontsize=8.6)
        return (x, y)

    def link(a, p):
        ax.plot([a[0], p[0]], [a[1], p[1]], color=GREY, lw=0.9)

    ax.text(40, 89, 'Public and customer', ha='center', fontsize=9.5, style='italic', color=NAVY)
    ax.text(84, 89, 'Staff', ha='center', fontsize=9.5, style='italic', color=NAVY)
    actor(7, 76, 'Visitor'); actor(7, 34, 'Customer'); actor(117, 74, 'Analyst'); actor(117, 42, 'Super Admin'); actor(117, 12, 'Payment gateway')
    left = [('View site, pricing, demo', 'v'), ('Send contact / demo request', 'v'), ('Sign in (password + TOTP)', 'cv'),
            ('Accept invitation / reset password', 'v'), ('Upload CSV dataset', 'c'), ('Review PII findings, mask data', 'c'),
            ('View / download report (PDF, CSV)', 'c'), ('Pay online, manage auto-renew', 'c'), ('Download invoice', 'c'),
            ('Request upgrade or renewal', 'c'), ('Manage account, MFA, sessions', 'c'), ('Read notifications', 'c')]
    for i, (t, who) in enumerate(left):
        y = 84 - 6.4 * i
        p = uc(40, y, t)
        if 'v' in who: link((10, 82), (p[0] - 12, y))
        if 'c' in who: link((10, 40), (p[0] - 12, y))
    right = [('Run fairness audit', 'n'), ('Review results, add notes', 'n'), ('Publish report', 'n'), ('Sign in, account, MFA, notifications', 'na'),
             ('Manage users and invitations', 'a'), ('Manage customers, assign analyst', 'a'), ('Manage plans and subscriptions', 'a'),
             ('View payments and invoices', 'a'), ('Handle requests', 'a'), ('View overview and audit log', 'a'),
             ('Send payment webhook', 'g'), ('Reactivate suspended plan', 'a')]
    for i, (t, who) in enumerate(right):
        y = 84 - 6.4 * i
        p = uc(84, y, t)
        if 'n' in who: link((114, 80), (p[0] + 12, y))
        if 'a' in who: link((114, 48), (p[0] + 12, y))
        if 'g' in who: link((114, 18), (p[0] + 12, y))
    save(fig, 'usecase')


def dfd0():
    fig, ax = canvas(11.5, 6.8)
    ax.add_patch(Circle((55, 32), 13, fc=LIGHT, ec=TEAL, lw=2))
    ax.text(55, 32, '0\nFairAudit\nPlatform', ha='center', va='center', fontsize=12, fontweight='bold')
    ents = {'Visitor': (12, 54), 'Customer': (12, 10), 'Analyst': (98, 54), 'Super Admin': (98, 10), 'Payment gateway': (55, 62)}
    for n, (x, y) in ents.items():
        box(ax, x - 9, y - 4, 18, 8, n, fc='#fff7e6', ec=AMBER, bold=True, round_=False)
    arrow(ax, (21, 54), (44, 40), None); ax.text(24, 51.5, 'contact request', fontsize=9, color=GREY)
    arrow(ax, (21, 14), (45, 25), None); ax.text(24, 21, 'CSV, requests, payments', fontsize=9, color=GREY)
    arrow(ax, (46, 22), (21, 8), None); ax.text(30, 8.5, 'reports, invoices, notifications', fontsize=9, color=GREY)
    arrow(ax, (89, 54), (66, 40), None); ax.text(70, 51.5, 'audit settings, notes, publish', fontsize=9, color=GREY)
    arrow(ax, (64, 42), (89, 50.5), None); ax.text(76, 43.5, 'queue, metrics', fontsize=9, color=GREY)
    arrow(ax, (89, 14), (65, 25), None); ax.text(70, 21, 'users, plans, subscriptions', fontsize=9, color=GREY)
    arrow(ax, (64, 22), (89, 9), None); ax.text(74, 9, 'overview, logs', fontsize=9, color=GREY)
    arrow(ax, (50, 58), (50, 45), None); ax.text(39, 52, 'checkout /\ncancel', fontsize=9, color=GREY, ha='center')
    arrow(ax, (60, 45), (60, 58), None); ax.text(70, 52, 'signed\nwebhook', fontsize=9, color=GREY, ha='center')
    save(fig, 'dfd0')


def dfd1():
    fig, ax = canvas(11.5, 10)
    procs = {'1.0\nAuthentication\n& Accounts': (16, 70), '2.0\nDataset\nManagement': (52, 70), '3.0\nFairness\nAudit': (88, 70),
             '5.0\nSubscription\n& Billing': (16, 38), '6.0\nNotification\n& Audit Log': (52, 38), '4.0\nReport\nPublication': (88, 38)}
    for t, (x, y) in procs.items():
        ax.add_patch(Circle((x, y), 11, fc=LIGHT, ec=TEAL, lw=1.8))
        ax.text(x, y, t, ha='center', va='center', fontsize=10, fontweight='bold')

    def store(x, y, t):
        ax.add_patch(Rectangle((x - 15, y - 3.5), 30, 7, fc='#f3f0ff', ec='#6741d9', lw=1.4))
        ax.text(x, y, t, ha='center', va='center', fontsize=8.8)

    store(16, 94, 'D1  Users, tokens'); store(52, 94, 'D2  Datasets and files'); store(88, 94, 'D3  Audits, metrics')
    store(16, 6, 'D4  Plans, subscriptions, payments'); store(52, 6, 'D5  Notifications, audit log')
    arrow(ax, (16, 81), (16, 90.4), None, both=True); arrow(ax, (52, 81), (52, 90.4), None, both=True); arrow(ax, (88, 81), (88, 90.4), None)
    arrow(ax, (27.5, 70), (40.5, 70), None); ax.text(34, 71.5, 'user, customer', fontsize=8.5, ha='center', color=GREY)
    arrow(ax, (63.5, 70), (76.5, 70), None); ax.text(70, 71.5, 'dataset ref', fontsize=8.5, ha='center', color=GREY)
    arrow(ax, (88, 59), (88, 49), None); ax.text(96, 54, 'draft audit', fontsize=8.5, ha='center', color=GREY)
    arrow(ax, (16, 59), (16, 49), None, both=True); ax.text(6, 54, 'customer id', fontsize=8.5, ha='center', color=GREY)
    arrow(ax, (42, 62), (24, 46), None, both=True); ax.text(38, 56, 'quota check', fontsize=8.5, ha='center', color=GREY)
    arrow(ax, (27.5, 38), (40.5, 38), None); ax.text(34, 39.5, 'events', fontsize=8.5, ha='center', color=GREY)
    arrow(ax, (76.5, 38), (63.5, 38), None); ax.text(70, 39.5, 'events', fontsize=8.5, ha='center', color=GREY)
    arrow(ax, (52, 27), (52, 9.6), None); arrow(ax, (16, 27), (16, 9.6), None, both=True)
    save(fig, 'dfd1')


def _er(name, ents, rels, W=13, H=10.6, cols=(3, 36, 69, 102), tops=(104, 70, 36)):
    fig, ax = canvas(W, H)
    pos = {}
    for n, (c, r, attrs) in ents.items():
        x = cols[c]; w = 27; h = 5.6 + 3.4 * len(attrs); y = tops[r] - h
        ax.add_patch(Rectangle((x, y), w, h, fc='white', ec=NAVY, lw=1.5))
        ax.add_patch(Rectangle((x, y + h - 5.6), w, 5.6, fc=TEAL, ec=NAVY, lw=1.5))
        ax.text(x + w / 2, y + h - 2.8, n, ha='center', va='center', fontsize=10.5, fontweight='bold', color='white')
        for i, a in enumerate(attrs):
            ax.text(x + 1.5, y + h - 5.6 - 2.1 - 3.4 * i, a, fontsize=8.6, va='center', fontweight='bold' if 'PK' in a else 'normal')
        pos[n] = (x, y, w, h)

    def pt(n, side):
        x, y, w, h = pos[n]
        return {'r': (x + w, y + h / 2), 'l': (x, y + h / 2), 't': (x + w / 2, y + h), 'b': (x + w / 2, y)}[side]

    for a, sa, b, sb, la, lb in rels:
        p, q = pt(a, sa), pt(b, sb)
        ax.plot([p[0], q[0]], [p[1], q[1]], color=GREY, lw=1.2)
        for (x, y), s, lab in ((p, sa, la), (q, sb, lb)):
            dx = {'r': 1.8, 'l': -1.8, 't': 2.2, 'b': 2.2}[s]; dy = {'r': 1.4, 'l': 1.4, 't': 1.6, 'b': -3.2}[s]
            ax.text(x + dx, y + dy, lab, fontsize=9, color=RED, ha='center', fontweight='bold')
    save(fig, name)


def er():
    ents = {
        'Customer': (0, 0, ['Id PK', 'Name', 'IsActive', 'AnalystId FK']),
        'User': (0, 1, ['Id PK', 'Email (unique)', 'Role', 'CustomerId FK', 'MfaEnabled', 'TokenVersion']),
        'UserToken': (0, 2, ['Id PK', 'UserId FK', 'Purpose', 'TokenHash']),
        'Notification': (1, 1, ['Id PK', 'UserId FK', 'Type', 'DedupeKey', 'EmailStatus']),
        'Dataset': (1, 0, ['Id PK', 'CustomerId FK', 'StoredName', 'RowCount', 'ParentDatasetId']),
        'Audit': (2, 1, ['Id PK', 'DatasetId FK', 'CustomerId FK', 'Status', 'Risk', 'PolicyVersion']),
        'AuditLog': (2, 2, ['Id PK', 'UserId', 'Action', 'Entity', 'CreatedUtc']),
        'AuditMetric': (3, 0, ['Id PK', 'AuditId FK', 'Attribute', 'Key', 'Value', 'Status']),
        'GroupStat': (3, 1, ['Id PK', 'AuditId FK', 'Group', 'SelectionRate', 'SmallSample']),
        'Recommendation': (3, 2, ['Id PK', 'AuditId FK', 'Priority', 'Title']),
    }
    rels = [('Customer', 'b', 'User', 't', '1', 'N'), ('User', 'b', 'UserToken', 't', '1', 'N'), ('User', 'r', 'Notification', 'l', '1', 'N'),
            ('Customer', 'r', 'Dataset', 'l', '1', 'N'), ('Dataset', 'r', 'Audit', 't', '1', 'N'),
            ('Audit', 'r', 'AuditMetric', 'l', '1', 'N'), ('Audit', 'r', 'GroupStat', 'l', '1', 'N'), ('Audit', 'r', 'Recommendation', 'l', '1', 'N')]
    _er('er', ents, rels)


def er2():
    ents = {
        'Customer': (0, 1, ['Id PK', 'Name', 'IsActive', 'AnalystId FK']),
        'SubscriptionRequest': (0, 2, ['Id PK', 'CustomerId FK', 'Kind', 'Status']),
        'Plan': (1, 0, ['Id PK', 'Name (unique)', 'MonthlyPrice', 'YearlyPrice', 'IsPriceConfirmed']),
        'Subscription': (1, 1, ['Id PK', 'CustomerId FK', 'PlanId FK', 'Status', 'ExpiryUtc', 'AutoRenew']),
        'SubscriptionEvent': (1, 2, ['Id PK', 'SubscriptionId FK', 'Action', 'Detail']),
        'GatewayPlan': (2, 0, ['Id PK', 'PlanId FK', 'Interval', 'AmountMinor', 'GatewayPlanId']),
        'CheckoutSession': (2, 1, ['Id PK', 'CustomerId', 'PlanId FK', 'AmountMinor', 'Status', 'GatewaySubId']),
        'WebhookEvent': (2, 2, ['Id PK', 'Provider', 'EventId (unique)', 'Type']),
        'Payment': (3, 1, ['Id PK', 'CheckoutSessionId', 'GatewayPaymentId', 'Amount', 'Status']),
        'Invoice': (3, 2, ['Id PK', 'Number (unique)', 'PaymentId FK', 'Total', 'TaxPercent']),
    }
    rels = [('Customer', 'r', 'Subscription', 'l', '1', 'N'), ('Plan', 'b', 'Subscription', 't', '1', 'N'), ('Subscription', 'b', 'SubscriptionEvent', 't', '1', 'N'),
            ('Customer', 'b', 'SubscriptionRequest', 't', '1', 'N'), ('Plan', 'r', 'GatewayPlan', 'l', '1', 'N'),
            ('Subscription', 'r', 'CheckoutSession', 'l', '1', 'N'), ('CheckoutSession', 'r', 'Payment', 'l', '1', 'N'), ('Payment', 'b', 'Invoice', 't', '1', '1')]
    _er('er2', ents, rels)


def workflow():
    fig, ax = canvas(12.4, 8)
    xs = [9, 33, 57, 81, 105]
    labels = ['Customer uploads\nCSV', 'API validates file,\nquota, PII scan', 'Analyst selects\ncolumns, runs audit', 'Engine computes\nmetrics (Fairlearn)', 'API classifies, rates\nrisk, recommends']
    for x, t in zip(xs, labels): box(ax, x - 10, 62, 20, 11, t, fs=9.5)
    for i in range(4): arrow(ax, (xs[i] + 10.4, 67.5), (xs[i + 1] - 10.4, 67.5))
    box(ax, 71, 36, 20, 10, 'Failed\n(reason hidden\nfrom customer)', fc='#fff0f0', ec=RED, fs=9.5, bold=True)
    box(ax, 95, 36, 20, 10, 'Draft report\n(analyst only)', fc='#fff7e6', ec=AMBER, fs=10, bold=True)
    box(ax, 95, 10, 20, 10, 'Published\n(customer sees it)', fc='#e9f7ef', ec=GREEN, fs=10, bold=True)
    arrow(ax, (81, 61.4), (81, 46.8), None); ax.text(84, 54, 'engine error', fontsize=9, color=GREY)
    arrow(ax, (105, 61.4), (105, 46.8), None); ax.text(108, 54, 'success', fontsize=9, color=GREY)
    arrow(ax, (105, 35.4), (105, 20.8), None); ax.text(108, 28, 'analyst publishes', fontsize=9, color=GREY)
    ax.text(55, 4, 'Customer, analyst and administrator are notified at each step (in-app, and by e-mail when verified).', fontsize=9.5, style='italic', ha='center', color=GREY)
    save(fig, 'workflow')


for f in (architecture, usecase, dfd0, dfd1, er, er2, workflow, substates, paymentflow, gantt, loginflow, modules):
    f()
print(sorted(os.listdir(OUT)))
