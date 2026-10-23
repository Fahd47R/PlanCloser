import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

const productionUrl = 'https://plancloser.vercel.app';

function assert(condition, label) {
  if (!condition) throw new Error(`check_failed:${label}`);
}

function parseEnv(raw) {
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

function localDateValue(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localDateTimeValue(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${localDateValue(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const localEnv = parseEnv(await readFile(new URL('../.env.local', import.meta.url), 'utf8'));
const supabaseUrl = localEnv.VITE_SUPABASE_URL;
const publishableKey = localEnv.VITE_SUPABASE_PUBLISHABLE_KEY || localEnv.VITE_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.PLANCLOSER_AUDIT_SERVICE_ROLE_KEY || localEnv.SUPABASE_SERVICE_ROLE_KEY;
assert(supabaseUrl && publishableKey && serviceRoleKey, 'required_environment');

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const email = `plancloser-browser-${randomUUID()}@example.com`;
const password = `Pc!${randomBytes(32).toString('hex')}9a`;
let auditUserId = '';
let browser;
const checks = [];
const consoleProblems = [];
const sensitiveResponseFindings = [];
const remember = (label) => checks.push(label);

function watchPage(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      consoleProblems.push(`${label}:${message.type()}:${message.text()}`);
    }
  });
  page.on('pageerror', (error) => consoleProblems.push(`${label}:pageerror:${error.message}`));
  page.on('response', async (response) => {
    if (!response.url().includes('.supabase.co/')) return;
    try {
      const contentType = response.headers()['content-type'] ?? '';
      if (!contentType.includes('json')) return;
      const body = await response.text();
      if (/private_budget_max_minor|edit_token_hash|submission_key_hash|notification_email/i.test(body)) {
        sensitiveResponseFindings.push(`${label}:${response.request().method()}:${response.status()}`);
      }
    } catch {
      // A consumed or opaque body is not evidence of a leak; endpoint-specific
      // privacy assertions are covered by the API audit.
    }
  });
}

try {
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert(!created.error && created.data.user, 'browser_user_created');
  auditUserId = created.data.user.id;

  const authClient = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signedIn = await authClient.auth.signInWithPassword({ email, password });
  assert(!signedIn.error && signedIn.data.session, 'browser_user_signed_in');
  const session = signedIn.data.session;
  const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

  browser = await chromium.launch({ headless: true });
  const hostContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await hostContext.addInitScript(
    ({ key, value }) => localStorage.setItem(key, value),
    { key: storageKey, value: JSON.stringify(session) },
  );
  const hostPage = await hostContext.newPage();
  watchPage(hostPage, 'host');

  await hostPage.goto(`${productionUrl}/app`, { waitUntil: 'networkidle' });
  await hostPage.getByRole('heading', { name: 'Your plans' }).waitFor();
  assert(await hostPage.getByText('No plans yet').isVisible(), 'empty_dashboard_state');
  remember('authenticated_dashboard_and_empty_state');

  await hostPage.goto(`${productionUrl}/create`, { waitUntil: 'networkidle' });
  await hostPage.getByRole('heading', { name: 'Create your plan' }).waitFor();
  const planTitle = `Browser audit ${randomUUID().slice(0, 8)}`;
  await hostPage.getByLabel('Activity name').fill(planTitle);
  await hostPage.getByLabel(/Description/).fill('Created through the production user interface');
  await hostPage.getByLabel(/Default location/).fill('Riyadh browser audit venue');
  await hostPage.getByLabel('Currency').selectOption('SAR');
  await hostPage.getByLabel('Guest response limit').fill('3');
  await hostPage.getByRole('button', { name: 'Continue' }).click();
  await hostPage.getByRole('heading', { name: 'When could you go?' }).waitFor();

  const optionDates = [5, 6, 7].map((offset) => new Date(Date.now() + offset * 86400000));
  await hostPage.getByLabel('Option 1 date').fill(localDateValue(optionDates[0]));
  await hostPage.getByLabel('Option 1 time').fill('18:00');
  await hostPage.getByLabel('Option 1 location').fill('Audit room one');
  await hostPage.getByLabel('Option 1 cost').fill('30');
  await hostPage.getByLabel('Option 2 date').fill(localDateValue(optionDates[1]));
  await hostPage.getByLabel('Option 2 time').fill('19:00');
  await hostPage.getByLabel('Option 2 location').fill('Audit room two');
  await hostPage.getByLabel('Option 2 cost').fill('50');
  await hostPage.getByRole('button', { name: 'Add third option' }).click();
  await hostPage.getByLabel('Option 3 date').fill(localDateValue(optionDates[2]));
  await hostPage.getByLabel('Option 3 time').fill('20:00');
  await hostPage.getByLabel('Option 3 location').fill('Audit room three');
  await hostPage.getByLabel('Option 3 cost').fill('10');
  await hostPage.getByRole('button', { name: 'Continue' }).click();
  await hostPage.getByRole('heading', { name: 'When should voting close?' }).waitFor();
  const deadline = new Date(Date.now() + 2 * 86400000);
  deadline.setSeconds(0, 0);
  await hostPage.getByLabel('Voting deadline').fill(localDateTimeValue(deadline));
  await hostPage.getByRole('button', { name: 'Review plan' }).click();
  await hostPage.getByRole('heading', { name: 'Review and publish' }).waitFor();
  await hostPage.getByRole('button', { name: /Create plan & get link/ }).click();
  await hostPage.waitForURL(/\/p\/[a-f0-9]{48}$/);
  const publicToken = new URL(hostPage.url()).pathname.slice(3);
  assert(/^[a-f0-9]{48}$/.test(publicToken), 'published_token_shape');
  await hostPage.getByRole('heading', { name: planTitle }).waitFor();
  remember('create_three_option_plan_and_publish');

  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guestPage = await guestContext.newPage();
  watchPage(guestPage, 'guest');
  await guestPage.goto(`${productionUrl}/p/${publicToken}`, { waitUntil: 'networkidle' });
  await guestPage.getByRole('heading', { name: planTitle }).waitFor();
  assert(!(await guestPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), 'guest_mobile_no_overflow');
  await guestPage.getByLabel('Your name').fill('Browser guest');
  await guestPage.locator('.vote-option').nth(0).click();
  await guestPage.locator('.vote-option').nth(2).click();
  await guestPage.getByLabel('Or enter an exact amount (SAR)').fill('40');
  await guestPage.getByRole('button', { name: 'Submit response' }).click();
  await guestPage.getByRole('heading', { name: 'You’re all set.' }).waitFor();
  remember('public_guest_vote_mobile');

  await guestPage.reload({ waitUntil: 'networkidle' });
  await guestPage.getByText('You already responded on this device.').waitFor();
  await guestPage.getByLabel('Your name').fill('Browser guest edited');
  await guestPage.locator('.vote-option').nth(1).click();
  await guestPage.getByLabel('Or enter an exact amount (SAR)').fill('45');
  const guestStorageKeys = await guestPage.evaluate(() => Object.keys(sessionStorage));
  assert(guestStorageKeys.length === 2
    && guestStorageKeys.every((key) => key.startsWith('plancloser:edit:') || key.startsWith('plancloser:submission:')),
  'guest_storage_contains_tokens_only');
  await guestPage.getByRole('button', { name: 'Replace saved response' }).click();
  await guestPage.getByRole('heading', { name: 'You’re all set.' }).waitFor();
  remember('response_edit_after_refresh_and_private_storage');

  await hostPage.goto(`${productionUrl}/app`, { waitUntil: 'networkidle' });
  const planCard = hostPage.getByRole('link', { name: new RegExp(planTitle) });
  await planCard.waitFor();
  assert((await planCard.innerText()).includes('1 responses'), 'dashboard_response_count');
  await planCard.click();
  await hostPage.getByRole('heading', { name: planTitle }).waitFor();
  await hostPage.getByText('Browser guest edited').waitFor();
  await hostPage.getByText(/budget fit stays private while voting is open/i).first().waitFor();
  const beforeExtension = await hostPage.locator('.page-head').innerText();
  await hostPage.getByRole('button', { name: 'Extend deadline 24h' }).click();
  await hostPage.waitForTimeout(750);
  const afterExtension = await hostPage.locator('.page-head').innerText();
  assert(beforeExtension !== afterExtension, 'deadline_extended_in_ui');
  await hostPage.reload({ waitUntil: 'networkidle' });
  await hostPage.getByRole('heading', { name: planTitle }).waitFor();
  remember('dashboard_host_summary_extend_and_session_refresh');

  await hostPage.getByRole('button', { name: 'Close voting now' }).click();
  await hostPage.getByText('CONFIRMED', { exact: true }).waitFor();
  await hostPage.getByRole('button', { name: /Open confirmed plan/ }).click();
  await hostPage.getByRole('heading', { name: /Decision made/ }).waitFor();
  await hostPage.getByText(planTitle, { exact: true }).waitFor();
  const downloadPromise = hostPage.waitForEvent('download');
  await hostPage.getByRole('button', { name: 'Add to calendar' }).click();
  const download = await downloadPromise;
  assert(download.suggestedFilename() === 'plancloser-confirmed.ics', 'calendar_download_filename');
  await hostPage.getByRole('button', { name: 'Copy details' }).click();
  await hostPage.getByRole('status').filter({ hasText: /Copied|Copy failed/ }).waitFor();
  remember('manual_finalize_confirmed_page_calendar_and_copy');

  assert(sensitiveResponseFindings.length === 0, 'no_sensitive_network_response_fields');
  assert(consoleProblems.length === 0, 'browser_console_clean');
  remember('network_privacy_and_console');

  await guestContext.close();
  await hostContext.close();
  process.stdout.write(`${JSON.stringify({ status: 'passed', count: checks.length, checks }, null, 2)}\n`);
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (auditUserId) {
    const deleted = await admin.auth.admin.deleteUser(auditUserId);
    if (deleted.error) {
      process.stderr.write('browser_audit_cleanup_failed\n');
      process.exitCode = 1;
    }
  }
}
