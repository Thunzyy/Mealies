import { login } from './auth-helper';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('usage renders real counters, threshold alerts, refresh errors and fits mobile', async ({ page }) => {
  const credentials = Object.fromEntries(readFileSync('.dev.vars', 'utf8').trim().split(/\r?\n/).map(line => line.split('=')));
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1100 });
  await login(page);
  await page.getByRole('button', { name: 'Consommation', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Consommation et limites' })).toBeVisible();
  await expect(page.getByText('Quotas bloquants du service')).toBeVisible();
  await expect(page.getByLabel('Stockage réservé', { exact: true })).toBeVisible();
  const real = await page.request.get('/api/admin/usage', { headers: { Authorization: `Bearer ${credentials.ADMIN_TOKEN}` } });
  const data = await real.json();
  expect(data.storage.images).toBeGreaterThan(0);
  await page.screenshot({ path: '../.local-data/cms-usage-desktop.png', fullPage: true });
  // Controlled UI fixtures do not mutate quota state or production.
  data.daily[data.daily.length - 1].read = data.limits.dailyReads;
  data.daily[data.daily.length - 1].write = data.limits.dailyWrites * .85;
  data.projectedReads = data.freeTier.monthlyReads + 1;
  data.projectedWrites = 50;
  data.projectionDays = 3;
  await page.route('**/api/admin/usage', route => route.fulfill({ json: data }));
  await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect(page.getByText('Bloqué', { exact: true })).toBeVisible();
  await expect(page.getByText('À surveiller', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('atteint la franchise');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText('Voir les valeurs par jour').click();
  await page.getByRole('link', { name: /Vérifier la consommation du compte/ }).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '../.local-data/cms-usage-mobile.png', fullPage: true });
  await page.route('**/api/admin/usage', route => route.fulfill({ status: 503, json: { error: 'test' } }));
  await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect(page.getByText(/dernières valeurs peuvent être obsolètes/)).toBeVisible();
  expect(errors).toEqual([]);
});
