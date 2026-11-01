// Disposable browser fixtures only. All Supabase traffic is intercepted locally.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createGuestResponseHandler } from '../supabase/functions/guest-response/handler.ts';

const origin = 'http://127.0.0.1:5174';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5174', '--strictPort'], { stdio: 'pipe', env: { ...process.env, VITE_SUPABASE_URL: 'https://disposable-local-test.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'disposable-local-test-key' } });
await new Promise((resolve, reject) => {
  server.stdout.on('data', data => { if (data.toString().includes('Local:')) resolve(); });
  server.once('error', reject);
  server.once('exit', code => reject(new Error(`Dev server exited: ${code}`)));
});
const token = 'a'.repeat(48);
const output = new URL('../output/audit-regression/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const checks = [];
try {
  for (const width of [320, 360, 390, 430, 844, 1440]) {
    for (const language of ['en', 'ar']) for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height: width === 844 ? 390 : 900 } });
      await context.addInitScript(({ language, theme }) => {
        localStorage.setItem('plancloser-language', language);
        localStorage.setItem('plancloser-theme', theme);
      }, { language, theme });
      await context.route('https://disposable-local-test.supabase.co/**', route => route.fulfill({ status: 200, json: {} }));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin);
      await page.locator('.home-decision-widget').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `home overflow ${width}/${language}/${theme}`);
      const target = await page.locator('.home-vote-button').first().boundingBox();
      assert.ok(target.width >= 44 && target.height >= 44);
      if (theme === 'light') assert.equal(await page.locator('.pc-demo-option-label strong').first().evaluate(el => getComputedStyle(el).color), 'rgb(20, 44, 56)');
      await page.screenshot({ path: new URL(`home-${width}-${language}-${theme}.png`, output).pathname.replace(/^\/(.:)/, '$1') });
      await page.goto(`${origin}/create`);
      await page.locator('.optional-discovery').waitFor();
      assert.equal(await page.locator('.optional-discovery').getAttribute('open'), null);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `create overflow ${width}/${language}/${theme}`);
      assert.deepEqual(errors, []);
      checks.push(`home/create ${width}px ${language} ${theme}`);
      await context.close();
    }
  }

  {
    const context = await browser.newContext({ viewport: { width: 320, height: 900 } });
    await context.route('https://disposable-local-test.supabase.co/**', route => route.fulfill({ json: {} }));
    const page = await context.newPage();
    await page.goto(`${origin}/create`);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    assert.equal(await page.locator('#activity-title').getAttribute('aria-invalid'), 'true');
    assert.equal(await page.locator('#create-error').evaluate(el => document.activeElement === el), true);
    await page.getByLabel('Activity name', { exact: true }).fill('Disposable creation fixture');
    await page.getByLabel('Guest response limit').fill('8');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Add option', exact: true }).click();
    await page.getByRole('button', { name: 'Add option', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Add option', exact: true }).count(), 0);
    for (let index = 0; index < 3; index++) await page.getByRole('button', { name: 'Remove last option', exact: true }).click();
    assert.equal(await page.locator('.option-line-rich').count(), 2);
    await page.getByLabel('Option 1 cost', { exact: true }).fill('0');
    await page.getByLabel('Option 2 cost', { exact: true }).fill('65');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Review plan', exact: true }).click();
    assert.equal(await page.locator('.review-options li').count(), 2);
    assert.ok((await page.locator('.review-options').innerText()).includes('Free'));
    assert.ok((await page.locator('.review-options').innerText()).includes('65'));
    await page.getByRole('button', { name: 'Previous step' }).click();
    await page.getByRole('button', { name: 'Review plan', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Review plan', exact: true }).click();
    await page.getByRole('button', { name: 'Exit and save draft', exact: true }).click();
    await page.goto(`${origin}/create`);
    await page.getByText('Review and publish', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    checks.push('creation: field errors/focus, 2–5 limits, complete review, previous step, saved step restoration at 320px');
    await context.close();
  }
  for (const count of [2, 3, 4, 5]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    let saved;
    const options = Array.from({ length: count }, (_, index) => ({
      id: `${String(index).padStart(8, '0')}-aaaa-aaaa-aaaa-aaaaaaaaaaaa`,
      starts_at: new Date(Date.now() + (index + 7) * 86400000).toISOString(),
      location: 'Disposable test venue', estimated_cost_minor: index * 3500,
    }));
    const handler = createGuestResponseHandler({
      getEnv: () => 'disposable-test-only',
      createAdmin: () => ({ rpc: async (name, params) => {
        if (name === 'check_guest_rate_limit') return { data: { allowed: true }, error: null };
        if (name === 'get_guest_response') return { data: { response: saved }, error: null };
        assert.ok(['submit_guest_response_v2', 'edit_guest_response_v2'].includes(name));
        assert.equal(Object.keys(params.p_availability).length, count);
        saved = { guest_name: params.p_guest_name, availability: params.p_availability, note: params.p_guest_note };
        return { data: { response_id: token, updated: name === 'edit_guest_response_v2' }, error: null };
      } }),
    });
    await context.route('https://disposable-local-test.supabase.co/**', async route => {
      if (route.request().url().includes('/functions/v1/guest-response')) {
        const response = await handler(new Request(route.request().url(), { method: 'POST', body: route.request().postData() }));
        return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
      }
      return route.fulfill({ json: { title: 'Disposable browser regression', description: 'Test fixture only', status: 'OPEN', closes_at: new Date(Date.now() + 86400000).toISOString(), currency: 'SAR', options } });
    });
    const page = await context.newPage();
    await page.goto(`${origin}/p/${token}`);
    await page.locator('.pc-vote-choices').first().waitFor();
    assert.equal(await page.locator('.pc-vote-choices [aria-pressed="true"]').count(), 0);
    assert.equal(await page.locator('.pc-vote-card').count(), count);
    await page.getByRole('button', { name: 'Save my response', exact: true }).click();
    assert.equal(await page.locator('#guest-error').evaluate(el => document.activeElement === el), true);
    await page.getByLabel('Your name', { exact: true }).fill('Disposable browser guest');
    for (let index = 0; index < count; index++) await page.locator('.pc-vote-choices').nth(index).getByRole('button').nth(index % 3).click();
    await page.locator('.pc-budget-input input').fill('100');
    await page.getByRole('button', { name: 'Save my response', exact: true }).click();
    await page.getByText('You’re all set.', { exact: true }).waitFor();
    assert.equal(saved.guest_name, 'Disposable browser guest');
    await page.reload();
    await page.getByLabel('Your name', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Your name', { exact: true }).inputValue(), 'Disposable browser guest');
    await page.locator('.pc-budget-input input').fill('65');
    await page.locator('.pc-vote-choices').first().getByRole('button', { name: 'No', exact: true }).click();
    await page.getByRole('button', { name: 'Update my response', exact: true }).click();
    await page.getByText('You’re all set.', { exact: true }).waitFor();
    assert.equal(saved.availability[options[0].id], 'no');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    checks.push(`guest ${count} options: deliberate answers, costs, error focus, submit, reload/load, edit`);
    await context.close();
  }
  await writeFile(new URL('checks.json', output), JSON.stringify(checks, null, 2));
  console.log(`${checks.length} browser scenarios passed`);
} finally {
  await browser.close();
  server.kill();
}
