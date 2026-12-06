import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Ellipse, Rectangle, FancyArrowPatch, Circle
import os, sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets', 'diagrams')
os.makedirs(OUT, exist_ok=True)
plt.rcParams['font.family'] = 'Times New Roman'
TEAL, NAVY, GREY, LIGHT, RED, AMBER, GREEN = '#1f9e94', '#0f2a43', '#5b6770', '#eaf6f5', '#c0392b', '#e69f00', '#2e8b57'


def canvas(w, h, name_for_size=None):
    fig, ax = plt.subplots(figsize=(w, h))
    ax.set_xlim(0, w * 10); ax.set_ylim(0, h * 10); ax.axis('off')
    return fig, ax


def box(ax, x, y, w, h, text, fc=LIGHT, ec=TEAL, fs=11, bold=False, lw=1.6, round_=True, color='black'):
    p = FancyBboxPatch((x, y), w, h, boxstyle='round,pad=0.4,rounding_size=2.5' if round_ else 'square,pad=0.2', fc=fc, ec=ec, lw=lw)
    ax.add_patch(p)
    ax.text(x + w / 2, y + h / 2, text, ha='center', va='center', fontsize=fs, fontweight='bold' if bold else 'normal', color=color, wrap=True)


def arrow(ax, p, q, text=None, both=False, color=GREY, fs=9, off=(0, 1.6), rad=0.0, ls='-'):
    a = FancyArrowPatch(p, q, arrowstyle='<|-|>' if both else '-|>', mutation_scale=14, lw=1.4, color=color, connectionstyle=f'arc3,rad={rad}', linestyle=ls)
    ax.add_patch(a)
    if text:
        ax.text((p[0] + q[0]) / 2 + off[0], (p[1] + q[1]) / 2 + off[1], text, ha='center', va='bottom', fontsize=fs, color=color,
                bbox=dict(fc='white', ec='none', pad=0.6))


def save(fig, name):
    fig.savefig(os.path.join(OUT, name + '.png'), dpi=170, bbox_inches='tight', facecolor='white')
    plt.close(fig)


# 1 ---------------------------------------------------------------- architecture
def architecture():
    fig, ax = canvas(11, 7.4)
    box(ax, 5, 62, 30, 9, 'Web browser\nReact 19 + TypeScript 5 + Vite 7', fc='#fff7e6', ec=AMBER, bold=True)
    box(ax, 5, 40, 30, 14, '.NET 10 Web API\n(ASP.NET Core, EF Core)\nauth, roles, rules, reports', fc=LIGHT, ec=TEAL, bold=True)
    box(ax, 5, 14, 30, 14, 'Fairness Engine\nPython 3.13 + FastAPI + Fairlearn\n127.0.0.1:8000 (private)', fc='#eef3ff', ec='#3b5bdb', bold=True)
    box(ax, 55, 40, 24, 14, 'SQL Server\nlocalhost\\SQLEXPRESS\ndatabase: FairAudit', fc='#f3f0ff', ec='#6741d9', bold=True)
    box(ax, 55, 62, 24, 9, 'Private file storage\n(uploaded CSV files)', fc='#f1f3f5', ec=GREY, bold=True)
    box(ax, 55, 14, 24, 14, 'E-mail\nSMTP (MailKit)\nor development sink', fc='#fff0f0', ec=RED, bold=True)
    box(ax, 85, 40, 22, 14, 'Payment gateway\nRazorpay (or simulated)', fc='#e9f7ef', ec=GREEN, bold=True)
    arrow(ax, (20, 62), (20, 54), 'HTTPS / JSON + JWT', both=True)
    arrow(ax, (20, 40), (20, 28), 'localhost + shared secret', both=True)
    arrow(ax, (35, 47), (55, 47), 'EF Core (SQL)', both=True)
    arrow(ax, (35, 52), (55, 64), 'save / read CSV', both=True, rad=-0.15)
    arrow(ax, (35, 43), (55, 24), 'notifications', rad=0.15)
    arrow(ax, (85, 47), (79.5, 47), None)
    ax.text(82.5, 49.5, 'signed webhook', fontsize=9, color=GREY, ha='center')
    arrow(ax, (35, 57), (85, 57), None, ls=':')
    arrow(ax, (85.5, 57), (96, 54.3), None, ls=':')
    ax.text(62, 58, 'checkout / cancel (REST)', fontsize=9, color=GREY, ha='center')
    ax.text(5, 74, 'Only the API is public; the engine and database are never reachable from the browser.', fontsize=10, color=NAVY, style='italic')
    save(fig, 'architecture')


# 2 ---------------------------------------------------------------- use case diagram
def usecase():
    fig, ax = canvas(11, 9.6)
    ax.add_patch(Rectangle((24, 2), 60, 92, fc='white', ec=NAVY, lw=1.6))
    ax.text(54, 91.5, 'FairAudit system', ha='center', fontsize=13, fontweight='bold', color=NAVY)

    def actor(x, y, label):
        ax.add_patch(Circle((x, y + 8), 2.2, fc='white', ec='black', lw=1.5))
        ax.plot([x, x], [y + 5.8, y + 0.5], color='black', lw=1.5)
        ax.plot([x - 3, x + 3], [y + 4, y + 4], color='black', lw=1.5)
        ax.plot([x, x - 2.6], [y + 0.5, y - 3.5], color='black', lw=1.5)
        ax.plot([x, x + 2.6], [y + 0.5, y - 3.5], color='black', lw=1.5)
        ax.text(x, y - 7.5, label, ha='center', fontsize=11, fontweight='bold')

    def uc(x, y, text, w=22, h=5.4):
        ax.add_patch(Ellipse((x, y), w, h, fc=LIGHT, ec=TEAL, lw=1.3))
        ax.text(x, y, text, ha='center', va='center', fontsize=8.5)
        return (x, y)

    visitor, customer, analyst, admin, gateway = (8, 78), (8, 50), (104, 62), (104, 32), (104, 8)
    actor(*visitor, 'Visitor'); actor(*customer, 'Customer'); actor(*analyst, 'Analyst'); actor(*admin, 'Super Admin'); actor(*gateway, 'Payment gateway')
    # left column: visitor / customer
    u = {}
    u['pub'] = uc(42, 87, 'View site, pricing, demo')
    u['contact'] = uc(42, 80.5, 'Send contact / demo request')
    u['login'] = uc(42, 73, 'Sign in (password + TOTP)')
    u['accept'] = uc(42, 66.5, 'Accept invitation / reset password')
    u['upload'] = uc(42, 59, 'Upload CSV dataset')
    u['pii'] = uc(42, 52.5, 'Review PII findings / mask data')
    u['report'] = uc(42, 45, 'View, download report (PDF/CSV)')
    u['pay'] = uc(42, 38.5, 'Pay online / manage auto-renew')
    u['invoice'] = uc(42, 32, 'Download invoice')
    u['req'] = uc(42, 25.5, 'Request upgrade or renewal')
    u['acct'] = uc(42, 19, 'Manage account, MFA, sessions')
    u['notif'] = uc(42, 12.5, 'Read notifications')
    # right column
    u['run'] = uc(70, 84, 'Run fairness audit')
    u['notes'] = uc(70, 77.5, 'Review results, add notes')
    u['publish'] = uc(70, 71, 'Publish report')
    u['users'] = uc(70, 62, 'Manage users / invitations')
    u['cust'] = uc(70, 55.5, 'Manage customers, assign analyst')
    u['plans'] = uc(70, 49, 'Manage plans & subscriptions')
    u['payments'] = uc(70, 42.5, 'View payments & invoices')
    u['requests'] = uc(70, 36, 'Handle requests')
    u['logs'] = uc(70, 29.5, 'View audit log & overview')
    u['webhook'] = uc(70, 18, 'Send payment webhook')
    u['activate'] = uc(70, 11.5, 'Reactivate suspended plan')

    def link(a, p):
        ax.plot([a[0], p[0]], [a[1], p[1]], color=GREY, lw=0.9)

    for k in ['pub', 'contact']: link((11, 82), (u[k][0] - 11, u[k][1]))
    for k in ['login', 'accept']: link((11, 82), (u[k][0] - 11, u[k][1]))
    for k in ['upload', 'pii', 'report', 'pay', 'invoice', 'req', 'acct', 'notif', 'login']: link((11, 56), (u[k][0] - 11, u[k][1]))
    for k in ['run', 'notes', 'publish', 'login', 'acct', 'notif']: link((101, 68), (u[k][0] + 11, u[k][1]))
    for k in ['users', 'cust', 'plans', 'payments', 'requests', 'logs', 'activate', 'login', 'acct', 'notif']: link((101, 38), (u[k][0] + 11, u[k][1]))
    for k in ['webhook']: link((101, 12), (u[k][0] + 11, u[k][1]))
    ax.text(54, 4, 'Dotted-free summary: every use case below the login is available only to a signed-in user of the matching role.', ha='center', fontsize=8.5, style='italic', color=GREY)
    save(fig, 'usecase')


# 3 ---------------------------------------------------------------- DFD level 0
def dfd0():
    fig, ax = canvas(11, 6.4)
    ax.add_patch(Circle((55, 32), 13, fc=LIGHT, ec=TEAL, lw=2))
    ax.text(55, 32, '0\nFairAudit\nPlatform', ha='center', va='center', fontsize=12, fontweight='bold')
    ents = {'Visitor': (10, 52), 'Customer': (10, 12), 'Analyst': (100, 52), 'Super Admin': (100, 12), 'Payment gateway': (55, 60)}
    for n, (x, y) in ents.items():
        box(ax, x - 9, y - 4, 18, 8, n, fc='#fff7e6', ec=AMBER, bold=True, round_=False)
    arrow(ax, (19, 52), (43, 38), 'contact request')
    arrow(ax, (19, 14), (44, 27), 'CSV, requests, payments')
    arrow(ax, (43, 25), (19, 11), 'reports, invoices,\nnotifications', rad=0.0)
    arrow(ax, (91, 52), (66, 38), 'audit config, notes,\npublish')
    arrow(ax, (66, 38), (91, 49), 'work queue, metrics')
    arrow(ax, (91, 14), (66, 27), 'users, plans,\nsubscriptions')
    arrow(ax, (66, 26), (91, 11), 'overview, logs')
    arrow(ax, (50, 56), (50, 45), 'checkout / cancel')
    arrow(ax, (60, 45), (60, 56), 'signed webhook')
    save(fig, 'dfd0')


# 4 ---------------------------------------------------------------- DFD level 1
def dfd1():
    fig, ax = canvas(11.5, 9.2)
    procs = {
        '1.0\nAuthentication\n& Accounts': (20, 78), '2.0\nDataset\nManagement': (20, 50), '3.0\nFairness\nAudit': (55, 50),
        '4.0\nReport\nPublication': (90, 50), '5.0\nSubscription\n& Billing': (55, 80), '6.0\nNotification\n& Audit Log': (90, 80)}
    for t, (x, y) in procs.items():
        ax.add_patch(Circle((x, y), 11, fc=LIGHT, ec=TEAL, lw=1.8))
        ax.text(x, y, t, ha='center', va='center', fontsize=10, fontweight='bold')
    stores = {'D1  Users, tokens': (20, 20), 'D2  Datasets & files': (50, 20), 'D3  Audits & metrics': (80, 20), 'D4  Plans, subscriptions, payments, invoices': (55, 94), 'D5  Notifications, audit log': (100, 94)}
    for t, (x, y) in stores.items():
        ax.add_patch(Rectangle((x - 14, y - 3.5), 28, 7, fc='#f3f0ff', ec='#6741d9', lw=1.4))
        ax.text(x, y, t, ha='center', va='center', fontsize=8.5)
    arrow(ax, (20, 67), (20, 24)); arrow(ax, (20, 39), (36, 22), None); arrow(ax, (31, 50), (44, 50), 'dataset ref')
    arrow(ax, (66, 50), (79, 50), 'draft audit'); arrow(ax, (72, 40), (80, 24), 'save metrics'); arrow(ax, (50, 24), (50, 40), None, both=True)
    arrow(ax, (90, 39), (84, 24), 'read'); arrow(ax, (55, 69), (55, 61), 'quota check', both=True)
    arrow(ax, (55, 91), (55, 91), None); arrow(ax, (50, 91), (50, 91.5), None)
    arrow(ax, (66, 80), (79, 80), 'events'); arrow(ax, (101, 80), (101, 90.5), None)
    arrow(ax, (85, 72), (85, 58), 'published'); arrow(ax, (31, 80), (44, 80), 'user / customer')
    save(fig, 'dfd1')


# 5 ---------------------------------------------------------------- ER diagram
def er():
    fig, ax = canvas(12.6, 9.4)
    ents = {
        'Customer': (6, 80, ['Id PK', 'Name', 'IsActive', 'AnalystId FK']),
        'User': (6, 56, ['Id PK', 'Email', 'Role', 'CustomerId FK', 'MfaEnabled']),
        'UserToken': (6, 28, ['Id PK', 'UserId FK', 'Purpose', 'TokenHash']),
        'Notification': (6, 6, ['Id PK', 'UserId FK', 'Type', 'DedupeKey']),
        'Plan': (40, 80, ['Id PK', 'Name', 'MonthlyPrice', 'YearlyPrice', 'MaxSubmissions']),
        'Subscription': (40, 52, ['Id PK', 'CustomerId FK', 'PlanId FK', 'Status', 'ExpiryUtc', 'AutoRenew']),
        'CheckoutSession': (40, 26, ['Id PK', 'CustomerId', 'PlanId FK', 'AmountMinor']),
        'Payment': (40, 4, ['Id PK', 'CustomerId', 'GatewayPaymentId', 'Status']),
        'Invoice': (72, 4, ['Id PK', 'Number', 'PaymentId FK', 'Total']),
        'Dataset': (72, 80, ['Id PK', 'CustomerId FK', 'StoredName', 'RowCount']),
        'Audit': (72, 54, ['Id PK', 'DatasetId FK', 'Status', 'Risk', 'PolicyVersion']),
        'AuditMetric': (100, 80, ['Id PK', 'AuditId FK', 'Key', 'Value', 'Status']),
        'GroupStat': (100, 58, ['Id PK', 'AuditId FK', 'Group', 'SelectionRate']),
        'Recommendation': (100, 36, ['Id PK', 'AuditId FK', 'Priority', 'Title']),
        'AuditLog': (100, 14, ['Id PK', 'UserId', 'Action', 'Entity']),
    }
    pos = {}
    for n, (x, y, attrs) in ents.items():
        w, h = 24, 5.6 + 3.6 * len(attrs)
        ax.add_patch(Rectangle((x, y), w, h, fc='white', ec=NAVY, lw=1.5))
        ax.add_patch(Rectangle((x, y + h - 5.6), w, 5.6, fc=TEAL, ec=NAVY, lw=1.5))
        ax.text(x + w / 2, y + h - 2.8, n, ha='center', va='center', fontsize=10.5, fontweight='bold', color='white')
        for i, a in enumerate(attrs):
            ax.text(x + 1.5, y + h - 5.6 - 2.2 - 3.6 * i, a, fontsize=8.6, va='center', fontweight='bold' if 'PK' in a else 'normal')
        pos[n] = (x, y, w, h)

    def rel(a, b, la='1', lb='N', sa='r', sb='l'):
        xa, ya, wa, ha = pos[a]; xb, yb, wb, hb = pos[b]
        pa = {'r': (xa + wa, ya + ha / 2), 'l': (xa, ya + ha / 2), 't': (xa + wa / 2, ya + ha), 'b': (xa + wa / 2, ya)}[sa]
        pb = {'r': (xb + wb, yb + hb / 2), 'l': (xb, yb + hb / 2), 't': (xb + wb / 2, yb + hb), 'b': (xb + wb / 2, yb)}[sb]
        ax.plot([pa[0], pb[0]], [pa[1], pb[1]], color=GREY, lw=1.2)
        ax.text(pa[0] + (1.2 if sa == 'r' else -1.2 if sa == 'l' else 1.5), pa[1] + (1.6 if sa in 'rl' else 1.2 if sa == 't' else -3), la, fontsize=9, color=RED, ha='center')
        ax.text(pb[0] + (1.2 if sb == 'r' else -1.2 if sb == 'l' else 1.5), pb[1] + (1.6 if sb in 'rl' else 1.2 if sb == 't' else -3), lb, fontsize=9, color=RED, ha='center')

    rel('Customer', 'User', sa='b', sb='t'); rel('User', 'UserToken', sa='b', sb='t'); rel('UserToken', 'Notification', '', '', 'b', 't')
    rel('Customer', 'Subscription', sa='r', sb='l'); rel('Plan', 'Subscription', sa='b', sb='t'); rel('Subscription', 'CheckoutSession', sa='b', sb='t')
    rel('CheckoutSession', 'Payment', sa='b', sb='t'); rel('Payment', 'Invoice', '1', '1', 'r', 'l')
    rel('Customer', 'Dataset', sa='r', sb='l'); rel('Dataset', 'Audit', sa='b', sb='t')
    rel('Audit', 'AuditMetric', sa='r', sb='l'); rel('Audit', 'GroupStat', sa='r', sb='l'); rel('Audit', 'Recommendation', sa='r', sb='l')
    ax.text(100, 4, 'AuditLog and Notification are written by many\nactions and reference users by Id.', fontsize=8.5, style='italic', color=GREY)
    save(fig, 'er')


# 6 ---------------------------------------------------------------- audit workflow
def workflow():
    fig, ax = canvas(11, 6.6)
    steps = [(8, 40, 'Customer uploads\nCSV'), (30, 40, 'API validates file,\nquota, PII scan'), (52, 40, 'Analyst selects\ncolumns, runs audit'),
             (74, 40, 'Engine computes\nmetrics (Fairlearn)'), (96, 40, 'API classifies,\nrisk, recommendations')]
    for x, y, t in steps: box(ax, x - 9.5, y, 19, 11, t, fs=9.5)
    for i in range(4): arrow(ax, (steps[i][0] + 9.8, 45.5), (steps[i + 1][0] - 9.8, 45.5))
    box(ax, 62, 10, 22, 11, 'Draft report\n(analyst only)', fc='#fff7e6', ec=AMBER, fs=10, bold=True)
    box(ax, 90, 10, 20, 11, 'Published\n(customer sees it)', fc='#e9f7ef', ec=GREEN, fs=10, bold=True)
    box(ax, 30, 10, 22, 11, 'Failed\n(reason hidden\nfrom customer)', fc='#fff0f0', ec=RED, fs=9.5, bold=True)
    arrow(ax, (96, 40), (73, 21.8), 'success'); arrow(ax, (73, 21), (80, 21), None)
    arrow(ax, (84, 15.5), (89.5, 15.5), 'analyst publishes')
    arrow(ax, (74, 40), (45, 21.8), 'engine error');
    ax.text(54, 3, 'Customer, analyst and admin are notified at each step (in-app, and e-mail when verified).', fontsize=9, style='italic', ha='center', color=GREY)
    save(fig, 'workflow')


# 7 ---------------------------------------------------------------- subscription state diagram
def substates():
    fig, ax = canvas(11, 6.2)
    st = {'Pending': (12, 42), 'Trial': (35, 55), 'Active': (35, 28), 'Expiring': (62, 28), 'Expired': (88, 28), 'Suspended': (62, 8), 'Cancelled': (88, 8)}
    col = {'Pending': AMBER, 'Trial': GREEN, 'Active': GREEN, 'Expiring': AMBER, 'Expired': RED, 'Suspended': RED, 'Cancelled': RED}
    for n, (x, y) in st.items(): box(ax, x - 8.5, y - 4, 17, 8, n, ec=col[n], fs=11, bold=True)
    arrow(ax, (20, 44), (26.6, 52), 'admin assigns'); arrow(ax, (20, 40), (26.6, 31), 'activate')
    arrow(ax, (43.7, 28), (53.3, 28), '14 days left\n(computed)'); arrow(ax, (70.7, 28), (79.3, 28), 'expiry date passes')
    arrow(ax, (35, 24), (55, 12), 'suspend / payment fails', rad=0.1); arrow(ax, (62, 12), (62, 24), None)
    ax.text(70, 17, 'activate', fontsize=9, color=GREY)
    arrow(ax, (70.7, 8), (79.3, 8), 'cancel'); arrow(ax, (88, 24), (88, 12), None)
    arrow(ax, (88, 32), (43, 33), 'renew / paid renewal', rad=0.35)
    ax.text(55, 2, 'Expiring is computed from the expiry date; the other states are stored.', fontsize=9, style='italic', ha='center', color=GREY)
    save(fig, 'substates')


# 8 ---------------------------------------------------------------- payment sequence
def paymentflow():
    fig, ax = canvas(11, 8.2)
    cols = {'Customer\n(browser)': 8, 'FairAudit API': 36, 'Razorpay': 66, 'Database': 94}
    for n, x in cols.items():
        box(ax, x - 9, 74, 18, 7, n, fs=10, bold=True)
        ax.plot([x, x], [74, 4], color=GREY, lw=1, ls='--')
    msgs = [
        ('Customer\n(browser)', 'FairAudit API', 'POST /checkout (plan, interval)', 68),
        ('FairAudit API', 'Database', 'create CheckoutSession (amount from server)', 62),
        ('FairAudit API', 'Razorpay', 'create plan + recurring subscription', 56),
        ('FairAudit API', 'Customer\n(browser)', 'hosted payment page URL', 50),
        ('Customer\n(browser)', 'Razorpay', 'pays on the hosted page', 44),
        ('Razorpay', 'FairAudit API', 'signed webhook: subscription.charged', 38),
        ('FairAudit API', 'FairAudit API', 'verify HMAC, ignore duplicates, check amount', 32),
        ('FairAudit API', 'Database', 'activate subscription, payment, invoice', 26),
        ('FairAudit API', 'Customer\n(browser)', 'notification: payment received + invoice', 18),
        ('Razorpay', 'FairAudit API', 'next cycle: charged again / failed', 11),
    ]
    for a, b, t, y in msgs:
        xa, xb = cols[a], cols[b]
        if a == b:
            ax.text(xa + 2, y, t, fontsize=9.5, color=NAVY, va='center', bbox=dict(fc=LIGHT, ec=TEAL, pad=2))
        else:
            arrow(ax, (xa, y), (xb, y), None)
            ax.text((xa + xb) / 2, y + 1.2, t, fontsize=9.5, ha='center', color=NAVY)
    ax.text(50, 4.2, 'Failed charge: subscription suspended immediately (no grace); the administrator can reactivate it.', fontsize=9, ha='center', style='italic', color=RED)
    save(fig, 'paymentflow')


# 9 ---------------------------------------------------------------- gantt
def gantt():
    fig, ax = plt.subplots(figsize=(11, 5.6))
    tasks = [('Topic selection, literature study', 0, 2, GREY), ('Requirement determination', 1, 3, TEAL), ('Prototype (HTML / React)', 3, 3.8, AMBER),
             ('System design (DB, UML, UI)', 3.2, 5.2, TEAL), ('Fairness engine (Python)', 4, 6, '#3b5bdb'), ('API and database (.NET)', 5.5, 8.5, '#6741d9'),
             ('Web application (React)', 6.5, 9.5, NAVY), ('Security: MFA, e-mail, PII, retention', 7.5, 10, RED), ('Payments and invoices', 10, 11, GREEN),
             ('Testing and fixes', 8.5, 12, AMBER), ('Report and presentation', 10, 14, GREY)]
    for i, (n, s, e, c) in enumerate(tasks[::-1]):
        ax.barh(i, e - s, left=s, color=c, edgecolor='black', height=0.6)
    ax.set_yticks(range(len(tasks))); ax.set_yticklabels([t[0] for t in tasks[::-1]], fontsize=10)
    ax.set_xticks([i + 0.5 for i in range(14)]); ax.set_xticklabels([f'W{i + 1}' for i in range(14)], fontsize=9)
    ax.set_xlim(0, 14); ax.grid(axis='x', ls=':', alpha=.6)
    ax.set_xlabel('Project weeks (about 14 weeks, August to November 2026)', fontsize=10)
    save(fig, 'gantt')


# 10 --------------------------------------------------------------- login + mfa flow
def loginflow():
    fig, ax = canvas(11, 6.8)
    box(ax, 4, 56, 18, 9, 'Enter e-mail\nand password', fs=10)
    box(ax, 30, 56, 18, 9, 'Rate limit and\npassword check', fs=10)
    box(ax, 56, 56, 18, 9, 'MFA enabled?', fc='#fff7e6', ec=AMBER, fs=10, bold=True)
    box(ax, 82, 56, 20, 9, 'Enter 6-digit code\nor recovery code', fs=10)
    box(ax, 56, 30, 18, 9, 'Issue JWT\n(60 min, version)', fc='#e9f7ef', ec=GREEN, fs=10, bold=True)
    box(ax, 30, 30, 18, 9, 'Generic error\n"invalid credentials"', fc='#fff0f0', ec=RED, fs=10)
    box(ax, 82, 30, 20, 9, 'Replay / lock-out\nchecks (5 failures)', fs=10)
    box(ax, 56, 6, 22, 9, 'Every request re-checks\nuser, role, token version', fc=LIGHT, ec=TEAL, fs=10)
    arrow(ax, (22.6, 60.5), (29.4, 60.5)); arrow(ax, (48.6, 60.5), (55.4, 60.5), 'valid'); arrow(ax, (74.6, 60.5), (81.4, 60.5), 'yes')
    arrow(ax, (39, 55.4), (39, 39.8), 'invalid'); arrow(ax, (65, 55.4), (65, 39.8), 'no'); arrow(ax, (92, 55.4), (92, 39.8)); arrow(ax, (81.4, 34.5), (74.6, 34.5), 'valid')
    arrow(ax, (65, 29.4), (65, 15.8))
    save(fig, 'loginflow')


# 11 --------------------------------------------------------------- component / deployment
def modules():
    fig, ax = canvas(11, 6.8)
    groups = [
        ('Web (React)', 4, ['Public site & demo', 'Sign-in, invitation, reset', 'Customer portal', 'Analyst workspace', 'Super Admin console', 'Billing screens'], '#fff7e6', AMBER),
        ('API (.NET)', 38, ['Auth, MFA, sessions', 'Users, customers, plans', 'Datasets, PII, retention', 'Audits, policy, reports', 'Subscriptions, quota', 'Billing, webhooks, invoices'], LIGHT, TEAL),
        ('Engine (Python)', 72, ['Path-restricted CSV read', 'Binary outcome mapping', 'Fairlearn MetricFrame', 'Four metrics + group stats', 'Small-sample flags', 'No database, no rules'], '#eef3ff', '#3b5bdb')]
    for t, x, items, fc, ec in groups:
        ax.add_patch(Rectangle((x, 6), 30, 56, fc='white', ec=ec, lw=2))
        ax.text(x + 15, 58, t, ha='center', fontsize=12, fontweight='bold', color=ec)
        for i, it in enumerate(items): box(ax, x + 3, 48 - 8 * i, 24, 6, it, fc=fc, ec=ec, fs=9.5)
    arrow(ax, (34.2, 34), (37.8, 34), None, both=True); arrow(ax, (68.2, 34), (71.8, 34), None, both=True)
    save(fig, 'modules')


for f in (architecture, usecase, dfd0, dfd1, er, workflow, substates, paymentflow, gantt, loginflow, modules):
    f()
print(sorted(os.listdir(OUT)))
