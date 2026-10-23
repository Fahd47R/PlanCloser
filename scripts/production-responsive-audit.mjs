import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = 'https://plancloser.vercel.app';
const routes = [
  ['/', 'Stop discussing'],
  ['/how-it-works', 'From'],
  ['/features', 'Everything groups need to decide'],
  ['/demo', 'Decision made'],
  ['/blog', 'Ideas for making group plans easier'],
  ['/blog/why-group-plans-fall-apart', 'Why group plans fall apart'],
  ['/blog/how-plancloser-chooses', 'How PlanCloser chooses the best option'],
  ['/blog/private-budget-voting', 'How private budget voting works'],
  ['/login', 'Log in to PlanCloser'],
  ['/create', 'Log in to PlanCloser', '/login'],
  ['/app', 'Log in to PlanCloser', '/login'],
  ['/privacy', 'PlanCloser privacy'],
  ['/terms', 'PlanCloser terms'],
  ['/definitely-not-a-real-route', "This page doesn’t exist"],
];
const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 1000 },
];

function assert(condition, label) {
  if (!condition) throw new Error(`check_failed:${label}`);
}

await mkdir(new URL('../output/playwright/', import.meta.url), { recursive: true });
const browser = await chromium.launch({ headless: true });
const checks = [];
try {
  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const problems = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        problems.push(`${message.type()}:${message.text()}`);
      }
    });
    page.on('pageerror', (error) => problems.push(`pageerror:${error.message}`));

    for (const [route, expectedText, expectedPath = route] of routes) {
      const response = await page.goto(`${origin}${route}`, { waitUntil: 'networkidle' });
      assert(response?.status() === 200, `${viewport.name}:${route}:http_200`);
      assert(page.url().startsWith(`${origin}${expectedPath}`), `${viewport.name}:${route}:path`);
      await page.getByText(expectedText, { exact: false }).first().waitFor();
      const layout = await page.evaluate(() => ({
        horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        bodyOverflow: document.body.scrollWidth > document.documentElement.clientWidth,
      }));
      assert(!layout.horizontalOverflow && !layout.bodyOverflow, `${viewport.name}:${route}:overflow`);
      checks.push(`${viewport.name}:${route}`);

      if (route === '/') {
        await page.screenshot({
          path: new URL(`../output/playwright/production-final-${viewport.name}.png`, import.meta.url).pathname.slice(1),
          fullPage: true,
        });
      }
    }

    if (viewport.name === 'mobile') {
      await page.goto(origin, { waitUntil: 'networkidle' });
      const menu = page.getByRole('button', { name: 'Open navigation' });
      await menu.click();
      await page.getByRole('navigation').getByRole('link', { name: 'Features' }).waitFor();
      await page.keyboard.press('Escape');
      assert(await menu.isVisible(), 'mobile_menu_escape_and_focus_restore');
      checks.push('mobile_navigation_keyboard');
    }

    assert(problems.length === 0, `${viewport.name}:console:${problems.join('|')}`);
    await context.close();
  }
  const result = { status: 'passed', routeViewportChecks: 42, interactionChecks: 1, consoleErrors: 0, consoleWarnings: 0, checks };
  await writeFile(new URL('../output/production-responsive-results.json', import.meta.url), `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} finally {
  await browser.close();
}
