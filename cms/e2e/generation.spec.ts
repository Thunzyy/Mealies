import { login } from './auth-helper';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { processJob } from '../scripts/codex-relay.mjs';

test('generating from the entry saves it first, the relay result comes back as a draft, and saving publishes it', async ({ page }) => {
  test.setTimeout(75000);
  const credentials = Object.fromEntries(readFileSync('.dev.vars', 'utf8').trim().split(/\r?\n/).map(line => line.split('=')));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page);
  // Images go to the PC relay, which this test plays with the automation key.
  const current = await (await page.request.get('/api/admin/settings')).json();
  const updated = await page.request.put('/api/admin/settings', { headers: { Origin: new URL(page.url()).origin }, data: { revision: current.revision, settings: { ...current.settings, imageRunner: 'pc' } } });
  expect(updated.ok()).toBe(true);
  await page.getByRole('button', { name: 'Ingrédients et ustensiles', exact: true }).click();
  const id = `generated-${Date.now()}`, label = `Farine ${id}`;
  await page.getByLabel('Identifiant stable').fill(id);
  await page.getByLabel('Nom affiché (FR)').fill(label);
  const imageTop = await page.locator('.image-section').boundingBox(); const translations = await page.getByRole('heading', { name: 'Noms et traductions' }).boundingBox();
  expect(imageTop!.y).toBeLessThan(translations!.y);
  await page.route('**/api/admin/generations', route => route.fulfill({ status: 409, json: { error: 'Génération refusée (test).' } }), { times: 1 });
  await page.getByRole('button', { name: 'Générer l’image', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('La fiche est enregistrée.');
  await expect(page).toHaveURL(new RegExp('entry=' + id));
  await expect(page.locator('.editor-heading')).toContainText('Révision 1');
  await expect(page.getByLabel('Identifiant stable')).toHaveValue(id);
  await page.getByRole('button', { name: 'Générer l’image', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Demande d’image envoyée');
  await expect(page.locator('.generation-status')).toContainText('En file');
  await expect(page.getByRole('button', { name: 'Générer l’image', exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByLabel('Identifiant stable')).toHaveValue(id);
  await expect(page.locator('.generation-status')).toContainText('En file');
  const api = async (path: string, body: Buffer | Parameters<typeof JSON.stringify>[0]) => {
    const response = await page.request.fetch(path, { method: path.endsWith('/claim') || Buffer.isBuffer(body) ? 'POST' : 'PATCH', headers: { Authorization: `Bearer ${credentials.AUTOMATION_TOKEN}`, 'Content-Type': Buffer.isBuffer(body) ? 'image/png' : 'application/json' }, data: body });
    expect(response.ok()).toBe(true); return response.json();
  };
  // Requests left by other runs are released first, so the relay claims this one.
  let claimed;
  for (let attempt = 0; attempt < 20 && claimed?.entry_id !== id; attempt++) {
    if (claimed) await api(`/api/admin/generations/${claimed.id}`, { action: 'fail', leaseToken: claimed.lease_token, errorCode: 'codex_failed' });
    ({ job: claimed } = await api('/api/admin/generations/claim', {}));
  }
  expect(claimed.entry_id).toBe(id);
  await expect(page.locator('.generation-status')).toContainText('Génération en cours', { timeout: 12000 });
  await api(`/api/admin/generations/${claimed.id}`, { action: 'fail', leaseToken: claimed.lease_token, errorCode: 'invalid_image' });
  await expect(page.locator('.generation-status')).toContainText('format attendu', { timeout: 12000 });
  await page.getByRole('button', { name: 'Relancer la génération' }).click();
  await expect(page.locator('.generation-status')).toContainText('En file');
  const retry = (await api('/api/admin/generations/claim', {})).job;
  expect(retry.id).not.toBe(claimed.id);
  expect(retry.entry_id).toBe(id);
  await page.getByLabel('Synonymes · un par ligne').fill('Alias ' + id);
  // A deterministic local image provider tests transport; production smoke uses the real relay.
  await processJob({ job: retry, api, workspace: 'unused', generate: async () => readFileSync('../assets/catalogue/flour.png') });
  const inCatalogue = async () => (await (await page.request.get('/api/catalogue')).json()).entries.some((item: { id: string }) => item.id === id);
  expect(await inCatalogue()).toBe(false);
  await expect(page.locator('.generation-status')).toContainText('Image prête', { timeout: 12000 });
  await expect(page.getByLabel('Synonymes · un par ligne')).toHaveValue('Alias ' + id);
  await expect(page.getByRole('img', { name: 'Aperçu de l’ingrédient' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Régénérer l’image', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Fiche publiée');
  expect(await inCatalogue()).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('entry links survive history and status outages without resubmitting', async ({ page }) => {
  await login(page);
  const id = 'bacon-' + Date.now();
  await page.getByLabel('Identifiant stable').fill(id);
  await page.getByLabel('Nom affiché (FR)').fill('Bacon ' + id);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page).toHaveURL('/?entry=' + id);
  await page.getByRole('button', { name: 'Nouvelle fiche', exact: true }).click();
  await expect(page).toHaveURL('/');
  await page.goBack();
  await expect(page.getByLabel('Identifiant stable')).toHaveValue(id);
  await page.goto('/?tab=contributions');
  await expect(page.getByRole('button', { name: 'Contributions', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Ingrédients et ustensiles', exact: true }).click();
  await page.locator('.entry-list button').filter({ hasText: id }).click();
  await expect(page).toHaveURL('/?entry=' + id);
  let requests = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/generations')) requests++;
  });
  const path = '**/api/admin/generations?entryId=' + id;
  await page.route(path, route => route.fulfill({ status: 503, json: { error: 'indisponible' } }), { times: 1 });
  await page.reload();
  await expect(page.locator('.generation-status')).toContainText('Suivi indisponible');
  await page.route(path, async route => {
    const response = await route.fetch();
    const snapshot = await response.json();
    const job = { id: crypto.randomUUID(), phase: 'queued', error: null, position: 1, since: new Date().toISOString(),
      runner: 'pc', blocker: 'offline', lastSeen: '2026-12-10T15:46:06.071Z' };
    await route.fulfill({ json: { ...snapshot, job } });
  });
  await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect(page.locator('.generation-status')).toContainText('Relais PC hors ligne');
  await expect(page.locator('.generation-status')).toContainText('position 1');
  await page.locator('.image-section').screenshot({ path: '../.local-data/generation-desktop.png' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('.image-section').screenshot({ path: '../.local-data/generation-mobile.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(requests).toBe(0);
});
