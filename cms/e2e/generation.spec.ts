import { login } from './auth-helper';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { processJob } from '../scripts/codex-relay.mjs';

test('generating from the entry saves it first, the relay result comes back as a draft, and saving publishes it', async ({ page }) => {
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
  await expect(page.locator('.editor-heading')).toContainText('Révision 1');
  await expect(page.getByLabel('Identifiant stable')).toHaveValue(id);
  await page.getByRole('button', { name: 'Générer l’image', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Demande d’image envoyée');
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
  // A deterministic local image provider tests transport; production smoke uses the real relay.
  await processJob({ job: claimed, api, workspace: 'unused', generate: async () => readFileSync('../assets/catalogue/flour.png') });
  const inCatalogue = async () => (await (await page.request.get('/api/catalogue')).json()).entries.some((item: { id: string }) => item.id === id);
  expect(await inCatalogue()).toBe(false);
  await page.reload();
  await page.locator('.entry-list button').filter({ hasText: label }).click();
  await expect(page.getByRole('img', { name: 'Aperçu de l’ingrédient' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Régénérer l’image', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Fiche publiée');
  expect(await inCatalogue()).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
