import { login } from './auth-helper';
import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';

test('admin creates a multilingual entry, saving publishes it, and deletes it through the rendered CMS', async ({ page }) => {
  await login(page);
  const id = `browser-${Date.now()}`;
  await page.getByLabel('Identifiant stable').fill(id);
  await page.getByLabel('Nom affiché (FR)').fill(`Farine ${id}`);
  await page.getByLabel('Synonymes · un par ligne').fill(`Alias ${id}\n\n`);
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await page.getByLabel('Nom affiché (EN)').fill(`Flour ${id}`);
  await page.getByRole('button', { name: 'DE', exact: true }).click();
  await page.getByLabel('Nom affiché (DE)').fill(`Mehl ${id}`);
  await page.getByLabel('Choisir un PNG').setInputFiles(resolve('../assets/catalogue/flour.png'));
  await expect(page.getByRole('img', { name: 'Aperçu de l’ingrédient' })).toBeVisible();
  await page.getByLabel('Source / modèle utilisé').fill('Local browser test fixture');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Fiche publiée');
  expect((await (await page.request.get('/api/catalogue')).json()).entries.some((item: { id: string }) => item.id === id)).toBe(true);
  await page.screenshot({ path: '../.local-data/catalogue-cms-desktop.png', fullPage: true });
  // The sidebar shows a lazily loaded thumbnail beside the name; rows without an image keep an empty slot.
  const thumbnail = page.locator('.entry-list button[aria-pressed=true] .entry-thumb img');
  await expect(thumbnail).toHaveAttribute('loading', 'lazy');
  await thumbnail.scrollIntoViewIfNeeded();
  await expect.poll(() => thumbnail.evaluate((image: HTMLImageElement) => image.complete ? image.naturalWidth : 0)).toBeGreaterThan(0);
  await expect(page.locator('.entry-list button .entry-thumb').first()).toBeVisible();
  await page.locator('.catalogue-list').screenshot({ path: '../.local-data/catalogue-cms-sidebar.png' });
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Fiche supprimée');
  expect((await (await page.request.get('/api/catalogue')).json()).entries.some((item: { id: string }) => item.id === id)).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '../.local-data/catalogue-cms-mobile.png', fullPage: true });
});
