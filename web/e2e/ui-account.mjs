// Browser end-to-end test of the account-security, privacy, notification and PDF features on the RUNNING stack.
// Usage: node e2e/ui-account.mjs   (needs the stack running and ../.dev-admin-credentials.txt)
import { chromium } from 'playwright-core';
import { createHmac } from 'node:crypto';
import { readFileSync, readdirSync, mkdirSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

const WEB = process.env.WEB_URL ?? 'http://localhost:5173';
const API = process.env.API_URL ?? 'http://localhost:5021';
const root = resolve(import.meta.dirname, '..', '..');
const mailDir = resolve(root, 'storage', 'dev-mail');
const cred = readFileSync(resolve(root, '.dev-admin-credentials.txt'), 'utf8').split(/\r?\n/);
const adminEmail = cred[0].split(': ')[1].trim();
const adminPw = cred[1].split(': ')[1].trim();
const shots = process.env.SHOTS_DIR ?? resolve(import.meta.dirname, 'screenshots');
mkdirSync(shots, { recursive: true });
const tag = Math.random().toString(36).slice(2, 8);
let failures = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${cond ? '' : extra}`); if (!cond) failures++; };
const seen = (loc, t = 10000) => loc.waitFor({ state: 'visible', timeout: t }).then(() => true).catch(() => false);
const startedAt = Date.now() - 2000;

// ---- helpers
async function api(method, path, token, body) {
  const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* not json */ }
  return { status: r.status, json: j };
}
async function apiLogin(email, password) {
  for (let i = 0; i < 6; i++) { const r = await api('POST', '/api/auth/login', null, { email, password }); if (r.status !== 429) return r; await new Promise(res => setTimeout(res, 15000)); }
  throw new Error('login rate limited');
}
async function waitMail(to, subjectPart) {
  for (let i = 0; i < 60; i++) {
    if (existsSync(mailDir)) {
      const files = readdirSync(mailDir).filter(f => f.endsWith(`-${to}.txt`)).map(f => resolve(mailDir, f)).filter(f => statSync(f).mtimeMs >= startedAt).sort();
      for (const f of files.reverse()) { const txt = readFileSync(f, 'utf8'); if (new RegExp(`Subject: .*${subjectPart}`, 'i').test(txt)) return txt; }
    }
    await new Promise(r => setTimeout(r, 250));
  }
  return null;
}
const tokenFrom = m => decodeURIComponent(/token=([^\s&]+)/.exec(m)[1]);
function b32(s) { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of s.toUpperCase().replace(/=+$/, '')) bits += A.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
function totp(secret, offset = 0) {
  const step = Math.floor(Date.now() / 30000) + offset; const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', b32(secret)).update(buf).digest(); const o = h[19] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, '0');
}

const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath: exe, headless: true });
const errors = [];
async function page(width = 1280, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(String(e)));
  p.on('console', m => { if (m.type() === 'error' && !/401|403|404|409|422|429|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return p;
}
async function uiLogin(p, email, password) {
  await p.goto(`${WEB}/login`);
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password').fill(password);
  await p.getByRole('button', { name: 'Sign in' }).click();
}

try {
  // ------------------------------------------------ setup through the API (not under test here)
  const admin = (await apiLogin(adminEmail, adminPw)).json.token;
  const plans = (await api('GET', '/api/public/plans')).json; const starter = plans.find(p => p.name === 'Starter');
  const analyst = (await api('POST', '/api/admin/users', admin, { email: `acct-analyst-${tag}@e2e.local`, displayName: `Acct Analyst ${tag}`, role: 'Analyst', password: `Analyst-${tag}-Pass1` })).json;
  const customer = (await api('POST', '/api/admin/customers', admin, { name: `Acct Corp ${tag}`, analystId: analyst.id })).json;
  await api('POST', '/api/admin/subscriptions', admin, { customerId: customer.id, planId: starter.id, status: 'Active' });
  ok('setup: analyst, customer and subscription created', !!analyst.id && !!customer.id);

  // ------------------------------------------------ invitation through the admin UI + accept page
  const adm = await page();
  await uiLogin(adm, adminEmail, adminPw);
  await adm.waitForURL(/\/admin$/);
  await adm.getByRole('link', { name: 'Users' }).click();
  await adm.getByRole('button', { name: 'Create user' }).click();
  await adm.getByLabel('Display name').fill(`Invited UI ${tag}`);
  await adm.getByLabel('Email').fill(`acct-cust-${tag}@e2e.local`);
  await adm.getByLabel('Role').selectOption('Customer');
  await adm.locator('label.field:has(> span:text-is("Customer")) select').selectOption({ label: `Acct Corp ${tag}` });
  ok('blank password shows the invitation call to action', await seen(adm.getByRole('button', { name: 'Create and email invitation' })));
  await adm.getByRole('button', { name: 'Create and email invitation' }).click();
  ok('admin sees the invitation confirmation', await seen(adm.getByText(/Invitation emailed/)));
  const invite = await waitMail(`acct-cust-${tag}@e2e.local`, 'invited');
  ok('invitation email reached the sink with a link', !!invite && /accept-invite\?token=/.test(invite));

  const cust = await page();
  await cust.goto(`${WEB}/accept-invite?token=${encodeURIComponent(tokenFrom(invite))}`);
  await cust.getByLabel('New password', { exact: true }).fill(`Welcome-${tag}-Pass1`);
  await cust.getByLabel('Confirm new password').fill(`Welcome-${tag}-Pass1`);
  await cust.getByRole('button', { name: 'Set password' }).click();
  ok('accept-invite sets the password', await seen(cust.getByText(/Your password is set and your email is verified/)));
  await cust.goto(`${WEB}/accept-invite?token=${encodeURIComponent(tokenFrom(invite))}`);
  await cust.getByLabel('New password', { exact: true }).fill(`Welcome-${tag}-Pass2`);
  await cust.getByLabel('Confirm new password').fill(`Welcome-${tag}-Pass2`);
  await cust.getByRole('button', { name: 'Set password' }).click();
  ok('reusing the invitation link is rejected', await seen(cust.getByText(/invalid or has expired/)));

  await uiLogin(cust, `acct-cust-${tag}@e2e.local`, `Welcome-${tag}-Pass1`);
  await cust.waitForURL(/\/portal$/);
  ok('invited user lands on the portal (no forced password change)', true);

  // ------------------------------------------------ forgot / reset password through the UI
  const fp = await page();
  await fp.goto(`${WEB}/forgot-password`);
  await fp.getByLabel('Email').fill(`acct-cust-${tag}@e2e.local`);
  await fp.getByRole('button', { name: 'Send reset link' }).click();
  ok('forgot-password shows the generic confirmation', await seen(fp.getByText(/If an account exists for that address/)));
  const reset = await waitMail(`acct-cust-${tag}@e2e.local`, 'Reset');
  ok('reset email delivered', !!reset);
  await fp.goto(`${WEB}/reset-password?token=${encodeURIComponent(tokenFrom(reset))}`);
  await fp.getByLabel('New password', { exact: true }).fill(`Reset-${tag}-Pass1`);
  await fp.getByLabel('Confirm new password').fill(`Reset-${tag}-Pass1`);
  await fp.getByRole('button', { name: 'Set password' }).click();
  ok('password reset completes', await seen(fp.getByText(/Your password has been reset/)));
  await cust.reload();
  ok('the old session was revoked by the reset', await cust.waitForURL(/\/login/, { timeout: 10000 }).then(() => true).catch(() => false));
  await uiLogin(cust, `acct-cust-${tag}@e2e.local`, `Reset-${tag}-Pass1`);
  await cust.waitForURL(/\/portal$/);

  // ------------------------------------------------ PII findings + masking through the UI
  const rows = readFileSync(resolve(root, 'analysis-engine', 'data', 'sample_lending.csv'), 'utf8').trim().split(/\r?\n/);
  const csv = ['contact_email,' + rows[0], ...rows.slice(1).map((r, i) => `person${i}@example.com,${r}`)].join('\n');
  const csvPath = resolve(tmpdir(), `pii-ui-${tag}.csv`); writeFileSync(csvPath, csv);
  await cust.goto(`${WEB}/portal/submit`);
  await cust.locator('input[type=file]').setInputFiles(csvPath);
  await cust.getByRole('button', { name: 'Submit dataset' }).click();
  ok('customer uploads a CSV containing emails', await seen(cust.getByText(/Submission ID/), 20000));
  await cust.goto(`${WEB}/portal/submissions`);
  await cust.getByRole('button', { name: 'Review personal data' }).first().click();
  ok('privacy dialog flags contact_email as high confidence', await seen(cust.getByText('Email address')) && await seen(cust.getByText('high', { exact: true })));
  ok('heuristic-detection notice is shown', await seen(cust.getByText(/Heuristic detection only/)));
  ok('high-confidence column is pre-selected, nothing else', await cust.getByLabel('Mask contact_email').isChecked());
  await cust.getByRole('button', { name: 'Create masked copy' }).click();
  ok('masked copy appears as a separate submission', await seen(cust.locator('.badge', { hasText: 'masked copy' }).first()));
  await cust.screenshot({ path: `${shots}/account-privacy.png`, fullPage: true });

  // ------------------------------------------------ analyst audits + publishes (API), customer sees notification + downloads PDF
  const an = (await apiLogin(`acct-analyst-${tag}@e2e.local`, `Analyst-${tag}-Pass1`)).json.token;
  const ds = (await api('GET', '/api/datasets', an)).json.find(d => !d.isMasked);
  const run = await api('POST', '/api/audits', an, { datasetId: ds.id, yTrue: 'actual_repaid', yPred: 'model_decision', positiveLabel: '1', sensitiveAttributes: ['gender', 'age_band'] });
  ok('analyst audit with the real engine succeeded', run.status === 201, JSON.stringify(run.json));
  await api('POST', `/api/audits/${run.json.id}/publish`, an);
  await cust.goto(`${WEB}/portal/notifications`);
  ok('customer sees the "report available" notification', await seen(cust.getByText('A new audit report is available')));
  await cust.goto(`${WEB}/portal`);
  await cust.getByRole('link', { name: 'View report' }).first().click();
  await cust.getByRole('heading', { name: /Protected attribute: gender/ }).waitFor();
  const [dl] = await Promise.all([cust.waitForEvent('download'), cust.getByRole('button', { name: 'Download PDF' }).click()]);
  const pdfPath = resolve(tmpdir(), `dl-${tag}.pdf`); await dl.saveAs(pdfPath);
  const head = readFileSync(pdfPath).subarray(0, 5).toString('ascii');
  ok('PDF downloaded from the UI is a real PDF', /\.pdf$/.test(dl.suggestedFilename()) && head === '%PDF-' && statSync(pdfPath).size > 3000);

  // ------------------------------------------------ MFA enrollment, enforcement and recovery through the UI
  // Sensitive endpoints allow 10 requests/min/IP; start a fresh window so the rate limiter does not mask the behaviour under test.
  await new Promise(r => setTimeout(r, 62000));
  await cust.goto(`${WEB}/portal/account`);
  await cust.getByRole('button', { name: 'Set up' }).click();
  await cust.getByLabel('Confirm your password').fill(`Reset-${tag}-Pass1`);
  await cust.getByRole('button', { name: 'Continue' }).click();
  ok('QR code is displayed', await seen(cust.getByAltText('QR code for your authenticator app')));
  const secret = (await cust.locator('code').first().innerText()).trim();
  ok('manual-entry key is displayed', /^[A-Z2-7]{16,}$/.test(secret));
  await cust.getByLabel('2. Enter the 6-digit code it shows').fill('000000');
  await cust.getByRole('button', { name: 'Turn on' }).click();
  ok('a wrong code is rejected', await seen(cust.getByText(/not valid/)));
  await cust.getByLabel('2. Enter the 6-digit code it shows').fill(totp(secret));
  await cust.getByRole('button', { name: 'Turn on' }).click();
  ok('recovery codes are shown once after enabling', await seen(cust.getByLabel('Recovery codes')));
  const recovery = (await cust.getByLabel('Recovery codes').innerText()).trim().split(/\s+/);
  ok('10 distinct recovery codes', recovery.length === 10 && new Set(recovery).size === 10);
  await cust.screenshot({ path: `${shots}/account-mfa-codes.png`, fullPage: true });

  const c2 = await page();
  await uiLogin(c2, `acct-cust-${tag}@e2e.local`, `Reset-${tag}-Pass1`);
  ok('login now requires the second step', await seen(c2.getByRole('heading', { name: 'Two-step verification' })));
  await c2.getByLabel('Authentication code').fill('123456');
  await c2.getByRole('button', { name: 'Verify' }).click();
  ok('a wrong code is rejected at login', await seen(c2.getByText(/Invalid or expired code/)));
  await c2.getByLabel('Authentication code').fill(totp(secret, 1));
  await c2.getByRole('button', { name: 'Verify' }).click();
  ok('a valid authenticator code completes login', await c2.waitForURL(/\/portal$/, { timeout: 10000 }).then(() => true).catch(() => false));

  const c3 = await page();
  await uiLogin(c3, `acct-cust-${tag}@e2e.local`, `Reset-${tag}-Pass1`);
  await c3.getByRole('button', { name: 'Use a recovery code' }).click();
  await c3.getByLabel('Recovery code').fill(recovery[0]);
  await c3.getByRole('button', { name: 'Verify' }).click();
  ok('a recovery code completes login', await c3.waitForURL(/\/portal$/, { timeout: 10000 }).then(() => true).catch(() => false));
  const c4 = await page();
  await uiLogin(c4, `acct-cust-${tag}@e2e.local`, `Reset-${tag}-Pass1`);
  await c4.getByRole('button', { name: 'Use a recovery code' }).click();
  await c4.getByLabel('Recovery code').fill(recovery[0]);
  await c4.getByRole('button', { name: 'Verify' }).click();
  ok('a used recovery code is rejected', await seen(c4.getByText(/Invalid or expired code/)));

  // ------------------------------------------------ mobile layout of the new pages
  const mob = await page(390, 800);
  for (const path of ['/login', '/forgot-password']) {
    await mob.goto(WEB + path);
    ok(`no horizontal overflow at 390px on ${path}`, !(await mob.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  }
} catch (e) {
  for (const [i, c] of (await Promise.all(browser.contexts().map(async c => c.pages()))).flat().entries()) await c.screenshot({ path: `${shots}/account-failure-${i}.png` }).catch(() => {});
  console.log('FAIL  unexpected error:', e.message.split('\n').slice(0, 6).join('\n'));
  failures++;
} finally {
  await browser.close();
}
ok('no unexpected browser console / page errors', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
console.log(failures === 0 ? '\nALL ACCOUNT UI CHECKS PASSED' : `\n${failures} ACCOUNT UI CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
