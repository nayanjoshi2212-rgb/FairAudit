// Browser end-to-end test of the real UI against the RUNNING stack (web :5173 -> API :5021 -> engine :8000 -> SQL Server).
// Usage: node e2e/ui.mjs   (needs ../.dev-admin-credentials.txt and Microsoft Edge or Chrome)
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const WEB = process.env.WEB_URL ?? 'http://localhost:5173';
const root = resolve(import.meta.dirname, '..', '..');
const cred = readFileSync(resolve(root, '.dev-admin-credentials.txt'), 'utf8').split(/\r?\n/);
const adminEmail = cred[0].split(': ')[1].trim();
const adminPw = cred[1].split(': ')[1].trim();
const csv = resolve(root, 'analysis-engine', 'data', 'sample_lending.csv');
const shots = process.env.SHOTS_DIR ?? resolve(import.meta.dirname, 'screenshots');
mkdirSync(shots, { recursive: true });
const tag = Math.random().toString(36).slice(2, 8);
const pw = `Ui-Pass-${tag}-77`;
let failures = 0;
const seen = (loc, t = 8000) => loc.waitFor({ state: 'visible', timeout: t }).then(() => true).catch(() => false);
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${cond ? '' : extra}`); if (!cond) failures++; };

const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath: exe, headless: true });
const errors = [];
async function page(width = 1280, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(String(e)));
  p.on('console', m => { if (m.type() === 'error' && !/401|403|404|422|429|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return p;
}
async function login(p, email, password) {
  await p.goto(`${WEB}/login`);
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password').fill(password);
  await p.getByRole('button', { name: 'Sign in' }).click();
}

try {
  // ---------------------------------------------------------------- public site
  const pub = await page();
  await pub.goto(WEB);
  ok('landing hero renders', await seen(pub.getByRole('heading', { name: /treat every group fairly/ })));
  ok('landing lists four metrics', await seen(pub.getByText('Equalized Odds Difference').first()));
  await pub.getByLabel('Group B approval rate').fill('70');
  ok('demo: equal rates -> Pass', (await pub.locator('#demo .badge.Pass').count()) >= 2);
  await pub.getByLabel('Group B approval rate').fill('30');
  ok('demo: large gap -> Fail', (await pub.locator('#demo .badge.Fail').count()) >= 1);
  ok('demo is labelled synthetic', await seen(pub.getByText('SYNTHETIC EXAMPLE DATA')));
  await pub.screenshot({ path: `${shots}/landing.png`, fullPage: true });

  await pub.goto(`${WEB}/pricing`);
  await pub.getByRole('heading', { name: 'Starter' }).waitFor();
  ok('pricing shows 3+ plans from the API', (await pub.locator('.plan').count()) >= 3);
  ok('pricing labels proposed pricing', (await pub.getByText('Proposed pricing — not final').count()) >= 3);
  await pub.getByLabel('Show yearly pricing').check();
  ok('yearly toggle shows /year', (await pub.getByText('/ year').count()) >= 3);
  await pub.screenshot({ path: `${shots}/pricing.png`, fullPage: true });

  await pub.goto(`${WEB}/contact?kind=Demo`);
  await pub.getByLabel('Name').fill(`UI Lead ${tag}`);
  await pub.getByLabel('Work email').fill(`lead-${tag}@example.com`);
  await pub.getByLabel('Message').fill(`Please schedule a demo ${tag}`);
  await pub.getByRole('button', { name: 'Send request' }).click();
  ok('contact form submits', await seen(pub.getByText('your request has been received'), 5000));

  // ---------------------------------------------------------------- guards
  await pub.goto(`${WEB}/admin`);
  await pub.waitForURL(/\/login/);
  ok('unauthenticated /admin redirects to login', true);

  // ---------------------------------------------------------------- admin
  const admin = await page();
  await login(admin, adminEmail, adminPw);
  await admin.waitForURL(/\/admin$/);
  await admin.getByRole('heading', { name: 'Platform overview' }).waitFor();
  ok('admin overview loads with live health', await seen(admin.getByText('database:')));
  await admin.screenshot({ path: `${shots}/admin-overview.png`, fullPage: true });

  await admin.getByRole('link', { name: 'Requests' }).click();
  ok('admin sees the website contact request', await seen(admin.getByText(`lead-${tag}@example.com`), 5000));

  await admin.getByRole('link', { name: 'Users' }).click();
  await admin.getByRole('button', { name: 'Create user' }).click();
  await admin.getByLabel('Display name').fill(`UI Analyst ${tag}`);
  await admin.getByLabel('Email').fill(`ui-analyst-${tag}@e2e.local`);
  await admin.getByLabel('Role').selectOption('Analyst');
  await admin.getByLabel('Temporary password').fill(pw);
  await admin.getByRole('button', { name: 'Create user', exact: true }).last().click();
  ok('admin created an analyst', await seen(admin.getByText(`ui-analyst-${tag}@e2e.local`), 5000));

  await admin.getByRole('link', { name: 'Customers' }).click();
  await admin.getByRole('button', { name: 'Create customer' }).click();
  await admin.getByLabel('Organization name').fill(`UI Corp ${tag}`);
  await admin.getByLabel('Assigned analyst').selectOption({ label: `UI Analyst ${tag}` });
  await admin.getByRole('button', { name: 'Create customer', exact: true }).last().click();
  ok('admin created a customer with an analyst', await seen(admin.getByText(`UI Corp ${tag}`), 5000));

  await admin.getByRole('link', { name: 'Users' }).click();
  await admin.getByRole('button', { name: 'Create user' }).click();
  await admin.getByLabel('Display name').fill(`UI Customer ${tag}`);
  await admin.getByLabel('Email').fill(`ui-customer-${tag}@e2e.local`);
  await admin.getByLabel('Role').selectOption('Customer');
  await admin.locator('label.field:has(> span:text-is("Customer")) select').selectOption({ label: `UI Corp ${tag}` });
  await admin.getByLabel('Temporary password').fill(pw);
  await admin.getByRole('button', { name: 'Create user', exact: true }).last().click();
  ok('admin created a customer user', await seen(admin.getByText(`ui-customer-${tag}@e2e.local`), 5000));

  await admin.getByRole('link', { name: 'Subscriptions' }).click();
  await admin.getByRole('button', { name: 'Assign plan' }).click();
  await admin.locator('label.field:has(> span:text-is("Customer")) select').selectOption({ label: `UI Corp ${tag}` });
  await admin.locator('label.field:has(> span:text-is("Plan")) select').selectOption({ label: 'Starter' });
  await admin.getByRole('button', { name: 'Assign', exact: true }).click();
  ok('admin assigned a plan', await seen(admin.getByRole('row', { name: new RegExp(`UI Corp ${tag}.*Starter`) }), 5000));
  await admin.screenshot({ path: `${shots}/admin-subscriptions.png`, fullPage: true });

  // ---------------------------------------------------------------- customer
  const cust = await page();
  await login(cust, `ui-customer-${tag}@e2e.local`, pw);
  await cust.waitForURL(/\/portal(\/account)?$/);
  ok('first sign-in with a temporary password lands on the Account page', /\/account$/.test(cust.url()));
  await cust.goto(`${WEB}/portal`);
  ok('customer lands on portal with empty state', await seen(cust.getByText('No published reports yet')));
  await cust.goto(`${WEB}/admin`);
  await cust.waitForURL(url => !/\/admin$/.test(url.pathname));
  ok('customer is kept out of /admin', !/\/admin/.test(cust.url()));
  await cust.goto(`${WEB}/portal/submit`);
  await cust.locator('input[type=file]').setInputFiles(csv);
  await cust.getByRole('button', { name: 'Submit dataset' }).click();
  ok('customer submits the CSV and gets a submission ID', await seen(cust.getByText(/Submission ID/), 15000));
  await cust.goto(`${WEB}/portal/subscription`);
  ok('customer sees quota 1 / 5', await seen(cust.getByText('1 / 5'), 5000));
  ok('customer sees the contact-administrator message (no payment)', await seen(cust.getByText(/Contact the administrator to upgrade or renew/)));
  await cust.getByLabel('Request type').selectOption('Upgrade');
  await cust.getByLabel('Message (optional)').fill('Need more quota');
  await cust.getByRole('button', { name: 'Send request' }).click();
  ok('customer sends an upgrade request', await seen(cust.getByRole('cell', { name: 'Upgrade' }).first(), 5000));
  await cust.screenshot({ path: `${shots}/customer-subscription.png`, fullPage: true });

  // ---------------------------------------------------------------- analyst
  const an = await page();
  await login(an, `ui-analyst-${tag}@e2e.local`, pw);
  await an.waitForURL(/\/analyst(\/account)?$/);
  await an.goto(`${WEB}/analyst`);
  await an.getByRole('button', { name: 'Run audit' }).first().click();
  await an.getByLabel('Decision column (model output)').selectOption('model_decision');
  await an.getByLabel('Real-outcome column (optional)').selectOption('actual_repaid');
  await an.getByRole('checkbox', { name: 'gender' }).check();
  await an.getByRole('checkbox', { name: 'age_band' }).check();
  await an.getByRole('button', { name: 'Run audit', exact: true }).last().click();
  await an.getByRole('heading', { name: /Protected attribute: gender/ }).waitFor({ timeout: 30000 });
  ok('analyst runs the audit and sees the report', await seen(an.getByText('Overall risk')));
  ok('risk is High for the biased sample', await seen(an.locator('.card .badge.High').first()));
  ok('metrics + group table + recommendations render', (await an.getByText('Demographic parity difference').count()) >= 2 && await seen(an.getByRole('heading', { name: 'Recommendations' })));
  await an.screenshot({ path: `${shots}/analyst-audit.png`, fullPage: true });
  await an.getByLabel('Internal analyst notes').fill('INTERNAL UI NOTE');
  await an.getByRole('button', { name: 'Save notes' }).click();
  await an.getByRole('button', { name: 'Publish report' }).click();
  await an.getByRole('button', { name: 'Confirm' }).click();
  ok('analyst publishes the report', await seen(an.locator('.badge.Published').first(), 5000));

  // ---------------------------------------------------------------- customer reads report
  await cust.goto(`${WEB}/portal`);
  await cust.getByRole('link', { name: 'View report' }).first().click();
  await cust.getByRole('heading', { name: /Protected attribute: gender/ }).waitFor();
  ok('customer sees the published report', await seen(cust.getByText('Overall risk')));
  ok('customer does not see analyst notes', (await cust.getByText('INTERNAL UI NOTE').count()) === 0 && (await cust.getByText('Internal analyst notes').count()) === 0);
  const [dl] = await Promise.all([cust.waitForEvent('download'), cust.getByRole('button', { name: 'Download CSV' }).click()]);
  ok('customer downloads the CSV report', /fairaudit-report-.*\.csv$/.test(dl.suggestedFilename()));
  await cust.screenshot({ path: `${shots}/customer-report.png`, fullPage: true });

  // ---------------------------------------------------------------- mobile
  const mob = await page(390, 800);
  await mob.goto(WEB);
  const overflow = await mob.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok('landing has no horizontal overflow at 390px', !overflow);
  await mob.goto(`${WEB}/pricing`);
  await mob.getByRole('heading', { name: 'Starter' }).waitFor();
  ok('pricing has no horizontal overflow at 390px', !(await mob.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await mob.screenshot({ path: `${shots}/mobile-pricing.png` });
} catch (e) {
  for (const [i, c] of (await Promise.all(browser.contexts().map(async c => c.pages()))).flat().entries()) await c.screenshot({ path: `${shots}/failure-${i}.png` }).catch(() => {});
  console.log('FAIL  unexpected error:', e.message.split('\n').slice(0, 6).join('\n'));
  failures++;
} finally {
  await browser.close();
}
ok('no unexpected browser console / page errors', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
console.log(failures === 0 ? '\nALL UI CHECKS PASSED' : `\n${failures} UI CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
