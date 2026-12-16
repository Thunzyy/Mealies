import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { login } from './auth-helper';

test('settings show the PC relay, download an origin-only installer and keep unsaved settings', async ({ page }) => {
  await login(page);
  let writes = 0;
  page.on('request', request => {
    if (request.method() !== 'GET' && request.url().endsWith('/api/admin/settings')) writes++;
  });
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  const help = page.getByRole('button', { name: 'Relais PC', exact: true });
  await expect(help).toHaveAttribute('aria-expanded', 'false');
  await help.click();
  const guide = page.locator('#relay-guide');
  await expect(guide).toContainText('Reconfigurer.cmd');
  await expect(guide).toContainText('http://127.0.0.1:8787');
  await expect(page.locator('.relay-heading .muted')).toHaveText(/^(Déconnecté|Connecté)$/);
  await page.locator('.relay-help').screenshot({path:'../.local-data/relay-desktop.png'});
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('.relay-help').screenshot({path:'../.local-data/relay-mobile.png'});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const download = page.waitForEvent('download');
  await guide.getByRole('button', {name:'Télécharger le relais Windows'}).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Mealie-Relais-PC.zip');
  const files = unzipSync(readFileSync(await file.path()));
  expect(strFromU8(files['cms-origin.txt'])).toBe(new URL(page.url()).origin);
  expect(Object.keys(files)).toHaveLength(9);
  expect(files['Installer.cmd']).toBeTruthy();
  expect(files['Reconfigurer.cmd']).toBeTruthy();
  const secrets = readFileSync('.dev.vars','utf8').trim().split(/\r?\n/).map(line => line.split('=')[1]).filter(value => value.length >= 32);
  expect(Object.values(files).some(bytes => secrets.some(secret => strFromU8(bytes).includes(secret)))).toBe(false);
  await help.click();
  await expect(guide).toBeHidden();
  expect(writes).toBe(0);
});
